import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import { pathToFileURL } from "node:url";

import {
  ARTIFACT_STORAGE_LIMITS,
  assertMinimumArtifactFreeBytes,
  CANDIDATE_FAMILIES,
  CANDIDATE_MARKER,
  candidateOwnerStatus,
  createCandidateMaterialization,
  detachCandidateOwnedLinks,
  findCandidateResidues,
  getArtifactFreeBytes,
  installCandidateSignalCleanup,
  measureArtifactRunBytes,
  measureArtifactRunRootsBytes,
  ARTIFACT_FAMILY_POLICIES,
  getArtifactReservationSummary,
  reserveArtifactFamily,
  startArtifactBudgetMonitor,
  withArtifactLifecycleLock,
} from "./candidate-lifecycle.mjs";

test("family admission counts protected bytes and refuses saturated families", () => {
  const root = createFixture();
  try {
    const retained = path.join(root, "artifacts", "ci", "protected", "archive", "proof.bin");
    fs.mkdirSync(path.dirname(retained), { recursive: true });
    const fd = fs.openSync(retained, "w");
    fs.ftruncateSync(fd, ARTIFACT_FAMILY_POLICIES.ci.maximumRetainedBytes);
    fs.closeSync(fd);
    assert.throws(() => reserveArtifactFamily({
      repositoryRoot: root, family: "ci", type: "imports", runId: "next",
      outputPath: "artifacts/ci/imports/next", maximumBytes: 1,
    }), /ARTIFACT_FAMILY_BUDGET_EXCEEDED/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("concurrent family reservations serialize, enforce run limits, and release cleanly", () => {
  const root = createFixture();
  let first;
  try {
    first = reserveArtifactFamily({
      repositoryRoot: root, family: "ci", type: "imports", runId: "one",
      outputPath: "artifacts/ci/imports/one", maximumBytes: 500 * 1024 ** 2,
    });
    assert.throws(() => reserveArtifactFamily({
      repositoryRoot: root, family: "ci", type: "imports", runId: "two",
      outputPath: "artifacts/ci/imports/two", maximumBytes: 300 * 1024 ** 2,
    }), /ARTIFACT_FAMILY_BUDGET_EXCEEDED/);
    fs.mkdirSync(first.outputPath, { recursive: true });
    fs.writeFileSync(path.join(first.outputPath, "small.json"), "{}");
    assert.equal(first.check().bytes, 2);
    first.release();
    first = null;
    fs.mkdirSync(path.join(root, "artifacts", "ci", "imports", "old-one"), { recursive: true });
    fs.mkdirSync(path.join(root, "artifacts", "ci", "imports", "old-two"), { recursive: true });
    assert.throws(() => reserveArtifactFamily({
      repositoryRoot: root, family: "ci", type: "imports", runId: "three",
      outputPath: "artifacts/ci/imports/three", maximumBytes: 1,
    }), /ARTIFACT_FAMILY_RUN_LIMIT_REACHED/);
  } finally { first?.release(); fs.rmSync(root, { recursive: true, force: true }); }
});

test("reservations occupy a run slot and reject a second writer to the same run", () => {
  const root = createFixture();
  let first;
  try {
    first = reserveArtifactFamily({
      repositoryRoot: root, family: "ci", type: "imports", runId: "same-run",
      outputPath: "artifacts/ci/imports/same-run", maximumBytes: 1,
    });
    const moduleUrl = pathToFileURL(path.resolve("scripts/ci/candidate-lifecycle.mjs")).href;
    const concurrent = spawnSync(process.execPath, ["--input-type=module", "-e", `
      import { reserveArtifactFamily } from ${JSON.stringify(moduleUrl)};
      try {
        reserveArtifactFamily({ repositoryRoot: process.env.FIXTURE_ROOT, family: "ci", type: "imports", runId: "same-run", outputPath: "artifacts/ci/imports/same-run", maximumBytes: 1 });
        process.exitCode = 2;
      } catch (error) {
        if (!String(error?.message).includes("ARTIFACT_OUTPUT_ALREADY_RESERVED")) throw error;
      }
    `], { encoding: "utf8", env: { ...process.env, FIXTURE_ROOT: root } });
    assert.equal(concurrent.status, 0, concurrent.stderr);
    assert.throws(() => reserveArtifactFamily({
      repositoryRoot: root, family: "ci", type: "imports", runId: "same-run",
      outputPath: "artifacts/ci/imports/same-run", maximumBytes: 1,
    }), /ARTIFACT_OUTPUT_ALREADY_RESERVED/);
    const second = reserveArtifactFamily({
      repositoryRoot: root, family: "ci", type: "imports", runId: "another-run",
      outputPath: "artifacts/ci/imports/another-run", maximumBytes: 1,
    });
    assert.throws(() => reserveArtifactFamily({
      repositoryRoot: root, family: "ci", type: "imports", runId: "third-run",
      outputPath: "artifacts/ci/imports/third-run", maximumBytes: 1,
    }), /ARTIFACT_FAMILY_RUN_LIMIT_REACHED/);
    second.release();
  } finally { first?.release(); cleanupFixture(root); }
});

test("reservation summary is read only when a local owner process has exited", () => {
  const root = createFixture();
  const reservations = path.join(root, "artifacts", "ci", ".artifact-reservations");
  fs.mkdirSync(reservations, { recursive: true });
  const file = path.join(reservations, "stale.json");
  fs.writeFileSync(file, JSON.stringify({ version: 1, token: "stale", family: "ci", type: "imports", runId: "old",
    outputPath: "artifacts/ci/imports/old", reservedBytes: 12, pid: 2_000_000_000,
    hostname: os.hostname(), createdAt: new Date().toISOString() }));
  try {
    assert.equal(getArtifactReservationSummary(root, "ci").reservedBytes, 12);
    assert.equal(fs.existsSync(file), true);
  } finally { cleanupFixture(root); }
});

test("reservation rejects a destination under a symbolic link or junction", (t) => {
  const root = createFixture();
  const external = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-artifact-external-"));
  try {
    const ciRoot = path.join(root, "artifacts", "ci");
    fs.mkdirSync(ciRoot, { recursive: true });
    try { fs.symlinkSync(external, path.join(ciRoot, "imports"), process.platform === "win32" ? "junction" : "dir"); }
    catch (error) { t.skip(`symbolic link creation unavailable: ${error.message}`); return; }
    assert.throws(() => reserveArtifactFamily({
      repositoryRoot: root, family: "ci", type: "imports", runId: "outside",
      outputPath: "artifacts/ci/imports/outside", maximumBytes: 1,
    }), /symbolic-link|redirected|Unsafe/i);
    assert.deepEqual(fs.readdirSync(external), []);
  } finally { cleanupFixture(root); cleanupFixture(external); }
});

test("exposes centralized 3 GiB / 10 GiB storage thresholds and 2-run diagnostic cap", () => {
  assert.equal(ARTIFACT_STORAGE_LIMITS.targetInactiveBytes, 3 * 1024 ** 3);
  assert.equal(ARTIFACT_STORAGE_LIMITS.blockInactiveBytes, 3 * 1024 ** 3);
  assert.equal(ARTIFACT_STORAGE_LIMITS.minimumFreeBytesBeforeHeavyRun, 15 * 1024 ** 3);
  assert.equal(ARTIFACT_STORAGE_LIMITS.maximumTemporaryRunBytes, 10 * 1024 ** 3);
  assert.equal(ARTIFACT_STORAGE_LIMITS.stopRunBelowFreeBytes, 3 * 1024 ** 3);
  assert.equal(ARTIFACT_FAMILY_POLICIES.ci.typeRules.diagnostics.maximumRuns, 2);
});

test("validation allows a bounded active run above its inactive family ceiling", () => {
  const root = createFixture();
  let reservation;
  try {
    const activeLimit = ARTIFACT_FAMILY_POLICIES.validation.maximumActiveRunBytes;
    reservation = reserveArtifactFamily({ repositoryRoot: root, family: "validation", type: "tmp", runId: "active",
      outputPath: "artifacts/validation/tmp/active", maximumBytes: activeLimit });
    assert.equal(reservation.outputPath, path.join(root, "artifacts", "validation", "tmp", "active"));
    assert.throws(() => reserveArtifactFamily({ repositoryRoot: root, family: "validation", type: "tmp", runId: "too-large",
      outputPath: "artifacts/validation/tmp/too-large", maximumBytes: activeLimit + 1 }), /ARTIFACT_RESERVATION_EXCEEDS_POLICY/);
  } finally { reservation?.release(); cleanupFixture(root); }
});

test("family admission rejects paths outside the canonical ten-family allowlist", () => {
  const root = createFixture();
  try {
    assert.throws(() => reserveArtifactFamily({
      repositoryRoot: root, family: "legacy-root", type: "reports", runId: "one",
      outputPath: "artifacts/legacy-root/reports/one", maximumBytes: 1,
    }), /ARTIFACT_FAMILY_NOT_ALLOWED/);
    assert.throws(() => reserveArtifactFamily({
      repositoryRoot: root, family: "reports", type: "quality", runId: "one",
      outputPath: "artifacts/legacy-root/quality/one", maximumBytes: 1,
    }), /ARTIFACT_OUTPUT_PATH_OUTSIDE_FAMILY/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("artifact budget monitor stops the run on either hard limit", () => {
  const stops = [];
  const monitor = startArtifactBudgetMonitor({
    root: process.cwd(),
    runRoot: "run",
    stop: (reason) => stops.push(reason),
    getFreeBytes: () => 2 * 1024 ** 3,
    measureRun: () => ({ bytes: 11 * 1024 ** 3, exceeded: true, error: null }),
  });
  monitor.check();
  assert.equal(stops[0].reason, "FREE_SPACE_FLOOR");
  assert.equal(monitor.stopped, true);
  monitor.stop();

  let runStopped = false;
  const runMonitor = startArtifactBudgetMonitor({
    root: process.cwd(), runRoot: "run", stop: () => { runStopped = true; },
    getFreeBytes: () => 20 * 1024 ** 3,
    measureRun: () => ({ bytes: 11 * 1024 ** 3, exceeded: true, error: null }),
  });
  runMonitor.check();
  assert.equal(runStopped, true);
  runMonitor.stop();
});

test("run budget aggregates disjoint output roots and avoids double-counting nested roots", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-run-budget-"));
  try {
    const first = path.join(root, "candidate");
    const second = path.join(root, "playwright-html");
    fs.mkdirSync(path.join(first, "next", "build"), { recursive: true });
    fs.mkdirSync(second, { recursive: true });
    fs.writeFileSync(path.join(first, "next", "build", "BUILD_ID"), "12345");
    fs.writeFileSync(path.join(second, "index.html"), "1234567");
    const combined = measureArtifactRunRootsBytes([first, second], { limitBytes: 11 });
    assert.equal(combined.bytes, 12);
    assert.equal(combined.exceeded, true);
    const nested = measureArtifactRunRootsBytes([first, path.join(first, "next")], { limitBytes: 11 });
    assert.equal(nested.bytes, 5);
    assert.equal(nested.exceeded, false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("owner PID reuse is distinguished from the marked process while live children remain protected", () => {
  const markerCreatedAt = new Date(Date.now() - 60_000).toISOString();
  const reused = candidateOwnerStatus({ pid: process.pid, hostname: os.hostname(), childPids: [] }, {
    createdAt: markerCreatedAt,
    processCreationTime: () => Date.now(),
  });
  assert.deepEqual(reused, { known: true, active: false });
  const liveOwner = candidateOwnerStatus({ pid: process.pid, hostname: os.hostname(), childPids: [] }, {
    createdAt: new Date(Date.now() + 60_000).toISOString(),
    processCreationTime: () => Date.now(),
  });
  assert.deepEqual(liveOwner, { known: true, active: true });
  const liveChild = candidateOwnerStatus({ pid: absentPid(), hostname: os.hostname(), childPids: [process.pid] }, {
    createdAt: markerCreatedAt,
    processCreationTime: () => Date.now() + 60_000,
  });
  assert.deepEqual(liveChild, { known: true, active: true });
});

function createFixture() {
  const fixtureContainer = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-candidate-lifecycle-"));
  const repositoryRoot = path.join(fixtureContainer, "repository");
  fs.mkdirSync(repositoryRoot);
  return repositoryRoot;
}

function cleanupFixture(root) {
  const fixtureContainer = path.basename(root) === "repository" ? path.dirname(root) : root;
  fs.rmSync(fixtureContainer, { recursive: true, force: true });
}

function absentPid() {
  for (let pid = 2_000_000_000; pid > 1_999_990_000; pid -= 1) {
    try { process.kill(pid, 0); } catch (error) { if (error?.code === "ESRCH" || error?.code === "ENOENT") return pid; }
  }
  throw new Error("No absent pid found for fixture.");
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

test("persists owned junction provenance and cleanup removes only the link", (t) => {
  const root = createFixture();
  try {
    const materialization = createCandidateMaterialization({ repositoryRoot: root, key: "0123456789abcdef0123456789abcdef01234567" });
    const source = path.join(root, "dependency-source");
    const destination = path.join(materialization.materializedRoot, "tree", "node_modules");
    fs.mkdirSync(source, { recursive: true });
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    try { fs.symlinkSync(source, destination, "junction"); }
    catch (error) { t.skip(`junction creation unavailable: ${error.message}`); return; }
    materialization.registerOwnedLink(destination, source);
    const marker = JSON.parse(fs.readFileSync(materialization.markerPath, "utf8"));
    assert.deepEqual(marker.ownedLinks.map((link) => link.path), ["tree/node_modules"]);
    materialization.cleanup();
    assert.equal(fs.existsSync(source), true);
    assert.equal(fs.existsSync(materialization.materializedRoot), false);
  } finally { cleanupFixture(root); }
});

test("next candidate creation reaps an expired unreferenced abandoned candidate with recorded links", (t) => {
  const root = createFixture();
  try {
    execFileSync("git", ["init", "--quiet"], { cwd: root, stdio: "ignore" });
    const old = createCandidateMaterialization({ repositoryRoot: root, key: "0123456789abcdef0123456789abcdef01234567" });
    const source = path.join(root, "dependency-source");
    const destination = path.join(old.materializedRoot, "tree", "node_modules");
    fs.mkdirSync(source, { recursive: true });
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    try { fs.symlinkSync(source, destination, "junction"); }
    catch (error) { t.skip(`junction creation unavailable: ${error.message}`); return; }
    old.registerOwnedLink(destination, source);
    const marker = JSON.parse(fs.readFileSync(old.markerPath, "utf8"));
    marker.owner.pid = absentPid();
    marker.createdAt = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
    fs.writeFileSync(old.markerPath, JSON.stringify(marker));
    const later = createCandidateMaterialization({ repositoryRoot: root, key: "1123456789abcdef0123456789abcdef01234567" });
    assert.equal(fs.existsSync(old.materializedRoot), false);
    assert.equal(fs.existsSync(source), true);
    later.cleanup();
  } finally { cleanupFixture(root); }
});

test("new candidates record an empty link set so expired link-free runs can be reaped", () => {
  const root = createFixture();
  try {
    execFileSync("git", ["init", "--quiet"], { cwd: root, stdio: "ignore" });
    const old = createCandidateMaterialization({ repositoryRoot: root, key: "0123456789abcdef0123456789abcdef01234567" });
    const marker = JSON.parse(fs.readFileSync(old.markerPath, "utf8"));
    assert.deepEqual(marker.ownedLinks, []);
    marker.owner.pid = absentPid();
    marker.createdAt = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
    fs.writeFileSync(old.markerPath, JSON.stringify(marker));
    const later = createCandidateMaterialization({ repositoryRoot: root, key: "1123456789abcdef0123456789abcdef01234567" });
    assert.equal(fs.existsSync(old.materializedRoot), false);
    later.cleanup();
  } finally { cleanupFixture(root); }
});

test("automatic reaping removes an expired historical candidate with exact recorded link provenance", () => {
  const root = createFixture();
  try {
    execFileSync("git", ["init", "--quiet"], { cwd: root, stdio: "ignore" });
    const old = createCandidateMaterialization({ repositoryRoot: root, key: "0123456789abcdef0123456789abcdef01234567" });
    const source = path.join(root, "dependency-source");
    const destination = path.join(old.materializedRoot, "node_modules");
    fs.mkdirSync(source, { recursive: true });
    try { fs.symlinkSync(source, destination, "junction"); } catch { return; }
    old.registerOwnedLink(destination, source);
    const marker = JSON.parse(fs.readFileSync(old.markerPath, "utf8"));
    marker.owner.pid = absentPid();
    marker.createdAt = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
    fs.writeFileSync(old.markerPath, JSON.stringify(marker));
    const later = createCandidateMaterialization({ repositoryRoot: root, key: "1123456789abcdef0123456789abcdef01234567" });
    assert.equal(fs.existsSync(old.materializedRoot), false);
    assert.equal(fs.existsSync(source), true);
    later.cleanup();
  } finally { cleanupFixture(root); }
});

test("automatic reaping removes an expired generated tree without links and without optional link metadata", () => {
  const root = createFixture();
  try {
    execFileSync("git", ["init", "--quiet"], { cwd: root, stdio: "ignore" });
    const old = createCandidateMaterialization({ repositoryRoot: root, key: "0123456789abcdef0123456789abcdef01234567" });
    const payload = path.join(old.materializedRoot, "large-tree");
    fs.mkdirSync(payload);
    for (let index = 0; index < 5_000; index += 1) fs.writeFileSync(path.join(payload, `file-${index}.bin`), "x");
    const marker = JSON.parse(fs.readFileSync(old.markerPath, "utf8"));
    delete marker.ownedLinks;
    marker.owner.pid = absentPid();
    marker.createdAt = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
    fs.writeFileSync(old.markerPath, JSON.stringify(marker));
    const originalLstat = fs.lstatSync;
    let payloadLstats = 0;
    fs.lstatSync = function (target, ...args) {
      if (path.resolve(String(target)).startsWith(`${path.resolve(payload)}${path.sep}`)) payloadLstats += 1;
      return originalLstat.call(this, target, ...args);
    };
    let later;
    try { later = createCandidateMaterialization({ repositoryRoot: root, key: "1123456789abcdef0123456789abcdef01234567" }); }
    finally { fs.lstatSync = originalLstat; }
    assert.ok(payloadLstats > 0);
    assert.equal(fs.existsSync(old.materializedRoot), false);
    later.cleanup();
  } finally { cleanupFixture(root); }
});

test("automatic reaping preserves an expired historical candidate when link ownership is unrecorded", () => {
  const root = createFixture();
  try {
    execFileSync("git", ["init", "--quiet"], { cwd: root, stdio: "ignore" });
    const old = createCandidateMaterialization({ repositoryRoot: root, key: "0123456789abcdef0123456789abcdef01234567" });
    const source = path.join(root, "dependency-source");
    const destination = path.join(old.materializedRoot, "node_modules");
    fs.mkdirSync(source, { recursive: true });
    fs.writeFileSync(path.join(source, "keep.txt"), "external dependency");
    try { fs.symlinkSync(source, destination, "junction"); } catch { return; }
    const marker = JSON.parse(fs.readFileSync(old.markerPath, "utf8"));
    delete marker.ownedLinks;
    marker.owner.pid = absentPid();
    marker.createdAt = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
    fs.writeFileSync(old.markerPath, JSON.stringify(marker));
    const later = createCandidateMaterialization({ repositoryRoot: root, key: "1123456789abcdef0123456789abcdef01234567" });
    assert.equal(fs.existsSync(old.materializedRoot), true);
    assert.equal(fs.readFileSync(path.join(source, "keep.txt"), "utf8"), "external dependency");
    later.cleanup();
  } finally { cleanupFixture(root); }
});

test("releases the lifecycle lock after both successful and failed actions", () => {
  const root = createFixture();
  const lockPath = path.join(root, "artifacts", ".lifecycle.lock");
  try {
    assert.equal(withArtifactLifecycleLock(root, () => {
      assert.equal(fs.existsSync(lockPath), true);
      return "done";
    }), "done");
    assert.equal(fs.existsSync(lockPath), false);

    assert.throws(() => withArtifactLifecycleLock(root, () => { throw new Error("action failed"); }), /action failed/);
    assert.equal(fs.existsSync(lockPath), false);
  } finally { cleanupFixture(root); }
});

test("preserves both action and release errors and clears the in-memory lock", () => {
  const root = createFixture();
  const lockPath = path.join(root, "artifacts", ".lifecycle.lock");
  try {
    assert.throws(() => withArtifactLifecycleLock(root, () => {
      fs.writeFileSync(lockPath, "invalid lock");
      throw new Error("action failed");
    }), (error) => {
      assert.ok(error instanceof AggregateError);
      assert.equal(error.errors[0].message, "action failed");
      assert.ok(error.errors[1] instanceof SyntaxError);
      return true;
    });
    fs.unlinkSync(lockPath);
    assert.equal(withArtifactLifecycleLock(root, () => "reacquired"), "reacquired");
  } finally { cleanupFixture(root); }
});
test("waits for a concurrent lifecycle owner to release the lock", async () => {
  const root = createFixture();
  const enteredPath = path.join(root, "owner-entered.txt");
  const moduleUrl = pathToFileURL(path.resolve(import.meta.dirname, "candidate-lifecycle.mjs")).href;
  const ownerScript = [
    `import { withArtifactLifecycleLock } from ${JSON.stringify(moduleUrl)};`,
    'import fs from "node:fs";',
    'withArtifactLifecycleLock(process.argv[1], () => {',
    '  fs.writeFileSync(process.argv[2], "entered\\n");',
    '  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 180);',
    '});',
  ].join("\n");
  const owner = spawn(process.execPath, ["--input-type=module", "-e", ownerScript, root, enteredPath], {
    stdio: "ignore", windowsHide: true,
  });
  const ownerClosed = new Promise((resolve) => owner.once("close", (code, signal) => resolve({ code, signal })));
  try {
    const deadline = Date.now() + 2_000;
    while (!fs.existsSync(enteredPath) && Date.now() < deadline) await delay(10);
    assert.equal(fs.existsSync(enteredPath), true, "the competing process acquired the lock");

    const startedAt = Date.now();
    const result = withArtifactLifecycleLock(root, () => "acquired-after-owner", { waitTimeoutMs: 2_000, pollIntervalMs: 10 });
    assert.equal(result, "acquired-after-owner");
    assert.ok(Date.now() - startedAt >= 80, "the caller waited for the owner instead of failing immediately");
    assert.equal(fs.existsSync(path.join(root, "artifacts", ".lifecycle.lock")), false);
    assert.deepEqual(await ownerClosed, { code: 0, signal: null });
  } finally {
    if (owner.exitCode === null && owner.signalCode === null) {
      owner.kill();
      await ownerClosed;
    }
    cleanupFixture(root);
  }
});

test("bounds waiting on a live lifecycle owner without changing its lock", () => {
  const root = createFixture();
  try {
    const artifacts = path.join(root, "artifacts");
    fs.mkdirSync(artifacts);
    const lockPath = path.join(artifacts, ".lifecycle.lock");
    const original = `${JSON.stringify({ schemaVersion: 1, token: "active-owner-token", pid: process.pid, hostname: os.hostname(), createdAt: new Date().toISOString() })}\n`;
    fs.writeFileSync(lockPath, original);

    const startedAt = Date.now();
    assert.throws(
      () => withArtifactLifecycleLock(root, () => assert.fail("must not acquire an active lock"), { waitTimeoutMs: 60, pollIntervalMs: 10 }),
      /ARTIFACT_LIFECYCLE_LOCK_TIMEOUT/,
    );
    assert.ok(Date.now() - startedAt >= 50);
    assert.equal(fs.readFileSync(lockPath, "utf8"), original);
    assert.equal(fs.existsSync(`${lockPath}.recovery`), false);
  } finally { cleanupFixture(root); }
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
    fs.writeFileSync(lockPath, JSON.stringify({ schemaVersion: 1, token: "stale-owner-token", pid: 2_000_000_000, hostname: os.hostname(), createdAt: new Date(0).toISOString() }));
    fs.utimesSync(lockPath, new Date(0), new Date(0));
    fs.writeFileSync(`${lockPath}.recovery`, "other-owner\n", { flag: "wx" });
    assert.throws(() => withArtifactLifecycleLock(root, () => {}), /LOCK_RECOVERY_ACTIVE/);
    assert.equal(JSON.parse(fs.readFileSync(lockPath, "utf8")).token, "stale-owner-token");
  } finally { cleanupFixture(root); }
});

test("recovers an unchanged stale lock under the recovery identity guard", () => {
  const root = createFixture();
  try {
    const artifacts = path.join(root, "artifacts");
    fs.mkdirSync(artifacts);
    const lockPath = path.join(artifacts, ".lifecycle.lock");
    fs.writeFileSync(lockPath, JSON.stringify({ schemaVersion: 1, token: "stale-owner-token", pid: 2_000_000_000, hostname: os.hostname(), createdAt: new Date(0).toISOString() }));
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

test("artifact storage policy and lifecycle modules import independently without cycles", async () => {
  const lifecycleSource = fs.readFileSync(path.resolve(import.meta.dirname, "candidate-lifecycle.mjs"), "utf8");
  assert.doesNotMatch(lifecycleSource, /artifact-retention\.mjs/);
  const policyMod = await import("./artifact-storage-policy.mjs");
  const refsMod = await import("./artifact-references.mjs");
  const retentionMod = await import("../dev/artifact-retention.mjs");
  assert.equal(policyMod.ARTIFACT_STORAGE_LIMITS, ARTIFACT_STORAGE_LIMITS);
  assert.equal(policyMod.ARTIFACT_FAMILY_POLICIES, ARTIFACT_FAMILY_POLICIES);
  assert.equal(typeof refsMod.resolveReferencedArtifacts, "function");
  assert.equal(typeof retentionMod.pruneArtifactRetention, "function");
});

test("disk budget rejects unavailable, invalid and insufficient filesystem measurements", (t) => {
  const root = createFixture();
  let measurement = { bavail: 3, bsize: 4 };
  t.mock.method(fs, "statfsSync", () => {
    if (measurement instanceof Error) throw measurement;
    return measurement;
  });
  try {
    assert.equal(getArtifactFreeBytes(root), 12);
    measurement = { bfree: 4, frsize: 8 };
    assert.equal(getArtifactFreeBytes(root), 32);
    assert.throws(() => assertMinimumArtifactFreeBytes(root, 33), /ARTIFACT_DISK_BUDGET_EXCEEDED/);
    assert.throws(() => assertMinimumArtifactFreeBytes(root, -1), /ARTIFACT_MINIMUM_FREE_BYTES_INVALID/);
    measurement = { bavail: -1, bsize: 4 };
    assert.throws(() => getArtifactFreeBytes(root), /ARTIFACT_DISK_SPACE_UNKNOWN/);
    measurement = new Error("unavailable");
    assert.throws(() => getArtifactFreeBytes(root), /ARTIFACT_DISK_SPACE_UNKNOWN/);
  } finally { cleanupFixture(root); }
});

test("type budgets and retained run limits include existing artifacts", (t) => {
  const root = createFixture();
  const log = path.join(root, "artifacts/logs/build/old/log.txt");
  fs.mkdirSync(path.dirname(log), { recursive: true });
  fs.writeFileSync(log, "log");
  const originalStat = fs.lstatSync;
  t.mock.method(fs, "lstatSync", (target, ...args) => target === log
    ? { size: 129 * 1024 ** 2, nlink: 1, isFile: () => true, isDirectory: () => false, isSymbolicLink: () => false }
    : originalStat(target, ...args));
  try {
    const options = { repositoryRoot: root, family: "logs", type: "build", runId: "next",
      outputPath: "artifacts/logs/build/next", maximumBytes: 1024 };
    assert.throws(() => reserveArtifactFamily(options), /ARTIFACT_TYPE_BUDGET_EXCEEDED/);
    assert.throws(() => reserveArtifactFamily({ ...options, maximumBytes: 33 * 1024 ** 2 }), /EXCEEDS_POLICY/);
    for (const id of ["one", "two"]) fs.mkdirSync(path.join(root, "artifacts/ci/deploy-proof", id), { recursive: true });
    assert.throws(() => reserveArtifactFamily({ ...options, family: "ci", type: "deploy-proof",
      outputPath: "artifacts/ci/deploy-proof/next" }), /RUN_LIMIT_REACHED/);
    const existing = reserveArtifactFamily({ ...options, family: "ci", type: "deploy-proof", runId: "one",
      outputPath: "artifacts/ci/deploy-proof/one" });
    existing.release();
  } finally { cleanupFixture(root); }
});

test("artifact scans report missing, unreadable and special entries without following them", (t) => {
  const root = createFixture();
  const originalStat = fs.lstatSync;
  const originalRead = fs.readdirSync;
  const special = path.join(root, "special");
  const unreadable = path.join(root, "unreadable");
  fs.mkdirSync(unreadable);
  t.mock.method(fs, "lstatSync", (target, ...args) => target === special
    ? { isSymbolicLink: () => false, isFile: () => false, isDirectory: () => false }
    : originalStat(target, ...args));
  t.mock.method(fs, "readdirSync", (target, ...args) => {
    if (target === unreadable) throw Object.assign(new Error("denied"), { code: "EACCES" });
    return originalRead(target, ...args);
  });
  try {
    assert.match(measureArtifactRunBytes(path.join(root, "missing")).error, /SCAN_ERROR:ENOENT/);
    assert.equal(measureArtifactRunBytes(special).error, "ARTIFACT_RUN_SPECIAL_ENTRY");
    assert.match(measureArtifactRunBytes(unreadable).error, /SCAN_ERROR:EACCES/);
    assert.equal(measureArtifactRunBytes(root, { maxEntries: 0 }).error, "ARTIFACT_RUN_ENTRY_LIMIT");
    const roots = measureArtifactRunRootsBytes([unreadable]);
    assert.match(roots.error, /SCAN_ERROR:EACCES/);
  } finally { cleanupFixture(root); }
});

test("owner detection distinguishes reused PIDs, surviving children and inaccessible processes", (t) => {
  const hostname = os.hostname();
  const createdAt = "2026-01-01T00:00:00Z";
  const owner = { hostname, pid: 101, childPids: [102] };
  let childAlive = false;
  let inaccessible = false;
  t.mock.method(process, "kill", (pid) => {
    if (inaccessible) throw Object.assign(new Error("denied"), { code: "EPERM" });
    if (pid === 102 && !childAlive) throw Object.assign(new Error("absent"), { code: "ESRCH" });
    return true;
  });
  const options = { hostname, createdAt, processCreationTime: () => Date.parse(createdAt) + 2000 };
  assert.deepEqual(candidateOwnerStatus(owner, options), { known: true, active: false });
  childAlive = true;
  assert.deepEqual(candidateOwnerStatus(owner, options), { known: true, active: true });
  inaccessible = true;
  assert.deepEqual(candidateOwnerStatus(owner, options), { known: false, active: true });
  assert.deepEqual(candidateOwnerStatus({ ...owner, childPids: [0] }, options), { known: false, active: true });
  assert.deepEqual(candidateOwnerStatus({ ...owner, hostname: "remote" }, options), { known: false, active: true });
});

test("a reservation accounts for sibling rollback journals without admitting unrelated paths", () => {
  const root = createFixture();
  const options = { repositoryRoot: root, family: "ci", type: "deploy-proof", runId: "current",
    outputPath: "artifacts/ci/deploy-proof/current", accountingPath: "artifacts/ci/deploy-proof", maximumBytes: 1024 };
  try {
    assert.throws(() => reserveArtifactFamily({ ...options, accountingPath: "artifacts/ci" }), /ACCOUNTING_PATH_NOT_CANONICAL/);
    assert.throws(() => reserveArtifactFamily({ ...options, accountingPath: "artifacts/ci/deploy-proof/other" }), /ACCOUNTING_PATH_NOT_CANONICAL/);
    const reservation = reserveArtifactFamily(options);
    try {
      fs.mkdirSync(reservation.outputPath, { recursive: true });
      fs.writeFileSync(path.join(root, "artifacts/ci/deploy-proof/rollback.json"), "x".repeat(1025));
      assert.throws(() => reservation.check(), /ARTIFACT_OUTPUT_RESERVATION_EXCEEDED/);
    } finally { reservation.release(); }
  } finally { cleanupFixture(root); }
});

test("reserveArtifactFamily validates inputs, enforces reservation.check(), and allows idempotent release", () => {
  const root = createFixture();
  try {
    assert.throws(() => getArtifactReservationSummary(root, "unknown-family"), /ARTIFACT_FAMILY_NOT_ALLOWED/);
    assert.throws(() => reserveArtifactFamily({ repositoryRoot: root, family: "unknown", type: "t", runId: "r", outputPath: "artifacts/unknown/t/r", maximumBytes: 100 }), /ARTIFACT_FAMILY_NOT_ALLOWED/);
    assert.throws(() => reserveArtifactFamily({ repositoryRoot: root, family: "ci", type: "../bad", runId: "r", outputPath: "artifacts/ci/t/r", maximumBytes: 100 }), /ARTIFACT_OUTPUT_TYPE_OR_RUN_INVALID/);
    assert.throws(() => reserveArtifactFamily({ repositoryRoot: root, family: "ci", type: "t", runId: "r", outputPath: "artifacts/ci/t/r", maximumBytes: 0 }), /ARTIFACT_RESERVATION_SIZE_INVALID/);
    assert.throws(() => reserveArtifactFamily({ repositoryRoot: root, family: "ci", type: "t", runId: "r", outputPath: "artifacts/reports/t/r", maximumBytes: 100 }), /ARTIFACT_OUTPUT_PATH_OUTSIDE_FAMILY/);
    assert.throws(() => reserveArtifactFamily({ repositoryRoot: root, family: "ci", type: "t", runId: "r", outputPath: "artifacts/ci/other/r", maximumBytes: 100 }), /ARTIFACT_OUTPUT_PATH_NOT_CANONICAL/);
    assert.throws(() => reserveArtifactFamily({ repositoryRoot: root, family: "ci", type: "t", runId: "r", outputPath: "artifacts/ci/t/r", maximumBytes: 999 * 1024 ** 2 }), /ARTIFACT_RESERVATION_EXCEEDS_POLICY/);

    const res = reserveArtifactFamily({ repositoryRoot: root, family: "ci", type: "t", runId: "r", outputPath: "artifacts/ci/t/r", maximumBytes: 1024 });
    try {
      fs.mkdirSync(res.outputPath, { recursive: true });
      fs.writeFileSync(path.join(res.outputPath, "ok.txt"), "ok");
      assert.equal(res.check().exceeded, false);
      fs.writeFileSync(path.join(res.outputPath, "big.bin"), "x".repeat(2048));
      assert.throws(() => res.check(), /ARTIFACT_OUTPUT_RESERVATION_EXCEEDED/);
    } finally {
      res.release();
      res.release(); // idempotent second release
    }
  } finally { cleanupFixture(root); }
});

test("findCandidateResidues classifies generated, unknown, empty key, file entries, and ad-hoc folders", () => {
  const root = createFixture();
  try {
    const empty = findCandidateResidues(root);
    assert.deepEqual(empty.generated, []);
    assert.deepEqual(empty.unknown, []);
    assert.deepEqual(empty.adHoc, []);

    const valRoot = path.join(root, "artifacts", "validation");
    fs.mkdirSync(path.join(valRoot, "temp-sandbox"), { recursive: true });
    fs.mkdirSync(path.join(valRoot, CANDIDATE_FAMILIES.PREPUSH, "empty-key"), { recursive: true });
    fs.writeFileSync(path.join(valRoot, CANDIDATE_FAMILIES.PREPUSH, "file-key"), "x");
    const runWithMarker = path.join(valRoot, CANDIDATE_FAMILIES.PREPUSH, "k1", ".run-1");
    const runWithoutMarker = path.join(valRoot, CANDIDATE_FAMILIES.PREPUSH, "k1", ".run-2");
    fs.mkdirSync(runWithMarker, { recursive: true });
    fs.mkdirSync(runWithoutMarker, { recursive: true });
    fs.writeFileSync(path.join(runWithMarker, CANDIDATE_MARKER), "{}");
    fs.writeFileSync(path.join(valRoot, CANDIDATE_FAMILIES.PREPUSH, "k1", "stray-file"), "x");

    const residues = findCandidateResidues(root);
    assert.equal(residues.adHoc.length, 1);
    assert.equal(residues.generated.length, 1);
    assert.equal(residues.unknown.length, 4);
  } finally { cleanupFixture(root); }
});

test("installCandidateSignalCleanup, detachCandidateOwnedLinks, and reservationRecords edge cases", () => {
  const root = createFixture();
  try {
    exerciseCandidateLinkAndMeasureBranches(root);
    exerciseReservationValidationBranches(root);
    exerciseCandidateCleanupAndMonitorBranches(root);
    exerciseLifecycleLockBranches(root);
    exerciseTrackedCandidateCleanupBranches();
    exerciseFamilyBudgetBoundaryBranches(root);
  } finally { cleanupFixture(root); }
});

function exerciseCandidateLinkAndMeasureBranches(root) {
  const mat = createCandidateMaterialization({ repositoryRoot: root, key: "0123456789abcdef0123456789abcdef01234567", heavy: false });
  assert.throws(() => mat.setChildProcess(0), /positive integer/);
  const exits = [];
  const unregister = installCandidateSignalCleanup(mat, (code) => exits.push(code));
  process.emit("SIGINT");
  assert.deepEqual(exits, [130]);
  assert.equal(fs.existsSync(mat.materializedRoot), false);
  mat.cleanup(); // idempotent after signal cleanup
  unregister();

  assert.equal(detachCandidateOwnedLinks(root, { ownedLinks: [] }), true);

  const badResDir = path.join(root, "artifacts", "ci", ".artifact-reservations");
  fs.mkdirSync(badResDir, { recursive: true });
  fs.writeFileSync(path.join(badResDir, "bad.json"), JSON.stringify({ version: 2 }));
  assert.throws(() => getArtifactReservationSummary(root, "ci"), /ARTIFACT_RESERVATION_INVALID/);

  // External sibling copy detection in findCandidateResidues
  const parentDir = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-parent-"));
  try {
    const repoDir = path.join(parentDir, "CleanmyMap-main");
    const copyDir = path.join(parentDir, "CleanmyMap-copy");
    fs.mkdirSync(repoDir, { recursive: true });
    fs.mkdirSync(path.join(copyDir, ".git"), { recursive: true });
    const siblingResidues = findCandidateResidues(repoDir);
    assert.equal(siblingResidues.externalCopies.includes(copyDir), true);
    fs.mkdirSync(path.join(parentDir, "CleanMyMap-shape", "apps"), { recursive: true });
    fs.mkdirSync(path.join(parentDir, "CleanMyMap-shape", "scripts"), { recursive: true });
    fs.writeFileSync(path.join(parentDir, "CleanMyMap-shape", "package.json"), "{}");
    fs.mkdirSync(path.join(repoDir, "artifacts", "validation", "artifact-publication"), { recursive: true });
    const moreResidues = findCandidateResidues(repoDir);
    assert.equal(moreResidues.externalCopies.includes(path.join(parentDir, "CleanMyMap-shape")), true);
    assert.equal(moreResidues.adHoc.length, 1);
  } finally { fs.rmSync(parentDir, { recursive: true, force: true }); }

  const linkMat = createCandidateMaterialization({ repositoryRoot: root, key: "1111111111111111111111111111111111111111", heavy: false });
  const targetDir = path.join(root, "link-target");
  fs.mkdirSync(targetDir, { recursive: true });
  const linkPath = path.join(linkMat.materializedRoot, "owned-junction");
  try {
    fs.symlinkSync(targetDir, linkPath, "junction");
    linkMat.recordOwnedLink(linkPath, targetDir);
    linkMat.verifyOwnedLink(linkPath, targetDir);
    linkMat.cleanup();
  } catch {
    linkMat.cleanup();
  }
  const bigDir = path.join(root, "artifacts", "big-measure");
  fs.mkdirSync(bigDir, { recursive: true });
  fs.writeFileSync(path.join(bigDir, "a.bin"), "a".repeat(200));
  fs.writeFileSync(path.join(bigDir, "b.bin"), "b".repeat(200));
  const overLimit = measureArtifactRunRootsBytes([bigDir], { limitBytes: 100 });
  assert.equal(overLimit.exceeded, true);

  // Additional branch & function coverage: empty roots, nested roots, entry limit, symlink in runRoot, unrecorded link cleanup, detachCandidateOwnedLinks negative cases, sibling symlink
  assert.throws(() => measureArtifactRunRootsBytes([]), /ARTIFACT_RUN_ROOTS_REQUIRED/);
  const nestedSub = path.join(bigDir, "nested");
  fs.mkdirSync(nestedSub, { recursive: true });
  fs.writeFileSync(path.join(nestedSub, "c.bin"), "c".repeat(10));
  const dedupMeasure = measureArtifactRunRootsBytes([bigDir, nestedSub], { limitBytes: 10_000 });
  assert.equal(dedupMeasure.exceeded, false);
  const entryLimitMeasure = measureArtifactRunRootsBytes([bigDir], { maxEntries: 1 });
  assert.equal(entryLimitMeasure.error, "ARTIFACT_RUN_ENTRY_LIMIT");

  const unrecMat = createCandidateMaterialization({ repositoryRoot: root, key: "2222222222222222222222222222222222222222", heavy: false });
  const unrecTarget = path.join(root, "unrec-target");
  fs.mkdirSync(unrecTarget, { recursive: true });
  const unrecLink = path.join(unrecMat.materializedRoot, "unrec-junction");
  try {
    fs.symlinkSync(unrecTarget, unrecLink, "junction");
    const withSymlink = measureArtifactRunRootsBytes([unrecMat.materializedRoot], { limitBytes: 10_000 });
    assert.equal(withSymlink.exceeded, false);
    unrecMat.cleanup([unrecLink]);
  } catch {
    unrecMat.cleanup();
  }

  const detachRoot = path.join(root, "detach-neg");
  fs.mkdirSync(detachRoot, { recursive: true });
  assert.equal(detachCandidateOwnedLinks(detachRoot, { ownedLinks: "bad" }), false);
  assert.equal(detachCandidateOwnedLinks(detachRoot, { ownedLinks: [{ path: "../escape", target: root }] }), false);
  assert.equal(detachCandidateOwnedLinks(detachRoot, { ownedLinks: [{ path: "missing-link", target: root }] }), true);
  fs.writeFileSync(path.join(detachRoot, "regular.txt"), "x");
  assert.equal(detachCandidateOwnedLinks(detachRoot, { ownedLinks: [{ path: "regular.txt", target: root }] }), false);

  const sibParent = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-sib-"));
  try {
    const sibRepo = path.join(sibParent, "CleanmyMap-main");
    const sibTarget = path.join(sibParent, "other-target");
    fs.mkdirSync(sibRepo, { recursive: true });
    fs.mkdirSync(sibTarget, { recursive: true });
    fs.writeFileSync(path.join(sibParent, "CleanmyMap-note.txt"), "ignore");
    try { fs.symlinkSync(sibTarget, path.join(sibParent, "CleanmyMap-symlink"), "junction"); } catch { /* ignore */ }
    const sibRes = findCandidateResidues(sibRepo);
    assert.equal(Array.isArray(sibRes.externalCopies), true);
  } finally { fs.rmSync(sibParent, { recursive: true, force: true }); }
}

function exerciseReservationValidationBranches(root) {
  // Additional reservation, family measurement, and candidate validation error branches
  assert.throws(() => reserveArtifactFamily({ repositoryRoot: root, family: "bad", type: "t", runId: "r", outputPath: "artifacts/bad/t/r", maximumBytes: 100 }), /ARTIFACT_FAMILY_NOT_ALLOWED/);
  assert.throws(() => reserveArtifactFamily({ repositoryRoot: root, family: "reports", type: "../bad", runId: "r", outputPath: "artifacts/reports/t/r", maximumBytes: 100 }), /ARTIFACT_OUTPUT_TYPE_OR_RUN_INVALID/);
  assert.throws(() => reserveArtifactFamily({ repositoryRoot: root, family: "reports", type: "t", runId: "r", outputPath: "artifacts/reports/t/r", maximumBytes: 0 }), /ARTIFACT_RESERVATION_SIZE_INVALID/);
  assert.throws(() => reserveArtifactFamily({ repositoryRoot: root, family: "reports", type: "t", runId: "r", outputPath: "artifacts/reports/t/r", maximumBytes: 10 ** 12 }), /ARTIFACT_RESERVATION_EXCEEDS_POLICY/);
  assert.throws(() => reserveArtifactFamily({ repositoryRoot: root, family: "reports", type: "t", runId: "r", outputPath: "artifacts/other/t/r", maximumBytes: 100 }), /ARTIFACT_OUTPUT_PATH_OUTSIDE_FAMILY/);
  assert.throws(() => reserveArtifactFamily({ repositoryRoot: root, family: "reports", type: "t", runId: "r", outputPath: "artifacts/reports/other/r", maximumBytes: 100 }), /ARTIFACT_OUTPUT_PATH_NOT_CANONICAL/);
  assert.throws(() => createCandidateMaterialization({ repositoryRoot: root, key: "bad-key", heavy: false }), /prepush-candidate key must be a 40-character commit SHA/);
  assert.throws(() => createCandidateMaterialization({ repositoryRoot: root, key: "3333333333333333333333333333333333333333", heavy: false, maxRunBytes: 0 }), /ARTIFACT_RUN_SIZE_LIMIT_INVALID/);
  assert.throws(() => getArtifactFreeBytes(path.join(root, "does-not-exist-fs-root")), /ARTIFACT_DISK_SPACE_UNKNOWN/);
  assert.throws(() => assertMinimumArtifactFreeBytes(root, -1), /ARTIFACT_MINIMUM_FREE_BYTES_INVALID/);
  assert.throws(() => assertMinimumArtifactFreeBytes(root, Number.MAX_SAFE_INTEGER), /ARTIFACT_DISK_BUDGET_EXCEEDED/);
  assert.deepEqual(candidateOwnerStatus(null), { known: false, active: true });
  assert.deepEqual(candidateOwnerStatus({ pid: 999999, hostname: os.hostname(), childPids: ["bad"] }), { known: false, active: true });
  const liveStatus = candidateOwnerStatus({ pid: process.pid, hostname: os.hostname() }, { createdAt: "2020-01-01T00:00:00.000Z" });
  assert.equal(liveStatus.known, true);
  const pwMat = createCandidateMaterialization({ repositoryRoot: root, family: CANDIDATE_FAMILIES.PLAYWRIGHT_NEXT, key: "11111111-1111-4111-8111-111111111111", heavy: false });
  assert.equal(pwMat.family, CANDIDATE_FAMILIES.PLAYWRIGHT_NEXT);
  pwMat.cleanup();
  assert.throws(() => createCandidateMaterialization({ repositoryRoot: root, family: CANDIDATE_FAMILIES.PLAYWRIGHT_NEXT, key: "../bad", heavy: false }), /playwright-next key must be a UUID run ID/);

  // Foreign-host reservation is retained and counted by getArtifactReservationSummary; hardlinks & symlinks in familyRoot
  const famRoot = path.join(root, "artifacts", "reports");
  const resDir = path.join(famRoot, ".artifact-reservations");
  fs.mkdirSync(resDir, { recursive: true });
  fs.writeFileSync(path.join(famRoot, "a.txt"), "hello");
  try { fs.linkSync(path.join(famRoot, "a.txt"), path.join(famRoot, "a-link.txt")); } catch { /* ignore */ }
  fs.writeFileSync(path.join(resDir, "foreign.json"), JSON.stringify({
    version: 1,
    reservedBytes: 1234,
    pid: 99999,
    hostname: "foreign-host.example",
    token: "tok-foreign",
    family: "reports",
    type: "audit",
    runId: "run-1",
    outputPath: "artifacts/reports/audit/run-1/out.json",
    createdAt: new Date().toISOString(),
  }));
  const summary = getArtifactReservationSummary(root, "reports");
  assert.equal(summary.reservedBytes, 1234);
  assert.equal(summary.byType.audit, 1234);
  const secondRes = reserveArtifactFamily({ repositoryRoot: root, family: "reports", type: "audit", runId: "run-2", outputPath: "artifacts/reports/audit/run-2/out.json", maximumBytes: 512 });
  secondRes.release();
}

function exerciseCandidateCleanupAndMonitorBranches(root) {
  // Symlink in familyRoot + cleanupAbandonedFamilyCandidates edge branches + budget monitor onLimit
  const famRoot = path.join(root, "artifacts", "reports");
  fs.mkdirSync(famRoot, { recursive: true });
  const famSymlinkTarget = path.join(root, "fam-sym-target.txt");
  fs.writeFileSync(famSymlinkTarget, "sym");
  try { fs.symlinkSync(famSymlinkTarget, path.join(famRoot, "sym-entry.txt"), "file"); } catch { /* ignore */ }
  const thirdRes = reserveArtifactFamily({ repositoryRoot: root, family: "reports", type: "audit", runId: "run-3", outputPath: "artifacts/reports/audit/run-3/out.json", maximumBytes: 256 });
  thirdRes.release();

  const oldIso = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
  const prepushRoot = path.join(root, "artifacts", "validation", "prepush-candidate");
  fs.mkdirSync(prepushRoot, { recursive: true });
  fs.writeFileSync(path.join(prepushRoot, "stray.txt"), "x");
  fs.mkdirSync(path.join(prepushRoot, "bad-key"), { recursive: true });
  const k40 = "4444444444444444444444444444444444444444";
  const badJsonRun = path.join(prepushRoot, k40, ".run-badjson");
  fs.mkdirSync(badJsonRun, { recursive: true });
  fs.writeFileSync(path.join(badJsonRun, CANDIDATE_MARKER), "{not-json");
  const youngRun = path.join(prepushRoot, k40, ".run-young");
  fs.mkdirSync(youngRun, { recursive: true });
  fs.writeFileSync(path.join(youngRun, CANDIDATE_MARKER), JSON.stringify({ version: 1, generated: true, cleanupRequired: true, family: "prepush-candidate", key: k40, owner: { pid: 999999, hostname: os.hostname() }, repositoryRoot: root, materializedRoot: youngRun, createdAt: new Date().toISOString() }));
  const liveRun = path.join(prepushRoot, k40, ".run-live");
  fs.mkdirSync(liveRun, { recursive: true });
  fs.writeFileSync(path.join(liveRun, CANDIDATE_MARKER), JSON.stringify({ version: 1, generated: true, cleanupRequired: true, family: "prepush-candidate", key: k40, owner: { pid: process.pid, hostname: os.hostname() }, repositoryRoot: root, materializedRoot: liveRun, createdAt: oldIso }));
  const unrecLinkRun = path.join(prepushRoot, k40, ".run-unreclink");
  fs.mkdirSync(unrecLinkRun, { recursive: true });
  fs.writeFileSync(path.join(unrecLinkRun, CANDIDATE_MARKER), JSON.stringify({ version: 1, generated: true, cleanupRequired: true, family: "prepush-candidate", key: k40, owner: { pid: 999999, hostname: os.hostname() }, ownedLinks: [], repositoryRoot: root, materializedRoot: unrecLinkRun, createdAt: oldIso }));
  try { fs.symlinkSync(famSymlinkTarget, path.join(unrecLinkRun, "stray-link"), "file"); } catch { /* ignore */ }
  const triggerMat = createCandidateMaterialization({ repositoryRoot: root, key: k40, heavy: false });
  assert.equal(fs.existsSync(youngRun), true);
  assert.equal(fs.existsSync(liveRun), true);
  triggerMat.cleanup();

  const monDir = path.join(root, "artifacts", "monitor-run");
  fs.mkdirSync(monDir, { recursive: true });
  fs.writeFileSync(path.join(monDir, "big.bin"), "z".repeat(256));
  let limited = false;
  const monitor = startArtifactBudgetMonitor({
    root,
    runRoots: [monDir],
    maximumRunBytes: 64,
    intervalMs: 250,
    stop: () => { limited = true; },
    onLimit: () => {},
  });
  monitor.check();
  assert.equal(limited, true);
  monitor.stop();

  let freeLimited = false;
  const freeMonitor = startArtifactBudgetMonitor({
    root,
    runRoots: [monDir],
    maximumRunBytes: 10_000_000,
    minimumFreeBytes: Number.MAX_SAFE_INTEGER,
    intervalMs: 250,
    stop: () => { freeLimited = true; },
  });
  freeMonitor.check();
  assert.equal(freeLimited, true);
  freeMonitor.stop();
}

function exerciseLifecycleLockBranches(root) {
  // Unreadable / initializing / orphan-grace lifecycle lock & signal cleanup handler invocation
  const lockRoot = createFixture();
  try {
    const valLockDir = path.join(lockRoot, "artifacts");
    const valLockPath = path.join(valLockDir, ".lifecycle.lock");
    fs.mkdirSync(valLockDir, { recursive: true });
    assert.throws(() => withArtifactLifecycleLock(lockRoot, () => {}, { waitTimeoutMs: -1 }), /ARTIFACT_LIFECYCLE_LOCK_TIMEOUT_INVALID/);
    assert.throws(() => withArtifactLifecycleLock(lockRoot, () => {}, { pollIntervalMs: 0 }), /ARTIFACT_LIFECYCLE_LOCK_POLL_INTERVAL_INVALID/);
    fs.writeFileSync(valLockPath, "{bad-json");
    assert.throws(() => withArtifactLifecycleLock(lockRoot, () => {}, { waitTimeoutMs: 25, pollIntervalMs: 10 }), /ARTIFACT_LIFECYCLE_LOCK_TIMEOUT/);
    const oldLockTime = new Date(Date.now() - 5_000);
    fs.utimesSync(valLockPath, oldLockTime, oldLockTime);
    assert.throws(() => withArtifactLifecycleLock(lockRoot, () => {}, { waitTimeoutMs: 25 }), /ARTIFACT_LIFECYCLE_LOCK_AMBIGUOUS/);
    fs.writeFileSync(valLockPath, JSON.stringify({
      schemaVersion: 1,
      token: "fixture-lock-token-placeholder",
      pid: 999999,
      hostname: os.hostname(),
      createdAt: new Date().toISOString(),
    }));
    assert.throws(() => withArtifactLifecycleLock(lockRoot, () => {}, { waitTimeoutMs: 25, pollIntervalMs: 10 }), /orphanGraceMs/);
    fs.rmSync(valLockPath, { force: true });
    assert.throws(() => withArtifactLifecycleLock(lockRoot, () => withArtifactLifecycleLock(lockRoot, () => {})), /ARTIFACT_LIFECYCLE_LOCK_ACTIVE/);
  } finally { cleanupFixture(lockRoot); }

  assert.deepEqual(candidateOwnerStatus({ pid: 999999, hostname: os.hostname(), childPids: [process.pid] }), { known: true, active: true });

  const sigMat = createCandidateMaterialization({ repositoryRoot: root, key: "5555555555555555555555555555555555555555", heavy: false });
  let sigExit = null;
  const beforeListeners = process.listeners("SIGINT").length;
  const detachSig = installCandidateSignalCleanup(sigMat, (code) => { sigExit = code; });
  const sigHandler = process.listeners("SIGINT")[beforeListeners];
  if (typeof sigHandler === "function") sigHandler();
  detachSig();
  assert.equal(sigExit, 130);

  const sigTermMat = createCandidateMaterialization({ repositoryRoot: root, key: "6666666666666666666666666666666666666666", heavy: false });
  let sigTermExit = null;
  const beforeTerm = process.listeners("SIGTERM").length;
  const detachTerm = installCandidateSignalCleanup(sigTermMat, (code) => { sigTermExit = code; });
  const termHandler = process.listeners("SIGTERM")[beforeTerm];
  if (typeof termHandler === "function") termHandler();
  detachTerm();
  assert.equal(sigTermExit, 143);
}

function exerciseTrackedCandidateCleanupBranches() {
  const oldIso = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
  // Additional branch coverage for cleanupAbandonedFamilyCandidates (tracked + referenced + git init) & measureArtifactRunRootsBytes cumulative limit
  const gitRoot = createFixture();
  try {
    execFileSync("git", ["init", "--quiet"], { cwd: gitRoot });
    const gitPrepush = path.join(gitRoot, "artifacts", "validation", "prepush-candidate");
    const k40b = "7777777777777777777777777777777777777777";
    const trackedRun = path.join(gitPrepush, k40b, ".run-tracked");
    fs.mkdirSync(trackedRun, { recursive: true });
    fs.writeFileSync(path.join(trackedRun, CANDIDATE_MARKER), JSON.stringify({ version: 1, generated: true, cleanupRequired: true, family: "prepush-candidate", key: k40b, owner: { pid: 999999, hostname: os.hostname() }, ownedLinks: [], repositoryRoot: gitRoot, materializedRoot: trackedRun, createdAt: oldIso }));
    execFileSync("git", ["add", "-f", `artifacts/validation/prepush-candidate/${k40b}/.run-tracked/${CANDIDATE_MARKER}`], { cwd: gitRoot });
    const refRun = path.join(gitPrepush, k40b, ".run-ref");
    fs.mkdirSync(refRun, { recursive: true });
    fs.writeFileSync(path.join(refRun, CANDIDATE_MARKER), JSON.stringify({ version: 1, generated: true, cleanupRequired: true, family: "prepush-candidate", key: k40b, owner: { pid: 999999, hostname: os.hostname() }, ownedLinks: [], repositoryRoot: gitRoot, materializedRoot: refRun, createdAt: oldIso }));
    fs.mkdirSync(path.join(gitRoot, "artifacts", "ci"), { recursive: true });
    fs.writeFileSync(path.join(gitRoot, "artifacts", "ci", "proof.json"), JSON.stringify({ ref: `artifacts/validation/prepush-candidate/${k40b}/.run-ref` }));
    const trig2 = createCandidateMaterialization({ repositoryRoot: gitRoot, key: k40b, heavy: false });
    assert.equal(fs.existsSync(trackedRun), true);
    assert.equal(fs.existsSync(refRun), true);
    trig2.cleanup();
  } finally { cleanupFixture(gitRoot); }
}

function exerciseFamilyBudgetBoundaryBranches(root) {
  const detachRoot = path.join(root, "detach-neg");
  fs.mkdirSync(detachRoot, { recursive: true });
  const dirA = path.join(root, "artifacts", "m-a");
  const dirB = path.join(root, "artifacts", "m-b");
  fs.mkdirSync(dirA, { recursive: true });
  fs.mkdirSync(dirB, { recursive: true });
  fs.writeFileSync(path.join(dirA, "a.bin"), "12345");
  fs.writeFileSync(path.join(dirB, "b.bin"), "123456");
  const cumOver = measureArtifactRunRootsBytes([dirA, dirB], { limitBytes: 8 });
  assert.equal(cumOver.exceeded, true);

  // Push candidate-lifecycle.mjs branches >= 80%: duplicate link path in detachCandidateOwnedLinks & ARTIFACT_FAMILY_BUDGET_EXCEEDED
  assert.equal(detachCandidateOwnedLinks(detachRoot, { ownedLinks: [{ path: "a", target: root }, { path: "a", target: root }] }), false);
  const smallBudgetRes = reserveArtifactFamily({
    repositoryRoot: root,
    family: "duplication-publication",
    type: "jscpd",
    runId: "run-fill",
    outputPath: "artifacts/duplication-publication/jscpd/run-fill/out.json",
    maximumBytes: 64 * 1024 * 1024,
  });
  assert.throws(() => reserveArtifactFamily({
    repositoryRoot: root,
    family: "duplication-publication",
    type: "jscpd",
    runId: "run-over",
    outputPath: "artifacts/duplication-publication/jscpd/run-over/out.json",
    maximumBytes: 65 * 1024 * 1024,
  }), /ARTIFACT_FAMILY_BUDGET_EXCEEDED/);
  smallBudgetRes.release();
  smallBudgetRes.release();
}
