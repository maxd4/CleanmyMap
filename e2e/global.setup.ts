import { createClerkClient } from "@clerk/backend";
import { clerk, clerkSetup } from "@clerk/testing/playwright";
import { test as setup } from "@playwright/test";
import { mkdir, readFile, unlink, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  assertClerkDevelopmentEnvironment,
  buildE2EPublicMetadata,
  buildTemporaryEmail,
  buildTemporaryRunId,
  CLERK_LIFECYCLE,
  createTemporaryMetadata,
  isOwnedTemporaryUser,
  parseManagedUserMetadata,
  resolveClerkLifecycle,
} from "./clerk-lifecycle.mjs";
import { CLERK_WORKER_IDENTITY_FILE } from "./worker-clerk-identity.mjs";

setup.describe.configure({ mode: "serial" });

const authDirectory = path.join(process.cwd(), "artifacts", "playwright", "clerk");
const authFile = path.join(authDirectory, "user.json");
const managedUserFile = path.join(authDirectory, "managed-user.json");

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

async function deleteManagedTemporaryUserIfPresent(client: ReturnType<typeof createClerkClient>): Promise<void> {
  try {
    const raw = await readFile(managedUserFile, "utf8");
    const metadata = parseManagedUserMetadata(raw);
    if (metadata) {
      const user = await client.users.getUser(metadata.userId).catch(() => null);
      if (isOwnedTemporaryUser(metadata, user)) {
        await client.users.deleteUser(metadata.userId);
      }
    }
  } catch {
    // A stale marker or already deleted temporary user must not block a fresh setup.
  } finally {
    await unlink(managedUserFile).catch(() => undefined);
    await unlink(authFile).catch(() => undefined);
    await unlink(path.join(process.cwd(), CLERK_WORKER_IDENTITY_FILE)).catch(() => undefined);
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
  await deleteManagedTemporaryUserIfPresent(client);

  const configuredEmail = process.env.E2E_CLERK_USER_EMAIL?.trim();
  const lifecycle = resolveClerkLifecycle({ configuredEmail });
  const runId = buildTemporaryRunId();
  const email = configuredEmail || buildTemporaryEmail(runId);
  let userId: string;

  const existing = await client.users.getUserList({ emailAddress: [email] });
  if (existing.data.length > 0) {
    userId = existing.data[0].id;
    await client.users.updateUserMetadata(userId, {
      publicMetadata: buildE2EPublicMetadata(existing.data[0].publicMetadata ?? {}, lifecycle),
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
        ),
        profileSetupCompleted: true,
        profileSetupVersion: 2,
      },
    });
    userId = user.id;
    if (lifecycle === CLERK_LIFECYCLE.TEMPORARY) {
      await writeFile(
        managedUserFile,
        JSON.stringify(createTemporaryMetadata({ userId, runId })),
        { encoding: "utf8", mode: 0o600 },
      );
    }
  }
  process.env.E2E_CLERK_USER_EMAIL = email;
  process.env.E2E_CLERK_USER_ID = userId;
  await writeFile(path.join(process.cwd(), CLERK_WORKER_IDENTITY_FILE), JSON.stringify({
    schemaVersion: 1,
    userId,
    email,
    lifecycle,
  }), { encoding: "utf8", mode: 0o600 });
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
