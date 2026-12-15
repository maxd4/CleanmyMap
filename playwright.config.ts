import path from "node:path";
import { defineConfig, devices } from "@playwright/test";
import { assertE2eCampaignAllowed } from "./scripts/ci/e2e-campaign-policy.mjs";

if (!process.argv.includes("--list")) assertE2eCampaignAllowed();
import { createRejectedCookieConsentStorageState } from "./e2e/browser-validation-consent.mjs";
import { loadWebEnvironment } from "./e2e/clerk-environment.mjs";
import { buildClerkCampaignId, resolveClerkExecutionId, resolveClerkRunArtifacts } from "./e2e/clerk-lifecycle.mjs";

const clerkEnvironmentSource = loadWebEnvironment();
console.log(`CLERK_ENV_SOURCE=${clerkEnvironmentSource.envFileSource}; keyPair=${clerkEnvironmentSource.clerkKeySource}`);
const clerkExecutionId = resolveClerkExecutionId();
process.env.CMM_PLAYWRIGHT_EXECUTION_ID = clerkExecutionId;
const clerkCampaignId = buildClerkCampaignId(clerkExecutionId);
process.env.CMM_E2E_CLERK_CAMPAIGN_ID = clerkCampaignId;
const clerkArtifacts = resolveClerkRunArtifacts(clerkCampaignId);
const playwrightRunRoot = `artifacts/playwright/results/${clerkExecutionId}`;
const playwrightReportRoot = `artifacts/playwright/report/${clerkExecutionId}`;
const playwrightArtifactBudgetReporter = [
  "./scripts/ci/playwright-artifact-budget.mjs",
  { roots: [playwrightRunRoot, playwrightReportRoot] },
];

