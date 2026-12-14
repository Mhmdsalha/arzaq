import { createHash } from "crypto";

import { incrementCounter } from "@/lib/counterStore";

type RateLimitOptions = {
  limit: number;
  windowSeconds: number;
};

type RateLimitResult = {
  success: boolean;
  limit: number;
  remaining: number;
  resetSeconds: number;
};

export const rateLimiters = {
  register: (key: string) => rateLimit(`register:${key}`, { limit: 5, windowSeconds: 60 * 60 }),
  createJob: (userId: string) =>
    rateLimit(`create-job:${userId}`, { limit: 10, windowSeconds: 60 * 60 }),
  createOffer: (userId: string) =>
    rateLimit(`create-offer:${userId}`, { limit: 30, windowSeconds: 60 * 60 }),
  createListing: (userId: string) =>
    rateLimit(`create-listing:${userId}`, { limit: 30, windowSeconds: 60 * 60 }),
  createOrder: (userId: string) =>
    rateLimit(`create-order:${userId}`, { limit: 10, windowSeconds: 60 * 60 }),
  createReview: (userId: string) =>
    rateLimit(`create-review:${userId}`, { limit: 20, windowSeconds: 60 * 60 }),
  report: (userId: string) => rateLimit(`report:${userId}`, { limit: 6, windowSeconds: 60 * 60 }),
  updateProfile: (userId: string) =>
    rateLimit(`update-profile:${userId}`, { limit: 20, windowSeconds: 60 * 60 }),
  settings: (userId: string) =>
    rateLimit(`settings:${userId}`, { limit: 10, windowSeconds: 60 * 60 }),
  providerVerification: (userId: string) =>
    rateLimit(`provider-verification:${userId}`, { limit: 3, windowSeconds: 24 * 60 * 60 }),
  adminAction: (userId: string) =>
    rateLimit(`admin-action:${userId}`, { limit: 120, windowSeconds: 60 * 60 }),
  upload: (userId: string) => rateLimit(`upload:${userId}`, { limit: 40, windowSeconds: 60 * 60 }),
  passwordReset: (key: string) =>
    rateLimit(`password-reset:${key}`, { limit: 5, windowSeconds: 60 * 60 }),
  // Codes are also capped per code in the database. These limits slow down guessing across codes.
  codeAttempt: (email: string) =>
    rateLimit(`code-attempt:${email}`, { limit: 15, windowSeconds: 60 * 60 }),
  // Generous on purpose: many people in Gaza share one public IP address.
  authByIp: (ip: string) => rateLimit(`auth-ip:${ip}`, { limit: 60, windowSeconds: 15 * 60 }),
};

export async function rateLimit(key: string, options: RateLimitOptions): Promise<RateLimitResult> {
  const { count, ttlSeconds } = await incrementCounter(
    `arzaq:rate-limit:${hashKey(key)}`,
    options.windowSeconds,
  );

  return {
    success: count <= options.limit,
    limit: options.limit,
    remaining: Math.max(options.limit - count, 0),
    resetSeconds: ttlSeconds,
  };
}

export function rateLimitHeaders(result: RateLimitResult): HeadersInit {
  const resetAt = Math.floor(Date.now() / 1000) + Math.max(result.resetSeconds, 0);

  return {
    "Retry-After": String(Math.max(result.resetSeconds, 1)),
    "X-RateLimit-Limit": String(result.limit),
    "X-RateLimit-Remaining": String(result.remaining),
    "X-RateLimit-Reset": String(resetAt),
  };
}

function hashKey(key: string) {
  return createHash("sha256").update(key.trim().toLowerCase()).digest("hex");
}
