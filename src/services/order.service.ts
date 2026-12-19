import type { OrderStatus } from "@prisma/client";
import { cache } from "react";

import { getAdminHref } from "@/lib/admin-path";
import { prisma } from "@/lib/prisma";
import { isOwnKey } from "@/lib/r2Utils";
import type { CreateOrderInput } from "@/schemas/order.schema";
import { changeOrderStatus, takeStock } from "@/services/order-status";

export type CreatedOrderResult = {
  id: string;
  whatsappUrl: string | null;
};

export type DashboardOrderItem = {
  id: string;
  quantity: number;
  totalPrice: number;
  note: string | null;
  status: OrderStatus;
  contactMethod: string | null;
  address: string | null;
  disputeReason: string | null;
  disputedAt: Date | null;
  /** How many pictures each side attached. The pictures open through a protected route. */
  disputeEvidenceCount: number;
  sellerResponse: string | null;
  sellerEvidenceCount: number;
  createdAt: Date;
  listing: {
    id: string;
    title: string;
    type: "SERVICE" | "PHYSICAL";
    price: number;
    image: string | null;
    seller?: {
      id: string;
      name: string;
      whatsapp: string | null;
    };
  };
  buyer?: {
    id: string;
    name: string;
  };
  review: {
    id: string;
    rating: number;
  } | null;
};

const sellerTransitions: Record<OrderStatus, OrderStatus[]> = {
  PENDING: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["IN_PROGRESS", "CANCELLED"],
  IN_PROGRESS: ["COMPLETED"],
  COMPLETED: [],
  CANCELLED: [],
  DISPUTED: [],
};

/** A buyer can open one dispute per order, once the seller has accepted it. */
export const disputableStatuses: OrderStatus[] = ["CONFIRMED", "IN_PROGRESS", "COMPLETED"];

export async function createOrder(
  input: CreateOrderInput,
  buyerId: string,
): Promise<CreatedOrderResult> {
  const buyer = await prisma.user.findFirst({
    where: {
      id: buyerId,
      deletedAt: null,
    },
    select: {
      id: true,
      name: true,
    },
  });

  if (!buyer) {
    throw new Error("يجب تسجيل الدخول أولاً");
  }

  const listing = await prisma.listing.findFirst({
    where: {
      id: input.listingId,
      deletedAt: null,
      status: "ACTIVE",
    },
    select: {
      id: true,
      title: true,
      type: true,
      price: true,
      quantity: true,
      sellerId: true,
      deliveryMethod: true,
      seller: {
        select: {
          name: true,
          profile: {
            select: {
              whatsapp: true,
              showWhatsapp: true,
            },
          },
        },
      },
    },
  });

  if (!listing) {
    throw new Error("هذا المنتج غير متاح حالياً");
  }

  if (listing.sellerId === buyerId) {
    throw new Error("لا يمكنك الطلب من منتجك الخاص");
  }

  const quantity = listing.type === "SERVICE" ? 1 : input.quantity;

  if (listing.type === "SERVICE" && input.note.trim().length < 20) {
    throw new Error("اكتب وصف طلبك بما لا يقل عن 20 حرفاً");
  }

  if (listing.type === "PHYSICAL" && listing.quantity !== null && quantity > listing.quantity) {
    throw new Error("الكمية المطلوبة تتجاوز المتاح");
  }

  if (listing.deliveryMethod === "DELIVERY" && input.address.trim().length < 5) {
    throw new Error("اكتب عنوان التوصيل بشكل واضح");
  }

  const totalPrice = listing.price.mul(quantity);

  const order = await prisma.$transaction(async (tx) => {
    if (listing.type === "PHYSICAL" && listing.quantity !== null) {
      await takeStock(tx, listing.id, quantity);
    }

    const createdOrder = await tx.order.create({
      data: {
        listingId: listing.id,
        buyerId,
        quantity,
        totalPrice,
        note: input.note.trim() || null,
        contactMethod: input.contactMethod,
        address: input.address.trim() || null,
      },
      select: {
        id: true,
      },
    });

    await tx.notification.create({
      data: {
        userId: listing.sellerId,
        type: "SYSTEM",
        message: `طلب جديد على: ${listing.title}`,
        link: "/dashboard/store",
      },
    });

    return createdOrder;
  });

  const whatsappUrl =
    input.contactMethod === "WHATSAPP" &&
    listing.seller.profile?.showWhatsapp &&
    listing.seller.profile.whatsapp
      ? buildOrderWhatsappUrl({
          phone: listing.seller.profile.whatsapp,
          buyerName: buyer.name,
          listingTitle: listing.title,
          orderId: order.id,
          note: input.note,
        })
      : null;

  return {
    id: order.id,
    whatsappUrl,
  };
}

