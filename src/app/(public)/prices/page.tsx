import { Calculator, Info } from "lucide-react";
import Form from "next/form";
import Link from "next/link";
import { Suspense } from "react";

import { PageHeader } from "@/components/shared/page-header";
import { Skeleton } from "@/components/shared/Skeleton";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { priceUnitLabels } from "@/constants/prices";
import { regionLabels } from "@/constants/regions";
import { getClientIP } from "@/lib/getClientIdentifier";
import { createPageMetadata } from "@/lib/seo";
import { answerPriceQuestion, type PriceAnswer } from "@/services/prices/price-estimator";

export const metadata = createPageMetadata({
  title: "كم يكلف؟ تقدير أسعار الخدمات في غزة",
  description: "تقدير أولي لسعر خدمة في غزة من أسعار مقدمي الخدمات على أرزاق.",
  path: "/prices",
});

export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const examples = [
  "قديش بتكلف تبليط غرفة 4×4 في خانيونس؟",
  "كم بياخد السباك على الزيارة",
  "10 ساعات رياضيات للتوجيهي",
];

export default async function PricesPage({ searchParams }: { searchParams: SearchParams }) {
  const raw = (await searchParams).q;
  const question = (typeof raw === "string" ? raw : "").trim().slice(0, 200);

  return (
    <main>
      <PageHeader
        title="كم يكلف؟"
        description="اكتب الخدمة التي تحتاجها، ونعطيك تقديراً من أسعار مقدمي الخدمات على أرزاق."
        breadcrumbs={[{ label: "كم يكلف؟" }]}
      />
      <section className="container-responsive max-w-3xl space-y-5 py-6 lg:py-8">
        <Form action="/prices" role="search" className="flex gap-2">
          <Input
            name="q"
            type="search"
            defaultValue={question}
            maxLength={200}
            aria-label="اكتب سؤالك عن السعر"
            placeholder="مثلاً: قديش بتكلف تبليط غرفة 4×4 في خانيونس؟"
            className="h-12 flex-1 text-base"
          />
          <Button type="submit" size="lg" className="h-12">
            <Calculator className="size-5" aria-hidden />
            قدّر
          </Button>
        </Form>

        {question ? (
          <Suspense key={question} fallback={<Skeleton className="h-48 rounded-2xl" />}>
            <PriceResult question={question} />
          </Suspense>
        ) : (
          <div className="flex flex-wrap gap-2 text-sm">
            {examples.map((example) => (
              <Link
                key={example}
                href={`/prices?q=${encodeURIComponent(example)}`}
                className="rounded-full bg-slate-100 px-3 py-1.5 text-slate-700 hover:bg-emerald-50"
              >
                {example}
              </Link>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}

async function PriceResult({ question }: { question: string }) {
  const answer = await answerPriceQuestion(question, { clientKey: await getClientIP() });

  return <PriceCard answer={answer} />;
}

function PriceCard({ answer }: { answer: PriceAnswer }) {
  const { estimate, understood } = answer;

  if (!estimate || !understood.skill) {
    return (
      <Notice>
        لم نعرف الخدمة المقصودة. اكتبها باسمها أو صف العمل، مثل «تبليط غرفة» أو «درس رياضيات».
      </Notice>
    );
  }

  const searchLink = `/providers?q=${encodeURIComponent(understood.skill)}`;

  if (estimate.status === "not_enough") {
    return (
      <Notice>
        لا توجد بيانات كافية بعد لتقدير سعر «{understood.skill}»
        {estimate.prices > 0
          ? ` (${estimate.prices} سعر من ${estimate.providers} مقدم خدمة، ونحتاج 8 أسعار من 5 مقدمين على الأقل)`
          : ""}
        . يمكنك{" "}
        <Link href={searchLink} className="font-semibold text-primary underline">
          سؤال مقدمي الخدمة مباشرة
        </Link>{" "}
        أو{" "}
        <Link href="/dashboard/jobs/new" className="font-semibold text-primary underline">
          نشر طلب
        </Link>{" "}
        لتصلك عروض.
      </Notice>
    );
  }

  const unit = priceUnitLabels[estimate.unit];
  const place = estimate.region ? regionLabels[estimate.region] : "كل المناطق";

  return (
    <article className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <p className="flex flex-wrap gap-2 text-xs sm:text-sm">
        {[understood.skill, unit, place].map((chip) => (
          <span
            key={chip}
            className="rounded-full bg-emerald-50 px-2.5 py-0.5 font-semibold text-primary-dark"
          >
            {chip}
          </span>
        ))}
      </p>

      <div>
        <p className="text-sm text-slate-500">السعر المعتاد</p>
        <p className="text-3xl font-bold text-slate-950">
          {estimate.median} ₪ <span className="text-lg font-semibold text-slate-600">{unit}</span>
        </p>
        <p className="mt-1 text-sm text-slate-600">
          نصف الأسعار تقريباً بين {estimate.low} و{estimate.high} ₪ {unit}.
        </p>
      </div>

      {estimate.total ? (
        <div className="rounded-xl bg-slate-50 p-3 text-sm text-slate-700">
          لـ{unitCount(estimate.total.quantity, estimate.unit)}: نحو{" "}
          <strong className="text-slate-950">{estimate.total.median} ₪</strong> (بين{" "}
          {estimate.total.low} و{estimate.total.high} ₪). الحساب: {estimate.median} ×{" "}
          {estimate.total.quantity}.
        </div>
      ) : null}

      <p className="flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
        <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
        <span>
          تقدير أولي، والسعر النهائي بعد المعاينة. محسوب من {estimate.prices} سعراً لـ
          {estimate.providers} مقدمي خدمة على أرزاق خلال السنة الأخيرة.
          {estimate.widened && understood.region
            ? ` لا توجد أسعار كافية في ${regionLabels[understood.region]} وحدها، فاستخدمنا كل المناطق.`
            : ""}
        </span>
      </p>

      <Button asChild variant="secondary">
        <Link href={searchLink}>ابحث عن مقدم خدمة</Link>
      </Button>
    </article>
  );
}

/** "16 متراً", "5 ساعات": Arabic counted nouns change form with the number. */
function unitCount(quantity: number, unit: string) {
  const forms: Record<string, [string, string, string]> = {
    METER: ["متر", "أمتار", "متراً"],
    HOUR: ["ساعة", "ساعات", "ساعة"],
    DAY: ["يوم", "أيام", "يوماً"],
  };
  const [one, few, many] = forms[unit] ?? ["", "", ""];
  const word =
    quantity >= 3 && quantity <= 10 && Number.isInteger(quantity)
      ? few
      : quantity > 10
        ? many
        : one;

  return `${quantity} ${word}`;
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-2xl border border-slate-200 bg-white p-5 text-sm leading-relaxed text-slate-700 shadow-sm">
      {children}
    </p>
  );
}
