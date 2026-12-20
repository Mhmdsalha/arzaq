"use server";

import { AiFeature } from "@prisma/client";
import { revalidatePath } from "next/cache";

import { setAiFeaturePaused } from "@/lib/ai/switches";
import { requireAdmin } from "@/lib/authGuards";

export async function setAiFeaturePausedAction(
  feature: string,
  paused: boolean,
): Promise<{ ok: boolean; message?: string }> {
  const session = await requireAdmin().catch(() => null);

  if (!session) {
    return { ok: false, message: "غير مصرح" };
  }

  if (!Object.values(AiFeature).includes(feature as AiFeature)) {
    return { ok: false, message: "ميزة غير معروفة" };
  }

  await setAiFeaturePaused(feature as AiFeature, Boolean(paused), session.user.id);
  revalidatePath("/admin/ai");

  return { ok: true };
}
