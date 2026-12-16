import { Prisma, type Region } from "@prisma/client";
import { cache } from "react";

import { formatPriceRange, toPriceRange } from "@/constants/prices";
import { getEffectiveStorePlan } from "@/constants/store-plans";
import { isDatabaseConnectionError, isDatabaseTemporarilyUnavailable, prisma } from "@/lib/prisma";
import { sanitizeSearchQuery } from "@/lib/sanitize";
import { formatWorkingHours, parseWorkingHours } from "@/lib/working-hours";
import type { ProfileInput } from "@/schemas/profile.schema";
import { priceRangeData } from "@/schemas/price.schema";
import type { ProviderProfile } from "@/types/marketplace";
import type { ProfileEditorData } from "@/types/profile";

type UpdateProfileInput = ProfileInput;

const fallbackAvatar =
  "https://images.unsplash.com/photo-1517841905240-472988babdf9?auto=format&fit=crop&w=300&q=80";

export async function getProfileByUserId(userId: string): Promise<ProfileEditorData | null> {
  const [user, skills] = await prisma.$transaction([
    prisma.user.findFirst({
      where: {
        id: userId,
        deletedAt: null,
      },
      select: {
        id: true,
        name: true,
        email: true,
        phone: true,
        accountType: true,
        storePlan: true,
        storePlanExpiresAt: true,
        profile: {
          select: {
            title: true,
            bio: true,
            bioEn: true,
            region: true,
            workMode: true,
            avatarUrl: true,
            whatsapp: true,
            showWhatsapp: true,
            portfolioUrls: true,
            isAvailable: true,
            priceMin: true,
            priceMax: true,
            priceUnit: true,
            yearsExperience: true,
            serviceAreas: true,
            workingHours: true,
            skills: {
              select: {
                skillId: true,
              },
            },
          },
        },
      },
    }),
    prisma.skill.findMany({
      orderBy: {
        name: "asc",
      },
      select: {
        id: true,
        name: true,
        slug: true,
      },
    }),
  ]);

  if (!user) {
    return null;
  }

  const profile =
    user.profile ??
    (await prisma.profile.create({
      data: {
        userId,
        region: "ONLINE",
      },
      select: {
        title: true,
        bio: true,
        bioEn: true,
        region: true,
        workMode: true,
        avatarUrl: true,
        whatsapp: true,
        showWhatsapp: true,
        portfolioUrls: true,
        isAvailable: true,
        priceMin: true,
        priceMax: true,
        priceUnit: true,
        yearsExperience: true,
        serviceAreas: true,
        workingHours: true,
        skills: {
          select: {
            skillId: true,
          },
        },
      },
    }));

  const workingHours = parseWorkingHours(profile.workingHours);

  return {
    profile: {
      userId: user.id,
      name: user.name,
      email: user.email,
      phone: user.phone,
      accountType: user.accountType,
      storePlan: getEffectiveStorePlan(user),
      title: profile.title ?? "",
      bio: profile.bio ?? "",
      bioEn: profile.bioEn ?? "",
      region: profile.region,
      workMode: profile.workMode,
      avatarUrl: profile.avatarUrl ?? "",
      whatsapp: profile.whatsapp ?? "",
      showWhatsapp: profile.showWhatsapp,
      portfolioUrls: profile.portfolioUrls,
      skillIds: profile.skills.map((skill) => skill.skillId),
      isAvailable: profile.isAvailable,
      priceMin: profile.priceMin?.toString() ?? "",
      priceMax: profile.priceMax?.toString() ?? "",
      priceUnit: profile.priceUnit ?? "",
      yearsExperience: profile.yearsExperience?.toString() ?? "",
      serviceAreas: profile.serviceAreas,
      workingDays: workingHours?.days ?? [],
      workFrom: workingHours?.from ?? "",
      workTo: workingHours?.to ?? "",
    },
    skills,
  };
}

