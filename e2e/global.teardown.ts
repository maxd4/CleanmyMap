import { createClerkClient } from "@clerk/backend";
import { rmdir, unlink, readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test as teardown } from "@playwright/test";
import { assertClerkDevelopmentEnvironment, resolveClerkRunArtifacts } from "./clerk-lifecycle.mjs";
import { CLERK_CLEANUP_STATUS, deleteManagedTemporaryCampaignUsers, isCampaignCleanupConfirmed, removeConfirmedManagedUserMarkers } from "./clerk-managed-user-cleanup.mjs";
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

  if (identity.lifecycle !== "TEMPORARY") {
    // Persistent development identities are never sent to the delete API.
    await Promise.all([
      unlink(clerkArtifacts.authState).catch(() => undefined),
      unlink(clerkArtifacts.runtimeUser).catch(() => undefined),
    ]);
    await rmdir(clerkArtifacts.directory).catch(() => undefined);
    return;
  }

  await loadWebEnvironment();
  let cleanup: {
    managedUser: { status: string };
    managedMember: { status: string } | null;
  } = {
    managedUser: { status: CLERK_CLEANUP_STATUS.CLEANUP_BLOCKED },
    managedMember: null,
  };
  try {
    const secretKey = process.env.CLERK_SECRET_KEY;
    if (!secretKey) throw new Error("Clerk Development credentials are unavailable.");
    assertClerkDevelopmentEnvironment();
    const client = createClerkClient({ secretKey });
    cleanup = await deleteManagedTemporaryCampaignUsers({
      client,
      userMarkerPath: clerkArtifacts.managedUser,
      memberMarkerPath: clerkArtifacts.managedMember,
      expectedRunId: identity.runId,
      expectedCampaignId: identity.campaignId,
      expectedUserId: identity.userId,
    });
  } catch {
    // Keep campaign markers and report a non-secret status so cleanup can be retried.
  }

  console.log(`CLERK_TEMPORARY_CLEANUP_MANAGED_USER=${cleanup.managedUser.status}`);
  if (cleanup.managedMember) console.log(`CLERK_TEMPORARY_CLEANUP_MANAGED_MEMBER=${cleanup.managedMember.status}`);
  await removeConfirmedManagedUserMarkers({
    userMarkerPath: clerkArtifacts.managedUser,
    memberMarkerPath: clerkArtifacts.managedMember,
    results: cleanup,
  });
  await unlink(clerkArtifacts.authState).catch(() => undefined);

  if (isCampaignCleanupConfirmed(cleanup)) {
    await unlink(clerkArtifacts.runtimeUser).catch(() => undefined);
    await rmdir(clerkArtifacts.directory).catch(() => undefined);
    return;
  }
  const statuses = [cleanup.managedUser, ...(cleanup.managedMember ? [cleanup.managedMember] : [])].map((result) => result.status);
  throw new Error(`Temporary Clerk cleanup remains recoverable: ${statuses.join(",")}.`);
});
