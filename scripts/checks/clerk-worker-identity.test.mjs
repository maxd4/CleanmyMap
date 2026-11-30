import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { CLERK_LIFECYCLE } from "../../e2e/clerk-lifecycle.mjs";
import { CLERK_WORKER_IDENTITY_FILE, parseClerkWorkerIdentity, readClerkWorkerIdentity } from "../../e2e/worker-clerk-identity.mjs";

test("temporary Clerk identity is available to workers without a configured email", () => {
  const identity = parseClerkWorkerIdentity(JSON.stringify({
    schemaVersion: 1,
    userId: "user_temporary",
    email: "cmm-e2e-run-1+clerk_test@example.com",
    lifecycle: CLERK_LIFECYCLE.TEMPORARY,
  }));
  assert.deepEqual(identity, {
    userId: "user_temporary",
    email: "cmm-e2e-run-1+clerk_test@example.com",
    lifecycle: CLERK_LIFECYCLE.TEMPORARY,
  });
});

test("worker identity rejects a mismatch with configured persistent identity", () => {
  const raw = JSON.stringify({ schemaVersion: 1, userId: "user_1", email: "stored@example.com", lifecycle: CLERK_LIFECYCLE.PERSISTENT_DEVELOPMENT });
  assert.throws(() => parseClerkWorkerIdentity(raw, { configuredEmail: "configured@example.com" }), /does not match/);
  assert.throws(() => parseClerkWorkerIdentity(raw, { configuredUserId: "user_2" }), /does not match/);
});

test("worker identity can fall back to explicit persistent environment values", () => {
  const identity = readClerkWorkerIdentity({ cwd: "C:\\path\\without\\clerk-state", env: { E2E_CLERK_USER_EMAIL: "dedicated@example.com" } });
  assert.deepEqual(identity, { email: "dedicated@example.com", userId: "", lifecycle: CLERK_LIFECYCLE.PERSISTENT_DEVELOPMENT });
});

test("worker reads the setup identity file written for temporary Clerk users", async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), "cmm-clerk-worker-"));
  try {
    const identityPath = path.join(root, CLERK_WORKER_IDENTITY_FILE);
    await mkdir(path.dirname(identityPath), { recursive: true });
    await writeFile(identityPath, JSON.stringify({
      schemaVersion: 1,
      userId: "user_temporary",
      email: "cmm-e2e-run-1+clerk_test@example.com",
      lifecycle: CLERK_LIFECYCLE.TEMPORARY,
    }), { encoding: "utf8", mode: 0o600 });
    assert.deepEqual(readClerkWorkerIdentity({ cwd: root, env: {} }), {
      userId: "user_temporary",
      email: "cmm-e2e-run-1+clerk_test@example.com",
      lifecycle: CLERK_LIFECYCLE.TEMPORARY,
    });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