export async function updateProfile(userId: string, input: UpdateProfileInput) {
  const skillIds = [...new Set(input.skills)];
  const title = input.title?.trim() || null;
  const bio = input.bio?.trim() || null;
  const bioEn = input.bioEn?.trim() || null;
  const avatarUrl = input.avatarUrl?.trim() || null;
  const whatsapp = input.whatsapp?.trim() || null;
  const showWhatsapp = Boolean(whatsapp && input.showWhatsapp);
  const portfolioUrls = input.portfolioUrls
    .map((url) => url.trim())
    .filter((url) => url.length > 0);

  const user = await prisma.user.findFirst({
    where: {
      id: userId,
      deletedAt: null,
    },
    select: {
      accountType: true,
    },
  });

  if (!user) {
    throw new Error("الحساب غير موجود");
  }

  if (user.accountType === "PROVIDER" && skillIds.length > 0) {
    const existingSkills = await prisma.skill.count({
      where: {
        id: {
          in: skillIds,
        },
      },
    });

    if (existingSkills !== skillIds.length) {
      throw new Error("بعض المهارات المختارة غير صحيحة");
    }
  }

  const providerDetails = {
    ...priceRangeData(input),
    yearsExperience: input.yearsExperience === "" ? null : Number(input.yearsExperience),
    // The home region is implied; storing it again would only add noise.
    serviceAreas: [...new Set(input.serviceAreas)].filter(
      (area) => area !== input.region && area !== "ONLINE",
    ),
    workingHours:
      input.workingDays.length > 0
        ? { days: [...new Set(input.workingDays)].sort(), from: input.workFrom, to: input.workTo }
        : Prisma.DbNull,
  } satisfies Prisma.ProfileUpdateInput;

  const providerProfileData: Prisma.ProfileUpdateInput =
    user.accountType === "PROVIDER"
      ? {
          title,
          bio,
          bioEn,
          workMode: input.workMode,
          isAvailable: input.isAvailable,
          showWhatsapp,
          portfolioUrls,
          ...providerDetails,
          skills: {
            deleteMany: {},
            create: skillIds.map((skillId) => ({
              skill: {
                connect: {
                  id: skillId,
                },
              },
            })),
          },
        }
      : {};

  const profileData: Prisma.ProfileUpdateInput = {
    region: input.region,
    avatarUrl,
    whatsapp,
    showWhatsapp: user.accountType === "PROVIDER" ? showWhatsapp : false,
    ...providerProfileData,
  };

  await prisma.$transaction([
    prisma.user.update({
      where: {
        id: userId,
      },
      data: {
        name: input.name,
      },
    }),
    prisma.profile.upsert({
      where: {
        userId,
      },
      create: {
        userId,
        region: input.region,
        workMode: user.accountType === "PROVIDER" ? input.workMode : "BOTH",
        avatarUrl,
        whatsapp,
        showWhatsapp: user.accountType === "PROVIDER" ? showWhatsapp : false,
        ...(user.accountType === "PROVIDER"
          ? {
              title,
              bio,
              bioEn,
              isAvailable: input.isAvailable,
              portfolioUrls,
              ...providerDetails,
              skills: {
                create: skillIds.map((skillId) => ({
                  skill: {
                    connect: {
                      id: skillId,
                    },
                  },
                })),
              },
            }
          : {}),
      },
      update: profileData,
    }),
  ]);
}

const PROVIDERS_PAGE_SIZE = 10;

export type ProviderFilters = {
  q?: string;
  region?: Region;
  category?: string;
  trustedOnly?: boolean;
  page?: number;
};

export type PaginatedProviders = {
  items: ProviderProfile[];
  total: number;
  page: number;
  totalPages: number;
};

export async function getPublicProviders(filters: ProviderFilters): Promise<PaginatedProviders> {
  const page = Math.max(filters.page ?? 1, 1);
  const empty = { items: [], total: 0, page: 1, totalPages: 1 };

  if (isDatabaseTemporarilyUnavailable()) {
    return empty;
  }

  const where = buildProvidersWhere(filters);

  try {
    const [providers, total] = await prisma.$transaction([
      prisma.user.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (page - 1) * PROVIDERS_PAGE_SIZE,
        take: PROVIDERS_PAGE_SIZE,
        select: publicProviderCardSelect(),
      }),
      prisma.user.count({ where }),
    ]);

    return {
      items: providers.map(mapPublicProviderCard),
      total,
      page,
      totalPages: Math.max(Math.ceil(total / PROVIDERS_PAGE_SIZE), 1),
    };
  } catch (error) {
    if (isDatabaseConnectionError(error)) {
      return empty;
    }

    throw error;
  }
}

