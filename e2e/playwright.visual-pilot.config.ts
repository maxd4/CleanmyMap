import { defineConfig, devices } from "@playwright/test";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { assertE2eCampaignAllowed } from "../scripts/ci/e2e-campaign-policy.mjs";
import { createRejectedCookieConsentStorageState } from "./browser-validation-consent.mjs";
import { loadWebEnvironment } from "./clerk-environment.mjs";
import { buildClerkCampaignId, resolveClerkExecutionId, resolveClerkRunArtifacts } from "./clerk-lifecycle.mjs";

if (!process.argv.includes("--list")) assertE2eCampaignAllowed();
const clerkEnvironmentSource = loadWebEnvironment();
console.log(`CLERK_ENV_SOURCE=${clerkEnvironmentSource.envFileSource}; keyPair=${clerkEnvironmentSource.clerkKeySource}`);
const baseURL = process.env.CMM_VISUAL_PILOT_BASE_URL ?? "http://localhost:3000";
const runtimeSha = execFileSync("git", ["rev-parse", "--verify", "HEAD"], { encoding: "utf8" }).trim();
if (!/^[0-9a-f]{40}$/i.test(runtimeSha)) throw new Error("Visual pilot server requires an exact Git HEAD SHA.");
const executionId = resolveClerkExecutionId();
process.env.CMM_PLAYWRIGHT_EXECUTION_ID = executionId;
const clerkCampaignId = buildClerkCampaignId(executionId);
process.env.CMM_E2E_CLERK_CAMPAIGN_ID = clerkCampaignId;
const clerkState = path.resolve(resolveClerkRunArtifacts(clerkCampaignId).authState);
const webServerProfile = `visual-pilot-${runtimeSha}`;

export default defineConfig({
  testDir: ".",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  updateSnapshots: "none",
  outputDir: "artifacts/playwright/visual-pilot",
  snapshotPathTemplate: "visual-snapshots/{arg}-{projectName}{ext}",
  reporter: [
    ["line"],
    ["../scripts/ci/playwright-compact-diagnostics.mjs", {
      i3EvidenceDirectory: "artifacts/validation/design-system-i3",
      executionId,
    }],
  ],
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
    command: `node ../scripts/dev/playwright-next-validation.mjs --profile ${webServerProfile} --port ${new URL(baseURL).port || "80"}`,
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      CMM_DISABLE_DEV_AUTH_BYPASS: "1",
      // Never accept the wrapper's fallback port here, or the browser could
      // silently inspect another app.
      DEV_STRICT_PORT: "1",
      NODE_ENV: "development",
      DEV_CLEAR_TURBOPACK_CACHE: "1",
    },
  },
});
