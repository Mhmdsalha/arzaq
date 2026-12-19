"use client";

import { Loader2, Sparkles } from "lucide-react";
import { useState, useTransition } from "react";

import { summarizeDisputeAction } from "@/actions/ai-dispute.actions";
import type { DisputeSummary } from "@/services/ai/dispute-summary";

const sections: Array<{ key: keyof DisputeSummary; title: string }> = [
  { key: "buyerSays", title: "يقول المشتري" },
  { key: "sellerSays", title: "يقول البائع" },
  { key: "bothAgree", title: "يتفقان على" },
  { key: "inDispute", title: "موضع الخلاف" },
  { key: "notStated", title: "لم يذكره أي طرف" },
];

/** The AI's neutral outline of a dispute, read beside the original texts. It decides nothing. */
export function DisputeSummaryPanel({
  orderId,
  initial,
}: {
  orderId: string;
  initial: DisputeSummary | null;
}) {
  const [summary, setSummary] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [isPending, startTransition] = useTransition();

  function summarize() {
    setError(null);
    startTransition(async () => {
      const result = await summarizeDisputeAction(orderId);

      if (result.ok) {
        setSummary(result.summary);
      } else {
        setError(result.message);
      }
    });
  }

  if (!summary) {
    return (
      <div className="mt-3 grid gap-2">
        <button
          type="button"
          onClick={summarize}
          disabled={isPending}
          className="inline-flex min-h-10 w-fit items-center gap-2 rounded-xl border border-white/10 px-4 text-sm font-semibold text-slate-200 hover:bg-white/10 disabled:opacity-60"
        >
          {isPending ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Sparkles className="size-4" />
          )}
          لخّص النزاع
        </button>
        {error ? <p className="text-xs text-amber-300">{error}</p> : null}
      </div>
    );
  }

  return (
    <section className="mt-3 rounded-xl border border-white/10 bg-white/5 p-3 text-sm text-slate-200">
      <h3 className="flex items-center gap-2 font-bold text-white">
        <Sparkles className="size-4" aria-hidden />
        ملخص آلي للنزاع
      </h3>
      <div className="mt-2 grid gap-3 md:grid-cols-2">
        {sections.map(({ key, title }) =>
          summary[key].length > 0 ? (
            <div key={key}>
              <p className="text-xs font-semibold text-slate-400">{title}</p>
              <ul className="mt-1 list-disc space-y-1 ps-5 leading-6">
                {summary[key].slice(0, 4).map((point) => (
                  <li key={point}>{point}</li>
                ))}
              </ul>
            </div>
          ) : null,
        )}
      </div>
      <p className="mt-3 text-xs text-slate-400">
        كتبه الذكاء الاصطناعي من نص الطرفين أعلاه فقط، ولا يرى الصور ولا يحكم لأحد. القرار للإدارة
        بعد قراءة النص الأصلي.
      </p>
    </section>
  );
}
