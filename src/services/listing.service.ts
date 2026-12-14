import type { DeliveryMethod, ListingType, Prisma, Region } from "@prisma/client";
import { unstable_cache } from "next/cache";
import { cache } from "react";

import { getEffectiveStorePlan, getStorePlanLimit } from "@/constants/store-plans";
import { getAdminHref } from "@/lib/admin-path";
import { isDatabaseConnectionError, isDatabaseTemporarilyUnavailable, prisma } from "@/lib/prisma";
import { isOwnR2Url } from "@/lib/r2Utils";
import { sanitizeSearchQuery } from "@/lib/sanitize";
import type { CreateListingInput, UpdateListingInput } from "@/schemas/listing.schema";
import type {
  ListingCategoryOption,
  ListingDetailsData,
  ListingListItem,
  ListingFormData,
  SellerStoreStats,
  PaginatedListings,
} from "@/types/store";

const DEFAULT_STORE_PAGE_SIZE = 12;

export type ListingFiltersInput = {
  q?: string;
  type?: ListingType;
  category?: string;
  region?: Region;
  delivery?: DeliveryMethod;
  min?: number;
  max?: number;
  sort?: "newest" | "price_asc" | "price_desc" | "popular";
  page?: number;
  pageSize?: number;
};

const cachedListingFilterOptions = unstable_cache(
  async () => getListingFilterOptions(),
  ["listing-filter-options"],
  {
    revalidate: 60,
    tags: ["store"],
  },
);

const cachedListingsWithFilters = unstable_cache(
  async (serializedFilters: string) => {
    return getListingsWithFilters(JSON.parse(serializedFilters) as ListingFiltersInput);
  },
  ["listings-with-filters"],
  {
    revalidate: 60,
    tags: ["store"],
  },
);

export function getCachedListingFilterOptions(): Promise<ListingCategoryOption[]> {
  return cachedListingFilterOptions();
}

export function getCachedListingsWithFilters(
  filters: ListingFiltersInput,
): Promise<PaginatedListings<ListingListItem>> {
  return cachedListingsWithFilters(serializeListingFilters(filters));
}

export const getListingFilterOptions = cache(async (): Promise<ListingCategoryOption[]> => {
  if (!hasDatabaseUrl() || isDatabaseTemporarilyUnavailable()) {
    return [];
  }

  try {
    return await prisma.category.findMany({
      orderBy: {
        name: "asc",
      },
      select: {
        id: true,
        name: true,
        slug: true,
        color: true,
        icon: true,
      },
    });
  } catch (error) {
    if (isDatabaseConnectionError(error)) {
      return [];
    }

    throw error;
  }
});

export async function getListingsWithFilters(
  filters: ListingFiltersInput,
  userId?: string,
): Promise<PaginatedListings<ListingListItem>> {
  const page = Math.max(filters.page ?? 1, 1);
  const pageSize = filters.pageSize ?? DEFAULT_STORE_PAGE_SIZE;

  if (!hasDatabaseUrl() || isDatabaseTemporarilyUnavailable()) {
    return getEmptyListings(page, pageSize);
  }

  const where = buildListingsWhere(filters);

  try {
    const [items, total] = await prisma.$transaction([
      prisma.listing.findMany({
        where,
        orderBy: buildListingOrderBy(filters.sort),
        skip: (page - 1) * pageSize,
        take: pageSize,
        select: listingListSelect(userId),
      }),
      prisma.listing.count({ where }),
    ]);

    return {
      items: items.map((listing) => mapListingListItem(listing, userId)),
      total,
      page,
      pageSize,
      totalPages: Math.max(Math.ceil(total / pageSize), 1),
    };
  } catch (error) {
    if (isDatabaseConnectionError(error)) {
      return getEmptyListings(page, pageSize);
    }

    throw error;
  }
}

