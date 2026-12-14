import { NextRequest } from "next/server";
import { encode } from "next-auth/jwt";
import { describe, expect, it } from "vitest";

import proxy from "@/proxy";

const COOKIE = "authjs.session-token";

async function request(path: string, token?: object, init?: { method: string; origin?: string }) {
  const headers = new Headers({ host: "localhost:3000" });

  if (init?.origin) {
    headers.set("origin", init.origin);
  }

  if (token) {
    const value = await encode({
      token,
      secret: process.env.NEXTAUTH_SECRET!,
      salt: COOKIE,
    });
    headers.set("cookie", `${COOKIE}=${value}`);
  }

  return proxy(new NextRequest(`http://localhost:3000${path}`, { method: init?.method, headers }));
}

describe("proxy", () => {
  it("gives every page its own script nonce and allows no inline scripts", async () => {
    const policies = await Promise.all([request("/"), request("/")]).then((responses) =>
      responses.map((response) => response.headers.get("Content-Security-Policy") ?? ""),
    );
    const scripts = policies.map((policy) => policy.match(/script-src [^;]+/)?.[0] ?? "");

    expect(scripts[0]).toMatch(/'nonce-[^']+' 'strict-dynamic'/);
    expect(scripts[0]).not.toContain("unsafe-inline");
    expect(scripts[0]).not.toContain("unsafe-eval");
    expect(scripts[0]).not.toBe(scripts[1]);
    expect(policies[0]).toContain("img-src 'self' data: blob: https://images.example.com ");
  });

  it("hides the admin area from everyone except admins", async () => {
    expect((await request("/admin")).status).toBe(404);
    expect((await request("/admin/users", { sub: "1", role: "USER" })).status).toBe(404);
    expect((await request("/admin", { sub: "1", role: "ADMIN" })).status).toBe(200);
  });

  it("sends visitors to the login page and remembers where they were going", async () => {
    const response = await request("/dashboard/jobs?page=2");

    expect(response.headers.get("location")).toBe(
      "http://localhost:3000/auth/login?callbackUrl=%2Fdashboard%2Fjobs%3Fpage%3D2",
    );
  });

  it("refuses API writes that come from another site", async () => {
    const foreign = { method: "POST", origin: "https://evil.example" };
    const own = { method: "POST", origin: "http://localhost:3000" };

    expect((await request("/api/upload/avatar", undefined, foreign)).status).toBe(403);
    expect((await request("/api/upload/avatar", undefined, own)).status).toBe(200);
  });

  it("limits API calls per account, so one account does not block its neighbours", async () => {
    const statuses: number[] = [];

    for (let call = 0; call < 121; call += 1) {
      statuses.push((await request("/api/jobs", { sub: "busy" })).status);
    }

    expect(statuses.slice(0, 120).every((status) => status === 200)).toBe(true);
    expect(statuses[120]).toBe(429);
    expect((await request("/api/jobs", { sub: "neighbour" })).status).toBe(200);
  });
});
