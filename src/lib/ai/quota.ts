import type { AiFeature } from "@prisma/client";

import { AiError } from "@/lib/ai/client";
import { prisma } from "@/lib/prisma";

const DAY_MS = 24 * 60 * 60 * 1000;

type Reservation = {
  userId: string | null;
  feature: AiFeature;
  model: string;
  promptVersion: string;
  dailyRequestLimit: number;
  userDailyLimit: number;
};

/**
 * Writes the usage row first, then counts. Every request sees its own row, so two requests at the
 * same moment cannot both slip under the limit. The count lives in Postgres, not in memory, so it
 * holds across server instances, and if the database is down nothing reaches the AI.
 * Returns the usage row id, which usage.ts completes after the call.
 */
export async function reserveAiRequest(reservation: Reservation): Promise<string> {
  const log = await prisma.aiUsageLog.create({
    data: {
      userId: reservation.userId,
      feature: reservation.feature,
      model: reservation.model,
      promptVersion: reservation.promptVersion,
    },
    select: { id: true, createdAt: true },
  });

  const since = new Date(log.createdAt.getTime() - DAY_MS);
  const counted = {
    createdAt: { gt: since, lte: log.createdAt },
    status: { not: "QUOTA_EXCEEDED" as const },
  };

  const [siteCount, userCount] = await Promise.all([
    prisma.aiUsageLog.count({ where: counted }),
    reservation.userId
      ? prisma.aiUsageLog.count({ where: { ...counted, userId: reservation.userId } })
      : Promise.resolve(0),
  ]);

  if (siteCount > reservation.dailyRequestLimit || userCount > reservation.userDailyLimit) {
    await prisma.aiUsageLog.update({
      where: { id: log.id },
      data: {
        status: "QUOTA_EXCEEDED",
        errorCode: siteCount > reservation.dailyRequestLimit ? "site_limit" : "user_limit",
      },
    });

    throw new AiError("quota_exceeded");
  }

  return log.id;
}