export const getListingById = cache(
  async (id: string, userId?: string): Promise<ListingDetailsData | null> => {
    if (!hasDatabaseUrl() || isDatabaseTemporarilyUnavailable()) {
      return null;
    }

    const listing = await prisma.listing
      .findFirst({
        where: {
          id,
          deletedAt: null,
          status: "ACTIVE",
        },
        select: {
          ...listingListSelect(userId),
          seller: {
            select: {
              id: true,
              name: true,
              isVerified: true,
              createdAt: true,
              profile: {
                select: {
                  avatarUrl: true,
                  whatsapp: true,
                  showWhatsapp: true,
                  isTrusted: true,
                  avgRating: true,
                  totalReviews: true,
                  region: true,
                },
              },
            },
          },
          reviews: {
            orderBy: {
              createdAt: "desc",
            },
            take: 8,
            select: {
              id: true,
              rating: true,
              comment: true,
              createdAt: true,
              reviewer: {
                select: {
                  id: true,
                  name: true,
                  profile: {
                    select: {
                      avatarUrl: true,
                    },
                  },
                },
              },
            },
          },
        },
      })
      .catch((error: unknown) => {
        if (isDatabaseConnectionError(error)) {
          return null;
        }

        throw error;
      });

    if (!listing) {
      return null;
    }

    const listItem = mapListingListItem(listing, userId);

    return {
      ...listItem,
      seller: {
        ...listItem.seller,
        avgRating: listing.seller.profile?.avgRating ?? 0,
        totalReviews: listing.seller.profile?.totalReviews ?? 0,
        region: listing.seller.profile?.region ?? null,
        createdAt: listing.seller.createdAt,
        isVerified: listing.seller.isVerified,
      },
      reviews: listing.reviews.map((review) => ({
        id: review.id,
        rating: review.rating,
        comment: review.comment,
        createdAt: review.createdAt,
        reviewer: {
          id: review.reviewer.id,
          name: review.reviewer.name,
          avatarUrl: review.reviewer.profile?.avatarUrl ?? null,
        },
      })),
      isOwner: listing.seller.id === userId,
    };
  },
);

export const getSimilarListings = cache(
  async (categoryId: string, excludeId: string, userId?: string): Promise<ListingListItem[]> => {
    if (!hasDatabaseUrl() || isDatabaseTemporarilyUnavailable()) {
      return [];
    }

    const listings = await prisma.listing
      .findMany({
        where: {
          categoryId,
          id: {
            not: excludeId,
          },
          deletedAt: null,
          status: "ACTIVE",
        },
        orderBy: [{ isFeatured: "desc" }, { createdAt: "desc" }],
        take: 4,
        select: listingListSelect(userId),
      })
      .catch((error: unknown) => {
        if (isDatabaseConnectionError(error)) {
          return [];
        }

        throw error;
      });

    return listings.map((listing) => mapListingListItem(listing, userId));
  },
);

export async function incrementListingViews(id: string, viewerId?: string) {
  if (!hasDatabaseUrl()) {
    return;
  }

  await prisma.listing.updateMany({
    where: {
      id,
      deletedAt: null,
      ...(viewerId ? { sellerId: { not: viewerId } } : {}),
    },
    data: {
      viewCount: {
        increment: 1,
      },
    },
  });
}

