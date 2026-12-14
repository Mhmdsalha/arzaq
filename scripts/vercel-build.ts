import { spawnSync } from "node:child_process";

/**
 * Vercel runs this instead of "build". A production deploy applies pending migrations first,
 * so new code never runs against an old schema. If a migration fails, the build fails and the
 * previous deployment stays live. Preview deploys never touch the production schema.
 */
if (process.env.VERCEL_ENV === "production") {
  // Prisma needs this variable to exist. The app itself treats it as optional.
  process.env.DATABASE_URL_UNPOOLED ||= process.env.DATABASE_URL;
  run("prisma migrate deploy");
} else {
  console.log("Not a production deploy: skipping database migrations.");
}

run("next build");

function run(command: string) {
  const { status } = spawnSync(command, { stdio: "inherit", shell: true });

  if (status !== 0) {
    process.exit(status ?? 1);
  }
}
