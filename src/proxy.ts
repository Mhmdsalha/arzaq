import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";

import { buildContentSecurityPolicy } from "@/lib/content-security-policy";
import { incrementCounter } from "@/lib/counterStore";
import { env } from "@/lib/env";
import { getRequestIp } from "@/lib/getClientIdentifier";
import { getAuthRedirect } from "@/lib/redirects";

type SessionToken = {
  sub?: string;
  role?: "USER" | "ADMIN";
  accountType?: "CLIENT" | "PROVIDER";
};

// Signed-in people are counted by account. Visitors are counted by address, with a higher limit,
// because many people in Gaza share one public IP.
const API_USER_LIMIT = 120;
const API_IP_LIMIT = 300;
const API_RATE_WINDOW_SECONDS = 60;

export default async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  const token = await getSessionToken(request);

  if (pathname.startsWith("/api/")) {
    if (isMutatingRequest(request) && !isAllowedApiOrigin(request)) {
      return NextResponse.json({ error: "طلب غير مصرح به" }, { status: 403 });
    }

    return (await enforceApiRateLimit(request, token?.sub)) ?? NextResponse.next();
  }

  const page = createPageResponder(request);
  const isAuthenticated = Boolean(token);
  const isAdmin = token?.role === "ADMIN";
  const accountType = token?.accountType === "PROVIDER" ? "PROVIDER" : "CLIENT";
  const currentPath = `${pathname}${request.nextUrl.search}`;
  const secretAdminPrefix = getSecretAdminPrefix();
  const isSecretAdminPath = Boolean(
    secretAdminPrefix && (pathname === secretAdminPrefix || pathname.startsWith(`${secretAdminPrefix}/`)),
  );

  if (isSecretAdminPath) {
    if (!isAllowedAdminIp(request) || !isAdmin) {
      return page.notFound();
    }

    return page.rewrite(
      `/admin${pathname.slice(secretAdminPrefix!.length)}${request.nextUrl.search}`,
    );
  }

  if (pathname.startsWith("/admin")) {
    if (secretAdminPrefix || !isAllowedAdminIp(request) || !isAdmin) {
      return page.notFound();
    }
  }

  if (pathname.startsWith("/dashboard") && !isAuthenticated) {
    return NextResponse.redirect(new URL(getAuthRedirect(currentPath), request.url));
  }

  if (isAuthenticated && accountType === "CLIENT" && pathname === "/dashboard/offers") {
    return NextResponse.redirect(new URL("/dashboard?error=client_cannot_offer", request.url));
  }

  if (isAuthenticated && accountType === "PROVIDER" && pathname.startsWith("/dashboard/jobs")) {
    return NextResponse.redirect(new URL("/dashboard?error=provider_cannot_post", request.url));
  }

  return page.next();
}

/** Builds page responses that carry a fresh script nonce, for the browser and for the renderer. */
function createPageResponder(request: NextRequest) {
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const policy = buildContentSecurityPolicy({
    nonce,
    imageOrigin: new URL(env.CLOUDFLARE_R2_PUBLIC_URL).origin,
    isDevelopment: process.env.NODE_ENV === "development",
  });
  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", policy);

  const withPolicy = (response: NextResponse) => {
    response.headers.set("Content-Security-Policy", policy);

    return response;
  };

  return {
    next: () => withPolicy(NextResponse.next({ request: { headers } })),
    rewrite: (path: string) =>
      withPolicy(NextResponse.rewrite(new URL(path, request.url), { request: { headers } })),
    notFound: () =>
      withPolicy(
        NextResponse.rewrite(new URL("/not-found", request.url), {
          status: 404,
          request: { headers },
        }),
      ),
  };
}

function isMutatingRequest(request: NextRequest) {
  return ["POST", "PUT", "PATCH", "DELETE"].includes(request.method);
}

function isAllowedApiOrigin(request: NextRequest) {
  const origin = request.headers.get("origin");

  if (!origin) {
    return true;
  }

  try {
    const originUrl = new URL(origin);
    const siteUrl = env.NEXT_PUBLIC_SITE_URL
      ? new URL(env.NEXT_PUBLIC_SITE_URL)
      : null;
    const requestHost = request.headers.get("host");

    return (
      originUrl.host === requestHost ||
      Boolean(siteUrl && originUrl.origin === siteUrl.origin)
    );
  } catch {
    return false;
  }
}

async function getSessionToken(request: NextRequest) {
  const secret = env.NEXTAUTH_SECRET;
  const cookieNames = [
    "__Secure-authjs.session-token",
    "authjs.session-token",
    "__Secure-next-auth.session-token",
    "next-auth.session-token",
  ];

  try {
    for (const cookieName of cookieNames) {
      const token = (await getToken({
        req: request,
        secret,
        cookieName,
      })) as SessionToken | null;

      if (token) {
        return token;
      }
    }

    return null;
  } catch {
    return null;
  }
}

function getAllowedAdminIps() {
  return (env.ADMIN_ALLOWED_IPS ?? "")
    .split(",")
    .map((ip) => ip.trim())
    .filter(Boolean);
}

function getSecretAdminPrefix() {
  const secretPath = env.ADMIN_SECRET_PATH?.trim();

  return secretPath ? `/control-${secretPath}` : null;
}

function isAllowedAdminIp(request: NextRequest) {
  const allowedIps = getAllowedAdminIps();

  if (allowedIps.length === 0) {
    return true;
  }

  return allowedIps.includes(getRequestIp(request.headers));
}

async function enforceApiRateLimit(request: NextRequest, userId: string | undefined) {
  const limit = userId ? API_USER_LIMIT : API_IP_LIMIT;
  const { count, ttlSeconds } = await incrementCounter(
    `arzaq:api-rate:${userId ? `user:${userId}` : `ip:${getRequestIp(request.headers)}`}`,
    API_RATE_WINDOW_SECONDS,
  );

  if (count <= limit) {
    return null;
  }

  return NextResponse.json(
    { error: "طلبات كثيرة جداً، حاول لاحقاً" },
    {
      status: 429,
      headers: {
        "Retry-After": String(ttlSeconds),
        "X-RateLimit-Limit": String(limit),
        "X-RateLimit-Remaining": "0",
        "X-RateLimit-Reset": String(Math.floor(Date.now() / 1000) + ttlSeconds),
      },
    },
  );
}

export const config = {
  matcher: ["/((?!api/auth|_next/static|_next/image|favicon.ico).*)"],
};
