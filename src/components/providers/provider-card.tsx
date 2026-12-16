import { BadgeCheck, BriefcaseBusiness, MapPin, Wallet } from "lucide-react";
import Image from "next/image";
import Link from "next/link";

import { StarRating } from "@/components/shared/star-rating";
import { WhatsAppButton } from "@/components/shared/whatsapp-button";
import { Button } from "@/components/ui/button";
import { regionLabels } from "@/constants/regions";
import { storePlans } from "@/constants/store-plans";
import type { ProviderProfile } from "@/types/marketplace";

export function ProviderCard({ provider }: { provider: ProviderProfile }) {
  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md lg:p-5">
      <div className="flex items-start gap-3 lg:gap-4">
        <Image
          src={provider.avatarUrl}
          alt={provider.name}
          width={72}
          height={72}
          sizes="(max-width: 640px) 48px, 72px"
          className="size-12 rounded-2xl object-cover lg:size-16"
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-bold text-slate-950 lg:text-lg">
              <Link href={`/providers/${provider.id}`}>{provider.name}</Link>
            </h2>
            {provider.isTrusted ? (
              <BadgeCheck className="size-5 fill-primary text-white" aria-label="موثوق" />
            ) : null}
            <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-[11px] font-bold text-primary-dark">
              باقة {storePlans[provider.storePlan].label}
            </span>
          </div>
          <p className="mt-1 line-clamp-1 text-xs text-slate-600 sm:text-sm">{provider.title}</p>
          <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-500">
            <span className="flex items-center gap-1">
              <MapPin className="size-4 text-primary" />
              {regionLabels[provider.region]}
            </span>
            <span className="flex items-center gap-1">
              <BriefcaseBusiness className="size-4 text-primary" />
              {provider.completedJobs} عمل
            </span>
            {provider.priceLabel ? (
              <span className="flex items-center gap-1 font-semibold text-slate-700">
                <Wallet className="size-4 text-primary" />
                {provider.priceLabel}
              </span>
            ) : null}
          </div>
        </div>
      </div>

      <p className="mt-4 line-clamp-2 text-sm leading-relaxed text-slate-600">{provider.bio}</p>

      {provider.matchReasons?.length ? (
        <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="سبب ظهوره في البحث">
          {provider.matchReasons.map((reason) => (
            <li
              key={reason}
              className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-primary-dark sm:text-xs"
            >
              {reason}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="mt-4 flex flex-wrap gap-2">
        {provider.skills.slice(0, 4).map((skill) => (
          <span
            key={skill}
            className="rounded-full bg-slate-100 px-3 py-1 text-xs font-medium text-slate-700"
          >
            {skill}
          </span>
        ))}
      </div>

      <div className="mt-5 flex flex-col gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
        <StarRating value={provider.rating} showValue />
        <div className="grid grid-cols-1 gap-2 sm:flex">
          <Button asChild variant="secondary">
            <Link href={`/providers/${provider.id}`}>الملف</Link>
          </Button>
          {provider.whatsapp ? <WhatsAppButton phone={provider.whatsapp} label="واتساب" /> : null}
        </div>
      </div>
    </article>
  );
}
