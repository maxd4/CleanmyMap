import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { CLERK_LIFECYCLE, resolveClerkRunArtifacts } from "../../e2e/clerk-lifecycle.mjs";
import { parseClerkWorkerIdentity, readClerkWorkerIdentity } from "../../e2e/worker-clerk-identity.mjs";

const campaignId = "local-test-clerk-11111111-1111-4111-8111-111111111111";
const executionId = "local-test";
const runId = "0-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";

test("temporary Clerk identity is available to workers without a configured email", () => {
  const identity = parseClerkWorkerIdentity(JSON.stringify({
    schemaVersion: 2,
    userId: "user_temporary",
    email: "cmm-e2e-run-1+clerk_test@example.com",
    lifecycle: CLERK_LIFECYCLE.TEMPORARY,
    runId,
    campaignId,
    executionId,
  }));
  assert.deepEqual(identity, {
    userId: "user_temporary",
    email: "cmm-e2e-run-1+clerk_test@example.com",
    lifecycle: CLERK_LIFECYCLE.TEMPORARY,
    runId,
    campaignId,
    executionId,
  });
});

test("worker identity rejects a mismatch with configured persistent identity", () => {
  const raw = JSON.stringify({ schemaVersion: 2, userId: "user_1", email: "stored@example.com", lifecycle: CLERK_LIFECYCLE.PERSISTENT_DEVELOPMENT, runId, campaignId, executionId });
  assert.throws(() => parseClerkWorkerIdentity(raw, { configuredEmail: "configured@example.com" }), /does not match/);
  assert.throws(() => parseClerkWorkerIdentity(raw, { configuredUserId: "user_2" }), /does not match/);
  assert.throws(() => parseClerkWorkerIdentity(raw, { expectedCampaignId: "another-campaign" }), /another or stale/);
  assert.throws(() => parseClerkWorkerIdentity(raw, { expectedExecutionId: "another-execution" }), /another Playwright execution/);
});

test("worker identity can fall back to explicit persistent environment values", () => {
  const identity = readClerkWorkerIdentity({ cwd: "C:\\path\\without\\clerk-state", env: { E2E_CLERK_USER_EMAIL: "dedicated@example.com", CMM_E2E_CLERK_CAMPAIGN_ID: campaignId } });
  assert.deepEqual(identity, { email: "dedicated@example.com", userId: "", lifecycle: CLERK_LIFECYCLE.PERSISTENT_DEVELOPMENT, runId: "", campaignId, executionId: "" });
});

test("worker reads the setup identity file written for temporary Clerk users", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "cmm-clerk-worker-"));
  try {
    const paths = resolveClerkRunArtifacts(campaignId, root);
    await mkdir(paths.directory, { recursive: true });
    await writeFile(paths.runtimeUser, JSON.stringify({
      schemaVersion: 2,
      userId: "user_temporary",
      email: "cmm-e2e-run-1+clerk_test@example.com",
      lifecycle: CLERK_LIFECYCLE.TEMPORARY,
      runId,
      campaignId,
      executionId,
    }), { encoding: "utf8", mode: 0o600 });
    assert.deepEqual(readClerkWorkerIdentity({ cwd: root, env: { CMM_E2E_CLERK_CAMPAIGN_ID: campaignId } }), {
      userId: "user_temporary",
      email: "cmm-e2e-run-1+clerk_test@example.com",
      lifecycle: CLERK_LIFECYCLE.TEMPORARY,
      runId,
      campaignId,
      executionId,
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("workers do not infer a temporary identity when the campaign file is missing", () => {
  assert.equal(readClerkWorkerIdentity({
    cwd: "C:\\path\\without\\clerk-state",
    env: { CMM_E2E_CLERK_CAMPAIGN_ID: campaignId },
  }), null);
});
