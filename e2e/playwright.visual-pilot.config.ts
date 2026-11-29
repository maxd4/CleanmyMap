import { defineConfig, devices } from "@playwright/test";
import path from "node:path";
import { createRejectedCookieConsentStorageState } from "./browser-validation-consent.mjs";

const baseURL = process.env.CMM_VISUAL_PILOT_BASE_URL ?? "http://localhost:3000";
const clerkState = path.resolve("artifacts/playwright/clerk/user.json");

export default defineConfig({
  testDir: ".",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  updateSnapshots: "none",
  outputDir: "artifacts/playwright/visual-pilot",
  snapshotPathTemplate: "visual-snapshots/{arg}-{projectName}{ext}",
  reporter: "line",
  expect: { timeout: 10_000 },
  use: {
    baseURL,
    storageState: createRejectedCookieConsentStorageState(baseURL),
    trace: "retain-on-failure",
    // Successful screenshots are captured by Playwright's result lifecycle.
    screenshot: "on",
    video: "off",
    locale: "fr-FR",
    timezoneId: "Europe/Paris",
    colorScheme: "light",
    reducedMotion: "reduce",
    deviceScaleFactor: 1,
  },
  projects: [
    {
      name: "clerk-setup",
      testMatch: "global.setup.ts",
      use: { ...devices["Desktop Chrome"] },
      teardown: "clerk-teardown",
    },
    {
      name: "desktop-chromium",
      testMatch: "visual-regression-primitives.spec.ts",
      grepInvert: /@protected/,
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1 },
    },
    {
      name: "mobile-chromium",
      testMatch: "visual-regression-primitives.spec.ts",
      grepInvert: /@protected/,
      use: { ...devices["Pixel 5"], viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 },
    },
    {
      name: "desktop-chromium-authenticated",
      testMatch: "visual-regression-primitives.spec.ts",
      grep: /@protected/,
      dependencies: ["clerk-setup"],
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 960 },
        deviceScaleFactor: 1,
        storageState: clerkState,
      },
    },
    {
      name: "clerk-teardown",
      testMatch: "global.teardown.ts",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: `node ../scripts/dev/dev-with-fallback-port.mjs --port ${new URL(baseURL).port || "80"}`,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      CMM_DISABLE_DEV_AUTH_BYPASS: "1",
      // Never accept the wrapper's fallback port here, or the browser could
      // silently inspect another app.
      DEV_STRICT_PORT: "1",
      NODE_ENV: "development",
      NEXT_DIST_DIR: "../../artifacts/validation/visual-pilot-next-i3",
      DEV_CLEAR_TURBOPACK_CACHE: "1",
    },
  },
});
