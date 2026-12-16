import { createHash } from "crypto";

import { Prisma } from "@prisma/client";

import type { AiSettings } from "@/lib/ai/config";
import { bytesToVector, embedTexts, vectorToBytes } from "@/lib/ai/embeddings";
import { reserveAiRequest } from "@/lib/ai/quota";
import { redactContactInfo } from "@/lib/ai/redact";
import { AiError } from "@/lib/ai/client";
import { finishAiRequest } from "@/lib/ai/usage";
import { prisma } from "@/lib/prisma";
import { parseWorkingHours } from "@/lib/working-hours";
import { mapPublicProviderCard, publicProviderCardSelect } from "@/services/provider-card";
import { queryWords, skillsInText } from "@/services/search/query";
import type { RankedFacts } from "@/services/search/rank";
import type { ProviderProfile } from "@/types/marketplace";

/**
 * Every public provider, held in memory for a minute, with the vector of their profile text.
 * At this project's size (a few hundred providers) comparing vectors in memory takes a few
 * milliseconds, and it needs no pgvector, which the test database does not have.
 */

const INDEX_TTL_MS = 60_000;
/** After a failed embedding call, wait this long before trying again. */
const SYNC_BACKOFF_MS = 10 * 60_000;
/** Part of every content hash: changing what goes into the document rebuilds every vector. */
export const DOCUMENT_VERSION = "profile-doc@1";
const MAX_DOCUMENT_LENGTH = 2_000;
/**
 * Profiles embedded per call. Gemini's free plan counts every text in a batch as one request,
 * at 100 a minute, so a batch stays well under that and leaves room for searches.
 */
export const SYNC_BATCH = 50;

export type IndexedProvider = {
  facts: RankedFacts;
  card: ProviderProfile;
  profileId: string;
  isTrusted: boolean;
  categories: ReadonlySet<string>;
  document: string;
  contentHash: string;
  vector: Float32Array | null;
};

export type ProviderIndex = {
  providers: IndexedProvider[];
  /** Mean rating of providers with reviews; the starting point for anyone with few reviews. */
  siteAverage: number;
};

function indexSelect() {
  const card = publicProviderCardSelect();

  return {
    ...card,
    profile: {
      select: {
        ...card.profile.select,
        id: true,
        workMode: true,
        isAvailable: true,
        skills: {
          select: { skill: { select: { name: true, category: { select: { slug: true } } } } },
        },
        embedding: { select: { model: true, contentHash: true, vector: true } },
      },
    },
  } satisfies Prisma.UserSelect;
}

type IndexPayload = Prisma.UserGetPayload<{ select: ReturnType<typeof indexSelect> }>;

/** The text that stands for a provider's meaning: title, skills and bios, without contact details. */
export function profileDocument(profile: {
  title: string | null;
  bio: string | null;
  bioEn: string | null;
  skills: string[];
}): string {
  const text = [profile.title, profile.skills.join("، "), profile.bio, profile.bioEn]
    .map((part) => part?.trim())
    .filter(Boolean)
    .join("\n");

  return redactContactInfo(text).text.slice(0, MAX_DOCUMENT_LENGTH);
}

export function contentHash(document: string): string {
  return createHash("sha256").update(`${DOCUMENT_VERSION}\n${document}`).digest("hex");
}

function toIndexed(user: IndexPayload, model: string | null): IndexedProvider | null {
  const profile = user.profile;

  if (!profile) {
    return null;
  }

  const skillNames = profile.skills.map((item) => item.skill.name);
  const document = profileDocument({ ...profile, skills: skillNames });
  const hash = contentHash(document);
  const embedding = profile.embedding;
  const vector =
    embedding && embedding.contentHash === hash && (model === null || embedding.model === model)
      ? bytesToVector(embedding.vector)
      : null;

  return {
    facts: {
      id: user.id,
      region: profile.region,
      serviceAreas: profile.serviceAreas,
      workMode: profile.workMode,
      isAvailable: profile.isAvailable,
      hours: parseWorkingHours(profile.workingHours),
      rating: profile.avgRating,
      reviews: profile.totalReviews,
      skills: new Set([...skillNames, ...skillsInText(profile.title ?? "")]),
      words: new Set(
        queryWords([user.name, profile.title, skillNames.join(" "), profile.bio].join(" ")),
      ),
    },
    card: mapPublicProviderCard(user),
    profileId: profile.id,
    isTrusted: profile.isTrusted,
    categories: new Set(
      profile.skills.flatMap((item) => (item.skill.category ? [item.skill.category.slug] : [])),
    ),
    document,
    contentHash: hash,
    vector,
  };
}

