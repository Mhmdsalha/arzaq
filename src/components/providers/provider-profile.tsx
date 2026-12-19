import { BadgeCheck, BriefcaseBusiness, Clock, MapPin, Star, Wallet } from "lucide-react";
import Image from "next/image";

import { ProviderPortfolio } from "@/components/providers/provider-portfolio";
import { ProviderReviewSummary } from "@/components/providers/provider-review-summary";
import { ProviderReviews } from "@/components/providers/provider-reviews";
import { ReportButton } from "@/components/shared/report-button";
import { StarRating } from "@/components/shared/star-rating";
import { WhatsAppButton } from "@/components/shared/whatsapp-button";
import { Card, CardContent } from "@/components/ui/card";
import { regionLabels } from "@/constants/regions";
import { storePlans } from "@/constants/store-plans";
import type { ReviewSummary } from "@/services/reviews/review-summary";
import type { ProviderProfile as ProviderProfileType } from "@/types/marketplace";

export function ProviderProfile({
  provider,
  reviewSummary = null,
}: {
  provider: ProviderProfileType;
  reviewSummary?: ReviewSummary | null;
}) {
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
      <article className="space-y-6">
        <Card>
          <CardContent className="p-6">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
              <Image
                src={provider.avatarUrl}
                alt={provider.name}
                width={128}
                height={128}
                className="size-28 rounded-3xl object-cover"
              />
              <div className="flex-1 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-3xl font-bold text-slate-950">{provider.name}</h1>
                  {provider.isTrusted ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-3 py-1 text-xs font-semibold text-primary-dark">
                      <BadgeCheck className="size-4" />
                      موثوق
                    </span>
                  ) : null}
                  <span className="inline-flex items-center rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-primary-dark">
                    باقة {storePlans[provider.storePlan].label}
                  </span>
                </div>
                <p className="text-lg font-medium text-slate-700">{provider.title}</p>
                <p className="leading-8 text-slate-600">{provider.bio}</p>
                {provider.bioEn ? (
                  <p lang="en" dir="ltr" className="text-left leading-7 text-slate-500">
                    {provider.bioEn}
                  </p>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  {provider.skills.map((skill) => (
                    <span
                      key={skill}
                      className="rounded-full bg-slate-100 px-3 py-1 text-sm text-slate-700"
                    >
                      {skill}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        <ProviderPortfolio items={provider.portfolio} links={provider.portfolioUrls ?? []} />
        {reviewSummary ? <ProviderReviewSummary summary={reviewSummary} /> : null}
        <ProviderReviews reviews={provider.reviews} />
      </article>

      <aside className="space-y-4">
        <Card className="sticky top-24">
          <CardContent className="space-y-5 p-6">
            <div className="grid grid-cols-2 gap-3">
              <Metric icon={Star} label="التقييم" value={provider.rating.toFixed(1)} />
              <Metric
                icon={BriefcaseBusiness}
                label="أعمال مكتملة"
                value={`${provider.completedJobs}`}
              />
            </div>
            <div className="space-y-3 text-sm text-slate-600">
              <p className="flex items-center gap-2">
                <MapPin className="size-4 shrink-0 text-primary" />
                {[provider.region, ...provider.serviceAreas]
                  .map((region) => regionLabels[region])
                  .join("، ")}
              </p>
              {provider.priceLabel ? (
                <p className="flex items-center gap-2 font-semibold text-slate-800">
                  <Wallet className="size-4 shrink-0 text-primary" />
                  السعر: {provider.priceLabel}
                </p>
              ) : null}
              {provider.workingHoursLabel ? (
                <p className="flex items-center gap-2">
                  <Clock className="size-4 shrink-0 text-primary" />
                  {provider.workingHoursLabel}
                </p>
              ) : null}
              {provider.yearsExperience !== null ? (
                <p className="flex items-center gap-2">
                  <BriefcaseBusiness className="size-4 shrink-0 text-primary" />
                  {formatYears(provider.yearsExperience)}
                </p>
              ) : null}
              <div>
                <p className="mb-2 font-semibold text-slate-950">متوسط التقييم</p>
                <StarRating value={provider.rating} showValue size="md" />
              </div>
            </div>
            <WhatsAppButton
              phone={provider.whatsapp}
              className="w-full"
              label="تواصل مع مقدم الخدمة"
            />
            <ReportButton
              targetType="USER"
              targetId={provider.id}
              label="الإبلاغ عن المستخدم"
              className="w-full"
            />
          </CardContent>
        </Card>
      </aside>
    </div>
  );
}

function Metric({
  icon: Icon,
  label,
  value,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-2xl bg-slate-50 p-4 text-center">
      <Icon className="mx-auto size-5 text-primary" />
      <p className="mt-2 text-xl font-bold text-slate-950">{value}</p>
      <p className="text-xs text-slate-500">{label}</p>
    </div>
  );
}

/** Arabic plural for years of experience. */
function formatYears(years: number) {
  if (years === 0) return "بدأ العمل حديثاً";
  if (years === 1) return "خبرة سنة واحدة";
  if (years === 2) return "خبرة سنتين";
  if (years <= 10) return `خبرة ${years} سنوات`;
  return `خبرة ${years} سنة`;
}
