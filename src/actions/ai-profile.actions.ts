"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { AiError, type AiErrorCode } from "@/lib/ai/client";
import { isAiFeatureEnabled } from "@/lib/ai/config";
import { currentAiSettings } from "@/lib/ai/switches";
import { auth } from "@/lib/auth";
import { requireNotBanned } from "@/lib/authGuards";
import { sanitizeText } from "@/lib/sanitize";
import { saveSuggestion } from "@/services/ai-suggestion.service";
import {
  buildProfileFacts,
  decideProfileText,
  editedProfileTextSchema,
  generateProfileText,
  profileTextPrompt,
  type ProfileText,
} from "@/services/ai/profile-improver";
import { getProfileByUserId } from "@/services/profile.service";

type SuggestResult =
  | { ok: true; suggestionId: string; text: ProfileText }
  | { ok: false; message: string };

const errorMessages: Record<AiErrorCode, string> = {
  disabled: "كتابة الوصف بالذكاء الاصطناعي غير مفعّلة حالياً.",
  quota_exceeded: "وصلت للحد اليومي لاقتراحات الذكاء الاصطناعي. جرّب غداً.",
  rate_limited: "الخدمة مشغولة الآن. حاول بعد دقيقة.",
  timeout: "تأخر الرد. حاول مرة أخرى.",
  upstream_error: "الخدمة غير متاحة الآن. حاول بعد قليل.",
  bad_response: "لم نحصل على وصف مناسب. حاول مرة أخرى.",
  failed_check:
    "الوصف المقترح احتوى معلومة غير موجودة في بروفايلك، فلم نعرضه. حاول مرة أخرى أو أضف معلومات أكثر.",
};

export async function suggestProfileTextAction(notes: string): Promise<SuggestResult> {
  const session = await auth();

  if (!session?.user?.id) {
    return { ok: false, message: "يجب تسجيل الدخول أولاً" };
  }

  if (!isAiFeatureEnabled("PROFILE_IMPROVER", await currentAiSettings())) {
    return { ok: false, message: errorMessages.disabled };
  }

  try {
    await requireNotBanned();
    const data = await getProfileByUserId(session.user.id);

    if (!data || data.profile.accountType !== "PROVIDER") {
      return { ok: false, message: "هذه الميزة لمقدمي الخدمات فقط" };
    }

    const facts = buildProfileFacts(data, sanitizeText(notes, 500));

    if (
      !facts.currentTitle &&
      !facts.currentBio &&
      facts.skills.length === 0 &&
      !facts.extraNotes
    ) {
      return {
        ok: false,
        message: "أضف عنواناً مهنياً أو مهارة أو اكتب عن خدماتك أولاً، حتى نكتب من معلوماتك.",
      };
    }

    const result = await generateProfileText(session.user.id, facts);
    const { id } = await saveSuggestion(session.user.id, profileTextPrompt, result);

    return { ok: true, suggestionId: id, text: result.data };
  } catch (error) {
    if (error instanceof AiError) {
      return { ok: false, message: errorMessages[error.code] };
    }

    console.error("Profile text suggestion failed", error);
    return { ok: false, message: "حدث خطأ، حاول مرة أخرى" };
  }
}

const decisionSchema = z.discriminatedUnion("decision", [
  z.object({ suggestionId: z.string().cuid(), decision: z.literal("ACCEPTED") }),
  z.object({ suggestionId: z.string().cuid(), decision: z.literal("REJECTED") }),
  z.object({
    suggestionId: z.string().cuid(),
    decision: z.literal("EDITED"),
    text: editedProfileTextSchema,
  }),
]);

export async function decideProfileTextAction(
  input: z.input<typeof decisionSchema>,
): Promise<{ ok: boolean; message: string }> {
  const session = await auth();

  if (!session?.user?.id) {
    return { ok: false, message: "يجب تسجيل الدخول أولاً" };
  }

  const parsed = decisionSchema.safeParse(
    input.decision === "EDITED"
      ? {
          ...input,
          text: {
            title: sanitizeText(input.text.title),
            bio: sanitizeText(input.text.bio),
            bioEn: sanitizeText(input.text.bioEn),
          },
        }
      : input,
  );

  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "تحقق من النص" };
  }

  try {
    await requireNotBanned();
    const result = await decideProfileText(session.user.id, parsed.data.suggestionId, parsed.data);

    if (!result) {
      return { ok: false, message: "هذا الاقتراح لم يعد متاحاً" };
    }

    revalidatePath("/dashboard/profile");
    revalidatePath(`/providers/${session.user.id}`);

    return {
      ok: true,
      message: result.applied
        ? "تم حفظ الوصف الجديد في بروفايلك"
        : "تم رفض الاقتراح، وبقي وصفك كما هو",
    };
  } catch (error) {
    console.error("Saving the profile text decision failed", error);
    return { ok: false, message: "حدث خطأ، حاول مرة أخرى" };
  }
}
