import { Sparkles } from "lucide-react";

import type { ReviewSummary } from "@/services/reviews/review-summary";
import { sentence } from "@/services/reviews/theme-counts";

/** How many themes to show. The rest are rarer and add little. */
const SHOWN = 6;

export function ProviderReviewSummary({ summary }: { summary: ReviewSummary }) {
  const themes = summary.themes.slice(0, SHOWN);

  if (themes.length === 0) {
    return null;
  }

  return (
    <section
      aria-labelledby="review-summary-title"
      className="space-y-3 rounded-2xl border border-emerald-100 bg-emerald-50/40 p-5"
    >
      <h2 id="review-summary-title" className="flex items-center gap-2 font-bold text-slate-950">
        <Sparkles className="size-4 text-primary" aria-hidden />
        ماذا يقول العملاء
      </h2>
      <ul className="grid gap-2 sm:grid-cols-2">
        {themes.map((item) => (
          <li
            key={`${item.theme}-${item.positive}`}
            className="rounded-xl bg-white p-3 text-sm shadow-sm"
          >
            <p
              className={
                item.positive ? "font-semibold text-primary-dark" : "font-semibold text-amber-800"
              }
            >
              {sentence(item)}
            </p>
            <p className="mt-1 text-xs text-slate-500">«{item.quote}»</p>
          </li>
        ))}
      </ul>
      <p className="text-xs text-slate-500">
        ملخص آلي من {summary.reviewsRead}{" "}
        {summary.reviewsRead <= 10 ? "تقييمات مكتوبة" : "تقييماً مكتوباً"}. كل رقم هو عدد التقييمات
        التي ذكرت ذلك، والتقييمات كاملة في الأسفل.
      </p>
    </section>
  );
}
