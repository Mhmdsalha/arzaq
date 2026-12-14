import { beforeEach, describe, expect, it, vi } from "vitest";

import { authConfig } from "@/lib/auth.config";
import type { SessionUserRecord } from "@/lib/session-token";
import { getSessionUser } from "@/services/session.service";

vi.mock("@/services/session.service", () => ({ getSessionUser: vi.fn() }));

const record: SessionUserRecord = {
  name: "سارة",
  email: "sara@example.com",
  role: "USER",
  accountType: "CLIENT",
  isVerified: true,
  isBanned: false,
  deletedAt: null,
  sessionVersion: 2,
};
const token = { sub: "user-1", role: "USER" as const, sessionVersion: 2 };

// The callback gets more arguments from Auth.js than it reads.
const runJwt = (args: object) =>
  authConfig.callbacks.jwt(args as Parameters<typeof authConfig.callbacks.jwt>[0]);

beforeEach(() => {
  vi.mocked(getSessionUser).mockReset().mockResolvedValue(record);
});

describe("session token", () => {
  it("ignores the role and id sent by the browser in a session update", async () => {
    const result = await runJwt({
      token,
      trigger: "update",
      session: { role: "ADMIN", user: { id: "someone-else", role: "ADMIN" }, isVerified: true },
    });

    expect(result).toMatchObject({ sub: "user-1", role: "USER" });
  });

  it("follows the database when an admin loses the role", async () => {
    const result = await runJwt({ token: { ...token, role: "ADMIN" } });

    expect(result?.role).toBe("USER");
  });

  it.each([
    ["banned", { ...record, isBanned: true }],
    ["deleted", { ...record, deletedAt: new Date() }],
    ["revoked by a password change", { ...record, sessionVersion: 3 }],
    ["missing", null],
  ])("ends the session when the account is %s", async (_case, user) => {
    vi.mocked(getSessionUser).mockResolvedValue(user);

    expect(await runJwt({ token })).toBeNull();
  });

  it("drops admin rights while the database is unreachable", async () => {
    vi.mocked(getSessionUser).mockRejectedValue(new Error("offline"));
    vi.spyOn(console, "error").mockImplementationOnce(() => undefined);

    expect(await runJwt({ token: { ...token, role: "ADMIN" } })).toMatchObject({ role: "USER" });
  });
});
