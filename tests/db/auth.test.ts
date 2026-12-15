import { describe, expect, it } from "vitest";

import { prisma } from "@/lib/prisma";
import { setUserBanned } from "@/services/admin.service";
import {
  createEmailVerificationCode,
  createPasswordResetCode,
  MAX_CODE_ATTEMPTS,
  resetPassword,
  verifyEmailCode,
} from "@/services/auth.service";
import { authenticateCredentials, LOGIN_LIMITS } from "@/services/login.service";
import { countFulfilled, createUser, PASSWORD } from "./factories";

const NEW_PASSWORD = "Changed@1234";
const wrongCode = (code: string) => (code === "123456" ? "654321" : "123456");
const repeat = <T>(times: number, run: () => Promise<T>) =>
  Promise.allSettled(Array.from({ length: times }, run));

describe("login", () => {
  it("accepts the right password by email or phone", async () => {
    const user = await createUser();

    for (const identifier of [user.email!, user.phone!]) {
      expect(await authenticateCredentials(identifier, PASSWORD, "10.0.0.1")).toMatchObject({
        ok: true,
        user: { id: user.id },
      });
    }
  });

  it("locks after too many attempts, even when they are sent at once", async () => {
    const user = await createUser();
    const ip = "10.0.0.2";
    await repeat(LOGIN_LIMITS.accountAndIp, () =>
      authenticateCredentials(user.email!, "wrong", ip),
    );

    expect(await authenticateCredentials(user.email!, PASSWORD, ip)).toMatchObject({
      reason: "locked",
    });
    // The owner can still sign in from another address.
    expect(await authenticateCredentials(user.email!, PASSWORD, "10.0.0.3")).toMatchObject({
      ok: true,
    });
  });

  it("answers the same for a banned account and a missing one", async () => {
    const banned = await createUser({ isBanned: true });

    expect(await authenticateCredentials(banned.email!, PASSWORD, "10.0.0.4")).toEqual(
      await authenticateCredentials("nobody@example.com", PASSWORD, "10.0.0.4"),
    );
  });
});

describe("one-time codes", () => {
  it("stops a reset code after too many guesses, even when they are sent at once", async () => {
    const user = await createUser();
    const reset = await createPasswordResetCode(user.email!);
    const attempt = (code: string) =>
      resetPassword({ email: user.email!, code, password: NEW_PASSWORD });

    await repeat(MAX_CODE_ATTEMPTS * 2, () => attempt(wrongCode(reset!.code)));

    await expect(attempt(reset!.code)).rejects.toThrow();
  });

  it("stops a verification code after too many guesses", async () => {
    const user = await createUser({ isVerified: false });
    const { code } = await createEmailVerificationCode(user.id, user.email!);

    await repeat(MAX_CODE_ATTEMPTS, () =>
      verifyEmailCode({ email: user.email!, code: wrongCode(code) }),
    );

    await expect(verifyEmailCode({ email: user.email!, code })).rejects.toThrow();
  });

  it("uses a reset code once and signs out the other devices", async () => {
    const user = await createUser();
    const reset = await createPasswordResetCode(user.email!);
    const results = await repeat(3, () =>
      resetPassword({ email: user.email!, code: reset!.code, password: NEW_PASSWORD }),
    );
    const updated = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });

    expect(countFulfilled(results)).toBe(1);
    expect(updated.sessionVersion).toBe(user.sessionVersion + 1);
  });

  it("sends a limited number of codes per hour", async () => {
    const user = await createUser();

    for (let sent = 0; sent < 5; sent += 1) {
      expect(await createPasswordResetCode(user.email!)).not.toBeNull();
    }

    expect(await createPasswordResetCode(user.email!)).toBeNull();
  });
});

describe("banning", () => {
  it("ends the user's sessions, and an admin cannot ban themself", async () => {
    const [admin, user] = await Promise.all([createUser({ role: "ADMIN" }), createUser()]);
    await setUserBanned(user.id, true, admin.id);
    const updated = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });

    expect(updated).toMatchObject({ isBanned: true, sessionVersion: user.sessionVersion + 1 });
    await expect(setUserBanned(admin.id, true, admin.id)).rejects.toThrow();
  });
});
