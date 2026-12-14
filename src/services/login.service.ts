import { createHash } from "crypto";
import { hash } from "bcryptjs";

import { clearCounters, incrementCounter } from "@/lib/counterStore";
import { findUserByIdentifier, validatePassword, type AuthUser } from "@/services/auth.service";

const WINDOW_SECONDS = 15 * 60;

export const LOGIN_LIMITS = {
  // Same account from the same address: an ordinary person mistyping a password.
  accountAndIp: 5,
  // Same account from many addresses. Higher, so a stranger cannot lock someone out with 5 tries.
  account: 30,
  // One address trying many accounts. High, because many people share one public IP.
  ip: 100,
} as const;

export type LoginResult =
  | { ok: true; user: AuthUser }
  | { ok: false; reason: "invalid" }
  | { ok: false; reason: "locked"; retryAfterMinutes: number };

let dummyHash: Promise<string> | null = null;

/**
 * The only place where a password is checked for login. Every login path goes through it,
 * so the limits cannot be skipped by calling another endpoint.
 */
export async function authenticateCredentials(
  identifier: string,
  password: string,
  ip: string,
): Promise<LoginResult> {
  const account = hashValue(identifier);
  const keys = {
    accountAndIp: `arzaq:login:pair:${hashValue(`${account}:${ip}`)}`,
    account: `arzaq:login:account:${account}`,
    ip: `arzaq:login:ip:${hashValue(ip)}`,
  };

  // Count before checking the password, so parallel attempts cannot all slip under the limit.
  const [pairCount, accountCount, ipCount] = await Promise.all([
    incrementCounter(keys.accountAndIp, WINDOW_SECONDS),
    incrementCounter(keys.account, WINDOW_SECONDS),
    incrementCounter(keys.ip, WINDOW_SECONDS),
  ]);
  const exceeded = [
    { counter: pairCount, limit: LOGIN_LIMITS.accountAndIp },
    { counter: accountCount, limit: LOGIN_LIMITS.account },
    { counter: ipCount, limit: LOGIN_LIMITS.ip },
  ].filter(({ counter, limit }) => counter.count > limit);

  if (exceeded.length > 0) {
    const seconds = Math.max(...exceeded.map(({ counter }) => counter.ttlSeconds));

    return { ok: false, reason: "locked", retryAfterMinutes: Math.max(Math.ceil(seconds / 60), 1) };
  }

  const user = await findUserByIdentifier(identifier);
  // Compare against a dummy hash when there is no user, so timing does not reveal who has an account.
  const isValidPassword = await validatePassword(
    password,
    user?.passwordHash ?? (await getDummyHash()),
  );

  if (!user || !isValidPassword || user.isBanned) {
    return { ok: false, reason: "invalid" };
  }

  await clearCounters(keys.accountAndIp, keys.account);

  return { ok: true, user };
}

function getDummyHash() {
  dummyHash ??= hash("arzaq-no-such-account", 12);

  return dummyHash;
}

function hashValue(value: string) {
  return createHash("sha256").update(value.trim().toLowerCase()).digest("hex");
}
