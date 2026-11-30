import { createClerkClient } from "@clerk/backend";
import { clerk, clerkSetup } from "@clerk/testing/playwright";
import { test as setup } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  assertClerkDevelopmentEnvironment,
  buildE2EPublicMetadata,
  buildTemporaryEmail,
  CLERK_LIFECYCLE,
  createTemporaryMetadata,
  isOwnedTemporaryUser,
  resolveClerkRunArtifacts,
  resolveClerkLifecycle,
} from "./clerk-lifecycle.mjs";

setup.describe.configure({ mode: "serial" });

const clerkArtifacts = resolveClerkRunArtifacts();
const authDirectory = clerkArtifacts.directory;
const authFile = clerkArtifacts.authState;
const managedUserFile = clerkArtifacts.managedUser;

function parseEnvAssignment(line: string): { key: string; value: string } | null {
  let candidate = line.trimStart();
  if (candidate.startsWith("export ")) candidate = candidate.slice("export ".length);
  const separator = candidate.indexOf("=");
  if (separator <= 0) return null;
  const key = candidate.slice(0, separator).trim();
  if (!key || [...key].some((character, index) => !(index === 0 ? /[A-Za-z_]/ : /[A-Za-z0-9_]/).test(character))) return null;
  return { key, value: candidate.slice(separator + 1).trim() };
}

function loadWebEnvironment(): void {
  const envFile = path.join(process.cwd(), "apps", "web", ".env.local");
  let contents: string;
  try {
    contents = readFileSync(envFile, "utf8");
  } catch {
    throw new Error("apps/web/.env.local is required for the official Clerk E2E harness.");
  }
  for (const line of contents.split(/\r?\n/)) {
    const assignment = parseEnvAssignment(line);
    if (!assignment || process.env[assignment.key]) continue;
    const rawValue = assignment.value;
    process.env[assignment.key] = rawValue.length >= 2 && ((rawValue.startsWith('"') && rawValue.endsWith('"')) || (rawValue.startsWith("'") && rawValue.endsWith("'")))
      ? rawValue.slice(1, -1)
      : rawValue;
  }
}

setup("global setup", async () => {
  const clerkSetupStartedAt = performance.now();
  loadWebEnvironment();
  assertClerkDevelopmentEnvironment();
  await clerkSetup({ dotenv: false });

  const secretKey = process.env.CLERK_SECRET_KEY!;

  const client = createClerkClient({ secretKey });
  await mkdir(authDirectory, { recursive: true });

  const configuredEmail = process.env.E2E_CLERK_USER_EMAIL?.trim();
  const lifecycle = resolveClerkLifecycle({ configuredEmail });
  const campaignId = process.env.CMM_E2E_CLERK_CAMPAIGN_ID!;
  const executionId = process.env.CMM_PLAYWRIGHT_EXECUTION_ID!;
  const runId = campaignId;
  const email = configuredEmail || buildTemporaryEmail(runId);
  let userId: string;

  const existing = await client.users.getUserList({ emailAddress: [email] });
  if (existing.data.length > 0) {
    userId = existing.data[0].id;
    if (lifecycle === CLERK_LIFECYCLE.TEMPORARY && !isOwnedTemporaryUser(
      createTemporaryMetadata({ userId, runId, campaignId }),
      existing.data[0],
      { expectedRunId: runId, expectedCampaignId: campaignId },
    )) {
      throw new Error("The temporary Clerk email is already owned by a different campaign.");
    }
    await client.users.updateUserMetadata(userId, {
      publicMetadata: buildE2EPublicMetadata(
        existing.data[0].publicMetadata ?? {}, lifecycle,
        lifecycle === CLERK_LIFECYCLE.TEMPORARY, runId, campaignId,
      ),
    });
  } else {
    const user = await client.users.createUser({
      emailAddress: [email],
      firstName: "CleanMyMap",
      lastName: "E2E",
      skipPasswordRequirement: true,
      publicMetadata: {
        ...buildE2EPublicMetadata(
          {},
          lifecycle,
          lifecycle === CLERK_LIFECYCLE.TEMPORARY,
          runId,
          campaignId,
        ),
        profileSetupCompleted: true,
        profileSetupVersion: 2,
      },
    });
    userId = user.id;
    if (lifecycle === CLERK_LIFECYCLE.TEMPORARY) {
      await writeFile(
        managedUserFile,
        JSON.stringify(createTemporaryMetadata({ userId, runId, campaignId })),
        { encoding: "utf8", mode: 0o600, flag: "wx" },
      );
    }
  }
  process.env.E2E_CLERK_USER_EMAIL = email;
  process.env.E2E_CLERK_USER_ID = userId;
  await writeFile(clerkArtifacts.runtimeUser, JSON.stringify({
    schemaVersion: 2,
    userId,
    email,
    lifecycle,
    runId,
    campaignId,
    executionId,
  }), { encoding: "utf8", mode: 0o600, flag: "wx" });
  console.log(`CLERK_IDENTITY_SETUP_DURATION_MS=${Math.round(performance.now() - clerkSetupStartedAt)}`);
});

