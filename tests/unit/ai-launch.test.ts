import { describe, expect, it } from "vitest";

import { aiSettings, isAiFeatureEnabled } from "@/lib/ai/config";
import { estimateCost } from "@/lib/ai/prices";
import { featureState, summarizeUsage } from "@/services/ai-usage.service";

const base = aiSettings({
  GROQ_API_KEY: "key",
  GEMINI_API_KEY: undefined,
  AI_FEATURES: "price-estimator, search",
  AI_TEXT_MODEL: "openai/gpt-oss-120b",
  AI_FAST_MODEL: "openai/gpt-oss-20b",
  AI_DAILY_REQUEST_LIMIT: 80,
  AI_USER_DAILY_LIMIT: 10,
  AI_TIMEOUT_MS: 15_000,
  AI_EMBEDDING_MODEL: "gemini-embedding-2",
  AI_SEARCH_DAILY_LIMIT: 600,
} as Parameters<typeof aiSettings>[0]);

describe("feature switches", () => {
  it("a paused feature does not run, even though AI_FEATURES lists it", () => {
    expect(isAiFeatureEnabled("PRICE_ESTIMATOR", base)).toBe(true);
    expect(
      isAiFeatureEnabled("PRICE_ESTIMATOR", {
        ...base,
        pausedFeatures: new Set(["PRICE_ESTIMATOR"]),
      }),
    ).toBe(false);
  });

  it("says why a feature is off", () => {
    const paused = new Set(["PRICE_ESTIMATOR"] as const);

    expect(featureState("PRICE_ESTIMATOR", base, paused)).toBe("paused");
    expect(featureState("PRICE_ESTIMATOR", base, new Set())).toBe("on");
    expect(featureState("SEARCH", base, new Set())).toBe("no_key");
    expect(featureState("REVIEW_SUMMARY", base, new Set())).toBe("not_listed");
  });
});

describe("usage and cost", () => {
  it("prices tokens at Groq's paid rates, and gives no price for an unknown model", () => {
    expect(estimateCost("openai/gpt-oss-120b", 1_000_000, 1_000_000)).toBeCloseTo(1.04);
    expect(estimateCost("openai/gpt-oss-20b", 2_000_000, 0)).toBeCloseTo(0.34);
    expect(estimateCost("gemini-embedding-2", 1_000, 1_000)).toBeNull();
  });

  it("adds up each feature's requests, tokens, latency and cost", () => {
    const usage = summarizeUsage([
      {
        feature: "PRICE_ESTIMATOR",
        model: "openai/gpt-oss-20b",
        status: "SUCCESS",
        count: 3,
        inputTokens: 1_000_000,
        outputTokens: 0,
        latencyMsTotal: 3_000,
        latencyCount: 3,
      },
      {
        feature: "PRICE_ESTIMATOR",
        model: "openai/gpt-oss-20b",
        status: "FAILED",
        count: 1,
        inputTokens: 0,
        outputTokens: 0,
        latencyMsTotal: 5_000,
        latencyCount: 1,
      },
      {
        feature: "PRICE_ESTIMATOR",
        model: "openai/gpt-oss-20b",
        status: "QUOTA_EXCEEDED",
        count: 2,
        inputTokens: 0,
        outputTokens: 0,
        latencyMsTotal: 0,
        latencyCount: 0,
      },
      {
        feature: "SEARCH",
        model: "gemini-embedding-2",
        status: "SUCCESS",
        count: 5,
        inputTokens: 0,
        outputTokens: 0,
        latencyMsTotal: 1_000,
        latencyCount: 5,
      },
    ]);
    const prices = usage.find((item) => item.feature === "PRICE_ESTIMATOR");
    const search = usage.find((item) => item.feature === "SEARCH");

    expect(usage).toHaveLength(5);
    expect(prices).toMatchObject({
      requests: 6,
      succeeded: 3,
      failed: 1,
      overLimit: 2,
      averageLatencyMs: 2_000,
    });
    expect(prices?.cost).toBeCloseTo(0.17);
    expect(search?.cost).toBeNull();
    expect(usage.find((item) => item.feature === "DISPUTE_SUMMARY")?.requests).toBe(0);
  });
});
