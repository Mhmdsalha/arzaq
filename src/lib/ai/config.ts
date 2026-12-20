import type { AiFeature } from "@prisma/client";

import { env } from "@/lib/env";

/** The names used in AI_FEATURES, one per feature. */
export const aiFeatureNames: Record<AiFeature, string> = {
  PROFILE_IMPROVER: "profile-improver",
  SEARCH: "search",
  PRICE_ESTIMATOR: "price-estimator",
  REVIEW_SUMMARY: "review-summary",
  DISPUTE_SUMMARY: "dispute-summary",
};

export type AiSettings = {
  apiKey: string | undefined;
  model: string;
  /** For prompts that only extract data, such as reading a price question. */
  fastModel: string;
  enabledFeatures: ReadonlySet<AiFeature>;
  /** Paused by an admin from the AI page; see switches.ts. */
  pausedFeatures?: ReadonlySet<AiFeature>;
  dailyRequestLimit: number;
  userDailyLimit: number;
  timeoutMs: number;
  /** Gemini, used only for search embeddings. */
  geminiApiKey: string | undefined;
  embeddingModel: string;
  searchDailyLimit: number;
};

export function aiSettings(source: typeof env = env): AiSettings {
  const listed = new Set(
    (source.AI_FEATURES ?? "")
      .split(",")
      .map((name) => name.trim().toLowerCase())
      .filter(Boolean),
  );
  const enabledFeatures = new Set(
    (Object.keys(aiFeatureNames) as AiFeature[]).filter((feature) =>
      listed.has(aiFeatureNames[feature]),
    ),
  );

  return {
    apiKey: source.GROQ_API_KEY,
    model: source.AI_TEXT_MODEL,
    fastModel: source.AI_FAST_MODEL,
    enabledFeatures,
    dailyRequestLimit: source.AI_DAILY_REQUEST_LIMIT,
    userDailyLimit: source.AI_USER_DAILY_LIMIT,
    timeoutMs: source.AI_TIMEOUT_MS,
    geminiApiKey: source.GEMINI_API_KEY,
    embeddingModel: source.AI_EMBEDDING_MODEL,
    searchDailyLimit: source.AI_SEARCH_DAILY_LIMIT,
  };
}

/**
 * A feature runs only with its key, when AI_FEATURES lists it and no admin paused it. Pages use this to hide AI
 * buttons. Search uses the Gemini key; the other features use Groq.
 */
export function isAiFeatureEnabled(feature: AiFeature, settings: AiSettings = aiSettings()) {
  const key = feature === "SEARCH" ? settings.geminiApiKey : settings.apiKey;

  return (
    Boolean(key) && settings.enabledFeatures.has(feature) && !settings.pausedFeatures?.has(feature)
  );
}
