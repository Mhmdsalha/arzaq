import type { NextAuthConfig } from "next-auth";

import { env } from "@/lib/env";
import { applySessionUser, withoutPrivileges } from "@/lib/session-token";
import { getSessionUser } from "@/services/session.service";

export const authConfig = {
  secret: env.NEXTAUTH_SECRET,
  trustHost: true,
  session: {
    strategy: "jwt",
    maxAge: 30 * 24 * 60 * 60,
  },
  pages: {
    signIn: "/auth/login",
    error: "/auth/login",
  },
  callbacks: {
    /**
     * The database is the only source for role, account type and verification.
     * A session update from the browser can trigger a refresh, but its payload is never read.
     */
    async jwt({ token, user }) {
      if (user) {
        token.role = user.role;
        token.accountType = user.accountType;
        token.isVerified = user.isVerified;
        token.sessionVersion = user.sessionVersion;

        return token;
      }

      if (!token.sub) {
        return null;
      }

      try {
        return applySessionUser(token, await getSessionUser(token.sub));
      } catch (error) {
        console.error("Failed to refresh the session from the database", error);

        return withoutPrivileges(token);
      }
    },
    session({ session, token }) {
      if (session.user) {
        session.user.id = token.sub ?? "";
        session.user.role = token.role === "ADMIN" ? "ADMIN" : "USER";
        session.user.accountType = token.accountType === "PROVIDER" ? "PROVIDER" : "CLIENT";
        session.user.isVerified = token.isVerified === true;
      }

      return session;
    },
    redirect({ url, baseUrl }) {
      if (url.startsWith("/")) {
        return `${baseUrl}${url}`;
      }

      try {
        if (new URL(url).origin === baseUrl) {
          return url;
        }
      } catch {
        return baseUrl;
      }

      return baseUrl;
    },
  },
  providers: [],
} satisfies NextAuthConfig;
