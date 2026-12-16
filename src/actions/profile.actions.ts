"use server";

import { revalidatePath } from "next/cache";

import type { ActionResult } from "@/actions/auth.actions";
import { auth } from "@/lib/auth";
import { requireNotBanned } from "@/lib/authGuards";
import { extractR2Key, isOwnR2Url } from "@/lib/r2Utils";
import { rateLimiters } from "@/lib/rateLimit";
import { sanitizePhone, sanitizeText, sanitizeUrl } from "@/lib/sanitize";
import { deleteFromR2 } from "@/lib/uploadImage";
import { profileSchema, type ProfileInput } from "@/schemas/profile.schema";
import { getProfileByUserId, updateProfile } from "@/services/profile.service";

export async function updateProfileAction(input: ProfileInput): Promise<ActionResult> {
  const session = await auth();

  if (!session?.user?.id) {
    return { ok: false, message: "يجب تسجيل الدخول أولاً" };
  }

  const limit = await rateLimiters.updateProfile(session.user.id);

  if (!limit.success) {
    return { ok: false, message: "تم تجاوز عدد محاولات تحديث البروفايل، حاول لاحقاً" };
  }

  const parsed = profileSchema.safeParse(input);

  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "حدث خطأ، حاول مرة أخرى",
    };
  }

  try {
    await requireNotBanned();
    const clean = sanitizeProfileInput(parsed.data);
    const currentProfile = await getProfileByUserId(session.user.id);
    const oldAvatarUrl = sanitizeUrl(currentProfile?.profile.avatarUrl ?? "");
    const isAvatarChanged = clean.avatarUrl !== oldAvatarUrl;

    if (
      isAvatarChanged &&
      clean.avatarUrl &&
      !isOwnR2Url(clean.avatarUrl, "avatars", session.user.id)
    ) {
      return { ok: false, message: "ارفع الصورة الشخصية من جهازك، الروابط الخارجية غير مدعومة" };
    }

    await updateProfile(session.user.id, clean);

    // Deletes only a file that this user uploaded, whatever the stored address says.
    if (isAvatarChanged && isOwnR2Url(oldAvatarUrl, "avatars", session.user.id)) {
      void deleteFromR2(extractR2Key(oldAvatarUrl)!).catch((error: unknown) => {
        console.error("Deleting the old avatar failed", error);
      });
    }
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : "حدث خطأ، حاول مرة أخرى",
    };
  }

  revalidatePath("/dashboard");
  revalidatePath("/dashboard/profile");

  return { ok: true, message: "تم حفظ البروفايل بنجاح" };
}

function sanitizeProfileInput(input: ProfileInput): ProfileInput {
  return {
    ...input,
    name: sanitizeText(input.name),
    title: sanitizeText(input.title ?? ""),
    bio: sanitizeText(input.bio ?? ""),
    bioEn: sanitizeText(input.bioEn ?? ""),
    whatsapp: sanitizePhone(input.whatsapp ?? ""),
    avatarUrl: sanitizeUrl(input.avatarUrl ?? ""),
    portfolioUrls: input.portfolioUrls.map(sanitizeUrl).filter(Boolean),
  };
}
