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
  enabledFeatures: ReadonlySet<AiFeature>;
  dailyRequestLimit: number;
  userDailyLimit: number;
  timeoutMs: number;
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
    enabledFeatures,
    dailyRequestLimit: source.AI_DAILY_REQUEST_LIMIT,
    userDailyLimit: source.AI_USER_DAILY_LIMIT,
    timeoutMs: source.AI_TIMEOUT_MS,
  };
}

/** A feature runs only with a key and when AI_FEATURES lists it. Pages use this to hide AI buttons. */
export function isAiFeatureEnabled(feature: AiFeature, settings: AiSettings = aiSettings()) {
  return Boolean(settings.apiKey) && settings.enabledFeatures.has(feature);
}
