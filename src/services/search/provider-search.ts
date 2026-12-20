import { createHash } from "crypto";

import type { Region } from "@prisma/client";

import { AiError } from "@/lib/ai/client";
import { type AiSettings, isAiFeatureEnabled } from "@/lib/ai/config";
import { currentAiSettings } from "@/lib/ai/switches";
import { bytesToVector, dot, embedTexts, vectorToBytes } from "@/lib/ai/embeddings";
import { reserveAiRequest } from "@/lib/ai/quota";
import { redactContactInfo } from "@/lib/ai/redact";
import { finishAiRequest } from "@/lib/ai/usage";
import { normalizeArabic } from "@/lib/arabic";
import { isDatabaseConnectionError, isDatabaseTemporarilyUnavailable, prisma } from "@/lib/prisma";
import { rateLimit } from "@/lib/rateLimit";
import type { PaginatedProviders, ProviderFilters } from "@/services/profile.service";
import { getProviderIndex, type IndexedProvider } from "@/services/search/provider-index";
import { type ParsedQuery, parseQuery } from "@/services/search/query";
import { rankProviders } from "@/services/search/rank";

export const SEARCH_PAGE_SIZE = 10;
export const QUERY_VERSION = "query@1";
/** A search waits at most this long for the AI, then goes on with keywords alone. */
const QUERY_TIMEOUT_MS = 3_000;
/** Searches that may call the AI per address per hour. Cached phrases do not count. */
const AI_SEARCHES_PER_HOUR = 60;
const QUERY_CACHE_DAYS = 30;

export type SearchUnderstanding = Pick<ParsedQuery, "skills" | "regions" | "online" | "urgent">;

export type ProviderSearchResult = PaginatedProviders & {
  understood: SearchUnderstanding;
  /** Whether the meaning of the phrase was used, not only its words. */
  usedAi: boolean;
};

export type SearchOptions = {
  /** Who is searching, for the AI rate limit: the client address. */
  clientKey: string;
  settings?: AiSettings;
  now?: Date;
  fetchImpl?: typeof fetch;
};

export async function searchProviders(
  filters: ProviderFilters & { q: string },
  options: SearchOptions,
): Promise<ProviderSearchResult> {
  const query = parseQuery(filters.q);
  const understood = {
    skills: query.skills,
    regions: query.regions,
    online: query.online,
    urgent: query.urgent,
  };
  const empty = { items: [], total: 0, page: 1, totalPages: 1, understood, usedAi: false };

  if (isDatabaseTemporarilyUnavailable()) {
    return empty;
  }

  const settings = options.settings ?? (await currentAiSettings());
  const aiEnabled = isAiFeatureEnabled("SEARCH", settings);

  try {
    const index = await getProviderIndex(aiEnabled ? settings : null, options.fetchImpl);
    const pool = index.providers.filter((provider) => passesFilters(provider, filters));
    const asksForSomething = query.skills.length > 0 || query.terms.length > 0;
    const queryVector =
      aiEnabled && asksForSomething
        ? await embedQuery(filters.q, settings, options.clientKey, options.fetchImpl)
        : null;
    const similarity = queryVector
      ? new Map(
          pool.flatMap((provider) =>
            provider.vector
              ? [[provider.facts.id, dot(queryVector, provider.vector)] as const]
              : [],
          ),
        )
      : null;
    const ranked = rankProviders({
      query,
      place: {
        regions: [
          ...new Set<Region>([
            ...query.regions,
            ...(filters.region && filters.region !== "ONLINE" ? [filters.region] : []),
          ]),
        ],
        online: query.online || filters.region === "ONLINE",
      },
      providers: pool.map((provider) => provider.facts),
      similarity,
      siteAverage: index.siteAverage,
      now: options.now ?? new Date(),
    });

    const totalPages = Math.max(Math.ceil(ranked.length / SEARCH_PAGE_SIZE), 1);
    const page = Math.min(Math.max(filters.page ?? 1, 1), totalPages);
    const cards = new Map(pool.map((provider) => [provider.facts.id, provider.card]));
    const items = ranked
      .slice((page - 1) * SEARCH_PAGE_SIZE, page * SEARCH_PAGE_SIZE)
      .map((result) => ({ ...cards.get(result.id)!, matchReasons: result.reasons }));

    return {
      items,
      total: ranked.length,
      page,
      totalPages,
      understood,
      usedAi: Boolean(queryVector),
    };
  } catch (error) {
    if (isDatabaseConnectionError(error)) {
      return empty;
    }

    throw error;
  }
}

