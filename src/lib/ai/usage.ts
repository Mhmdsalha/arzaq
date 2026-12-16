import type { AiErrorCode } from "@/lib/ai/client";
import { prisma } from "@/lib/prisma";

type Outcome =
  | {
      status: "SUCCESS";
      inputTokens: number | null;
      outputTokens: number | null;
      latencyMs: number;
    }
  | { status: "FAILED"; errorCode: AiErrorCode; latencyMs: number };

/** Completes the row reserveAiRequest wrote. A logging failure never hides the AI result. */
export async function finishAiRequest(logId: string, outcome: Outcome) {
  try {
    await prisma.aiUsageLog.update({
      where: { id: logId },
      data:
        outcome.status === "SUCCESS"
          ? {
              status: "SUCCESS",
              inputTokens: outcome.inputTokens,
              outputTokens: outcome.outputTokens,
              latencyMs: outcome.latencyMs,
            }
          : { status: "FAILED", errorCode: outcome.errorCode, latencyMs: outcome.latencyMs },
    });
  } catch (error) {
    console.error("Failed to record AI usage", error);
  }
}
