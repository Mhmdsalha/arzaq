import NextAuth, { CredentialsSignin } from "next-auth";
import Credentials from "next-auth/providers/credentials";

import { authConfig } from "@/lib/auth.config";
import { getRequestIp } from "@/lib/getClientIdentifier";
import { sanitizeText } from "@/lib/sanitize";
import { loginSchema } from "@/schemas/auth.schema";
import { authenticateCredentials } from "@/services/login.service";

const LOCKED_PREFIX = "locked:";

class LoginLockedError extends CredentialsSignin {
  constructor(retryAfterMinutes: number) {
    super();
    this.code = `${LOCKED_PREFIX}${retryAfterMinutes}`;
  }
}

/** Minutes to wait when the login was refused because of too many attempts, otherwise null. */
export function getLockoutMinutes(error: unknown): number | null {
  if (!(error instanceof CredentialsSignin) || !error.code.startsWith(LOCKED_PREFIX)) {
    return null;
  }

  return Number(error.code.slice(LOCKED_PREFIX.length)) || 15;
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  providers: [
    Credentials({
      credentials: {
        identifier: { label: "البريد أو الجوال", type: "text" },
        password: { label: "كلمة المرور", type: "password" },
      },
      async authorize(credentials, request) {
        const parsed = loginSchema.safeParse(credentials);

        if (!parsed.success) {
          return null;
        }

        const result = await authenticateCredentials(
          sanitizeText(parsed.data.identifier),
          parsed.data.password,
          getRequestIp(request.headers),
        );

        if (!result.ok) {
          if (result.reason === "locked") {
            throw new LoginLockedError(result.retryAfterMinutes);
          }

          return null;
        }

        const { user } = result;

        return {
          id: user.id,
          name: user.name,
          email: user.email,
          role: user.role,
          accountType: user.accountType,
          isVerified: user.isVerified,
          sessionVersion: user.sessionVersion,
        };
      },
    }),
  ],
});