const authFileForTests = authFile;

setup("authenticate and save official Clerk state", async ({ page }) => {
  const clerkSignInStartedAt = performance.now();
  await page.goto("/");
  await clerk.signIn({
    page,
    emailAddress: process.env.E2E_CLERK_USER_EMAIL!,
  });

  await page.waitForFunction(() => {
    const clerk = (window as Window & {
      Clerk?: { loaded?: boolean; user?: { id?: string } | null; session?: { id?: string; status?: string } | null };
    }).Clerk;
    return Boolean(clerk?.loaded && clerk.user?.id && clerk.session?.id && clerk.session.status === "active");
  });

  // This is a server-authenticated surface. Its main element is rendered only
  // after getSafeAuthSession has resolved a real userId; the anonymous preview
  // is deliberately not accepted as setup evidence.
  const dashboardRequests: Array<{ cookieNames: string[]; authorizationPresent: boolean }> = [];
  page.on("request", (request) => {
    if (new URL(request.url()).pathname !== "/dashboard") return;
    void request.allHeaders().then((headers) => {
      const cookieNames = (headers.cookie ?? "")
        .split(";")
        .map((cookie) => cookie.split("=", 1)[0]?.trim())
        .filter((name): name is string => Boolean(name));
      dashboardRequests.push({ cookieNames, authorizationPresent: Boolean(headers.authorization) });
    });
  });
  const dashboardResponse = await page.goto("/dashboard");
  await page.locator("body").waitFor();
  const serverSurface = await page.locator("main[data-display-mode]").count();
  const authGateVisible = await page.locator("[data-auth-gate-card]").count() > 0;
  const contextCookieNames = (await page.context().cookies(page.url())).map((cookie) => cookie.name);
  const browserSession = await page.evaluate(() => {
    const clerk = (window as Window & {
      Clerk?: { loaded?: boolean; user?: { id?: string } | null; session?: { id?: string; status?: string } | null };
    }).Clerk;
    return {
      loaded: Boolean(clerk?.loaded),
      userPresent: Boolean(clerk?.user?.id),
      sessionActive: clerk?.session?.status === "active",
    };
  });
  const serverAuthEvidence = {
    responseStatus: dashboardResponse?.status() ?? null,
    responsePath: dashboardResponse ? new URL(dashboardResponse.url()).pathname : null,
    browserPath: new URL(page.url()).pathname,
    browserSession,
    serverSurface,
    authGateVisible,
    contextCookieNames,
    dashboardRequests,
  };
  if (serverSurface !== 1 || authGateVisible || serverAuthEvidence.browserPath.startsWith("/sign-in")) {
    throw new Error(`Clerk Development session did not reach the server-authenticated Dashboard: ${JSON.stringify(serverAuthEvidence)}`);
  }
  await page.context().storageState({ path: authFileForTests });
  console.log(`CLERK_SERVER_AUTH_PROOF=${JSON.stringify(serverAuthEvidence)}`);
  console.log(`CLERK_SESSION_SETUP_DURATION_MS=${Math.round(performance.now() - clerkSignInStartedAt)}`);
});