export async function updateOrderStatus(orderId: string, status: OrderStatus, sellerId: string) {
  const order = await prisma.order.findFirst({
    where: {
      id: orderId,
      listing: {
        sellerId,
      },
    },
    select: {
      id: true,
      status: true,
      buyerId: true,
      listing: {
        select: {
          title: true,
        },
      },
    },
  });

  if (!order) {
    throw new Error("ليس لديك صلاحية لتعديل هذا الطلب");
  }

  if (!sellerTransitions[order.status].includes(status)) {
    throw new Error("لا يمكن نقل الطلب إلى هذه الحالة");
  }

  await prisma.$transaction(async (tx) => {
    await changeOrderStatus(tx, { orderId: order.id, from: order.status, to: status });

    // The seller's first answer to a new order, for measuring how fast sellers reply.
    if (order.status === "PENDING") {
      await tx.order.updateMany({
        where: { id: order.id, respondedAt: null },
        data: { respondedAt: new Date() },
      });
    }

    await tx.notification.create({
      data: {
        userId: order.buyerId,
        type: "SYSTEM",
        message: buildOrderStatusMessage(order.listing.title, status),
        link: "/dashboard/orders",
      },
    });
  });
}

export async function cancelOrder(orderId: string, buyerId: string) {
  const order = await prisma.order.findFirst({
    where: {
      id: orderId,
      buyerId,
      status: "PENDING",
    },
    select: {
      id: true,
      listing: {
        select: {
          title: true,
          sellerId: true,
        },
      },
    },
  });

  if (!order) {
    throw new Error("لا يمكن إلغاء هذا الطلب");
  }

  await prisma.$transaction(async (tx) => {
    await changeOrderStatus(tx, { orderId: order.id, from: "PENDING", to: "CANCELLED" });
    await tx.notification.create({
      data: {
        userId: order.listing.sellerId,
        type: "SYSTEM",
        message: `تم إلغاء الطلب على: ${order.listing.title}`,
        link: "/dashboard/store",
      },
    });
  });
}

/** Keys must be this user's own uploads in the evidence folder, at most three, no repeats. */
function checkEvidence(keys: string[], userId: string) {
  const unique = [...new Set(keys)];

  if (unique.length > 3 || unique.some((key) => !isOwnKey(key, "dispute-evidence", userId))) {
    throw new Error("الصور المرفقة غير صحيحة، ارفعها مرة أخرى");
  }

  return unique;
}

export async function openOrderDispute(
  orderId: string,
  buyerId: string,
  reason: string,
  evidence: string[] = [],
) {
  const disputeEvidence = checkEvidence(evidence, buyerId);
  const order = await prisma.order.findFirst({
    where: { id: orderId, buyerId },
    select: {
      id: true,
      status: true,
      disputedAt: true,
      listing: { select: { title: true, sellerId: true } },
    },
  });

  if (!order) {
    throw new Error("الطلب غير موجود");
  }

  if (order.disputedAt) {
    throw new Error("سبق أن راجعت الإدارة اعتراضاً على هذا الطلب");
  }

  if (!disputableStatuses.includes(order.status)) {
    throw new Error("لا يمكن الاعتراض على الطلب في حالته الحالية");
  }

  const admins = await prisma.user.findMany({
    where: { role: "ADMIN", deletedAt: null, isBanned: false },
    select: { id: true },
  });

  await prisma.$transaction(async (tx) => {
    await changeOrderStatus(tx, {
      orderId: order.id,
      from: order.status,
      to: "DISPUTED",
      data: { disputeReason: reason, disputedAt: new Date(), disputeEvidence },
    });
    await tx.notification.createMany({
      data: [
        {
          userId: order.listing.sellerId,
          type: "SYSTEM",
          message: `اعترض المشتري على طلب: ${order.listing.title}. ستراجعه الإدارة.`,
          link: "/dashboard/store",
        },
        ...admins.map((admin) => ({
          userId: admin.id,
          type: "SYSTEM" as const,
          message: `اعتراض جديد على طلب متجر: ${order.listing.title}`,
          link: getAdminHref(`/store/orders?status=DISPUTED&q=${order.id}`),
        })),
      ],
    });
  });
}

