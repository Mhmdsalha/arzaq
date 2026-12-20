import type { AiFeature, AiUsageStatus } from "@prisma/client";

import { aiFeatureNames, aiSettings, type AiSettings } from "@/lib/ai/config";
import { estimateCost } from "@/lib/ai/prices";
import { pausedAiFeatures } from "@/lib/ai/switches";
import { prisma } from "@/lib/prisma";

const DAY_MS = 24 * 60 * 60 * 1000;

export const usageWindows = [1, 7, 30] as const;
export type UsageWindow = (typeof usageWindows)[number];

/** One group of usage rows, as Prisma's groupBy returns it. */
export type UsageGroup = {
  feature: AiFeature;
  model: string;
  status: AiUsageStatus;
  count: number;
  inputTokens: number;
  outputTokens: number;
  latencyMsTotal: number;
  latencyCount: number;
};

export type FeatureUsage = {
  feature: AiFeature;
  requests: number;
  succeeded: number;
  failed: number;
  overLimit: number;
  inputTokens: number;
  outputTokens: number;
  averageLatencyMs: number | null;
  /** Dollars on Groq's paid plan; null when no model used has a known price. */
  cost: number | null;
};

/** Adds the groups up per feature. Pure, so it is tested without a database. */
export function summarizeUsage(groups: UsageGroup[]): FeatureUsage[] {
  const features = Object.keys(aiFeatureNames) as AiFeature[];

  return features.map((feature) => {
    const own = groups.filter((group) => group.feature === feature);
    const sum = (pick: (group: UsageGroup) => number) =>
      own.reduce((total, group) => total + pick(group), 0);
    const latencyCount = sum((group) => group.latencyCount);
    const costs = own
      .map((group) => estimateCost(group.model, group.inputTokens, group.outputTokens))
      .filter((cost): cost is number => cost !== null);

    return {
      feature,
      requests: sum((group) => group.count),
      succeeded: sum((group) => (group.status === "SUCCESS" ? group.count : 0)),
      failed: sum((group) => (group.status === "FAILED" ? group.count : 0)),
      overLimit: sum((group) => (group.status === "QUOTA_EXCEEDED" ? group.count : 0)),
      inputTokens: sum((group) => group.inputTokens),
      outputTokens: sum((group) => group.outputTokens),
      averageLatencyMs: latencyCount
        ? Math.round(sum((group) => group.latencyMsTotal) / latencyCount)
        : null,
      cost: costs.length ? costs.reduce((total, cost) => total + cost, 0) : null,
    };
  });
}

export type FeatureState = "on" | "paused" | "not_listed" | "no_key";

export function featureState(
  feature: AiFeature,
  settings: AiSettings,
  paused: ReadonlySet<AiFeature>,
): FeatureState {
  const key = feature === "SEARCH" ? settings.geminiApiKey : settings.apiKey;

  if (!settings.enabledFeatures.has(feature)) {
    return "not_listed";
  }

  if (!key) {
    return "no_key";
  }

  return paused.has(feature) ? "paused" : "on";
}

export async function getAiUsageReport(days: UsageWindow, now = new Date()) {
  const since = new Date(now.getTime() - days * DAY_MS);
  const dayAgo = new Date(now.getTime() - DAY_MS);
  const settings = aiSettings();

  const [grouped, latencies, errors, lastDay, paused] = await Promise.all([
    prisma.aiUsageLog.groupBy({
      by: ["feature", "model", "status"],
      where: { createdAt: { gte: since } },
      _count: { _all: true },
      _sum: { inputTokens: true, outputTokens: true, latencyMs: true },
    }),
    // Average latency only over requests that reached the model.
    prisma.aiUsageLog.groupBy({
      by: ["feature", "model", "status"],
      where: { createdAt: { gte: since }, latencyMs: { not: null } },
      _count: { _all: true },
    }),
    prisma.aiUsageLog.groupBy({
      by: ["feature", "errorCode"],
      where: { createdAt: { gte: since }, errorCode: { not: null } },
      _count: { _all: true },
      orderBy: { _count: { errorCode: "desc" } },
    }),
    // Counted the way quota.ts counts: refused requests do not use the quota.
    prisma.aiUsageLog.groupBy({
      by: ["model"],
      where: { createdAt: { gt: dayAgo }, status: { not: "QUOTA_EXCEEDED" } },
      _count: { _all: true },
    }),
    pausedAiFeatures(),
  ]);

  const timed = new Map(
    latencies.map((row) => [`${row.feature}|${row.model}|${row.status}`, row._count._all]),
  );
  const features = summarizeUsage(
    grouped.map((row) => ({
      feature: row.feature,
      model: row.model,
      status: row.status,
      count: row._count._all,
      inputTokens: row._sum.inputTokens ?? 0,
      outputTokens: row._sum.outputTokens ?? 0,
      latencyMsTotal: row._sum.latencyMs ?? 0,
      latencyCount: timed.get(`${row.feature}|${row.model}|${row.status}`) ?? 0,
    })),
  ).map((usage) => ({ ...usage, state: featureState(usage.feature, settings, paused) }));

  const limits = [
    { model: settings.model, limit: settings.dailyRequestLimit },
    { model: settings.fastModel, limit: settings.dailyRequestLimit },
    { model: settings.embeddingModel, limit: settings.searchDailyLimit },
  ].map((item) => ({
    ...item,
    used: lastDay.find((row) => row.model === item.model)?._count._all ?? 0,
  }));

  const costs = features.map((item) => item.cost).filter((cost) => cost !== null);

  return {
    days,
    features,
    totalCost: costs.length ? costs.reduce((total, cost) => total + cost, 0) : null,
    errors: errors.map((row) => ({
      feature: row.feature,
      code: row.errorCode ?? "",
      count: row._count._all,
    })),
    limits,
    userDailyLimit: settings.userDailyLimit,
  };
}

export type AiUsageReport = Awaited<ReturnType<typeof getAiUsageReport>>;