export const getSellerStoreStats = cache(async (sellerId: string): Promise<SellerStoreStats> => {
  if (!hasDatabaseUrl() || isDatabaseTemporarilyUnavailable()) {
    return {
      activeListings: 0,
      totalListings: 0,
      billableListings: 0,
      receivedOrders: 0,
      completedOrders: 0,
      totalViews: 0,
      storePlan: "GAZA",
      storePlanExpiresAt: null,
      planLimit: getStorePlanLimit("GAZA"),
      remainingListings: getStorePlanLimit("GAZA"),
    };
  }

  const [
    user,
    activeListings,
    totalListings,
    billableListings,
    receivedOrders,
    completedOrders,
    views,
  ] = await Promise.all([
    prisma.user.findFirst({
      where: {
        id: sellerId,
        deletedAt: null,
      },
      select: {
        storePlan: true,
        storePlanExpiresAt: true,
      },
    }),
    prisma.listing.count({
      where: {
        sellerId,
        deletedAt: null,
        status: "ACTIVE",
      },
    }),
    prisma.listing.count({
      where: {
        sellerId,
        deletedAt: null,
      },
    }),
    prisma.listing.count({
      where: {
        sellerId,
        deletedAt: null,
        status: {
          not: "REJECTED",
        },
      },
    }),
    prisma.order.count({
      where: {
        listing: {
          sellerId,
          deletedAt: null,
        },
      },
    }),
    prisma.order.count({
      where: {
        status: "COMPLETED",
        listing: {
          sellerId,
          deletedAt: null,
        },
      },
    }),
    prisma.listing.aggregate({
      where: {
        sellerId,
        deletedAt: null,
      },
      _sum: {
        viewCount: true,
      },
    }),
  ]);

  const storePlan = user ? getEffectiveStorePlan(user) : "GAZA";
  const planLimit = getStorePlanLimit(storePlan);

  return {
    activeListings,
    totalListings,
    billableListings,
    receivedOrders,
    completedOrders,
    totalViews: views._sum.viewCount ?? 0,
    storePlan,
    storePlanExpiresAt: storePlan === "GAZA" ? null : (user?.storePlanExpiresAt ?? null),
    planLimit,
    remainingListings: Math.max(planLimit - billableListings, 0),
  };
});

export const getSellerListings = cache(async (sellerId: string): Promise<ListingListItem[]> => {
  if (!hasDatabaseUrl() || isDatabaseTemporarilyUnavailable()) {
    return [];
  }

  const listings = await prisma.listing.findMany({
    where: {
      sellerId,
      deletedAt: null,
    },
    orderBy: {
      createdAt: "desc",
    },
    select: listingListSelect(sellerId),
  });

  return listings.map((listing) => mapListingListItem(listing, sellerId));
});

export const getListingForEdit = cache(
  async (id: string, sellerId: string): Promise<ListingFormData | null> => {
    if (!hasDatabaseUrl() || isDatabaseTemporarilyUnavailable()) {
      return null;
    }

    const listing = await prisma.listing.findFirst({
      where: {
        id,
        sellerId,
        deletedAt: null,
      },
      select: {
        id: true,
        title: true,
        description: true,
        type: true,
        categoryId: true,
        region: true,
        price: true,
        priceLabel: true,
        deliveryMethod: true,
        deliveryTime: true,
        quantity: true,
        images: true,
        tags: true,
        status: true,
      },
    });

    return listing ? { ...listing, price: listing.price.toNumber() } : null;
  },
);

export async function createListing(input: CreateListingInput, sellerId: string) {
  assertOwnImages(input.images, sellerId);
  await assertCategoryExists(input.categoryId);
  await assertSellerCanCreateListing(sellerId);

  const listing = await prisma.listing.create({
    data: {
      title: input.title,
      description: input.description,
      type: input.type,
      categoryId: input.categoryId,
      region: input.region,
      price: input.price,
      priceLabel: input.priceLabel || null,
      deliveryMethod: input.deliveryMethod,
      deliveryTime: input.deliveryTime || null,
      quantity: input.type === "PHYSICAL" ? (input.quantity ?? 0) : null,
      images: input.images,
      tags: input.tags,
      sellerId,
      status: "PENDING_REVIEW",
    },
    select: {
      id: true,
      title: true,
    },
  });

  await notifyAdminsAboutListingReview(listing.id, listing.title).catch((error: unknown) => {
    console.error("Failed to notify admins about listing review", error);
  });

  return { id: listing.id };
}

