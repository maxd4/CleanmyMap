import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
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
