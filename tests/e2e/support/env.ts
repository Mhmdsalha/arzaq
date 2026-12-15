import { MAIL_PORT } from "./mail-server";

const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"];

export const E2E_PORT = 3200;
export const BASE_URL = `http://localhost:${E2E_PORT}`;
export const PASSWORD = "Correct@1234";

export const accounts = {
  admin: { email: "admin@e2e.test", name: "مدير الاختبار" },
  provider: { email: "provider@e2e.test", name: "مقدم خدمة الاختبار" },
  seller: { email: "seller@e2e.test", name: "بائع الاختبار" },
} as const;

/** The tests wipe this database, so it must be local. */
export function e2eDatabaseUrl() {
  const url = process.env.E2E_DATABASE_URL;

  if (!url) {
    throw new Error("Set E2E_DATABASE_URL to a local Postgres database to run end-to-end tests.");
  }

  if (!LOCAL_HOSTS.includes(new URL(url).hostname)) {
    throw new Error("E2E_DATABASE_URL must point to a local database.");
  }

  return url;
}

/** Placeholder settings for the app under test. Mail goes to the local test mail server. */
export function serverEnv(): Record<string, string> {
  const databaseUrl = e2eDatabaseUrl();

  return {
    DATABASE_URL: databaseUrl,
    DATABASE_URL_UNPOOLED: databaseUrl,
    NEXTAUTH_SECRET: "e2e-only-secret-0123456789-0123456789",
    AUTH_SECRET: "",
    NEXTAUTH_URL: BASE_URL,
    AUTH_URL: BASE_URL,
    AUTH_TRUST_HOST: "true",
    NEXT_PUBLIC_SITE_URL: BASE_URL,
    CLOUDFLARE_ACCOUNT_ID: "e2e",
    CLOUDFLARE_R2_ACCESS_KEY_ID: "e2e",
    CLOUDFLARE_R2_SECRET_ACCESS_KEY: "e2e",
    CLOUDFLARE_R2_BUCKET_NAME: "e2e",
    CLOUDFLARE_R2_PUBLIC_URL: "https://images.example.com",
    UPSTASH_REDIS_REST_URL: "",
    UPSTASH_REDIS_REST_TOKEN: "",
    EMAIL_PROVIDER: "smtp",
    EMAIL_FROM: "Arzaq <no-reply@e2e.test>",
    SMTP_HOST: "127.0.0.1",
    SMTP_PORT: String(MAIL_PORT),
    SMTP_SECURE: "false",
    SMTP_USER: "e2e",
    SMTP_PASSWORD: "e2e",
    ADMIN_SECRET_PATH: "",
    ADMIN_ALLOWED_IPS: "",
    NEXT_TELEMETRY_DISABLED: "1",
  };
}