export async function getSellerListingQuota(sellerId: string) {
  const user = await prisma.user.findFirst({
    where: {
      id: sellerId,
      deletedAt: null,
    },
    select: {
      storePlan: true,
      storePlanExpiresAt: true,
    },
  });

  if (!user) {
    throw new Error("الحساب غير موجود");
  }

  const used = await getBillableListingsCount(sellerId);
  const storePlan = getEffectiveStorePlan(user);
  const limit = getStorePlanLimit(storePlan);

  return {
    storePlan,
    used,
    limit,
    remaining: Math.max(limit - used, 0),
  };
}

export async function updateListing(id: string, input: UpdateListingInput, sellerId: string) {
  const listing = await prisma.listing.findFirst({
    where: {
      id,
      sellerId,
      deletedAt: null,
    },
    select: {
      id: true,
      type: true,
      status: true,
      images: true,
    },
  });

  if (!listing) {
    throw new Error("ليس لديك صلاحية لتعديل هذا العنصر");
  }

  assertOwnImages(input.images, sellerId, listing.images);
  await assertCategoryExists(input.categoryId);

  if (listing.status === "REJECTED") {
    await assertSellerCanCreateListing(sellerId);
  }

  const updatedListing = await prisma.listing.update({
    where: {
      id: listing.id,
    },
    data: {
      title: input.title,
      description: input.description,
      categoryId: input.categoryId,
      region: input.region,
      price: input.price,
      priceLabel: input.priceLabel || null,
      deliveryMethod: input.deliveryMethod,
      deliveryTime: input.deliveryTime || null,
      quantity: listing.type === "PHYSICAL" ? (input.quantity ?? 0) : null,
      images: input.images,
      tags: input.tags,
      status: "PENDING_REVIEW",
    },
    select: {
      id: true,
      title: true,
    },
  });

  await notifyAdminsAboutListingReview(updatedListing.id, updatedListing.title).catch(
    (error: unknown) => {
      console.error("Failed to notify admins about listing review", error);
    },
  );

  return { id: updatedListing.id };
}

export async function pauseListing(id: string, sellerId: string) {
  return updateSellerListingStatus(id, sellerId, "PAUSED");
}

export async function activateListing(id: string, sellerId: string) {
  const listing = await prisma.listing.findFirst({
    where: {
      id,
      sellerId,
      deletedAt: null,
    },
    select: {
      id: true,
      type: true,
      quantity: true,
      status: true,
    },
  });

  if (!listing) {
    throw new Error("ليس لديك صلاحية لتعديل هذا العنصر");
  }

  if (listing.type === "PHYSICAL" && (listing.quantity ?? 0) === 0) {
    throw new Error("لا يمكن تفعيل المنتج قبل إضافة كمية متاحة");
  }

  if (listing.status !== "PAUSED" && listing.status !== "SOLD_OUT") {
    throw new Error("لا يمكن تفعيل العنصر قبل موافقة الإدارة عليه");
  }

  return updateSellerListingStatus(id, sellerId, "ACTIVE");
}

export async function softDeleteListing(id: string, sellerId: string) {
  const result = await prisma.listing.updateMany({
    where: {
      id,
      sellerId,
      deletedAt: null,
    },
    data: {
      deletedAt: new Date(),
      status: "DELETED",
    },
  });

  if (result.count === 0) {
    throw new Error("ليس لديك صلاحية لحذف هذا العنصر");
  }
}

export const getSavedListings = cache(async (userId: string): Promise<ListingListItem[]> => {
  if (!hasDatabaseUrl() || isDatabaseTemporarilyUnavailable()) {
    return [];
  }

  const savedListings = await prisma.savedListing.findMany({
    where: {
      userId,
      listing: {
        deletedAt: null,
        status: "ACTIVE",
      },
    },
    orderBy: {
      savedAt: "desc",
    },
    select: {
      listing: {
        select: listingListSelect(userId),
      },
    },
  });

  return savedListings.map((savedListing) => mapListingListItem(savedListing.listing, userId));
});

