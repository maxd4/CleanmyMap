import { createClerkClient } from "@clerk/backend";
import { rmdir, unlink, readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test as teardown } from "@playwright/test";
import { assertClerkDevelopmentEnvironment, parseManagedUserMetadata, resolveClerkRunArtifacts } from "./clerk-lifecycle.mjs";
import { deleteManagedTemporaryUserIfOwned } from "./clerk-managed-user-cleanup.mjs";
import { parseClerkWorkerIdentity } from "./worker-clerk-identity.mjs";

const campaignId = process.env.CMM_E2E_CLERK_CAMPAIGN_ID ?? "";
const executionId = process.env.CMM_PLAYWRIGHT_EXECUTION_ID ?? "";
const clerkArtifacts = resolveClerkRunArtifacts(campaignId);

function parseEnvAssignment(line: string): { key: string; value: string } | null {
  let candidate = line.trimStart();
  if (candidate.startsWith("export ")) candidate = candidate.slice("export ".length);
  const separator = candidate.indexOf("=");
  if (separator <= 0) return null;
  const key = line.slice(0, line.indexOf("=")).replace(/^\s*export\s+/, "").trim();
  if (!key || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) return null;
  return { key, value: candidate.slice(separator + 1).trim() };
}

async function loadWebEnvironment(): Promise<void> {
  const envFile = path.join(process.cwd(), "apps", "web", ".env.local");
  try {
    for (const line of readFileSync(envFile, "utf8").split(/\r?\n/)) {
      const assignment = parseEnvAssignment(line);
      if (!assignment || process.env[assignment.key]) continue;
      const raw = assignment.value;
      process.env[assignment.key] = raw.length >= 2 && ((raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'")))
        ? raw.slice(1, -1)
        : raw;
    }
  } catch {
    // A missing local environment prevents remote Clerk cleanup; local artifacts remain campaign-scoped.
  }
}

teardown("delete only this campaign's managed Clerk users and artifacts", async () => {
  let identity: ReturnType<typeof parseClerkWorkerIdentity> | null = null;
  try {
    identity = parseClerkWorkerIdentity(await readFile(clerkArtifacts.runtimeUser, "utf8"), {
      expectedCampaignId: campaignId,
      expectedExecutionId: executionId,
    });
  } catch {
    // An absent, stale or foreign identity is never authority to delete a user or shared artifact.
    return;
  }

  await loadWebEnvironment();
  const secretKey = process.env.CLERK_SECRET_KEY;
  if (secretKey && identity.lifecycle === "TEMPORARY") {
    try {
      assertClerkDevelopmentEnvironment();
      const client = createClerkClient({ secretKey });
      await deleteManagedTemporaryUserIfOwned({
        client,
        markerPath: clerkArtifacts.managedUser,
        expectedRunId: identity.runId,
        expectedCampaignId: identity.campaignId,
        expectedUserId: identity.userId,
      });

      const memberMetadata = parseManagedUserMetadata(await readFile(clerkArtifacts.managedMember, "utf8").catch(() => ""));
      if (memberMetadata?.campaignId === identity.campaignId) {
        await deleteManagedTemporaryUserIfOwned({
          client,
          markerPath: clerkArtifacts.managedMember,
          expectedRunId: memberMetadata.runId,
          expectedCampaignId: identity.campaignId,
          expectedUserId: memberMetadata.userId,
        });
      }
    } catch {
      // Cleanup is best effort and remains restricted to verified temporary identities.
    }
  }

  await Promise.all([
    unlink(clerkArtifacts.managedUser).catch(() => undefined),
    unlink(clerkArtifacts.managedMember).catch(() => undefined),
    unlink(clerkArtifacts.authState).catch(() => undefined),
    unlink(clerkArtifacts.runtimeUser).catch(() => undefined),
  ]);
  await rmdir(clerkArtifacts.directory).catch(() => undefined);
});