/** The seller's side of an open dispute. Given once, before the admins decide. */
export async function respondToDispute(
  orderId: string,
  sellerId: string,
  response: string,
  evidence: string[] = [],
) {
  const sellerEvidence = checkEvidence(evidence, sellerId);
  const order = await prisma.order.findFirst({
    where: { id: orderId, listing: { sellerId } },
    select: { id: true, status: true, sellerResponse: true, listing: { select: { title: true } } },
  });

  if (!order) {
    throw new Error("الطلب غير موجود");
  }

  if (order.status !== "DISPUTED") {
    throw new Error("لا يوجد اعتراض مفتوح على هذا الطلب");
  }

  if (order.sellerResponse) {
    throw new Error("سبق أن أرسلت ردك على هذا الاعتراض");
  }

  const admins = await prisma.user.findMany({
    where: { role: "ADMIN", deletedAt: null, isBanned: false },
    select: { id: true },
  });

  await prisma.$transaction(async (tx) => {
    const saved = await tx.order.updateMany({
      where: { id: order.id, status: "DISPUTED", sellerResponse: null },
      data: { sellerResponse: response, sellerRespondedAt: new Date(), sellerEvidence },
    });

    if (saved.count === 0) {
      throw new Error("تغيرت حالة الطلب قبل قليل، حدّث الصفحة وحاول مرة أخرى");
    }

    await tx.notification.createMany({
      data: admins.map((admin) => ({
        userId: admin.id,
        type: "SYSTEM" as const,
        message: `رد البائع على اعتراض طلب: ${order.listing.title}`,
        link: getAdminHref(`/store/orders?status=DISPUTED&q=${order.id}`),
      })),
    });
  });
}

/**
 * The storage key of one dispute picture, for the buyer, the seller and admins only. Null for
 * anyone else, the same as for a picture that does not exist.
 */
export async function getDisputeEvidenceKey(
  orderId: string,
  side: "buyer" | "seller",
  index: number,
  viewer: { userId: string; isAdmin: boolean },
) {
  const order = await prisma.order.findUnique({
    where: { id: orderId },
    select: {
      buyerId: true,
      disputeEvidence: true,
      sellerEvidence: true,
      listing: { select: { sellerId: true } },
    },
  });

  if (
    !order ||
    !(viewer.isAdmin || viewer.userId === order.buyerId || viewer.userId === order.listing.sellerId)
  ) {
    return null;
  }

  const keys = side === "buyer" ? order.disputeEvidence : order.sellerEvidence;

  return Number.isInteger(index) && index >= 0 ? (keys[index] ?? null) : null;
}

