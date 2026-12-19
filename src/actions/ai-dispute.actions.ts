"use server";

import { AiError, type AiErrorCode } from "@/lib/ai/client";
import { requireAdmin } from "@/lib/authGuards";
import type { DisputeSummary } from "@/services/ai/dispute-summary";
import { summarizeDispute } from "@/services/disputes/dispute-summary";

type SummaryResult = { ok: true; summary: DisputeSummary } | { ok: false; message: string };

const errorMessages: Record<AiErrorCode, string> = {
  disabled: "ملخص النزاعات بالذكاء الاصطناعي غير مفعّل. أضف dispute-summary إلى AI_FEATURES.",
  quota_exceeded: "وصل الموقع للحد اليومي لطلبات الذكاء الاصطناعي. جرّب غداً.",
  rate_limited: "الخدمة مشغولة الآن. حاول بعد دقيقة.",
  timeout: "تأخر الرد. حاول مرة أخرى.",
  upstream_error: "الخدمة غير متاحة الآن. حاول بعد قليل.",
  bad_response: "لم نحصل على ملخص مناسب. حاول مرة أخرى.",
  failed_check:
    "الملخص احتوى رقماً غير موجود في النزاع أو انحاز لطرف، فلم نعرضه. اقرأ النص الأصلي أو حاول مرة أخرى.",
};

export async function summarizeDisputeAction(orderId: string): Promise<SummaryResult> {
  const session = await requireAdmin().catch(() => null);

  if (!session) {
    return { ok: false, message: "غير مصرح" };
  }

  try {
    const summary = await summarizeDispute(String(orderId), session.user.id);

    return summary ? { ok: true, summary } : { ok: false, message: "لا يوجد اعتراض على هذا الطلب" };
  } catch (error) {
    if (error instanceof AiError) {
      return { ok: false, message: errorMessages[error.code] };
    }

    console.error("Summarising a dispute failed", error);
    return { ok: false, message: "حدث خطأ غير متوقع" };
  }
}
