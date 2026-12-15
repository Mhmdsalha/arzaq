import type { AccountType } from "@prisma/client";

import { auth } from "@/lib/auth";
import { getSessionUser } from "@/services/session.service";

export async function requireAuth() {
  const session = await auth();

  if (!session?.user?.id) {
    throw new Error("غير مصرح: يجب تسجيل الدخول");
  }

  return session;
}

export async function requireAdmin() {
  const session = await requireAuth();

  const user = await getSessionUser(session.user.id);

  if (session.user.role !== "ADMIN" || user?.role !== "ADMIN" || user.isBanned || user.deletedAt) {
    throw new Error("غير مصرح: هذا الإجراء للمديرين فقط");
  }

  return session;
}

export async function requireClient() {
  const session = await requireAuth();

  if (session.user.accountType !== "CLIENT") {
    throw new Error("هذا الإجراء لأصحاب الطلبات فقط");
  }

  return session;
}

export async function requireProvider() {
  const session = await requireAuth();

  if (session.user.accountType !== "PROVIDER") {
    throw new Error("هذا الإجراء لمقدمي الخدمات فقط");
  }

  return session;
}

/**
 * A banned account has no valid session, because `auth()` re-reads the user from the database.
 * The explicit check stays as a second layer for the short time a database error keeps a session alive.
 */
export async function requireNotBanned() {
  const session = await requireAuth();
  const user = await getSessionUser(session.user.id);

  if (!user || user.isBanned || user.deletedAt) {
    throw new Error("تم تعليق حسابك. تواصل مع الدعم.");
  }

  return session;
}

export function assertClient(accountType: AccountType): void {
  if (accountType !== "CLIENT") {
    throw new Error("مقدمو الخدمات لا يمكنهم نشر الطلبات");
  }
}

export function assertProvider(accountType: AccountType): void {
  if (accountType !== "PROVIDER") {
    throw new Error("أصحاب الطلبات لا يمكنهم تقديم عروض");
  }
}
