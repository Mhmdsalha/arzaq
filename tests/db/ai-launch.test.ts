import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

import { aiSettings, type AiSettings } from "@/lib/ai/config";
import { generateStructured } from "@/lib/ai/generate";
import { forgetAiSwitches, pausedAiFeatures, setAiFeaturePaused } from "@/lib/ai/switches";
import { prisma } from "@/lib/prisma";
import { getAiUsageReport } from "@/services/ai-usage.service";
import { createUser } from "./factories";

const settings: AiSettings = {
  apiKey: "test-key",
  model: "openai/gpt-oss-120b",
  fastModel: "openai/gpt-oss-20b",
  enabledFeatures: new Set(["PRICE_ESTIMATOR"]),
  dailyRequestLimit: 1_000,
  userDailyLimit: 1_000,
  timeoutMs: 1_000,
  geminiApiKey: undefined,
  embeddingModel: "gemini-embedding-2",
  searchDailyLimit: 1_000,
};

const prompt = {
  feature: "PRICE_ESTIMATOR" as const,
  version: "test@1",
  instructions: "Read it.",
  schema: z.object({ ok: z.boolean() }),
};

describe("pausing an AI feature", () => {
  beforeEach(async () => {
    await prisma.aiFeatureSwitch.deleteMany();
    await prisma.aiUsageLog.deleteMany();
    forgetAiSwitches();
  });

  it("stops it without a call to the model, and resuming lets it run again", async () => {
    const admin = await createUser({ role: "ADMIN" });
    const fetchImpl = vi.fn(async () =>
      Response.json({
        choices: [{ message: { content: '{"ok":true}' }, finish_reason: "stop" }],
        usage: { prompt_tokens: 10, completion_tokens: 2 },
      }),
    );

    await setAiFeaturePaused("PRICE_ESTIMATOR", true, admin.id);
    const paused = { ...settings, pausedFeatures: await pausedAiFeatures() };

    await expect(
      generateStructured(prompt, {}, { userId: null, settings: paused, fetchImpl }),
    ).rejects.toMatchObject({ code: "disabled" });
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(await prisma.aiUsageLog.count()).toBe(0);

    await setAiFeaturePaused("PRICE_ESTIMATOR", false, admin.id);
    const resumed = { ...settings, pausedFeatures: await pausedAiFeatures() };

    await generateStructured(prompt, {}, { userId: null, settings: resumed, fetchImpl });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("is read again after 30 seconds by other server instances", async () => {
    const admin = await createUser({ role: "ADMIN" });
    const start = Date.now();

    expect((await pausedAiFeatures(start)).size).toBe(0);
    // Another instance writes the pause; this one still has its earlier reading.
    await prisma.aiFeatureSwitch.create({
      data: { feature: "SEARCH", paused: true, updatedById: admin.id },
    });
    expect((await pausedAiFeatures(start + 10_000)).has("SEARCH")).toBe(false);
    expect((await pausedAiFeatures(start + 31_000)).has("SEARCH")).toBe(true);
  });
});

describe("the AI usage report", () => {
  beforeEach(async () => {
    await prisma.aiUsageLog.deleteMany();
    forgetAiSwitches();
  });

  it("counts the chosen window, its cost and errors, and the last day against the limit", async () => {
    const now = new Date();
    const hoursAgo = (hours: number) => new Date(now.getTime() - hours * 60 * 60 * 1000);
    const model = aiSettings().model;

    await prisma.aiUsageLog.createMany({
      data: [
        {
          feature: "DISPUTE_SUMMARY",
          model,
          promptVersion: "v",
          status: "SUCCESS",
          inputTokens: 1_000_000,
          outputTokens: 1_000_000,
          latencyMs: 4_000,
          createdAt: hoursAgo(1),
        },
        {
          feature: "DISPUTE_SUMMARY",
          model,
          promptVersion: "v",
          status: "FAILED",
          errorCode: "rate_limited",
          latencyMs: 2_000,
          createdAt: hoursAgo(2),
        },
        {
          feature: "DISPUTE_SUMMARY",
          model,
          promptVersion: "v",
          status: "QUOTA_EXCEEDED",
          errorCode: "site_limit",
          createdAt: hoursAgo(3),
        },
        // Outside a one-day window, inside seven days.
        {
          feature: "DISPUTE_SUMMARY",
          model,
          promptVersion: "v",
          status: "SUCCESS",
          inputTokens: 10,
          outputTokens: 10,
          latencyMs: 1_000,
          createdAt: hoursAgo(50),
        },
      ],
    });

    const day = await getAiUsageReport(1, now);
    const disputes = day.features.find((item) => item.feature === "DISPUTE_SUMMARY");

    expect(disputes).toMatchObject({
      requests: 3,
      succeeded: 1,
      failed: 1,
      overLimit: 1,
      averageLatencyMs: 3_000,
    });
    expect(disputes?.cost).toBeCloseTo(model === "openai/gpt-oss-120b" ? 1.04 : 0, 1);
    expect(day.errors.map((item) => item.code).sort()).toEqual(["rate_limited", "site_limit"]);
    // The refused request does not use the quota, as in quota.ts.
    expect(day.limits.find((item) => item.model === model)?.used).toBe(2);

    const week = await getAiUsageReport(7, now);

    expect(week.features.find((item) => item.feature === "DISPUTE_SUMMARY")?.requests).toBe(4);
  });
});
