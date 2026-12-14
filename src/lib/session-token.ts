import type { AccountType, UserRole } from "@prisma/client";
import type { JWT } from "next-auth/jwt";

export type SessionUserRecord = {
  name: string;
  email: string | null;
  role: UserRole;
  accountType: AccountType;
  isVerified: boolean;
  isBanned: boolean;
  deletedAt: Date | null;
  sessionVersion: number;
};

/**
 * Rebuilds the token claims from the database record.
 * Returns null when the session must end: the account is gone, banned, or its sessions were revoked.
 */
export function applySessionUser(token: JWT, user: SessionUserRecord | null): JWT | null {
  if (
    !user ||
    user.isBanned ||
    user.deletedAt ||
    user.sessionVersion !== (token.sessionVersion ?? 0)
  ) {
    return null;
  }

  return {
    ...token,
    name: user.name,
    email: user.email,
    role: user.role,
    accountType: user.accountType,
    isVerified: user.isVerified,
    sessionVersion: user.sessionVersion,
  };
}

/** Used only while the database is unreachable: stay signed in, without admin rights. */
export function withoutPrivileges(token: JWT): JWT {
  return { ...token, role: "USER" };
}
