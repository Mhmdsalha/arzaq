import type { Prisma } from "@prisma/client";

import { formatPriceRange, toPriceRange } from "@/constants/prices";
import { assertProvider } from "@/lib/authGuards";
import { prisma } from "@/lib/prisma";
import { priceRangeData } from "@/schemas/price.schema";
import type { UpdateOfferInput } from "@/schemas/offer.schema";
import { isJobExpired } from "@/services/job-expiry";
import type {
  JobOffersData,
  PaginatedOffers,
  ReceivedOfferItem,
  UserOfferItem,
} from "@/types/offer";

const DEFAULT_PAGE_SIZE = 12;

export type OfferInput = UpdateOfferInput;

export async function createOffer(data: OfferInput & { jobPostId: string }, userId: string) {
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
    throw new Error("غير مصرح لك بهذا الإجراء");
  }

  assertProvider(user.accountType);

  const job = await prisma.jobPost.findFirst({
    where: {
      id: data.jobPostId,
      deletedAt: null,
    },
    select: {
      id: true,
      title: true,
      status: true,
      authorId: true,
      expiresAt: true,
    },
  });

  if (!job) {
    throw new Error("الطلب غير موجود");
  }

  if (job.status !== "OPEN") {
    throw new Error("هذا الطلب مغلق");
  }

  if (isJobExpired(job.expiresAt)) {
    throw new Error("انتهت مدة استقبال العروض على هذا الطلب");
  }

  if (job.authorId === userId) {
    throw new Error("لا يمكنك التقديم على طلبك");
  }

  const existingOffer = await prisma.offer.findUnique({
    where: {
      jobPostId_providerId: {
        jobPostId: data.jobPostId,
        providerId: userId,
      },
    },
    select: {
      id: true,
    },
  });

  if (existingOffer) {
    throw new Error("قدمت عرضاً على هذا الطلب مسبقاً");
  }

  const offer = await prisma.offer.create({
    data: {
      jobPostId: data.jobPostId,
      providerId: userId,
      message: data.message,
      ...priceRangeData(data),
      duration: normalizeOptionalText(data.duration),
    },
    select: {
      id: true,
    },
  });

  await prisma.notification.create({
    data: {
      userId: job.authorId,
      type: "NEW_OFFER",
      message: `لديك عرض جديد على طلبك: ${job.title}`,
      link: `/dashboard/jobs/${job.id}/offers`,
    },
  });

  return offer;
}

export async function updateOffer(id: string, data: OfferInput, userId: string) {
  const result = await prisma.offer.updateMany({
    where: {
      id,
      providerId: userId,
      status: "PENDING",
    },
    data: {
      message: data.message,
      ...priceRangeData(data),
      // A structured price replaces the old free-text one; without it the old text stays.
      ...(data.priceMin !== "" ? { price: null } : {}),
      duration: normalizeOptionalText(data.duration),
    },
  });

  if (result.count === 0) {
    throw new Error("لا يمكن تعديل هذا العرض");
  }
}

export async function withdrawOffer(id: string, userId: string) {
  const result = await prisma.offer.updateMany({
    where: {
      id,
      providerId: userId,
      status: "PENDING",
    },
    data: {
      status: "WITHDRAWN",
    },
  });

  if (result.count === 0) {
    throw new Error("لا يمكن سحب هذا العرض");
  }
}

