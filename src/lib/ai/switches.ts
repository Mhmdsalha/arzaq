import type { AiFeature } from "@prisma/client";

import { aiSettings, type AiSettings } from "@/lib/ai/config";
import { logAudit } from "@/lib/audit";
import { prisma } from "@/lib/prisma";

// Read at most every 30 seconds per server instance, so a pause reaches every instance quickly
// without a database read on every page.
const CACHE_MS = 30_000;

let cached: { paused: ReadonlySet<AiFeature>; readAt: number } | null = null;

export async function pausedAiFeatures(now = Date.now()): Promise<ReadonlySet<AiFeature>> {
  if (cached && now - cached.readAt < CACHE_MS) {
    return cached.paused;
  }

  try {
    const rows = await prisma.aiFeatureSwitch.findMany({
      where: { paused: true },
      select: { feature: true },
    });

    cached = { paused: new Set(rows.map((row) => row.feature)), readAt: now };
  } catch (error) {
    // Keep the last known pauses. Without the database no AI request passes the quota anyway.
    console.error("Reading AI feature switches failed", error);
  }

  return cached?.paused ?? new Set();
}

/** The settings every feature uses: AI_FEATURES and the keys, minus what an admin paused. */
export async function currentAiSettings(): Promise<AiSettings> {
  return { ...aiSettings(), pausedFeatures: await pausedAiFeatures() };
}

export async function setAiFeaturePaused(feature: AiFeature, paused: boolean, adminId: string) {
  await prisma.aiFeatureSwitch.upsert({
    where: { feature },
    create: { feature, paused, updatedById: adminId },
    update: { paused, updatedById: adminId },
  });
  cached = null;

  logAudit(paused ? "PAUSE_AI_FEATURE" : "RESUME_AI_FEATURE", {
    userId: adminId,
    entityType: "AiFeature",
    entityId: feature,
  });
}

/** For tests. */
export function forgetAiSwitches() {
  cached = null;
}
