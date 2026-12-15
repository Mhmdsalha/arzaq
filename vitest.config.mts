import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// next-auth imports "next/server" without an extension, which plain Node cannot resolve.
const server = { deps: { inline: ["next-auth"] } };
const alias = { "@": fileURLToPath(new URL("./src", import.meta.url)) };

// Fake values: tests must never pick up real settings from a developer's machine.
const env = {
  DATABASE_URL: process.env.TEST_DATABASE_URL ?? "postgresql://test:test@127.0.0.1:5999/none",
  DATABASE_URL_UNPOOLED: "",
  AUTH_SECRET: "",
  NEXTAUTH_SECRET: "test-only-secret-0123456789-0123456789",
  AUTH_URL: "",
  NEXTAUTH_URL: "",
  NEXT_PUBLIC_SITE_URL: "http://localhost:3000",
  CLOUDFLARE_ACCOUNT_ID: "test",
  CLOUDFLARE_R2_ACCESS_KEY_ID: "test",
  CLOUDFLARE_R2_SECRET_ACCESS_KEY: "test",
  CLOUDFLARE_R2_BUCKET_NAME: "test",
  CLOUDFLARE_R2_PUBLIC_URL: "https://images.example.com",
  CLOUDFLARE_R2_PRIVATE_BUCKET_NAME: "",
  UPSTASH_REDIS_REST_URL: "",
  UPSTASH_REDIS_REST_TOKEN: "",
  PAYMENT_BANK_ACCOUNT: "",
  PAYMENT_PAYPAL_EMAIL: "pay@example.com",
  PAYMENT_JAWAL_PAY_NUMBER: "",
  ADMIN_SECRET_PATH: "",
  ADMIN_ALLOWED_IPS: "",
};

export default defineConfig({
  test: {
    projects: [
      {
        resolve: { alias },
        test: { name: "unit", include: ["tests/unit/**/*.test.ts"], env, server },
      },
      {
        resolve: { alias },
        test: {
          name: "db",
          include: ["tests/db/**/*.test.ts"],
          env,
          server,
          globalSetup: "./tests/db/global-setup.ts",
          testTimeout: 30_000,
          // All files share one database.
          fileParallelism: false,
        },
      },
    ],
  },
});