export const getBuyerOrders = cache(async (buyerId: string): Promise<DashboardOrderItem[]> => {
  const orders = await prisma.order.findMany({
    where: {
      buyerId,
    },
    orderBy: {
      createdAt: "desc",
    },
    select: {
      id: true,
      quantity: true,
      totalPrice: true,
      note: true,
      status: true,
      contactMethod: true,
      address: true,
      disputeReason: true,
      disputedAt: true,
      disputeEvidence: true,
      sellerResponse: true,
      sellerEvidence: true,
      createdAt: true,
      listing: {
        select: {
          id: true,
          title: true,
          type: true,
          price: true,
          images: true,
          seller: {
            select: {
              id: true,
              name: true,
              profile: {
                select: {
                  whatsapp: true,
                  showWhatsapp: true,
                },
              },
            },
          },
        },
      },
      review: {
        select: {
          id: true,
          rating: true,
        },
      },
    },
  });

  return orders.map((order) => ({
    id: order.id,
    quantity: order.quantity,
    totalPrice: order.totalPrice.toNumber(),
    note: order.note,
    status: order.status,
    contactMethod: order.contactMethod,
    address: order.address,
    disputeReason: order.disputeReason,
    disputedAt: order.disputedAt,
    disputeEvidenceCount: order.disputeEvidence.length,
    sellerResponse: order.sellerResponse,
    sellerEvidenceCount: order.sellerEvidence.length,
    createdAt: order.createdAt,
    listing: {
      id: order.listing.id,
      title: order.listing.title,
      type: order.listing.type,
      price: order.listing.price.toNumber(),
      image: order.listing.images[0] ?? null,
      seller: {
        id: order.listing.seller.id,
        name: order.listing.seller.name,
        whatsapp: order.listing.seller.profile?.showWhatsapp
          ? (order.listing.seller.profile.whatsapp ?? null)
          : null,
      },
    },
    review: order.review,
  }));
});

export const getReceivedOrders = cache(async (sellerId: string): Promise<DashboardOrderItem[]> => {
  const orders = await prisma.order.findMany({
    where: {
      listing: {
        sellerId,
        deletedAt: null,
      },
    },
    orderBy: {
      createdAt: "desc",
    },
    select: {
      id: true,
      quantity: true,
      totalPrice: true,
      note: true,
      status: true,
      contactMethod: true,
      address: true,
      disputeReason: true,
      disputedAt: true,
      disputeEvidence: true,
      sellerResponse: true,
      sellerEvidence: true,
      createdAt: true,
      listing: {
        select: {
          id: true,
          title: true,
          type: true,
          price: true,
          images: true,
        },
      },
      buyer: {
        select: {
          id: true,
          name: true,
        },
      },
      review: {
        select: {
          id: true,
          rating: true,
        },
      },
    },
  });

  return orders.map((order) => ({
    id: order.id,
    quantity: order.quantity,
    totalPrice: order.totalPrice.toNumber(),
    note: order.note,
    status: order.status,
    contactMethod: order.contactMethod,
    address: order.address,
    disputeReason: order.disputeReason,
    disputedAt: order.disputedAt,
    disputeEvidenceCount: order.disputeEvidence.length,
    sellerResponse: order.sellerResponse,
    sellerEvidenceCount: order.sellerEvidence.length,
    createdAt: order.createdAt,
    listing: {
      id: order.listing.id,
      title: order.listing.title,
      type: order.listing.type,
      price: order.listing.price.toNumber(),
      image: order.listing.images[0] ?? null,
    },
    buyer: order.buyer,
    review: order.review,
  }));
});

function buildOrderStatusMessage(title: string, status: OrderStatus) {
  if (status === "CONFIRMED") {
    return `تم تأكيد طلبك على: ${title}`;
  }

  if (status === "IN_PROGRESS") {
    return `بدأ تنفيذ طلبك على: ${title}`;
  }

  if (status === "COMPLETED") {
    return `تم إنجاز طلبك على: ${title}`;
  }

  if (status === "CANCELLED") {
    return `تم إلغاء طلبك على: ${title}`;
  }

  return `تم تحديث حالة طلبك على: ${title}`;
}

function buildOrderWhatsappUrl({
  phone,
  buyerName,
  listingTitle,
  orderId,
  note,
}: {
  phone: string;
  buyerName: string;
  listingTitle: string;
  orderId: string;
  note?: string;
}) {
  const message = [
    `مرحباً، أنا ${buyerName} طلبت ${listingTitle} عبر أرزاق.`,
    `رقم الطلب: ${orderId}`,
    note?.trim() ? `ملاحظة: ${note.trim()}` : null,
  ]
    .filter(Boolean)
    .join("\n");

  return `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
}
