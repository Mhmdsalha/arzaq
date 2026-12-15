/** Expiry is a date without a time. A job stays open until the end of that day (UTC). */
function startOfToday(now: Date) {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

export function isJobExpired(expiresAt: Date | null, now = new Date()): boolean {
  return expiresAt !== null && expiresAt < startOfToday(now);
}

/** Prisma filter for jobs that are still within their date. */
export function notExpired(now = new Date()) {
  return { OR: [{ expiresAt: null }, { expiresAt: { gte: startOfToday(now) } }] };
}
