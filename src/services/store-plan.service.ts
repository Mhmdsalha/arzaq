import type {
  Prisma,
  StorePlan,
  StorePlanPaymentMethod,
  StorePlanPaymentStatus,
} from "@prisma/client";

import { getAdminHref } from "@/lib/admin-path";
import { prisma, type PrismaTransaction } from "@/lib/prisma";
import {
  canPurchaseStorePlan,
  getEffectiveStorePlan,
  getNextStorePlanExpiry,
  getStorePlanConfig,
  hasHigherStorePlan,
  storePlanOrder,
} from "@/constants/store-plans";
import { getAvailablePaymentMethods } from "@/lib/payment-details";
import { extractR2Key, isOwnKey } from "@/lib/r2Utils";

export type StorePlanPaymentInput = {
  targetPlan: StorePlan;
  method: StorePlanPaymentMethod;
  /** Storage key returned by the payment proof upload. */
  proofKey: string;
  payerName?: string;
  reference?: string;
  note?: string;
};

export type StorePlanPaymentFilters = {
  q?: string;
  requestId?: string;
  status?: StorePlanPaymentStatus;
  page?: number;
};

const PAYMENT_PAGE_SIZE = 20;

export async function getStorePlanCheckout(userId: string, targetPlan: StorePlan) {
  const user = await getActiveUserWithPlan(userId);

  if (!canPurchaseStorePlan(user, targetPlan)) {
    throw new Error("أنت تستخدم هذه الباقة أو باقة أعلى بالفعل");
  }

  const pendingRequest = await prisma.storePlanPaymentRequest.findFirst({
    where: {
      userId,
      status: "PENDING",
    },
    orderBy: {
      createdAt: "desc",
    },
    select: {
      id: true,
    },
  });

  return {
    targetPlanConfig: getStorePlanConfig(targetPlan),
    paymentMethods: getAvailablePaymentMethods(),
    pendingRequest,
  };
}

export async function createStorePlanPaymentRequest(userId: string, input: StorePlanPaymentInput) {
  const user = await getActiveUserWithPlan(userId);

  if (!canPurchaseStorePlan(user, input.targetPlan)) {
    throw new Error("أنت تستخدم هذه الباقة أو باقة أعلى بالفعل");
  }

  if (!getAvailablePaymentMethods().some(({ method }) => method === input.method)) {
    throw new Error("طريقة الدفع غير متاحة حالياً");
  }

  if (!isOwnKey(input.proofKey, "payment-proofs", userId)) {
    throw new Error("إشعار الدفع غير صحيح، ارفع الصورة من جديد");
  }

  const targetPlan = getStorePlanConfig(input.targetPlan);

  const existingPending = await prisma.storePlanPaymentRequest.findFirst({
    where: {
      userId,
      status: "PENDING",
    },
    select: {
      id: true,
    },
  });

  if (existingPending) {
    throw new Error("لديك طلب دفع قيد المراجعة بالفعل");
  }

  const paymentRequest = await prisma.storePlanPaymentRequest.create({
    data: {
      userId,
      targetPlan: input.targetPlan,
      amountIls: targetPlan.priceIls,
      method: input.method,
      proofUrl: input.proofKey,
      payerName: input.payerName?.trim() || null,
      reference: input.reference?.trim() || null,
      note: input.note?.trim() || null,
    },
    select: {
      id: true,
      targetPlan: true,
      amountIls: true,
    },
  });

  await notifyAdminsAboutPaymentRequest(paymentRequest.id, user.name, input.targetPlan);
  await prisma.notification.create({
    data: {
      userId,
      type: "SYSTEM",
      message: `تم استلام إشعار الدفع لباقتك ${targetPlan.label}. ستتم مراجعته من الإدارة قريباً.`,
      link: "/dashboard/store",
    },
  });

  return { ...paymentRequest, amountIls: paymentRequest.amountIls.toNumber() };
}

/** The storage key of a payment proof, only for its owner or an admin. */
export async function getPaymentProofKey(
  requestId: string,
  viewer: { userId: string; isAdmin: boolean },
): Promise<string | null> {
  const request = await prisma.storePlanPaymentRequest.findFirst({
    where: { id: requestId, ...(viewer.isAdmin ? {} : { userId: viewer.userId }) },
    select: { proofUrl: true, userId: true },
  });

  if (!request) {
    return null;
  }

  // Older requests stored the full public URL.
  const key = extractR2Key(request.proofUrl) ?? request.proofUrl;

  return isOwnKey(key, "payment-proofs", request.userId) ? key : null;
}

