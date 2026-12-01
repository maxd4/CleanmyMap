import { createClerkClient } from "@clerk/backend";
import { rmdir, unlink, readFile } from "node:fs/promises";
import { test as teardown } from "@playwright/test";
import { assertClerkDevelopmentEnvironment, resolveClerkRunArtifacts } from "./clerk-lifecycle.mjs";
import { CLERK_CLEANUP_STATUS, deleteManagedTemporaryCampaignUsers, isCampaignCleanupConfirmed, removeConfirmedManagedUserMarkers } from "./clerk-managed-user-cleanup.mjs";
import { parseClerkWorkerIdentity } from "./worker-clerk-identity.mjs";
import { loadWebEnvironment } from "./clerk-environment.mjs";

const campaignId = process.env.CMM_E2E_CLERK_CAMPAIGN_ID ?? "";
const executionId = process.env.CMM_PLAYWRIGHT_EXECUTION_ID ?? "";
const clerkArtifacts = resolveClerkRunArtifacts(campaignId);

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

  try {
    loadWebEnvironment();
  } catch {
    // Missing candidate/canonical credentials block remote cleanup; markers remain for safe retry.
  }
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