export async function acceptOffer(offerId: string, userId: string) {
  await prisma.$transaction(async (tx) => {
    const offer = await tx.offer.findUnique({
      where: {
        id: offerId,
      },
      select: {
        id: true,
        providerId: true,
        jobPost: {
          select: {
            id: true,
            title: true,
            authorId: true,
          },
        },
      },
    });

    if (!offer || offer.jobPost.authorId !== userId) {
      throw new Error("لا تملك صلاحية قبول هذا العرض");
    }

    // Moving the job first makes this safe against two accepts at once: only one finds it open.
    const job = await tx.jobPost.updateMany({
      where: { id: offer.jobPost.id, status: "OPEN", deletedAt: null },
      data: { status: "IN_PROGRESS" },
    });

    if (job.count === 0) {
      throw new Error("لا يمكن قبول عرض على طلب مغلق");
    }

    const accepted = await tx.offer.updateMany({
      where: { id: offer.id, status: "PENDING" },
      data: { status: "ACCEPTED" },
    });

    if (accepted.count === 0) {
      throw new Error("هذا العرض لم يعد بانتظار الرد");
    }

    const rejectedOffers = await tx.offer.updateManyAndReturn({
      where: { jobPostId: offer.jobPost.id, status: "PENDING" },
      data: { status: "REJECTED" },
      select: { providerId: true },
    });

    await tx.notification.create({
      data: {
        userId: offer.providerId,
        type: "OFFER_ACCEPTED",
        message: `تم قبول عرضك على: ${offer.jobPost.title}`,
        link: "/dashboard/offers",
      },
    });

    if (rejectedOffers.length > 0) {
      await tx.notification.createMany({
        data: rejectedOffers.map((rejectedOffer) => ({
          userId: rejectedOffer.providerId,
          type: "OFFER_REJECTED",
          message: `عذراً، تم قبول عرض آخر على: ${offer.jobPost.title}`,
          link: "/dashboard/offers",
        })),
      });
    }
  });
}

export async function rejectOffer(offerId: string, userId: string) {
  const offer = await prisma.offer.findUnique({
    where: {
      id: offerId,
    },
    select: {
      providerId: true,
      status: true,
      jobPost: {
        select: {
          id: true,
          title: true,
          authorId: true,
        },
      },
    },
  });

  if (!offer || offer.jobPost.authorId !== userId) {
    throw new Error("لا تملك صلاحية رفض هذا العرض");
  }

  if (offer.status !== "PENDING") {
    throw new Error("هذا العرض لم يعد بانتظار الرد");
  }

  await prisma.$transaction(async (tx) => {
    const rejected = await tx.offer.updateMany({
      where: { id: offerId, status: "PENDING" },
      data: { status: "REJECTED" },
    });

    if (rejected.count === 0) {
      throw new Error("هذا العرض لم يعد بانتظار الرد");
    }

    await tx.notification.create({
      data: {
        userId: offer.providerId,
        type: "OFFER_REJECTED",
        message: `تم رفض عرضك على: ${offer.jobPost.title}`,
        link: "/dashboard/offers",
      },
    });
  });
}

export async function getUserOffers(
  userId: string,
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE,
): Promise<PaginatedOffers<UserOfferItem>> {
  const currentPage = Math.max(page, 1);
  const where: Prisma.OfferWhereInput = {
    providerId: userId,
  };

  const [offers, total] = await prisma.$transaction([
    prisma.offer.findMany({
      where,
      orderBy: {
        createdAt: "desc",
      },
      skip: (currentPage - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        message: true,
        price: true,
        priceMin: true,
        priceMax: true,
        priceUnit: true,
        duration: true,
        status: true,
        createdAt: true,
        jobPost: {
          select: {
            id: true,
            title: true,
            region: true,
            workMode: true,
            status: true,
            category: {
              select: {
                name: true,
              },
            },
            author: {
              select: {
                id: true,
                profile: {
                  select: {
                    whatsapp: true,
                  },
                },
              },
            },
            reviews: {
              where: {
                giverId: userId,
              },
              select: {
                id: true,
              },
              take: 1,
            },
          },
        },
      },
    }),
    prisma.offer.count({ where }),
  ]);

  return {
    items: offers.map(mapUserOffer),
    total,
    page: currentPage,
    pageSize,
    totalPages: Math.max(Math.ceil(total / pageSize), 1),
  };
}

export async function getJobOffers(jobId: string, userId: string): Promise<JobOffersData | null> {
  const job = await prisma.jobPost.findFirst({
    where: {
      id: jobId,
      authorId: userId,
      deletedAt: null,
    },
    select: {
      id: true,
      title: true,
      status: true,
      _count: {
        select: {
          offers: true,
        },
      },
      offers: {
        orderBy: [{ status: "asc" }, { createdAt: "asc" }],
        select: {
          id: true,
          message: true,
          price: true,
          priceMin: true,
          priceMax: true,
          priceUnit: true,
          duration: true,
          status: true,
          createdAt: true,
          provider: {
            select: {
              id: true,
              name: true,
              profile: {
                select: {
                  avatarUrl: true,
                  region: true,
                  avgRating: true,
                  totalReviews: true,
                  isTrusted: true,
                  whatsapp: true,
                  showWhatsapp: true,
                },
              },
              reviewsReceived: {
                where: {
                  giverId: userId,
                  jobPostId: jobId,
                },
                select: {
                  id: true,
                },
                take: 1,
              },
            },
          },
        },
      },
    },
  });

  if (!job) {
    return null;
  }

  return {
    job: {
      id: job.id,
      title: job.title,
      status: job.status,
      offersCount: job._count.offers,
    },
    offers: job.offers.map(mapReceivedOffer).sort(sortReceivedOffers),
  };
}

