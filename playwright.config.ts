import { defineConfig, devices } from "@playwright/test";

import { BASE_URL, E2E_PORT, serverEnv } from "./tests/e2e/support/env";

/**
 * End-to-end tests against a production build. Run `npm run build` first.
 * They use an installed browser instead of downloading one: Edge on Windows, Chrome elsewhere.
 */
export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  // The flows share one database and depend on each other's data.
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : "list",
  use: {
    ...devices["Desktop Chrome"],
    channel: process.env.E2E_BROWSER_CHANNEL ?? (process.platform === "win32" ? "msedge" : "chrome"),
    baseURL: BASE_URL,
    locale: "ar",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  webServer: {
    command: `npx next start -p ${E2E_PORT}`,
    // Not /api/health: it also checks R2, which the tests do not use.
    url: `${BASE_URL}/robots.txt`,
    env: serverEnv(),
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
