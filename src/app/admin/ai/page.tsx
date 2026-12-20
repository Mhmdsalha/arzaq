import type { AiFeature } from "@prisma/client";
import Link from "next/link";

import { AiFeatureToggle } from "@/components/admin/ai-feature-toggle";
import { getAdminHref } from "@/lib/admin-path";
import { aiFeatureNames } from "@/lib/ai/config";
import { groqPrices, pricesCheckedOn } from "@/lib/ai/prices";
import { requireAdmin } from "@/lib/authGuards";
import {
  type FeatureState,
  getAiUsageReport,
  type UsageWindow,
  usageWindows,
} from "@/services/ai-usage.service";

export const metadata = {
  title: "الذكاء الاصطناعي",
};

const featureLabels: Record<AiFeature, string> = {
  PROFILE_IMPROVER: "محسّن البروفايل",
  SEARCH: "البحث الذكي",
  PRICE_ESTIMATOR: "مقدّر الأسعار",
  REVIEW_SUMMARY: "ملخص التقييمات",
  DISPUTE_SUMMARY: "ملخص النزاعات",
};

const stateLabels: Record<FeatureState, { text: string; className: string }> = {
  on: { text: "تعمل", className: "bg-emerald-500/15 text-emerald-200" },
  paused: { text: "موقوفة مؤقتاً", className: "bg-amber-500/15 text-amber-200" },
  not_listed: { text: "غير مدرجة في AI_FEATURES", className: "bg-white/10 text-slate-300" },
  no_key: { text: "لا يوجد مفتاح", className: "bg-red-500/15 text-red-200" },
};

const windowLabels: Record<UsageWindow, string> = {
  1: "آخر 24 ساعة",
  7: "آخر 7 أيام",
  30: "آخر 30 يوماً",
};

const number = new Intl.NumberFormat("en-US");

function dollars(value: number | null) {
  if (value === null) return "—";
  return value < 0.01 && value > 0 ? "< $0.01" : `$${value.toFixed(2)}`;
}

