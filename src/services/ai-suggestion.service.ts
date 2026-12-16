import type { AiFeature, Prisma } from "@prisma/client";

import type { AiPrompt, AiResult } from "@/lib/ai/generate";
import { prisma, type PrismaTransaction } from "@/lib/prisma";

/**
 * Every AI text is stored as a suggestion first. It changes nothing on the site until its owner
 * accepts or edits it, and the decision stays on record for review.
 */

export async function saveSuggestion<T>(userId: string, prompt: AiPrompt<T>, result: AiResult<T>) {
  return prisma.aiSuggestion.create({
    data: {
      userId,
      feature: prompt.feature,
      promptVersion: prompt.version,
      input: toJson(result.sentInput),
      output: toJson(result.data),
      usageLogId: result.usageLogId,
    },
    select: { id: true },
  });
}

export type SuggestionDecision =
  | { decision: "ACCEPTED" }
  | { decision: "EDITED"; finalOutput: unknown }
  | { decision: "REJECTED" };

/**
 * Records the owner's decision once. Returns the kept output, or null when the suggestion does
 * not exist, belongs to someone else, or was already decided.
 * The caller applies the kept output to the site in the same transaction, passed as `tx`.
 */
export async function decideSuggestion(
  { userId, suggestionId, feature }: { userId: string; suggestionId: string; feature: AiFeature },
  choice: SuggestionDecision,
  tx: PrismaTransaction | typeof prisma = prisma,
): Promise<{ finalOutput: Prisma.JsonValue | null } | null> {
  const suggestion = await tx.aiSuggestion.findFirst({
    where: { id: suggestionId, userId, feature, status: "PENDING" },
    select: { output: true },
  });

  if (!suggestion) {
    return null;
  }

  const finalOutput =
    choice.decision === "ACCEPTED"
      ? suggestion.output
      : choice.decision === "EDITED"
        ? (toJson(choice.finalOutput) as Prisma.JsonValue)
        : null;

  // The status check in the filter makes a second decision on the same suggestion a no-op.
  const { count } = await tx.aiSuggestion.updateMany({
    where: { id: suggestionId, userId, status: "PENDING" },
    data: {
      status: choice.decision,
      finalOutput: finalOutput === null ? undefined : (finalOutput as Prisma.InputJsonValue),
      decidedAt: new Date(),
    },
  });

  return count === 1 ? { finalOutput } : null;
}

export function getPendingSuggestion(userId: string, feature: AiFeature) {
  return prisma.aiSuggestion.findFirst({
    where: { userId, feature, status: "PENDING" },
    orderBy: { createdAt: "desc" },
    select: { id: true, output: true, createdAt: true },
  });
}

function toJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value ?? null)) as Prisma.InputJsonValue;
}