async function loadIndex(model: string | null): Promise<ProviderIndex> {
  const users = await prisma.user.findMany({
    where: {
      accountType: "PROVIDER",
      isVerified: true,
      deletedAt: null,
      isBanned: false,
      profile: { isNot: null },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: indexSelect(),
  });
  const providers = users.flatMap((user) => toIndexed(user, model) ?? []);
  const rated = providers.filter((provider) => provider.facts.reviews > 0);
  const siteAverage =
    rated.length > 0
      ? rated.reduce((sum, provider) => sum + provider.facts.rating, 0) / rated.length
      : 4;

  return { providers, siteAverage };
}

/**
 * Embeds profiles whose text changed since their vector was made, SYNC_BATCH at most per call.
 * Returns how many were embedded. The vectors are written to the database and to `providers`.
 */
export async function syncProfileEmbeddings(
  providers: IndexedProvider[],
  settings: AiSettings,
  fetchImpl?: typeof fetch,
): Promise<number> {
  const stale = providers.filter((provider) => !provider.vector).slice(0, SYNC_BATCH);

  if (stale.length === 0 || !settings.geminiApiKey) {
    return 0;
  }

  const logId = await reserveAiRequest({
    userId: null,
    feature: "SEARCH",
    model: settings.embeddingModel,
    promptVersion: DOCUMENT_VERSION,
    dailyRequestLimit: settings.searchDailyLimit,
    userDailyLimit: settings.userDailyLimit,
  });
  const startedAt = Date.now();

  try {
    const vectors = await embedTexts({
      apiKey: settings.geminiApiKey,
      model: settings.embeddingModel,
      texts: stale.map((provider) => provider.document),
      kind: "document",
      timeoutMs: settings.timeoutMs,
      fetchImpl,
    });

    await prisma.$transaction(
      stale.map((provider, index) => {
        const data = {
          model: settings.embeddingModel,
          contentHash: provider.contentHash,
          vector: vectorToBytes(vectors[index]),
        };

        return prisma.profileEmbedding.upsert({
          where: { profileId: provider.profileId },
          create: { profileId: provider.profileId, ...data },
          update: data,
        });
      }),
    );

    stale.forEach((provider, index) => {
      provider.vector = vectors[index];
    });
    await finishAiRequest(logId, {
      status: "SUCCESS",
      inputTokens: null,
      outputTokens: null,
      latencyMs: Date.now() - startedAt,
    });

    return stale.length;
  } catch (error) {
    await finishAiRequest(logId, {
      status: "FAILED",
      errorCode: error instanceof AiError ? error.code : "upstream_error",
      latencyMs: Date.now() - startedAt,
    });
    throw error;
  }
}

let cached: { at: number; model: string | null; index: ProviderIndex } | null = null;
let building: Promise<ProviderIndex> | null = null;
let syncPausedUntil = 0;

/**
 * The index, rebuilt at most once a minute. A search never waits for a rebuild once an index
 * exists: it gets the current one while the next is built. With AI settings, profiles whose text
 * changed are embedded during the rebuild; if that fails, search goes on without their vectors.
 */
export async function getProviderIndex(
  settings: AiSettings | null,
  fetchImpl?: typeof fetch,
): Promise<ProviderIndex> {
  const model = settings?.embeddingModel ?? null;
  const usable = cached && cached.model === model ? cached : null;

  if (usable && Date.now() - usable.at < INDEX_TTL_MS) {
    return usable.index;
  }

  building ??= (async () => {
    try {
      const index = await loadIndex(model);

      if (settings && Date.now() >= syncPausedUntil) {
        try {
          await syncProfileEmbeddings(index.providers, settings, fetchImpl);
        } catch (error) {
          syncPausedUntil = Date.now() + SYNC_BACKOFF_MS;
          console.error("Profile embeddings were not updated", error);
        }
      }

      cached = { at: Date.now(), model, index };
      return index;
    } finally {
      building = null;
    }
  })();

  if (usable) {
    // Stale but usable: answer now, and let the rebuild finish on its own.
    building.catch((error: unknown) => console.error("Search index was not rebuilt", error));
    return usable.index;
  }

  return building;
}

/** Tests and scripts start from a fresh index. */
export function resetProviderIndex() {
  cached = null;
  building = null;
  syncPausedUntil = 0;
}