export async function getAdminStorePlanPaymentRequests(filters: StorePlanPaymentFilters = {}) {
  const currentPage = Math.max(filters.page ?? 1, 1);
  const query = filters.q?.trim();
  const where: Prisma.StorePlanPaymentRequestWhereInput = {
    ...(filters.requestId ? { id: filters.requestId } : {}),
    ...(filters.status ? { status: filters.status } : {}),
    ...(query
      ? {
          OR: [
            { id: { contains: query, mode: "insensitive" } },
            { reference: { contains: query, mode: "insensitive" } },
            { payerName: { contains: query, mode: "insensitive" } },
            { user: { name: { contains: query, mode: "insensitive" } } },
            { user: { email: { contains: query, mode: "insensitive" } } },
            { user: { phone: { contains: query, mode: "insensitive" } } },
          ],
        }
      : {}),
  };

  const [requests, total] = await prisma.$transaction([
    prisma.storePlanPaymentRequest.findMany({
      where,
      orderBy: [{ status: "asc" }, { createdAt: "desc" }],
      skip: (currentPage - 1) * PAYMENT_PAGE_SIZE,
      take: PAYMENT_PAGE_SIZE,
      select: {
        id: true,
        targetPlan: true,
        amountIls: true,
        method: true,
        payerName: true,
        reference: true,
        note: true,
        adminNote: true,
        status: true,
        reviewedAt: true,
        createdAt: true,
        user: {
          select: {
            id: true,
            name: true,
            email: true,
            phone: true,
            storePlan: true,
            storePlanExpiresAt: true,
          },
        },
      },
    }),
    prisma.storePlanPaymentRequest.count({ where }),
  ]);

  return {
    requests: requests.map(({ user: { storePlanExpiresAt, ...user }, ...request }) => ({
      ...request,
      amountIls: request.amountIls.toNumber(),
      user: {
        ...user,
        storePlan: getEffectiveStorePlan({ storePlan: user.storePlan, storePlanExpiresAt }),
      },
    })),
    total,
    page: currentPage,
    totalPages: Math.max(Math.ceil(total / PAYMENT_PAGE_SIZE), 1),
  };
}

export async function approveStorePlanPaymentRequest(requestId: string, adminNote?: string) {
  return prisma.$transaction(async (tx) => {
    const request = await closePaymentRequest(tx, requestId, "APPROVED", adminNote);
    const user = await tx.user.findUniqueOrThrow({
      where: { id: request.userId },
      select: { storePlan: true, storePlanExpiresAt: true },
    });

    // Never replaces a higher plan that an admin granted in the meantime.
    if (!hasHigherStorePlan(request.targetPlan, getEffectiveStorePlan(user))) {
      await tx.user.update({
        where: { id: request.userId },
        data: {
          storePlan: request.targetPlan,
          storePlanExpiresAt: getNextStorePlanExpiry(user, request.targetPlan),
        },
      });
    }

    await tx.notification.create({
      data: {
        userId: request.userId,
        type: "SYSTEM",
        message: `تم قبول الدفع وتفعيل باقة ${getStorePlanConfig(request.targetPlan).label}`,
        link: "/dashboard/store",
      },
    });

    return request;
  });
}

export async function rejectStorePlanPaymentRequest(requestId: string, adminNote?: string) {
  return prisma.$transaction(async (tx) => {
    const request = await closePaymentRequest(tx, requestId, "REJECTED", adminNote);
    const planLabel = getStorePlanConfig(request.targetPlan).label;

    await tx.notification.create({
      data: {
        userId: request.userId,
        type: "SYSTEM",
        message: adminNote?.trim()
          ? `لم يتم قبول إشعار الدفع لباقتك ${planLabel}: ${adminNote.trim()}`
          : `لم يتم قبول إشعار الدفع لباقتك ${planLabel}. يرجى المحاولة مرة أخرى.`,
        link: "/dashboard/store",
      },
    });

    return request;
  });
}

/** Moves a pending request to its final status. Only one reviewer can succeed. */
async function closePaymentRequest(
  tx: PrismaTransaction,
  requestId: string,
  status: "APPROVED" | "REJECTED",
  adminNote?: string,
) {
  const closed = await tx.storePlanPaymentRequest.updateMany({
    where: { id: requestId, status: "PENDING" },
    data: { status, adminNote: adminNote?.trim() || null, reviewedAt: new Date() },
  });

  if (closed.count === 0) {
    throw new Error("طلب الدفع غير موجود أو تمت مراجعته مسبقاً");
  }

  return tx.storePlanPaymentRequest.findUniqueOrThrow({
    where: { id: requestId },
    select: { id: true, userId: true, targetPlan: true },
  });
}

function getActiveUserWithPlan(userId: string) {
  return prisma.user
    .findFirst({
      where: {
        id: userId,
        deletedAt: null,
        isBanned: false,
      },
      select: {
        id: true,
        name: true,
        storePlan: true,
        storePlanExpiresAt: true,
      },
    })
    .then((user) => {
      if (!user) {
        throw new Error("الحساب غير موجود");
      }

      return user;
    });
}

async function notifyAdminsAboutPaymentRequest(
  requestId: string,
  userName: string,
  targetPlan: StorePlan,
) {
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
      message: `طلب دفع باقة متجر من ${userName}: ${getStorePlanConfig(targetPlan).label}`,
      link: getAdminHref(`/store/payments?request=${requestId}`),
    })),
  });
}

export function isPaidStorePlan(plan: StorePlan) {
  return storePlanOrder.includes(plan) && getStorePlanConfig(plan).priceIls > 0;
}