const qaPreviewIsolation = process.env.CMM_PLAYWRIGHT_QA_PREVIEW === "1";
const baseURL = process.env.PLAYWRIGHT_BASE_URL?.trim() || (qaPreviewIsolation ? "http://127.0.0.1:3000" : "http://localhost:3000");
const parsedBaseURL = new URL(baseURL);
if (
  parsedBaseURL.protocol !== "http:" ||
  !["127.0.0.1", "localhost"].includes(parsedBaseURL.hostname) ||
  (parsedBaseURL.port && parsedBaseURL.port !== "3000") ||
  parsedBaseURL.pathname !== "/"
) {
  throw new Error(
    "PLAYWRIGHT_BASE_URL must be a local http origin on port 3000 (127.0.0.1 or localhost).",
  );
}
const baseHost = parsedBaseURL.hostname;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.PLAYWRIGHT_CI_RETRIES === "1" ? 1 : 0,
  // Clerk identities and ephemeral PostgreSQL fixtures are intentionally shared;
  // keep scenarios sequential until each domain owns independent records.
  workers: 1,
  outputDir: playwrightRunRoot,
  reporter: process.env.CI
    ? [
        ["line"],
        ["html", { open: "never", outputFolder: playwrightReportRoot }],
        ["json", { outputFile: `${playwrightRunRoot}/results.json` }],
        ["./scripts/ci/playwright-compact-diagnostics.mjs"],
        playwrightArtifactBudgetReporter,
      ]
    : [["line"], playwrightArtifactBudgetReporter],
  use: {
    baseURL,
    storageState: createRejectedCookieConsentStorageState(baseURL),
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
  },
  projects: [
    ...(qaPreviewIsolation ? [{
      name: "qa preview isolation",
      testMatch: /qa-preview-isolation\.spec\.ts/,
      use: { ...devices["Desktop Chrome"], storageState: { cookies: [], origins: [] } },
    }] : []),
    {
      name: "global setup",
      testMatch: /global\.setup\.ts/,
      teardown: "global teardown",
    },
    {
      name: "local public",
      testMatch:
        /(?:smoke-public|reports-public|ui-consistency-geometry|footer-responsive-public|navigation-ribbon-variants|network-demand-public|public-first-campaign|public-interactions-campaign-3a|public-locale-explorer-campaign-3a1|public-campaign-3b|learn-vulgarisation-browser|security-boundaries|accessibility-lighthouse-controls|personal-ai-public|annuaire-public-cleanliness|annuaire-catalog|open-data-science|funding-transparency|page-layout-fluid|formalities-interface)\.(?:spec|test)\.ts/,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "spogomi public",
      testMatch: /spogomi-navigation\.(?:spec|test)\.ts/,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "accessibility mobile",
      testMatch: /accessibility-lighthouse-controls\.(?:spec|test)\.ts/,
      use: { ...devices["Pixel 5"] },
    },
    {
      name: "local authenticated",
      testMatch: /(?:route-campaign-3c\.spec\.ts|(?:personal-ai-authenticated|mobile-header-authenticated)\.test\.ts)/,
      dependencies: ["global setup"],
      use: {
        ...devices["Desktop Chrome"],
        storageState: clerkArtifacts.authState,
      },
    },
    {
      name: "soft-gate authentication",
      testMatch: /soft-gate-authentication\.spec\.ts/,
      dependencies: ["global setup"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "onboarding authenticated",
      testMatch: /onboarding-progressive\.spec\.ts/,
      dependencies: ["global setup"],
      use: {
        ...devices["Desktop Chrome"],
        storageState: clerkArtifacts.authState,
      },
    },
    {
      name: "settings authenticated",
      testMatch: /settings-canonical\.spec\.ts/,
      dependencies: ["global setup"],
      use: {
        ...devices["Desktop Chrome"],
        storageState: clerkArtifacts.authState,
      },
    },
    {
      name: "reports authenticated",
      testMatch: /reports-authenticated\.spec\.ts/,
      dependencies: ["global setup"],
      use: {
        ...devices["Desktop Chrome"],
        storageState: clerkArtifacts.authState,
      },
    },
    {
      name: "dashboard clerk validation",
      testMatch: /dashboard-clerk-validation\.(?:spec|test)\.ts/,
      dependencies: ["global setup"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "gamification clerk acceptance",
      testMatch: /dashboard-clerk-validation\.(?:spec|test)\.ts/,
      grep: /validates gamification privacy|persists reconciliation and rules acknowledgements on ephemeral Supabase/,
      dependencies: ["global setup"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "chromium",
      testMatch: /public-first-campaign\.spec\.ts/,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "pdf export browser",
      testMatch: /pdf-export-browser-report\.(?:spec|test)\.ts/,
      use: { ...devices["Desktop Chrome"] },
    },
    // Keep each project literal so CI catalog and test matching can inspect it.
    {
      name: "compat chromium",
      testMatch: /(?:smoke-public|public-first-campaign|public-interactions-campaign-3a|reports-public|homepage-reveal|pdf-export-browser-report)\.(?:spec|test)\.ts/,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "compat firefox",
      testMatch: /(?:smoke-public|public-first-campaign|public-interactions-campaign-3a|reports-public|homepage-reveal|pdf-export-browser-report)\.(?:spec|test)\.ts/,
      use: { ...devices["Desktop Firefox"] },
    },
    {
      name: "compat webkit",
      testMatch: /(?:smoke-public|public-first-campaign|public-interactions-campaign-3a|reports-public|homepage-reveal|pdf-export-browser-report)\.(?:spec|test)\.ts/,
      use: { ...devices["Desktop Safari"] },
    },
    {
      name: "homepage chromium",
      testMatch: /homepage-reveal\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: "homepage webkit",
      testMatch: /homepage-reveal\.spec\.ts/,
      use: {
        ...devices["Desktop Safari"],
        viewport: { width: 1440, height: 900 },
      },
    },
    {
      name: "authenticated campaign",
      testMatch: /(?:authenticated-campaign|learn-sentrainer-authenticated)\.(?:spec|test)\.ts/,
      dependencies: ["global setup"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "spogomi authenticated",
      testMatch: /authenticated-spogomi\.(?:spec|test)\.ts/,
      dependencies: ["global setup"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "enterprise organization",
      testMatch: /authenticated-enterprise-(?:organization|collections)\.(?:spec|test)\.ts/,
      dependencies: ["global setup"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "security authenticated",
      testMatch: /security-authenticated-boundaries\.(?:spec|test)\.ts/,
      dependencies: ["global setup"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "messagerie authenticated",
      testMatch: /messagerie-information-architecture\.spec\.ts/,
      dependencies: ["global setup"],
      use: {
        ...devices["Desktop Chrome"],
        storageState: clerkArtifacts.authState,
      },
    },
    {
      name: "action sharing",
      testMatch: /(?:action-sharing|action-route-reference-images)\.spec\.ts|(?:action-finalization|route-reference-action-sharing)\.test\.ts/,
      dependencies: ["global setup"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "signalement campaign 2",
      testMatch: /signalement-campaign-2\.spec\.ts/,
      dependencies: ["global setup"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "public interactions campaign 3a",
      testMatch: /public-interactions-campaign-3a\.spec\.ts/,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "public locale explorer campaign 3a1",
      testMatch: /public-locale-explorer-campaign-3a1\.spec\.ts/,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "public campaign 3b",
      testMatch: /public-campaign-3b\.spec\.ts/,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "route campaign 3c",
      testMatch: /route-campaign-3c\.spec\.ts/,
      dependencies: ["global setup"],
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "personal AI authenticated",
      testMatch: /personal-ai-authenticated\.test\.ts/,
      dependencies: ["global setup"],
      use: {
        ...devices["Desktop Chrome"],
        storageState: clerkArtifacts.authState,
      },
    },
    {
      name: "global teardown",
      testMatch: /global\.teardown\.ts/,
    },
  ],
  webServer:
    process.env.PLAYWRIGHT_SKIP_WEBSERVER === "1"
      ? undefined
      : {
          command: qaPreviewIsolation
            ? "npm run qa:preview --workspace=apps/web"
            : "node scripts/dev/playwright-next-validation.mjs --profile compatibility",
          url: baseURL,
          reuseExistingServer: false,
          timeout: 120_000,
          env: {
            ...process.env,
            DEV_HOST: process.env.DEV_HOST ?? baseHost,
            DEV_STRICT_PORT: process.env.DEV_STRICT_PORT ?? "1",
            NEXT_PUBLIC_APP_URL: baseURL,
            PLAYWRIGHT_BASE_URL: baseURL,
            CMM_PLAYWRIGHT_OUTPUT_ROOTS: JSON.stringify([
              playwrightRunRoot,
              playwrightReportRoot,
            ].map((relative) => path.resolve(process.cwd(), relative))),
            CMM_DISABLE_DEV_AUTH_BYPASS: "1",
          },
        },
});
