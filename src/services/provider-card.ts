import type { Prisma, Region } from "@prisma/client";

import { formatPriceRange, toPriceRange } from "@/constants/prices";
import { getEffectiveStorePlan } from "@/constants/store-plans";
import { formatWorkingHours, parseWorkingHours } from "@/lib/working-hours";
import type { ProviderProfile } from "@/types/marketplace";

/** The fields a provider card shows, shared by the provider list, search and the home page. */

export const fallbackAvatar =
  "https://images.unsplash.com/photo-1517841905240-472988babdf9?auto=format&fit=crop&w=300&q=80";

export function publicProviderCardSelect() {
  return {
    id: true,
    name: true,
    storePlan: true,
    storePlanExpiresAt: true,
    createdAt: true,
    profile: {
      select: {
        title: true,
        bio: true,
        bioEn: true,
        avatarUrl: true,
        region: true,
        whatsapp: true,
        showWhatsapp: true,
        portfolioUrls: true,
        avgRating: true,
        totalReviews: true,
        isTrusted: true,
        priceMin: true,
        priceMax: true,
        priceUnit: true,
        yearsExperience: true,
        serviceAreas: true,
        workingHours: true,
        skills: {
          select: {
            skill: {
              select: {
                name: true,
              },
            },
          },
        },
      },
    },
    _count: {
      select: {
        offers: { where: { status: "ACCEPTED", jobPost: { status: "COMPLETED" } } },
      },
    },
  } satisfies Prisma.UserSelect;
}

export type PublicProviderCardPayload = Prisma.UserGetPayload<{
  select: ReturnType<typeof publicProviderCardSelect>;
}>;

export function mapPublicProviderCard(provider: PublicProviderCardPayload): ProviderProfile {
  const profile = provider.profile;

  return {
    id: provider.id,
    name: provider.name,
    title: profile?.title || "مقدم خدمة",
    bio: profile?.bio || "مقدم خدمة ضمن منصة أرزاق.",
    bioEn: profile?.bioEn || null,
    avatarUrl: profile?.avatarUrl || fallbackAvatar,
    region: profile?.region ?? "ONLINE",
    skills: profile?.skills.map((item) => item.skill.name) ?? [],
    rating: profile?.avgRating ?? 0,
    reviewsCount: profile?.totalReviews ?? 0,
    completedJobs: provider._count.offers,
    isTrusted: profile?.isTrusted ?? false,
    storePlan: getEffectiveStorePlan(provider),
    whatsapp: profile?.showWhatsapp ? (profile.whatsapp ?? "") : "",
    portfolioUrls: profile?.portfolioUrls ?? [],
    ...mapProviderDetails(profile),
    portfolio: [],
    reviews: [],
  };
}

export function mapProviderDetails(
  profile: {
    priceMin: Prisma.Decimal | null;
    priceMax: Prisma.Decimal | null;
    priceUnit: ProviderProfile["priceUnit"];
    yearsExperience: number | null;
    serviceAreas: Region[];
    workingHours: Prisma.JsonValue;
  } | null,
) {
  const price = profile ? toPriceRange(profile) : null;
  const hours = profile ? parseWorkingHours(profile.workingHours) : null;

  return {
    priceLabel: price ? formatPriceRange(price) : null,
    priceUnit: price?.unit ?? null,
    yearsExperience: profile?.yearsExperience ?? null,
    serviceAreas: profile?.serviceAreas ?? [],
    workingHoursLabel: hours ? formatWorkingHours(hours) : null,
  };
}
