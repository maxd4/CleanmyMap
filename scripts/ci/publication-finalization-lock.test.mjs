import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { acquirePublicationFinalizationLock, releasePublicationFinalizationLock } from "./publication-finalization-lock.mjs";
import { gitExecutable } from "./git-executable.mjs";

function git(root, args) {
  return execFileSync(gitExecutable(), args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function repository() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-finalization-lock-"));
  git(root, ["init", "--quiet"]);
  return root;
}

test("serializes finalization owners and releases only the matching token", (t) => {
  const root = repository();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const first = acquirePublicationFinalizationLock({ repositoryRoot: root, candidateSha: "a".repeat(40) });
  assert.throws(
    () => acquirePublicationFinalizationLock({ repositoryRoot: root, candidateSha: "b".repeat(40), timeoutMs: 10 }),
    /FINALIZATION_LOCK_BUSY/,
  );
  assert.throws(() => releasePublicationFinalizationLock({ file: first.file, token: "wrong" }), /FINALIZATION_LOCK_RELEASE_REFUSED/);
  assert.equal(first.release(), true);
  const second = acquirePublicationFinalizationLock({ repositoryRoot: root, candidateSha: "b".repeat(40) });
  assert.equal(second.owner.candidateSha, "b".repeat(40));
  assert.equal(second.release(), true);
});

test("recovers only a lock whose same-host owner process is demonstrably absent", (t) => {
  const root = repository();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const gitDir = git(root, ["rev-parse", "--path-format=absolute", "--git-common-dir"]);
  const lock = path.join(gitDir, "cleanmymap-finalization.lock");
  fs.writeFileSync(lock, JSON.stringify({ version: 1, pid: Number.MAX_SAFE_INTEGER, host: os.hostname(), token: "stale-owner-token", candidateSha: "c".repeat(40), startedAt: "2020-01-01T00:00:00.000Z" }));
  const acquired = acquirePublicationFinalizationLock({ repositoryRoot: root, candidateSha: "d".repeat(40) });
  assert.equal(acquired.owner.candidateSha, "d".repeat(40));
  assert.equal(acquired.release(), true);
});

test("rejects invalid bounds, malformed locks and unverifiable remote owners without removing them", (t) => {
  const root = repository();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const lock = path.join(git(root, ["rev-parse", "--path-format=absolute", "--git-common-dir"]), "cleanmymap-finalization.lock");
  assert.throws(() => acquirePublicationFinalizationLock({ repositoryRoot: root, ownerPid: 0 }), /OWNER_INVALID/);
  assert.throws(() => acquirePublicationFinalizationLock({ repositoryRoot: root, timeoutMs: -1 }), /TIMEOUT_INVALID/);
  fs.writeFileSync(lock, "{}");
  assert.throws(() => acquirePublicationFinalizationLock({ repositoryRoot: root }), /LOCK_INVALID/);
  assert.equal(fs.readFileSync(lock, "utf8"), "{}");
  const remoteOwner = JSON.stringify({ version: 1, pid: 123, host: `${os.hostname()}-remote`, token: "remote-owner-token", startedAt: new Date().toISOString() });
  fs.writeFileSync(lock, remoteOwner);
  assert.throws(() => acquirePublicationFinalizationLock({ repositoryRoot: root, timeoutMs: 0 }), /LOCK_BUSY/);
  assert.equal(fs.readFileSync(lock, "utf8"), remoteOwner);
});

test("allows nested owners to release without removing the outer lock", (t) => {
  const root = repository();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const outer = acquirePublicationFinalizationLock({ repositoryRoot: root });
  const previous = process.env.CMM_FINALIZATION_LOCK_TOKEN;
  try {
    process.env.CMM_FINALIZATION_LOCK_TOKEN = outer.token;
    const nested = acquirePublicationFinalizationLock({ repositoryRoot: root });
    assert.equal(nested.nested, true);
    assert.equal(nested.release(), true);
    assert.equal(fs.existsSync(outer.file), true);
  } finally {
    if (previous === undefined) delete process.env.CMM_FINALIZATION_LOCK_TOKEN;
    else process.env.CMM_FINALIZATION_LOCK_TOKEN = previous;
    outer.release();
  }
  assert.throws(() => releasePublicationFinalizationLock({ file: outer.file, token: outer.token }), /no longer exists/);
  assert.throws(() => releasePublicationFinalizationLock(), /identity is incomplete/);
});

test("CLI verifies the process owner before releasing a lock", (t) => {
  const root = repository();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const script = new URL("./publication-finalization-lock.mjs", import.meta.url);
  const run = (args) => execFileSync(process.execPath, [fileURLToPath(script), ...args], { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const acquired = JSON.parse(run(["acquire", `--owner-pid=${process.pid}`]));
  assert.equal(acquired.acquired, true);
  assert.throws(() => run(["release", `--owner-pid=${process.pid + 1}`]));
  assert.equal(JSON.parse(run(["release", `--owner-pid=${process.pid}`])).released, true);
  assert.equal(JSON.parse(run(["release", `--owner-pid=${process.pid}`])).released, false);
  assert.throws(() => run(["unknown"]));
});
