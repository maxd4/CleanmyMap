import { defineConfig, devices } from "@playwright/test";
import { createRejectedCookieConsentStorageState } from "./browser-validation-consent.mjs";

const baseURL = "http://localhost:3000";

export default defineConfig({
  testDir: ".",
  testMatch: "visual-regression-primitives.spec.ts",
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
    screenshot: "only-on-failure",
    video: "off",
    locale: "fr-FR",
    timezoneId: "Europe/Paris",
    colorScheme: "light",
    reducedMotion: "reduce",
    deviceScaleFactor: 1,
  },
  projects: [
    {
      name: "desktop-chromium",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 960 }, deviceScaleFactor: 1 },
    },
    {
      name: "mobile-chromium",
      use: { ...devices["Pixel 5"], viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 },
    },
  ],
  webServer: {
    command: "node ../scripts/dev/dev-with-fallback-port.mjs",
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      CMM_DISABLE_DEV_AUTH_BYPASS: "1",
      NODE_ENV: "development",
      NEXT_DIST_DIR: "../../artifacts/validation/visual-pilot-next",
    },
  },
});