export async function toggleSavedListing(id: string, userId: string) {
  const listing = await prisma.listing.findFirst({
    where: {
      id,
      deletedAt: null,
      status: "ACTIVE",
    },
    select: {
      id: true,
    },
  });

  if (!listing) {
    throw new Error("العنصر غير موجود أو غير متاح");
  }

  const savedListing = await prisma.savedListing.findUnique({
    where: {
      userId_listingId: {
        userId,
        listingId: id,
      },
    },
    select: {
      userId: true,
    },
  });

  if (savedListing) {
    await prisma.savedListing.delete({
      where: {
        userId_listingId: {
          userId,
          listingId: id,
        },
      },
    });

    return false;
  }

  await prisma.savedListing.create({
    data: {
      userId,
      listingId: id,
    },
  });

  return true;
}

async function updateSellerListingStatus(
  id: string,
  sellerId: string,
  status: "ACTIVE" | "PAUSED",
) {
  const result = await prisma.listing.updateMany({
    where: {
      id,
      sellerId,
      deletedAt: null,
      status: {
        in: status === "PAUSED" ? ["ACTIVE"] : ["PAUSED", "SOLD_OUT"],
      },
    },
    data: {
      status,
    },
  });

  if (result.count === 0) {
    throw new Error("ليس لديك صلاحية لتعديل هذا العنصر");
  }
}

async function notifyAdminsAboutListingReview(listingId: string, listingTitle: string) {
  const admins = await prisma.user.findMany({
    where: {
      role: "ADMIN",
      deletedAt: null,
      isBanned: false,
    },
    select: {
      id: true,
    },
  });

  if (admins.length === 0) {
    return;
  }

  await prisma.notification.createMany({
    data: admins.map((admin) => ({
      userId: admin.id,
      type: "SYSTEM",
      message: `عنصر متجر جديد بانتظار المراجعة: ${listingTitle}`,
      link: getAdminHref(`/store/listings/${listingId}`),
    })),
  });
}

/** New images must be files this seller uploaded. Images already on the listing can stay. */
function assertOwnImages(images: string[], sellerId: string, currentImages: string[] = []) {
  const isAllowed = (url: string) =>
    currentImages.includes(url) || isOwnR2Url(url, "listings", sellerId);

  if (!images.every(isAllowed)) {
    throw new Error("ارفع صور العنصر من جهازك، الروابط الخارجية غير مدعومة");
  }
}

async function assertCategoryExists(categoryId: string) {
  const category = await prisma.category.findUnique({
    where: {
      id: categoryId,
    },
    select: {
      id: true,
    },
  });

  if (!category) {
    throw new Error("التصنيف غير صحيح");
  }
}

async function assertSellerCanCreateListing(sellerId: string) {
  const quota = await getSellerListingQuota(sellerId);

  if (quota.used >= quota.limit) {
    throw new Error(
      `وصلت إلى حد باقتك الحالية (${quota.limit} عناصر). اختر باقة أعلى لإضافة المزيد إلى متجرك.`,
    );
  }
}

async function getBillableListingsCount(sellerId: string) {
  return prisma.listing.count({
    where: {
      sellerId,
      deletedAt: null,
      status: {
        not: "REJECTED",
      },
    },
  });
}

function serializeListingFilters(filters: ListingFiltersInput): string {
  return JSON.stringify({
    q: filters.q ?? "",
    type: filters.type ?? "",
    category: filters.category ?? "",
    region: filters.region ?? "",
    delivery: filters.delivery ?? "",
    min: filters.min ?? "",
    max: filters.max ?? "",
    sort: filters.sort ?? "newest",
    page: filters.page ?? 1,
    pageSize: filters.pageSize ?? DEFAULT_STORE_PAGE_SIZE,
  });
}

