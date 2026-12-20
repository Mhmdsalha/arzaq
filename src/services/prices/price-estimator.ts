import { createHash } from "crypto";

import type { PriceUnit, Region } from "@prisma/client";

import { AiError } from "@/lib/ai/client";
import { type AiSettings, isAiFeatureEnabled } from "@/lib/ai/config";
import { currentAiSettings } from "@/lib/ai/switches";
import { generateStructured } from "@/lib/ai/generate";
import { normalizeArabic } from "@/lib/arabic";
import { prisma } from "@/lib/prisma";
import { rateLimit } from "@/lib/rateLimit";
import {
  priceQuestionPrompt,
  priceQuestionSchema,
  type ReadPriceQuestion,
} from "@/services/ai/price-question";
import { estimatePrice, type PriceEstimate } from "@/services/prices/estimate";
import { getPriceSamples } from "@/services/prices/samples";
import { parseQuery } from "@/services/search/query";

/** Questions that may call the AI per address per hour. Repeated questions come from the cache. */
const AI_QUESTIONS_PER_HOUR = 20;

export type PriceAnswer = {
  understood: {
    skill: string | null;
    unit: PriceUnit | null;
    region: Region | null;
    quantity: number | null;
  };
  /** Whether the AI read the question, or only the vocabulary. */
  usedAi: boolean;
  estimate: PriceEstimate | null;
};

type Options = {
  clientKey: string;
  userId?: string | null;
  settings?: AiSettings;
  fetchImpl?: typeof fetch;
};

export async function answerPriceQuestion(
  question: string,
  options: Options,
): Promise<PriceAnswer> {
  const settings = options.settings ?? (await currentAiSettings());
  const vocabulary = parseQuery(question);
  const read = isAiFeatureEnabled("PRICE_ESTIMATOR", settings)
    ? await readQuestion(question, settings, options)
    : null;

  // The vocabulary is exact when it finds one skill; the AI settles the rest.
  const skill =
    vocabulary.skills.length === 1
      ? vocabulary.skills[0]
      : read?.skill && (vocabulary.skills.length === 0 || vocabulary.skills.includes(read.skill))
        ? read.skill
        : (vocabulary.skills[0] ?? null);
  const region = vocabulary.online ? "ONLINE" : (vocabulary.regions[0] ?? null);
  // A quantity read for another skill than the one used would be about something else.
  const sameSkill = read?.skill === skill;
  const unit = sameSkill ? (read?.unit ?? null) : null;
  const quantity = sameSkill ? (read?.quantity ?? null) : null;

  if (!skill) {
    return { understood: { skill, unit, region, quantity }, usedAi: Boolean(read), estimate: null };
  }

  const samples = await getPriceSamples();
  // An asked unit with no prices at all is dropped in favour of the usual one.
  const knownUnit =
    unit && samples.some((sample) => sample.skill === skill && sample.unit === unit) ? unit : null;
  const estimate = estimatePrice(samples, {
    skill,
    unit: knownUnit,
    region,
    quantity: knownUnit ? quantity : null,
  });

  return {
    understood: { skill, unit: knownUnit, region, quantity: knownUnit ? quantity : null },
    usedAi: Boolean(read),
    estimate,
  };
}

function cacheKey(question: string) {
  return createHash("sha256")
    .update(`${priceQuestionPrompt.version}\n${normalizeArabic(question)}`)
    .digest("hex");
}

/** What the AI reads in the question, from the cache when possible. Null when it cannot help. */
async function readQuestion(
  question: string,
  settings: AiSettings,
  options: Options,
): Promise<ReadPriceQuestion | null> {
  const key = cacheKey(question);
  const cached = await prisma.aiAnswerCache.findUnique({ where: { key }, select: { value: true } });
  const fromCache = cached ? priceQuestionSchema.safeParse(cached.value) : null;

  if (fromCache?.success) {
    return fromCache.data;
  }

  const limit = await rateLimit(`ai-price:${options.clientKey}`, {
    limit: AI_QUESTIONS_PER_HOUR,
    windowSeconds: 60 * 60,
  });

  if (!limit.success) {
    return null;
  }

  try {
    const { data } = await generateStructured(
      priceQuestionPrompt,
      { question },
      { userId: options.userId ?? null, settings, fetchImpl: options.fetchImpl },
    );

    await prisma.aiAnswerCache
      .upsert({
        where: { key },
        create: { key, feature: "PRICE_ESTIMATOR", value: data },
        update: {},
      })
      .catch((error: unknown) => console.error("Failed to cache a price question", error));

    return data;
  } catch (error) {
    if (error instanceof AiError) {
      return null;
    }

    throw error;
  }
}