function mapUserOffer(
  offer: Prisma.OfferGetPayload<{
    select: {
      id: true;
      message: true;
      price: true;
      priceMin: true;
      priceMax: true;
      priceUnit: true;
      duration: true;
      status: true;
      createdAt: true;
      jobPost: {
        select: {
          id: true;
          title: true;
          region: true;
          workMode: true;
          status: true;
          category: { select: { name: true } };
          author: { select: { id: true; profile: { select: { whatsapp: true } } } };
          reviews: { select: { id: true } };
        };
      };
    };
  }>,
): UserOfferItem {
  return {
    id: offer.id,
    message: offer.message,
    price: offerPriceLabel(offer),
    priceForm: {
      priceMin: offer.priceMin?.toString() ?? "",
      priceMax: offer.priceMax?.toString() ?? "",
      priceUnit: offer.priceUnit ?? "",
    },
    duration: offer.duration ?? "حسب الاتفاق",
    status: offer.status,
    createdAt: offer.createdAt,
    job: {
      id: offer.jobPost.id,
      title: offer.jobPost.title,
      ownerId: offer.jobPost.author.id,
      categoryName: offer.jobPost.category.name,
      region: offer.jobPost.region,
      workMode: offer.jobPost.workMode,
      status: offer.jobPost.status,
      ownerWhatsapp:
        offer.status === "ACCEPTED" ? (offer.jobPost.author.profile?.whatsapp ?? null) : null,
    },
    reviewedByCurrentUser: offer.jobPost.reviews.length > 0,
  };
}

function mapReceivedOffer(
  offer: Prisma.OfferGetPayload<{
    select: {
      id: true;
      message: true;
      price: true;
      priceMin: true;
      priceMax: true;
      priceUnit: true;
      duration: true;
      status: true;
      createdAt: true;
      provider: {
        select: {
          id: true;
          name: true;
          profile: {
            select: {
              avatarUrl: true;
              region: true;
              avgRating: true;
              totalReviews: true;
              isTrusted: true;
              whatsapp: true;
              showWhatsapp: true;
            };
          };
          reviewsReceived: { select: { id: true } };
        };
      };
    };
  }>,
): ReceivedOfferItem {
  return {
    id: offer.id,
    message: offer.message,
    price: offerPriceLabel(offer),
    duration: offer.duration ?? "حسب الاتفاق",
    status: offer.status,
    createdAt: offer.createdAt,
    provider: {
      id: offer.provider.id,
      name: offer.provider.name,
      avatarUrl: offer.provider.profile?.avatarUrl ?? null,
      region: offer.provider.profile?.region ?? null,
      avgRating: offer.provider.profile?.avgRating ?? 0,
      totalReviews: offer.provider.profile?.totalReviews ?? 0,
      isTrusted: offer.provider.profile?.isTrusted ?? false,
      whatsapp: offer.provider.profile?.showWhatsapp
        ? (offer.provider.profile.whatsapp ?? null)
        : null,
    },
    reviewedByCurrentUser: offer.provider.reviewsReceived.length > 0,
  };
}

function sortReceivedOffers(a: ReceivedOfferItem, b: ReceivedOfferItem) {
  if (a.status === "PENDING" && b.status !== "PENDING") {
    return -1;
  }

  if (a.status !== "PENDING" && b.status === "PENDING") {
    return 1;
  }

  return a.createdAt.getTime() - b.createdAt.getTime();
}

function normalizeOptionalText(value?: string) {
  return value?.trim() || null;
}

function offerPriceLabel(offer: Parameters<typeof toPriceRange>[0] & { price: string | null }) {
  const range = toPriceRange(offer);

  return range ? formatPriceRange(range) : (offer.price ?? "حسب الاتفاق");
}
