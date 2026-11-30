import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { buildClerkCampaignId, createTemporaryMetadata, resolveClerkRunArtifacts, TEMPORARY_OWNER } from "./clerk-lifecycle.mjs";
import {
  CLERK_CLEANUP_STATUS,
  deleteManagedTemporaryUserIfOwned,
  isCampaignCleanupConfirmed,
  removeConfirmedManagedUserMarkers,
} from "./clerk-managed-user-cleanup.mjs";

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
    assert.deepEqual([cleanupA.status, cleanupB.status, crossCleanup.status], [
      CLERK_CLEANUP_STATUS.DELETE_CONFIRMED,
      CLERK_CLEANUP_STATUS.DELETE_CONFIRMED,
      CLERK_CLEANUP_STATUS.OWNERSHIP_REFUSED,
    ]);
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
    assert.equal((await deleteManagedTemporaryUserIfOwned({ client, markerPath: files.managedUser, expectedRunId: "run-current", expectedCampaignId: campaignId, expectedUserId: user.id })).status, CLERK_CLEANUP_STATUS.OWNERSHIP_REFUSED);
    assert.equal((await deleteManagedTemporaryUserIfOwned({ client, markerPath: files.managedUser, expectedRunId: "run-old", expectedCampaignId: campaignId, expectedUserId: "foreign-user" })).status, CLERK_CLEANUP_STATUS.OWNERSHIP_REFUSED);
    assert.equal(deleteCount, 0);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("cleanup distinguishes confirmed deletion, already absent, ownership refusal and Clerk API errors", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "cmm-clerk-cleanup-status-"));
  const campaignId = buildClerkCampaignId("local-status-test", "44444444-4444-4444-8444-444444444444");
  const files = resolveClerkRunArtifacts(campaignId, root);
  const user = { id: "user_status", publicMetadata: { cleanmymapE2E: true, cleanmymapOwner: TEMPORARY_OWNER, cleanmymapLifecycle: "TEMPORARY", cleanmymapRunId: "run-status", cleanmymapCampaignId: campaignId }, emailAddresses: [{ emailAddress: "cmm-e2e-run-status+clerk_test@example.com" }] };
  const options = { markerPath: files.managedUser, expectedRunId: "run-status", expectedCampaignId: campaignId, expectedUserId: user.id };
  const clientFor = (overrides = {}) => ({ users: { getUser: async () => user, deleteUser: async () => undefined, ...overrides } });
  const notFound = Object.assign(new Error("not found"), { status: 404 });

  try {
    await mkdir(files.directory, { recursive: true });
    await writeFile(files.managedUser, JSON.stringify(createTemporaryMetadata({ userId: user.id, runId: "run-status", campaignId })));
    assert.equal((await deleteManagedTemporaryUserIfOwned({ client: clientFor(), ...options })).status, CLERK_CLEANUP_STATUS.DELETE_CONFIRMED);
    assert.equal((await deleteManagedTemporaryUserIfOwned({ client: clientFor({ getUser: async () => { throw notFound; } }), ...options })).status, CLERK_CLEANUP_STATUS.ALREADY_ABSENT);
    assert.equal((await deleteManagedTemporaryUserIfOwned({ client: clientFor({ getUser: async () => { throw new Error("network unavailable"); } }), ...options })).status, CLERK_CLEANUP_STATUS.API_ERROR);
    assert.equal((await deleteManagedTemporaryUserIfOwned({ client: clientFor({ deleteUser: async () => { throw new Error("rate limited"); } }), ...options })).status, CLERK_CLEANUP_STATUS.API_ERROR);
    assert.equal((await deleteManagedTemporaryUserIfOwned({ client: clientFor({ deleteUser: async () => { throw notFound; } }), ...options })).status, CLERK_CLEANUP_STATUS.ALREADY_ABSENT);
    assert.equal((await deleteManagedTemporaryUserIfOwned({ client: clientFor({ getUser: async () => ({ ...user, publicMetadata: {} }) }), ...options })).status, CLERK_CLEANUP_STATUS.OWNERSHIP_REFUSED);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("unconfirmed Clerk cleanup preserves the recovery marker and runtime identity", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "cmm-clerk-recovery-marker-"));
  const campaignId = buildClerkCampaignId("local-recovery-test", "55555555-5555-4555-8555-555555555555");
  const files = resolveClerkRunArtifacts(campaignId, root);
  const incomplete = {
    managedUser: { status: CLERK_CLEANUP_STATUS.API_ERROR },
    managedMember: { status: CLERK_CLEANUP_STATUS.OWNERSHIP_REFUSED },
  };
  const confirmed = {
    managedUser: { status: CLERK_CLEANUP_STATUS.ALREADY_ABSENT },
    managedMember: { status: CLERK_CLEANUP_STATUS.DELETE_CONFIRMED },
  };

  try {
    await mkdir(files.directory, { recursive: true });
    await writeFile(files.managedUser, "user marker");
    await writeFile(files.managedMember, "member marker");
    await writeFile(files.runtimeUser, "runtime identity");
    assert.equal(isCampaignCleanupConfirmed(incomplete), false);
    await removeConfirmedManagedUserMarkers({ userMarkerPath: files.managedUser, memberMarkerPath: files.managedMember, results: incomplete });
    assert.equal(await readFile(files.managedUser, "utf8"), "user marker");
    assert.equal(await readFile(files.managedMember, "utf8"), "member marker");
    assert.equal(await readFile(files.runtimeUser, "utf8"), "runtime identity");

    assert.equal(isCampaignCleanupConfirmed(confirmed), true);
    await removeConfirmedManagedUserMarkers({ userMarkerPath: files.managedUser, memberMarkerPath: files.managedMember, results: confirmed });
    await assert.rejects(readFile(files.managedUser, "utf8"), { code: "ENOENT" });
    await assert.rejects(readFile(files.managedMember, "utf8"), { code: "ENOENT" });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