function buildListingsWhere(filters: ListingFiltersInput): Prisma.ListingWhereInput {
  const query = filters.q ? sanitizeSearchQuery(filters.q) : "";

  return {
    deletedAt: null,
    status: "ACTIVE",
    ...(filters.type ? { type: filters.type } : {}),
    ...(filters.category
      ? { category: { OR: [{ id: filters.category }, { slug: filters.category }] } }
      : {}),
    ...(filters.region ? { region: filters.region } : {}),
    ...(filters.delivery ? { deliveryMethod: filters.delivery } : {}),
    ...(typeof filters.min === "number" || typeof filters.max === "number"
      ? {
          price: {
            ...(typeof filters.min === "number" ? { gte: filters.min } : {}),
            ...(typeof filters.max === "number" ? { lte: filters.max } : {}),
          },
        }
      : {}),
    ...(query
      ? {
          OR: [
            { title: { contains: query, mode: "insensitive" } },
            { description: { contains: query, mode: "insensitive" } },
            { tags: { has: query } },
          ],
        }
      : {}),
  };
}

function buildListingOrderBy(
  sort: ListingFiltersInput["sort"],
): Prisma.ListingOrderByWithRelationInput[] {
  if (sort === "price_asc") {
    return [{ price: "asc" }, { createdAt: "desc" }];
  }

  if (sort === "price_desc") {
    return [{ price: "desc" }, { createdAt: "desc" }];
  }

  if (sort === "popular") {
    return [{ viewCount: "desc" }, { createdAt: "desc" }];
  }

  return [{ isFeatured: "desc" }, { createdAt: "desc" }];
}

function listingListSelect(userId?: string) {
  return {
    id: true,
    title: true,
    description: true,
    type: true,
    price: true,
    priceLabel: true,
    deliveryMethod: true,
    deliveryTime: true,
    region: true,
    quantity: true,
    images: true,
    tags: true,
    status: true,
    viewCount: true,
    avgRating: true,
    totalReviews: true,
    isFeatured: true,
    createdAt: true,
    category: {
      select: {
        id: true,
        name: true,
        slug: true,
        color: true,
        icon: true,
      },
    },
    seller: {
      select: {
        id: true,
        name: true,
        profile: {
          select: {
            avatarUrl: true,
            whatsapp: true,
            showWhatsapp: true,
            isTrusted: true,
          },
        },
      },
    },
    _count: {
      select: {
        orders: true,
      },
    },
    savedBy: userId
      ? {
          where: {
            userId,
          },
          select: {
            userId: true,
          },
          take: 1,
        }
      : false,
  } satisfies Prisma.ListingSelect;
}

type ListingListPayload = Prisma.ListingGetPayload<{
  select: ReturnType<typeof listingListSelect>;
}>;

function mapListingListItem(listing: ListingListPayload, userId?: string): ListingListItem {
  const showWhatsapp = listing.seller.profile?.showWhatsapp ?? false;

  return {
    id: listing.id,
    title: listing.title,
    description: listing.description,
    type: listing.type,
    price: listing.price.toNumber(),
    priceLabel: listing.priceLabel,
    deliveryMethod: listing.deliveryMethod,
    deliveryTime: listing.deliveryTime,
    region: listing.region,
    quantity: listing.quantity,
    images: listing.images,
    tags: listing.tags,
    status: listing.status,
    viewCount: listing.viewCount,
    avgRating: listing.avgRating,
    totalReviews: listing.totalReviews,
    isFeatured: listing.isFeatured,
    createdAt: listing.createdAt,
    category: listing.category,
    seller: {
      id: listing.seller.id,
      name: listing.seller.name,
      avatarUrl: listing.seller.profile?.avatarUrl ?? null,
      isTrusted: listing.seller.profile?.isTrusted ?? false,
      whatsapp: showWhatsapp ? (listing.seller.profile?.whatsapp ?? null) : null,
      showWhatsapp,
    },
    ordersCount: listing._count.orders,
    isSaved: Boolean(userId && listing.savedBy.length > 0),
  };
}

function getEmptyListings(page: number, pageSize: number): PaginatedListings<ListingListItem> {
  return {
    items: [],
    total: 0,
    page,
    pageSize,
    totalPages: 1,
  };
}

function hasDatabaseUrl() {
  return Boolean(process.env.DATABASE_URL?.trim());
}
