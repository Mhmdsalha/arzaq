import { describe, expect, it } from "vitest";

import { generateCSRFToken, validateCSRFToken } from "@/lib/csrf";

const HOUR = 60 * 60 * 1000;

describe("CSRF token", () => {
  it("works for its own user within the hour", () => {
    expect(validateCSRFToken(generateCSRFToken("user-1"), "user-1")).toBe(true);
  });

  it("does not work for another user", () => {
    expect(validateCSRFToken(generateCSRFToken("user-1"), "user-2")).toBe(false);
  });

  it("expires after an hour, and the date cannot be extended by hand", () => {
    const now = Date.now();
    const token = generateCSRFToken("user-1", now);
    const [nonce, expiresAt, signature] = token.split(".");
    const extended = [nonce, Number(expiresAt) + HOUR, signature].join(".");

    expect(validateCSRFToken(token, "user-1", now + HOUR)).toBe(false);
    expect(validateCSRFToken(extended, "user-1", now)).toBe(false);
  });

  it.each(["", "a.b", "a.b.c", "a.b.c.d"])("rejects the malformed token %j", (token) => {
    expect(validateCSRFToken(token, "user-1")).toBe(false);
  });
});
