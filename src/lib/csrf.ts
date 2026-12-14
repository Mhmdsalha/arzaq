import { createHmac, randomBytes, timingSafeEqual } from "crypto";

import { env } from "@/lib/env";

const TOKEN_TTL_MS = 60 * 60 * 1000;

/** A token works for one user and for one hour. */
export function generateCSRFToken(userId: string, now = Date.now()): string {
  const payload = `${randomBytes(16).toString("hex")}.${now + TOKEN_TTL_MS}`;

  return `${payload}.${sign(payload, userId)}`;
}

export function validateCSRFToken(token: string, userId: string, now = Date.now()): boolean {
  const [nonce, expiresAt, signature, ...rest] = token.split(".");

  if (!nonce || !expiresAt || !signature || rest.length > 0 || !(Number(expiresAt) > now)) {
    return false;
  }

  const expected = Buffer.from(sign(`${nonce}.${expiresAt}`, userId), "hex");
  const received = Buffer.from(signature, "hex");

  return expected.length === received.length && timingSafeEqual(expected, received);
}

function sign(payload: string, userId: string) {
  return createHmac("sha256", env.NEXTAUTH_SECRET).update(`csrf:${userId}:${payload}`).digest("hex");
}