export default async function AdminAiPage({
  searchParams,
}: {
  searchParams: Promise<{ days?: string }>;
}) {
  await requireAdmin();

  const params = await searchParams;
  const days = usageWindows.find((value) => String(value) === params.days) ?? 7;
  const report = await getAiUsageReport(days);

  return (
    <section className="container-responsive space-y-8 py-10 text-white">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-sm text-emerald-300">المراقبة</p>
          <h1 className="mt-2 text-3xl font-bold">الذكاء الاصطناعي</h1>
          <p className="mt-2 max-w-2xl text-sm leading-7 text-slate-300">
            استهلاك كل ميزة وتكلفتها، وإيقافها فوراً دون نشر جديد. AI_FEATURES في إعدادات الاستضافة
            يحدد ما يمكن تشغيله، والإيقاف هنا يعمل خلال 30 ثانية.
          </p>
        </div>
        <nav className="flex shrink-0 gap-2 text-sm whitespace-nowrap">
          {usageWindows.map((value) => (
            <Link
              key={value}
              href={`${getAdminHref("/ai")}?days=${value}`}
              className={
                value === days
                  ? "rounded-xl bg-emerald-600 px-3 py-2 font-bold text-white"
                  : "rounded-xl border border-white/15 px-3 py-2 text-slate-200 hover:bg-white/10"
              }
            >
              {windowLabels[value]}
            </Link>
          ))}
        </nav>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        {report.limits.map((item) => (
          <div key={item.model} className="rounded-2xl border border-white/10 bg-white/5 p-4">
            <p className="text-xs text-slate-400" dir="ltr">
              {item.model}
            </p>
            <p className="mt-2 text-2xl font-bold">
              {number.format(item.used)}{" "}
              <span className="text-sm font-normal text-slate-400">
                / {number.format(item.limit)}
              </span>
            </p>
            <p className="text-xs text-slate-400">طلبات آخر 24 ساعة من الحد اليومي</p>
            <div className="mt-3 h-1.5 rounded-full bg-white/10">
              <div
                className={`h-1.5 rounded-full ${item.used >= item.limit ? "bg-red-400" : "bg-emerald-400"}`}
                style={{ width: `${Math.min(100, (item.used / item.limit) * 100)}%` }}
              />
            </div>
          </div>
        ))}
      </div>

      <div className="overflow-x-auto rounded-2xl border border-white/10">
        <table className="w-full min-w-[56rem] text-right text-sm">
          <thead className="bg-white/5 text-xs text-slate-400">
            <tr>
              <th className="p-3 font-medium">الميزة</th>
              <th className="p-3 font-medium">الحالة</th>
              <th className="p-3 font-medium">الطلبات</th>
              <th className="p-3 font-medium">نجحت</th>
              <th className="p-3 font-medium">فشلت</th>
              <th className="p-3 font-medium">فوق الحد</th>
              <th className="p-3 font-medium">الرموز</th>
              <th className="p-3 font-medium">متوسط الزمن</th>
              <th className="p-3 font-medium">التكلفة المقدرة</th>
              <th className="p-3 font-medium" />
            </tr>
          </thead>
          <tbody className="divide-y divide-white/10">
            {report.features.map((item) => {
              const state = stateLabels[item.state];

              return (
                <tr key={item.feature}>
                  <td className="p-3">
                    <p className="font-semibold">{featureLabels[item.feature]}</p>
                    <p className="text-xs text-slate-500" dir="ltr">
                      {aiFeatureNames[item.feature]}
                    </p>
                  </td>
                  <td className="p-3">
                    <span className={`rounded-full px-2.5 py-1 text-xs ${state.className}`}>
                      {state.text}
                    </span>
                  </td>
                  <td className="p-3 font-semibold">{number.format(item.requests)}</td>
                  <td className="p-3 text-emerald-200">{number.format(item.succeeded)}</td>
                  <td className="p-3 text-red-200">{number.format(item.failed)}</td>
                  <td className="p-3 text-amber-200">{number.format(item.overLimit)}</td>
                  <td className="p-3 text-xs whitespace-nowrap text-slate-300">
                    دخل {number.format(item.inputTokens)}
                    <br />
                    خرج {number.format(item.outputTokens)}
                  </td>
                  <td className="p-3 text-slate-300">
                    {item.averageLatencyMs === null
                      ? "—"
                      : `${(item.averageLatencyMs / 1000).toFixed(1)} ث`}
                  </td>
                  <td className="p-3" dir="ltr">
                    {dollars(item.cost)}
                  </td>
                  <td className="p-3">
                    {item.state === "on" || item.state === "paused" ? (
                      <AiFeatureToggle feature={item.feature} paused={item.state === "paused"} />
                    ) : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot className="bg-white/5">
            <tr>
              <td className="p-3 font-semibold" colSpan={8}>
                المجموع ({windowLabels[days]})
              </td>
              <td className="p-3 font-bold" dir="ltr">
                {dollars(report.totalCost)}
              </td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>

      <div className="space-y-2 text-xs leading-6 text-slate-400">
        <p>
          الخطة المجانية لا تكلف شيئاً. التكلفة المقدرة هي ما كان سيُدفع لنفس الاستهلاك بأسعار Groq
          المدفوعة لكل مليون رمز، حسب أسعار {pricesCheckedOn}:
        </p>
        <ul className="flex flex-wrap gap-2">
          {Object.entries(groqPrices).map(([model, price]) => (
            <li key={model} dir="ltr" className="rounded-lg bg-white/5 px-2 py-1">
              {model}: ${price.input} in · ${price.output} out
            </li>
          ))}
        </ul>
        <p>
          البحث يستخدم Gemini ولا تُحسب له رموز. الحد لكل مستخدم{" "}
          {number.format(report.userDailyLimit)} طلبات في اليوم لكل موديل.
        </p>
      </div>

      <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
        <h2 className="font-bold">أسباب الفشل والرفض</h2>
        {report.errors.length === 0 ? (
          <p className="mt-2 text-sm text-slate-400">لا شيء في هذه الفترة.</p>
        ) : (
          <ul className="mt-3 grid gap-2 text-sm sm:grid-cols-2">
            {report.errors.map((item) => (
              <li
                key={`${item.feature}-${item.code}`}
                className="flex items-center justify-between rounded-xl bg-white/5 px-3 py-2"
              >
                <span>
                  {featureLabels[item.feature]}{" "}
                  <code className="text-xs text-slate-400" dir="ltr">
                    {item.code}
                  </code>
                </span>
                <span className="font-semibold">{number.format(item.count)}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
