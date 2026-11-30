import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  CANDIDATE_FAMILIES,
  CANDIDATE_MARKER,
  createCandidateMaterialization,
  findCandidateResidues,
  withArtifactLifecycleLock,
} from "./candidate-lifecycle.mjs";

function createFixture() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-candidate-lifecycle-"));
}

function cleanupFixture(root) {
  fs.rmSync(root, { recursive: true, force: true });
}

test("creates and cleans a prepush candidate in the canonical root", () => {
  const root = createFixture();
  try {
    const materialization = createCandidateMaterialization({
      repositoryRoot: root,
      family: CANDIDATE_FAMILIES.PREPUSH,
      key: "0123456789abcdef0123456789abcdef01234567",
      purpose: "test",
    });

    assert.equal(
      materialization.materializedRoot.startsWith(
        path.join(root, "artifacts", "validation", "prepush-candidate"),
      ),
      true,
    );
    assert.equal(fs.existsSync(path.join(materialization.materializedRoot, CANDIDATE_MARKER)), true);

    materialization.cleanup();
    assert.equal(fs.existsSync(materialization.materializedRoot), false);
    assert.deepEqual(findCandidateResidues(root).generated, []);
  } finally {
    cleanupFixture(root);
  }
});

test("cleans after a failed operation without touching a foreign artifact", () => {
  const root = createFixture();
  try {
    const materialization = createCandidateMaterialization({
      repositoryRoot: root,
      family: CANDIDATE_FAMILIES.PREPUSH,
      key: "0123456789abcdef0123456789abcdef01234567",
      purpose: "test-failure",
    });
    const foreignPath = path.join(root, "foreign-keep.txt");
    fs.writeFileSync(foreignPath, "keep\n");
    try {
      throw new Error("simulated command failure");
    } catch {
      materialization.cleanup();
    }

    assert.equal(fs.existsSync(materialization.materializedRoot), false);
    assert.equal(fs.readFileSync(foreignPath, "utf8"), "keep\n");
  } finally {
    cleanupFixture(root);
  }
});

test("preserves a parallel candidate sharing the same commit key", () => {
  const root = createFixture();
  try {
    const first = createCandidateMaterialization({
      repositoryRoot: root,
      family: CANDIDATE_FAMILIES.PREPUSH,
      key: "0123456789abcdef0123456789abcdef01234567",
      purpose: "parallel-one",
    });
    const second = createCandidateMaterialization({
      repositoryRoot: root,
      family: CANDIDATE_FAMILIES.PREPUSH,
      key: "0123456789abcdef0123456789abcdef01234567",
      purpose: "parallel-two",
    });

    first.cleanup();
    assert.equal(fs.existsSync(first.materializedRoot), false);
    assert.equal(fs.existsSync(second.materializedRoot), true);
    assert.equal(findCandidateResidues(root).generated.includes(second.materializedRoot), true);

    second.cleanup();
    assert.equal(fs.existsSync(second.materializedRoot), false);
  } finally {
    cleanupFixture(root);
  }
});

test("rejects arbitrary candidate roots, including the retired publication family", () => {
  const root = createFixture();
  try {
    assert.throws(
      () => createCandidateMaterialization({ repositoryRoot: root, family: "feature-candidate", key: "run" }),
      /Unsupported candidate family/,
    );
    assert.throws(
      () => createCandidateMaterialization({
        repositoryRoot: root,
        family: "publication-candidate",
        key: "run-20260905-001",
      }),
      /Unsupported candidate family/,
    );
  } finally {
    cleanupFixture(root);
  }
});

test("refuses stale-lock recovery while another recovery owns the identity guard", () => {
  const root = createFixture();
  try {
    const artifacts = path.join(root, "artifacts");
    fs.mkdirSync(artifacts);
    const lockPath = path.join(artifacts, ".lifecycle.lock");
    fs.writeFileSync(lockPath, JSON.stringify({ schemaVersion: 1, token: "stale", pid: 2_000_000_000, hostname: os.hostname(), createdAt: new Date(0).toISOString() }));
    fs.utimesSync(lockPath, new Date(0), new Date(0));
    fs.writeFileSync(`${lockPath}.recovery`, "other-owner\n", { flag: "wx" });
    assert.throws(() => withArtifactLifecycleLock(root, () => {}), /LOCK_RECOVERY_ACTIVE/);
    assert.equal(JSON.parse(fs.readFileSync(lockPath, "utf8")).token, "stale");
  } finally { cleanupFixture(root); }
});

