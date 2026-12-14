import { cache } from "react";

import { prisma } from "@/lib/prisma";
import type { SessionUserRecord } from "@/lib/session-token";

/** One query per request, even when several components ask for the session. */
export const getSessionUser = cache(async (userId: string): Promise<SessionUserRecord | null> => {
  return prisma.user.findUnique({
    where: { id: userId },
    select: {
      name: true,
      email: true,
      role: true,
      accountType: true,
      isVerified: true,
      isBanned: true,
      deletedAt: true,
      sessionVersion: true,
    },
  });
});
