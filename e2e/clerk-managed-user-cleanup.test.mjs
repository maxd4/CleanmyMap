import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildClerkCampaignId, createTemporaryMetadata, resolveClerkRunArtifacts, TEMPORARY_OWNER } from "./clerk-lifecycle.mjs";
import { deleteManagedTemporaryUserIfOwned } from "./clerk-managed-user-cleanup.mjs";

test("concurrent Clerk campaigns delete only their own temporary user and artifacts", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "cmm-clerk-campaigns-"));
  const campaignA = buildClerkCampaignId("gh-100-a1", "11111111-1111-4111-8111-111111111111");
  const campaignB = buildClerkCampaignId("gh-100-a1", "22222222-2222-4222-8222-222222222222");
  const filesA = resolveClerkRunArtifacts(campaignA, root);
  const filesB = resolveClerkRunArtifacts(campaignB, root);
  const userA = { id: "user_a", publicMetadata: { cleanmymapE2E: true, cleanmymapOwner: TEMPORARY_OWNER, cleanmymapLifecycle: "TEMPORARY", cleanmymapRunId: "run-a", cleanmymapCampaignId: campaignA }, emailAddresses: [{ emailAddress: "cmm-e2e-run-a+clerk_test@example.com" }] };
  const userB = { id: "user_b", publicMetadata: { cleanmymapE2E: true, cleanmymapOwner: TEMPORARY_OWNER, cleanmymapLifecycle: "TEMPORARY", cleanmymapRunId: "run-b", cleanmymapCampaignId: campaignB }, emailAddresses: [{ emailAddress: "cmm-e2e-run-b+clerk_test@example.com" }] };
  const permanent = { id: "user_permanent", publicMetadata: { cleanmymapE2E: true, cleanmymapLifecycle: "PERSISTENT_DEVELOPMENT" }, emailAddresses: [{ emailAddress: "permanent@example.com" }] };
  const users = new Map([[userA.id, userA], [userB.id, userB], [permanent.id, permanent]]);
  const deleted = [];
  const client = { users: { getUser: async (id) => users.get(id) ?? null, deleteUser: async (id) => { deleted.push(id); users.delete(id); } } };

  try {
    await Promise.all([filesA, filesB].map((files) => mkdir(files.directory, { recursive: true })));
    await Promise.all([
      writeFile(filesA.managedUser, JSON.stringify(createTemporaryMetadata({ userId: userA.id, runId: "run-a", campaignId: campaignA })), { flag: "wx" }),
      writeFile(filesB.managedUser, JSON.stringify(createTemporaryMetadata({ userId: userB.id, runId: "run-b", campaignId: campaignB })), { flag: "wx" }),
      writeFile(filesA.runtimeUser, "campaign-a", { flag: "wx" }),
      writeFile(filesB.runtimeUser, "campaign-b", { flag: "wx" }),
      writeFile(filesA.authState, "state-a", { flag: "wx" }),
      writeFile(filesB.authState, "state-b", { flag: "wx" }),
    ]);
    const [cleanupA, cleanupB, crossCleanup] = await Promise.all([
      deleteManagedTemporaryUserIfOwned({ client, markerPath: filesA.managedUser, expectedRunId: "run-a", expectedCampaignId: campaignA, expectedUserId: userA.id }),
      deleteManagedTemporaryUserIfOwned({ client, markerPath: filesB.managedUser, expectedRunId: "run-b", expectedCampaignId: campaignB, expectedUserId: userB.id }),
      deleteManagedTemporaryUserIfOwned({ client, markerPath: filesA.managedUser, expectedRunId: "run-b", expectedCampaignId: campaignB, expectedUserId: userB.id }),
    ]);
    assert.deepEqual([cleanupA, cleanupB, crossCleanup], [true, true, false]);
    assert.deepEqual(deleted.sort(), [userA.id, userB.id]);
    assert.equal(users.has(permanent.id), true);
    assert.equal(await readFile(filesA.authState, "utf8"), "state-a");
    assert.equal(await readFile(filesB.authState, "utf8"), "state-b");
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("cleanup rejects stale, foreign and mismatched ownership markers", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "cmm-clerk-stale-"));
  const campaignId = buildClerkCampaignId("local-test", "33333333-3333-4333-8333-333333333333");
  const files = resolveClerkRunArtifacts(campaignId, root);
  const user = { id: "user_a", publicMetadata: { cleanmymapE2E: true, cleanmymapOwner: TEMPORARY_OWNER, cleanmymapLifecycle: "TEMPORARY", cleanmymapRunId: "run-current", cleanmymapCampaignId: campaignId }, emailAddresses: [{ emailAddress: "cmm-e2e-run-current+clerk_test@example.com" }] };
  let deleteCount = 0;
  const client = { users: { getUser: async () => user, deleteUser: async () => { deleteCount += 1; } } };
  try {
    await mkdir(files.directory, { recursive: true });
    await writeFile(files.managedUser, JSON.stringify(createTemporaryMetadata({ userId: user.id, runId: "run-old", campaignId })));
    assert.equal(await deleteManagedTemporaryUserIfOwned({ client, markerPath: files.managedUser, expectedRunId: "run-current", expectedCampaignId: campaignId, expectedUserId: user.id }), false);
    assert.equal(await deleteManagedTemporaryUserIfOwned({ client, markerPath: files.managedUser, expectedRunId: "run-old", expectedCampaignId: campaignId, expectedUserId: "foreign-user" }), false);
    assert.equal(deleteCount, 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