test("recovers an unchanged stale lock under the recovery identity guard", () => {
  const root = createFixture();
  try {
    const artifacts = path.join(root, "artifacts");
    fs.mkdirSync(artifacts);
    const lockPath = path.join(artifacts, ".lifecycle.lock");
    fs.writeFileSync(lockPath, JSON.stringify({ schemaVersion: 1, token: "stale", pid: 2_000_000_000, hostname: os.hostname(), createdAt: new Date(0).toISOString() }));
    fs.utimesSync(lockPath, new Date(0), new Date(0));
    assert.equal(withArtifactLifecycleLock(root, () => "recovered"), "recovered");
    assert.equal(fs.existsSync(lockPath), false);
    assert.equal(fs.existsSync(`${lockPath}.recovery`), false);
  } finally { cleanupFixture(root); }
});

test("candidate cleanup verifies the full marker identity before deleting", () => {
  const root = createFixture();
  try {
    const materialization = createCandidateMaterialization({ repositoryRoot: root, key: "0123456789abcdef0123456789abcdef01234567" });
    const marker = JSON.parse(fs.readFileSync(materialization.markerPath, "utf8"));
    marker.repositoryRoot = path.join(root, "elsewhere");
    fs.writeFileSync(materialization.markerPath, JSON.stringify(marker));
    assert.throws(() => materialization.cleanup(), /Invalid candidate marker/);
    assert.equal(fs.existsSync(materialization.materializedRoot), true);
  } finally { cleanupFixture(root); }
});

test("candidate cleanup refuses a marker whose owner identity was replaced", () => {
  const root = createFixture();
  try {
    const materialization = createCandidateMaterialization({ repositoryRoot: root, key: "0123456789abcdef0123456789abcdef01234567" });
    const marker = JSON.parse(fs.readFileSync(materialization.markerPath, "utf8"));
    marker.owner.pid = 2_000_000_000;
    fs.writeFileSync(materialization.markerPath, JSON.stringify(marker));
    assert.throws(() => materialization.cleanup(), /Invalid candidate marker/);
    assert.equal(fs.existsSync(materialization.materializedRoot), true);
  } finally { cleanupFixture(root); }
});

test("candidate cleanup waits for every registered child process to exit", () => {
  const root = createFixture();
  try {
    const materialization = createCandidateMaterialization({ repositoryRoot: root, key: "0123456789abcdef0123456789abcdef01234567" });
    materialization.setChildProcess(process.pid, true);
    assert.throws(() => materialization.cleanup(), /child process is still active/);
    assert.equal(fs.existsSync(materialization.materializedRoot), true);
    materialization.setChildProcess(process.pid, false);
    materialization.cleanup();
    assert.equal(fs.existsSync(materialization.materializedRoot), false);
  } finally { cleanupFixture(root); }
});

test("candidate creation refuses a junction in a validation parent", (t) => {
  const root = createFixture();
  const external = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-candidate-outside-"));
  try {
    fs.mkdirSync(path.join(root, "artifacts"), { recursive: true });
    fs.mkdirSync(path.join(root, "artifacts", "validation"), { recursive: true });
    try { fs.symlinkSync(external, path.join(root, "artifacts", "validation", CANDIDATE_FAMILIES.PREPUSH), "junction"); }
    catch (error) { t.skip(`junction creation unavailable: ${error.message}`); return; }
    assert.throws(() => createCandidateMaterialization({ repositoryRoot: root, key: "0123456789abcdef0123456789abcdef01234567" }), /symbolic-link|redirected|Unsafe/);
    assert.deepEqual(fs.readdirSync(external), []);
  } finally { cleanupFixture(root); cleanupFixture(external); }
});
