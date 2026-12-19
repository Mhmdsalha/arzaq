import type { OrderStatus } from "@prisma/client";

import type { PrismaTransaction } from "@/lib/prisma";

type StatusChange = {
  orderId: string;
  from: OrderStatus;
  to: OrderStatus;
  data?: { disputeReason: string; disputedAt: Date; disputeEvidence: string[] };
};

/**
 * The only way to change an order's status, for buyers, sellers and admins.
 * The update succeeds only if the status is still `from`, so two people acting at once
 * cannot both win, and stock returns exactly once when an order is cancelled.
 */
export async function changeOrderStatus(
  tx: PrismaTransaction,
  { orderId, from, to, data }: StatusChange,
) {
  if (from === "CANCELLED") {
    throw new Error("لا يمكن إعادة فتح طلب ملغي، لأن كميته عادت إلى المتجر");
  }

  const changed = await tx.order.updateMany({
    where: { id: orderId, status: from },
    data: { status: to, ...data },
  });

  if (changed.count === 0) {
    throw new Error("تغيرت حالة الطلب قبل قليل، حدّث الصفحة وحاول مرة أخرى");
  }

  if (to === "CANCELLED") {
    await returnStock(tx, orderId);
  }
}

/** Takes stock for a new order. Fails when another buyer took the last items first. */
export async function takeStock(tx: PrismaTransaction, listingId: string, quantity: number) {
  const taken = await tx.listing.updateMany({
    where: { id: listingId, status: "ACTIVE", deletedAt: null, quantity: { gte: quantity } },
    data: { quantity: { decrement: quantity } },
  });

  if (taken.count === 0) {
    throw new Error("الكمية المطلوبة تتجاوز المتاح");
  }

  await tx.listing.updateMany({
    where: { id: listingId, status: "ACTIVE", quantity: { lte: 0 } },
    data: { status: "SOLD_OUT" },
  });
}

async function returnStock(tx: PrismaTransaction, orderId: string) {
  const order = await tx.order.findUniqueOrThrow({
    where: { id: orderId },
    select: { quantity: true, listingId: true },
  });

  // Services and listings without a stock count are left alone.
  await tx.listing.updateMany({
    where: { id: order.listingId, type: "PHYSICAL", quantity: { not: null } },
    data: { quantity: { increment: order.quantity } },
  });

  // Only a sold-out listing comes back. Paused, rejected or pending ones keep their status.
  await tx.listing.updateMany({
    where: { id: order.listingId, status: "SOLD_OUT", deletedAt: null, quantity: { gt: 0 } },
    data: { status: "ACTIVE" },
  });
}