function buildProvidersWhere(filters: ProviderFilters): Prisma.UserWhereInput {
  const query = filters.q ? sanitizeSearchQuery(filters.q) : "";
  const contains = { contains: query, mode: "insensitive" as const };

  return {
    accountType: "PROVIDER",
    isVerified: true,
    deletedAt: null,
    isBanned: false,
    AND: [
      ...(filters.region
        ? [
            {
              OR: [
                { profile: { region: filters.region } },
                { profile: { serviceAreas: { has: filters.region } } },
              ],
            },
          ]
        : []),
      ...(filters.trustedOnly ? [{ profile: { isTrusted: true } }] : []),
      ...(filters.category ? [buildCategoryWhere(filters.category)] : []),
      ...(query
        ? [
            {
              OR: [
                { name: contains },
                { profile: { title: contains } },
                { profile: { bio: contains } },
                { profile: { skills: { some: { skill: { name: contains } } } } },
              ],
            },
          ]
        : []),
    ],
  };
}

function buildCategoryWhere(category: string): Prisma.UserWhereInput {
  if (category === "remote") {
    return { profile: { workMode: { in: ["ONLINE", "BOTH"] } } };
  }

  return { profile: { skills: { some: { skill: { category: { slug: category } } } } } };
}

export const getFeaturedProvidersForHome = cache(
  async (): Promise<{
    providers: ProviderProfile[];
    mode: "trusted" | "featured";
  }> => {
    if (isDatabaseTemporarilyUnavailable()) {
      return { providers: [], mode: "featured" };
    }

    try {
      const providers = await prisma.user.findMany({
        where: {
          accountType: "PROVIDER",
          isVerified: true,
          deletedAt: null,
          isBanned: false,
        },
        orderBy: [{ profile: { isTrusted: "desc" } }, { createdAt: "desc" }],
        take: 4,
        select: publicProviderCardSelect(),
      });

      return { providers: providers.map(mapPublicProviderCard), mode: "featured" };
    } catch (error) {
      if (isDatabaseConnectionError(error)) {
        return { providers: [], mode: "featured" };
      }

      throw error;
    }
  },
);

export const getPublicProviderById = cache(
  async (providerId: string): Promise<ProviderProfile | null> => {
    if (isDatabaseTemporarilyUnavailable()) {
      return null;
    }

    try {
      const provider = await prisma.user.findFirst({
        where: {
          id: providerId,
          accountType: "PROVIDER",
          isVerified: true,
          deletedAt: null,
          isBanned: false,
        },
        select: publicProviderSelect(),
      });

      return provider ? mapPublicProvider(provider) : null;
    } catch (error) {
      if (isDatabaseConnectionError(error)) {
        return null;
      }

      throw error;
    }
  },
);

function publicProviderSelect() {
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
        portfolioItems: {
          orderBy: {
            createdAt: "desc",
          },
          select: {
            id: true,
            title: true,
            imageUrl: true,
            description: true,
          },
        },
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
    reviewsReceived: {
      orderBy: {
        createdAt: "desc",
      },
      take: 6,
      select: {
        id: true,
        rating: true,
        comment: true,
        createdAt: true,
        giver: {
          select: {
            name: true,
          },
        },
      },
    },
  } satisfies Prisma.UserSelect;
}

function publicProviderCardSelect() {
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

type PublicProviderPayload = Prisma.UserGetPayload<{
  select: ReturnType<typeof publicProviderSelect>;
}>;

type PublicProviderCardPayload = Prisma.UserGetPayload<{
  select: ReturnType<typeof publicProviderCardSelect>;
}>;

function mapPublicProvider(provider: PublicProviderPayload): ProviderProfile {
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
    portfolio:
      profile?.portfolioItems.map((item) => ({
        id: item.id,
        title: item.title ?? "عمل سابق",
        imageUrl: item.imageUrl,
        description: item.description ?? "",
      })) ?? [],
    reviews: provider.reviewsReceived.map((review) => ({
      id: review.id,
      giverName: review.giver.name,
      rating: review.rating,
      comment: review.comment ?? "",
      createdAt: review.createdAt.toISOString().slice(0, 10),
    })),
  };
}

function mapPublicProviderCard(provider: PublicProviderCardPayload): ProviderProfile {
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

function mapProviderDetails(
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
