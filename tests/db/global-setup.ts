import { execSync } from "node:child_process";

const LOCAL_HOSTS = ["localhost", "127.0.0.1", "[::1]"];

/** Creates the schema. These tests write freely, so they refuse any database that is not local. */
export default function setup() {
  const url = process.env.TEST_DATABASE_URL;

  if (!url) {
    throw new Error(
      "Set TEST_DATABASE_URL to an empty local Postgres database to run these tests.",
    );
  }

  if (!LOCAL_HOSTS.includes(new URL(url).hostname)) {
    throw new Error("TEST_DATABASE_URL must point to a local database.");
  }

  execSync("npx prisma migrate deploy", {
    env: { ...process.env, DATABASE_URL: url, DATABASE_URL_UNPOOLED: url },
    stdio: "pipe",
  });
}