/** The filters picked in the sidebar. Unlike places named in the phrase, they are strict. */
function passesFilters(provider: IndexedProvider, filters: ProviderFilters) {
  const { facts } = provider;

  if (
    filters.region &&
    facts.region !== filters.region &&
    !facts.serviceAreas.includes(filters.region)
  ) {
    return false;
  }

  if (filters.trustedOnly && !provider.isTrusted) {
    return false;
  }

  if (filters.category === "remote") {
    return facts.workMode !== "FIELD";
  }

  return !filters.category || provider.categories.has(filters.category);
}

export function queryCacheKey(text: string, model: string) {
  return createHash("sha256")
    .update(`${QUERY_VERSION}\n${model}\n${normalizeArabic(text)}`)
    .digest("hex");
}

/**
 * The vector of a search phrase: from the cache when the phrase was asked before, otherwise from
 * the AI. Returns null instead of failing, so search can go on with keywords.
 */
export async function embedQuery(
  text: string,
  settings: AiSettings,
  clientKey: string,
  fetchImpl?: typeof fetch,
): Promise<Float32Array | null> {
  const model = settings.embeddingModel;
  const key = queryCacheKey(text, model);
  const cachedVector = await prisma.searchQueryEmbedding.findUnique({
    where: { key },
    select: { vector: true },
  });

  if (cachedVector) {
    return bytesToVector(cachedVector.vector);
  }

  if (!settings.geminiApiKey) {
    return null;
  }

  const limit = await rateLimit(`ai-search:${clientKey}`, {
    limit: AI_SEARCHES_PER_HOUR,
    windowSeconds: 60 * 60,
  });

  if (!limit.success) {
    return null;
  }

  let logId: string;

  try {
    logId = await reserveAiRequest({
      userId: null,
      feature: "SEARCH",
      model,
      promptVersion: QUERY_VERSION,
      dailyRequestLimit: settings.searchDailyLimit,
      userDailyLimit: settings.userDailyLimit,
    });
  } catch (error) {
    if (error instanceof AiError) {
      return null;
    }

    throw error;
  }

  const startedAt = Date.now();

  try {
    const [vector] = await embedTexts({
      apiKey: settings.geminiApiKey,
      model,
      texts: [redactContactInfo(text).text],
      kind: "query",
      timeoutMs: Math.min(settings.timeoutMs, QUERY_TIMEOUT_MS),
      fetchImpl,
    });

    await finishAiRequest(logId, {
      status: "SUCCESS",
      inputTokens: null,
      outputTokens: null,
      latencyMs: Date.now() - startedAt,
    });
    await saveQueryVector(key, model, vector);

    return vector;
  } catch (error) {
    await finishAiRequest(logId, {
      status: "FAILED",
      errorCode: error instanceof AiError ? error.code : "upstream_error",
      latencyMs: Date.now() - startedAt,
    });

    if (error instanceof AiError) {
      return null;
    }

    throw error;
  }
}

async function saveQueryVector(key: string, model: string, vector: Float32Array) {
  try {
    await prisma.searchQueryEmbedding.upsert({
      where: { key },
      create: { key, model, vector: vectorToBytes(vector) },
      update: {},
    });

    // Now and then, drop phrases cached more than a month ago.
    if (Math.random() < 0.02) {
      await prisma.searchQueryEmbedding.deleteMany({
        where: { createdAt: { lt: new Date(Date.now() - QUERY_CACHE_DAYS * 24 * 60 * 60 * 1000) } },
      });
    }
  } catch (error) {
    console.error("Failed to cache a search vector", error);
  }
}
