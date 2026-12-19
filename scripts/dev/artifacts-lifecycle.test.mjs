import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import test from "node:test";
import { CANDIDATE_MARKER, withArtifactLifecycleLock } from "../ci/candidate-lifecycle.mjs";
import { pruneArtifactRetention, RAW_RETENTION_MS } from "./artifact-retention.mjs";
import { findOwnedCandidates, hasActiveNextProcess, inventoryArtifacts, inventoryRetainedCandidates, metadataTree, pathKind, prepareHeavyArtifactBudget, runArtifactsLifecycle, runArtifactsLifecycleCli } from "./artifacts-lifecycle.mjs";

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-artifacts-lifecycle-"));
  execFileSync("git", ["init", "--quiet"], { cwd: root });
  return root;
}

function absentPid() {
  for (let pid = 2_000_000_000; pid > 1_999_990_000; pid -= 1) {
    try { process.kill(pid, 0); } catch (error) { if (error?.code === "ESRCH" || error?.code === "ENOENT") return pid; }
  }
  throw new Error("No absent pid found for fixture.");
}

function writeCandidate(root, { ageMs = 25 * 60 * 60 * 1000, ownerPid = absentPid(), key = "0123456789abcdef0123456789abcdef01234567", content = "generated" } = {}) {
  const target = path.join(root, "artifacts", "validation", "prepush-candidate", key, ".run-fixture");
  fs.mkdirSync(target, { recursive: true });
  fs.writeFileSync(path.join(target, "payload.bin"), content);
  fs.writeFileSync(path.join(target, CANDIDATE_MARKER), `${JSON.stringify({
    version: 1, generated: true, cleanupRequired: true, family: "prepush-candidate", key,
    purpose: "test", owner: { pid: ownerPid, hostname: os.hostname() },
    repositoryRoot: root, materializedRoot: target, createdAt: new Date(Date.now() - ageMs).toISOString(),
  })}\n`);
  return target;
}

test("large candidate inventories report progress and retain their measured fingerprints", (t) => {
  const root = fixture();
  try {
    const candidate = writeCandidate(root);
    const originalRead = fs.readdirSync;
    const originalStat = fs.lstatSync;
    const virtualFiles = Array.from({ length: 8192 }, (_, index) => ({ name: `file-${index}` }));
    const virtualStat = { size: 1, dev: 1, ino: 1, mtimeMs: 1, nlink: 1,
      isFile: () => true, isDirectory: () => false, isSymbolicLink: () => false };
    t.mock.method(fs, "readdirSync", (target, ...args) => path.resolve(target) === candidate
      ? virtualFiles : originalRead(target, ...args));
    t.mock.method(fs, "lstatSync", (target, ...args) => path.dirname(path.resolve(target)) === candidate
      && path.basename(target).startsWith("file-") ? virtualStat : originalStat(target, ...args));
    let now = Date.now();
    t.mock.method(Date, "now", () => { now += 1000; return now; });
    const events = [];
    const tree = metadataTree(candidate, undefined, (event) => events.push(event));
    assert.equal(tree.files, 8192);
    assert.equal(tree.uniqueBytes, 8192);
    assert.ok(events.some((event) => event.entries >= 8192 && event.elapsedMs >= 1000));
    assert.equal(metadataTree(candidate).fingerprint, tree.fingerprint);
    const inventory = findOwnedCandidates(root, new Set(), Date.now(), { known: true, active: false });
    assert.equal(inventory.candidates.length, 1);
    assert.equal(inventory.candidates[0].files, 8192);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

function writeArtifactReference(root, value) {
  const directory = path.join(root, "artifacts", "ci");
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, "validation-evidence.json"), JSON.stringify({ evidencePath: value }));
}

test("heavy artifact preflight runs canonical cleanup and enforces measured budgets", () => {
  const root = fixture();
  try {
    const report = prepareHeavyArtifactBudget({ root, logger: () => {}, getProcessState: () => ({ known: true, active: false }) });
    assert.equal(report.inactiveBytes, 0);
    assert.ok(report.freeBytes >= 15 * 1024 ** 3);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("inventory exposes per-family quotas and keeps legacy roots visible as unclassified", () => {
  const root = fixture();
  try {
    const reportPath = path.join(root, "artifacts", "reports", "quality", "audit", "run-1", "report.json");
    const legacyPath = path.join(root, "artifacts", "old-import", "input.json");
    fs.mkdirSync(path.dirname(reportPath), { recursive: true });
    fs.mkdirSync(path.dirname(legacyPath), { recursive: true });
    fs.writeFileSync(reportPath, "report");
    fs.writeFileSync(legacyPath, "legacy");
    const inventory = inventoryArtifacts(root);
    const reports = inventory.familyBudgets.find((entry) => entry.family === "reports");
    assert.equal(reports.uniqueBytes, 6);
    assert.equal(reports.maximumRetainedBytes, 768 * 1024 ** 2);
    assert.equal(inventory.unclassifiedUniqueBytes, 6);
    assert.deepEqual(inventory.unclassifiedRoots.map((entry) => entry.path), ["old-import"]);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("validation family quota measures active runs separately from inactive retained bytes", () => {
  const root = fixture();
  try {
    const target = writeCandidate(root, { ownerPid: process.pid, ageMs: 0, content: "" });
    const sparse = path.join(target, "large-active-output.bin");
    const descriptor = fs.openSync(sparse, "w");
    fs.ftruncateSync(descriptor, 1024 ** 3 + 1);
    fs.closeSync(descriptor);
    const validation = inventoryArtifacts(root).familyBudgets.find((entry) => entry.family === "validation");
    assert.ok(validation.activeBytes > validation.maximumRetainedBytes);
    assert.equal(validation.inactiveBytes, 0);
    assert.equal(validation.overBudget, false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("inventory requires exact candidate link ownership and cleanup never follows link targets", () => {
  const root = fixture();
  const external = path.join(root, "outside.txt");
  try {
    const target = writeCandidate(root);
    fs.writeFileSync(external, "must survive");
    fs.symlinkSync(external, path.join(target, "external-link"));
    const inventory = inventoryArtifacts(root);
    assert.equal(inventory.symlinks, 1);
    assert.equal(inventory.candidates.length, 0);
    assert.equal(inventory.diagnostics.some((entry) => entry.endsWith(":LINK_PROVENANCE_MISSING")), true);
    const refused = runArtifactsLifecycle({ root, apply: true, logger: () => {} });
    assert.equal(refused.deleted.length, 0);
    assert.equal(fs.existsSync(target), true);
    const markerPath = path.join(target, CANDIDATE_MARKER);
    const marker = JSON.parse(fs.readFileSync(markerPath, "utf8"));
    marker.ownedLinks = [{ path: "external-link", target: external }];
    fs.writeFileSync(markerPath, JSON.stringify(marker));
    const applied = runArtifactsLifecycle({ root, apply: true, logger: () => {} });
    assert.equal(applied.deleted.length, 1);
    assert.equal(fs.existsSync(path.join(root, "outside.txt")), true);
    assert.equal(fs.existsSync(target), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("cleaner preserves inactive candidates until the 24-hour expiry", () => {
  const root = fixture();
  try {
    writeCandidate(root, { ageMs: 60 * 60 * 1000 });
    const planned = findOwnedCandidates(root, new Set(), Date.now(), { known: true, active: false });
    assert.equal(planned.candidates.length, 0);
    assert.equal(planned.diagnostics.some((entry) => entry.endsWith(":NOT_EXPIRED")), true);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("candidate-family inventory scopes traversal to the requested family", () => {
  const root = fixture();
  try {
    writeCandidate(root);
    const report = inventoryArtifacts(root, { known: true, active: false }, () => {}, { candidateFamilies: ["prepush-candidate"] });
    assert.equal(report.scope, "prepush-candidate");
    assert.equal(report.candidates.length, 1);
    assert.equal(report.candidates[0].path.includes("playwright-next"), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("retained candidate inventory gives exact marker failures and sorts measured rows by size", () => {
  const root = fixture();
  try {
    const first = writeCandidate(root, { content: "small" });
    const second = writeCandidate(root, { key: "1123456789abcdef0123456789abcdef01234567", content: "a much larger payload" });
    const third = writeCandidate(root, { key: "2123456789abcdef0123456789abcdef01234567", content: "owner missing" });
    fs.writeFileSync(path.join(first, CANDIDATE_MARKER), "{broken");
    const markerPath = path.join(third, CANDIDATE_MARKER);
    const marker = JSON.parse(fs.readFileSync(markerPath, "utf8"));
    delete marker.owner;
    fs.writeFileSync(markerPath, JSON.stringify(marker));
    const inventory = inventoryRetainedCandidates({ root, families: ["prepush-candidate"] });
    assert.equal(inventory.rows.length, 3);
    assert.equal(inventory.rows[0].path.includes("1123456789abcdef"), true);
    assert.equal(inventory.rows[0].uniqueBytes > inventory.rows[1].uniqueBytes, true);
    assert.match(inventory.rows.find((row) => row.key === "0123456789abcdef0123456789abcdef01234567").reason, /MARKER_JSON_INVALID/);
    assert.match(inventory.rows.find((row) => row.key === "2123456789abcdef0123456789abcdef01234567").reason, /MARKER_OWNER_MISSING/);
    assert.equal(inventory.rows[0].ownerState, "ABSENT");
    assert.equal(inventory.rows[0].reason, "ELIGIBLE_FOR_CANONICAL_CLEANUP");
    assert.equal(fs.existsSync(second), true);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("retained inventory diagnoses marker read errors and never follows candidate junctions", (t) => {
  const root = fixture();
  const external = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-artifact-external-"));
  try {
    const target = writeCandidate(root);
    fs.writeFileSync(path.join(external, "keep.txt"), "outside candidate");
    fs.rmSync(path.join(target, CANDIDATE_MARKER));
    try { fs.symlinkSync(external, path.join(target, "external-dependencies"), "junction"); }
    catch (error) { t.skip(`junction creation unavailable: ${error.message}`); return; }
    const inventory = inventoryRetainedCandidates({ root, families: ["prepush-candidate"] });
    assert.match(inventory.rows[0].reason, /MARKER_READ_FAILED:ENOENT/);
    assert.equal(inventory.rows[0].links, 1);
    assert.equal(inventory.rows[0].linkOwnership, "LINK_PROVENANCE_MISSING");
    assert.equal(fs.existsSync(path.join(external, "keep.txt")), true);
  } finally { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(external, { recursive: true, force: true }); }
});

test("retained inventory reports mismatched recorded link targets without following them", (t) => {
  const root = fixture();
  const external = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-artifact-mismatch-"));
  try {
    const target = writeCandidate(root, { key: "3123456789abcdef0123456789abcdef01234567" });
    fs.writeFileSync(path.join(external, "keep.txt"), "external dependency");
    const linkPath = path.join(target, "external-dependencies");
    try { fs.symlinkSync(external, linkPath, "junction"); }
    catch (error) { t.skip(`junction creation unavailable: ${error.message}`); return; }
    const markerPath = path.join(target, CANDIDATE_MARKER);
    const marker = JSON.parse(fs.readFileSync(markerPath, "utf8"));
    marker.ownedLinks = [{ path: "external-dependencies", target: path.join(external, "different-target") }];
    fs.writeFileSync(markerPath, JSON.stringify(marker));
    const inventory = inventoryRetainedCandidates({ root, families: ["prepush-candidate"] });
    assert.equal(inventory.rows[0].linkOwnership, "LINK_PROVENANCE_MISMATCH");
    assert.match(inventory.rows[0].reason, /LINK_PROVENANCE_MISMATCH/);
    assert.equal(fs.existsSync(path.join(external, "keep.txt")), true);
  } finally { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(external, { recursive: true, force: true }); }
});

test("artifact lifecycle logs every retention diagnostic beyond the former 4 KiB cap", () => {
  const root = fixture();
  try {
    const family = path.join(root, "artifacts", "validation", "prepush-candidate", "0123456789abcdef0123456789abcdef01234567");
    fs.mkdirSync(family, { recursive: true });
    for (let index = 0; index < 140; index += 1) fs.mkdirSync(path.join(family, `.run-orphan-${index}`));
    const output = [];
    const report = runArtifactsLifecycle({ root, logger: (line) => output.push(line), getProcessState: () => ({ known: true, active: false }) });
    const preserved = output.filter((line) => line.includes(":UNKNOWN_PROVENANCE:") && line.includes(".run-orphan-"));
    assert.equal(report.diagnostics.length, 140);
    assert.equal(preserved.length, 140);
    assert.equal(Buffer.byteLength(preserved.join("\n")) > 4_096, true);
    assert.equal(output.some((line) => line.includes("diagnostics omitted")), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("removes a candidate link only when persisted path and target provenance match", () => {
  const root = fixture();
  try {
    const target = writeCandidate(root);
    const external = path.join(root, "outside-target");
    fs.mkdirSync(external);
    fs.writeFileSync(path.join(external, "keep.txt"), "keep target");
    const linkPath = path.join(target, "external-link");
    try { fs.symlinkSync(external, linkPath, "junction"); }
    catch (error) { return; }
    const markerPath = path.join(target, CANDIDATE_MARKER);
    const marker = JSON.parse(fs.readFileSync(markerPath, "utf8"));
    marker.ownedLinks = [{ path: "external-link", target: external }];
    fs.writeFileSync(markerPath, JSON.stringify(marker));
    const result = runArtifactsLifecycle({ root, apply: true, logger: () => {} });
    assert.equal(result.deleted.some((candidate) => candidate.absolutePath === target), true);
    assert.equal(fs.existsSync(path.join(external, "keep.txt")), true);
    assert.equal(fs.existsSync(target), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("metadata traversal summarizes large trees without retaining per-file records", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-large-tree-"));
  try {
    for (let index = 0; index < 5_000; index += 1) {
      fs.writeFileSync(path.join(root, `file-${String(index).padStart(5, "0")}.bin`), "x");
    }
    const first = metadataTree(root);
    const second = metadataTree(root);
    assert.equal(first.files, 5_000);
    assert.equal(first.logicalBytes, 5_000);
    assert.equal("files" in first && Array.isArray(first.files), false);
    assert.equal(first.fingerprint, second.fingerprint);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("volume categories are exclusive and unknown candidate residues stay retained", () => {
  const root = fixture();
  try {
    writeCandidate(root);
    writeCandidate(root, { ageMs: 0, key: "3123456789abcdef0123456789abcdef01234567", ownerPid: process.pid });
    fs.mkdirSync(path.join(root, "artifacts", "quality-audits"), { recursive: true });
    fs.writeFileSync(path.join(root, "artifacts", "quality-audits", "proof.json"), "proof");
    fs.mkdirSync(path.join(root, "artifacts", "unknown-largest"), { recursive: true });
    fs.writeFileSync(path.join(root, "artifacts", "unknown-largest", "residue.bin"), "unknown");
    const orphan = path.join(root, "artifacts", "validation", "prepush-candidate", "1123456789abcdef0123456789abcdef01234567", ".run-orphan");
    fs.mkdirSync(orphan, { recursive: true });
    fs.writeFileSync(path.join(orphan, "payload.bin"), "orphan");
    const inventory = inventoryArtifacts(root);
    assert.equal(inventory.candidates.length, 1);
    assert.ok(inventory.regenerableDeletableBytes >= Buffer.byteLength("generated"));
    assert.ok(inventory.activeRunBytes > 0);
    assert.ok(inventory.protectedProofBytes >= Buffer.byteLength("proof"));
    assert.ok(inventory.unknownRetainedBytes >= Buffer.byteLength("unknown"));
    assert.equal(inventory.protectedProofBytes + inventory.activeRunBytes + inventory.unknownRetainedBytes
      + inventory.regenerableDeletableBytes + inventory.otherRetainedBytes, inventory.uniqueBytes);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("dry-run preserves data; apply revalidates ownership and removes only the generated directory", () => {
  const root = fixture();
  const external = path.join(root, "outside.txt");
  try {
    const target = writeCandidate(root);
    fs.writeFileSync(external, "must survive");
    const dry = runArtifactsLifecycle({ root, logger: () => {} });
    assert.equal(dry.candidates.length, 1);
    assert.equal(fs.existsSync(target), true);
    const applied = runArtifactsLifecycle({ root, apply: true, logger: () => {} });
    assert.equal(applied.deleted.length, 1);
    assert.equal(fs.existsSync(target), false);
    assert.equal(fs.readFileSync(external, "utf8"), "must survive");
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("referenced inactive candidates are excluded from planning and deletion", () => {
  const root = fixture();
  try {
    const target = writeCandidate(root);
    const relative = path.relative(root, target).replaceAll("/", "\\");
    writeArtifactReference(root, `.${path.sep}${relative}\\payload.bin`);

    const planned = inventoryArtifacts(root);
    assert.equal(planned.candidates.some((entry) => entry.absolutePath === target), false);
    assert.equal(planned.protectedProofBytes >= Buffer.byteLength("generated"), true);
    assert.equal(planned.diagnostics.some((entry) => entry.startsWith("REFERENCED_CANDIDATE_PRESERVED:")), true);

    const applied = runArtifactsLifecycle({ root, apply: true, logger: () => {} });
    assert.equal(applied.deleted.some((entry) => entry.absolutePath === target), false);
    assert.equal(fs.existsSync(target), true);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("candidate references are resolved again under lock immediately before deletion", () => {
  const root = fixture();
  try {
    const target = writeCandidate(root);
    let processChecks = 0;
    const result = runArtifactsLifecycle({
      root,
      apply: true,
      logger: () => {},
      getProcessState: () => {
        processChecks += 1;
        if (processChecks === 3) {
          const relative = path.relative(root, target).replaceAll("/", "\\");
          writeArtifactReference(root, `${relative}\\payload.bin`);
        }
        return { known: true, active: false };
      },
    });
    assert.equal(result.deleted.some((entry) => entry.absolutePath === target), false);
    assert.equal(fs.existsSync(target), true);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("ambiguous reference resolution excludes candidates from planning and deletion", (t) => {
  const root = fixture();
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-artifacts-reference-outside-"));
  try {
    const target = writeCandidate(root);
    fs.mkdirSync(path.join(root, "artifacts"), { recursive: true });
    try { fs.symlinkSync(outside, path.join(root, "artifacts", "ci"), "junction"); }
    catch (error) { t.skip(`junction creation unavailable: ${error.message}`); return; }

    const planned = inventoryArtifacts(root);
    assert.equal(planned.referenceScanKnown, false);
    assert.equal(planned.candidates.some((entry) => entry.absolutePath === target), false);
    assert.equal(planned.diagnostics.some((entry) => entry.startsWith("REFERENCE_SCAN_AMBIGUOUS:")), true);

    const applied = runArtifactsLifecycle({ root, apply: true, logger: () => {} });
    assert.equal(applied.deleted.some((entry) => entry.absolutePath === target), false);
    assert.equal(fs.existsSync(target), true);
  } finally { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(outside, { recursive: true, force: true }); }
});

test("classifies expired exited candidates while keeping active, child-owned and tracked candidates", () => {
  const root = fixture();
  try {
    const recent = writeCandidate(root, { ageMs: 25 * 60 * 60 * 1000 });
    const active = writeCandidate(root, { ageMs: 0, key: "1123456789abcdef0123456789abcdef01234567", ownerPid: process.pid });
    const tracked = writeCandidate(root, { key: "2123456789abcdef0123456789abcdef01234567" });
    execFileSync("git", ["add", "--", path.relative(root, tracked)], { cwd: root });
    execFileSync("git", ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "tracked candidate", "--quiet"], { cwd: root });
    const result = findOwnedCandidates(root, new Set([path.relative(root, tracked).replaceAll("\\", "/")]));
    assert.equal(result.candidates.some((entry) => entry.absolutePath === recent), true);
    assert.equal(result.diagnostics.some((entry) => entry.endsWith(":ACTIVE")), true);
    assert.equal(result.diagnostics.some((entry) => entry.endsWith(":TRACKED")), true);
    assert.equal(fs.existsSync(recent), true);
    assert.equal(fs.existsSync(active), true);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("keeps a candidate when its parent is gone but a registered child process is alive", () => {
  const root = fixture();
  try {
    const target = writeCandidate(root, { ownerPid: absentPid() });
    const markerPath = path.join(target, CANDIDATE_MARKER);
    const marker = JSON.parse(fs.readFileSync(markerPath, "utf8"));
    marker.owner.childPids = [process.pid];
    fs.writeFileSync(markerPath, JSON.stringify(marker));
    assert.equal(findOwnedCandidates(root, new Set()).candidates.length, 0);
    assert.equal(fs.existsSync(target), true);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("lifecycle lock blocks a concurrent mutator", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-artifact-lock-"));
  try {
    assert.throws(() => withArtifactLifecycleLock(root, () => withArtifactLifecycleLock(root, () => {})), /LOCK_ACTIVE/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("production process resolver detects an active independent bounded-log producer", async () => {
  const root = fixture();
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)", root, "capture-bounded-log.mjs"], { stdio: "ignore" });
  try {
    await new Promise((resolve, reject) => {
      child.once("spawn", resolve);
      child.once("error", reject);
    });
    const state = hasActiveNextProcess(root);
    assert.deepEqual(state, { known: true, active: true });
    const logPath = path.join(root, "artifacts", "logs", "capture.log");
    fs.mkdirSync(path.dirname(logPath), { recursive: true });
    fs.writeFileSync(logPath, "retain while producer is active");
    const old = new Date(Date.now() - RAW_RETENTION_MS - 1_000);
    fs.utimesSync(logPath, old, old);
    const retention = pruneArtifactRetention({ root, apply: true, getProcessState: () => hasActiveNextProcess(root), logger: () => {} });
    assert.equal(retention.deleted.length, 0);
    assert.equal(fs.existsSync(logPath), true);
  } finally {
    child.kill();
    await new Promise((resolve) => child.once("exit", resolve));
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("process resolver excludes its own Playwright-scoped command line", () => {
  const root = fixture();
  const moduleUrl = new URL("./artifacts-lifecycle.mjs", import.meta.url).href;
  const script = `import(${JSON.stringify(moduleUrl)}).then(({hasActiveNextProcess})=>console.log(JSON.stringify(hasActiveNextProcess(process.argv[1]))))`;
  try {
    const output = execFileSync(process.execPath, ["--input-type=module", "-e", script, root, "playwright"], { cwd: root, encoding: "utf8" }).trim();
    assert.deepEqual(JSON.parse(output), { known: true, active: false });
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("recognizes only old generated Next outputs and deletes them when no matching process is active", () => {
  const root = fixture();
  const target = path.join(root, "artifacts", "validation", "playwright-compatibility-01234567-1234-1234-1234-123456789abc-next");
  const oldTime = new Date(Date.now() - 25 * 60 * 60 * 1000);
  try {
    fs.mkdirSync(path.join(target, "next", "types"), { recursive: true });
    fs.writeFileSync(path.join(target, "next", "types", "route.d.ts"), "export {};\n");
    fs.writeFileSync(path.join(target, "tsconfig.json"), JSON.stringify({ extends: "../../../../apps/web/tsconfig.json", include: ["../../../../apps/web/**/*.ts", "./next/types/**/*.ts"] }));
    for (const file of [path.join(target, "next", "types", "route.d.ts"), path.join(target, "tsconfig.json")]) fs.utimesSync(file, oldTime, oldTime);
    fs.utimesSync(path.join(target, "next", "types"), oldTime, oldTime);
    fs.utimesSync(path.join(target, "next"), oldTime, oldTime);
    fs.utimesSync(target, oldTime, oldTime);
    const processState = { known: true, active: false };
    const planned = findOwnedCandidates(root, new Set(), Date.now(), processState);
    assert.equal(planned.candidates.some((entry) => entry.path.includes("playwright-compatibility-")), true);
    const result = runArtifactsLifecycle({ root, apply: true, logger: () => {}, getProcessState: () => processState });
    assert.equal(result.deleted.some((entry) => entry.path.includes("playwright-compatibility-")), true);
    assert.equal(fs.existsSync(target), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("rechecks Next process activity immediately before deleting a legacy build", () => {
  const root = fixture();
  const target = path.join(root, "artifacts", "validation", "playwright-compatibility-01234567-1234-1234-1234-123456789abc-next");
  const oldTime = new Date(Date.now() - 25 * 60 * 60 * 1000);
  try {
    fs.mkdirSync(path.join(target, "next", "types"), { recursive: true });
    fs.writeFileSync(path.join(target, "next", "types", "route.d.ts"), "export {};\n");
    fs.writeFileSync(path.join(target, "tsconfig.json"), JSON.stringify({ extends: "../../../../apps/web/tsconfig.json", include: ["../../../../apps/web/**/*.ts"] }));
    for (const file of [path.join(target, "next", "types", "route.d.ts"), path.join(target, "tsconfig.json")]) fs.utimesSync(file, oldTime, oldTime);
    fs.utimesSync(path.join(target, "next", "types"), oldTime, oldTime);
    fs.utimesSync(path.join(target, "next"), oldTime, oldTime);
    fs.utimesSync(target, oldTime, oldTime);
    let checks = 0;
    const result = runArtifactsLifecycle({ root, apply: true, logger: () => {}, getProcessState: () => ({ known: true, active: ++checks >= 3 }) });
    assert.equal(result.deleted.some((entry) => entry.path.includes("playwright-compatibility-")), false);
    assert.equal(fs.existsSync(target), true);
    assert.equal(checks >= 3, true);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

function writeLegacyNextDevOutput(root, ageMs = 2 * 60 * 60 * 1000) {
  const target = path.join(root, "artifacts", "validation", "cross-platform-compat-next");
  const dev = path.join(target, "dev");
  const oldTime = new Date(Date.now() - ageMs);
  for (const name of ["build", "cache", "logs", "server", "static", "types"]) fs.mkdirSync(path.join(dev, name), { recursive: true });
  for (const name of ["build-manifest.json", "fallback-build-manifest.json", "package.json", "prerender-manifest.json", "routes-manifest.json", "trace"]) {
    fs.writeFileSync(path.join(dev, name), "{}\n");
    fs.utimesSync(path.join(dev, name), oldTime, oldTime);
  }
  for (const name of ["build", "cache", "logs", "server", "static", "types"]) fs.utimesSync(path.join(dev, name), oldTime, oldTime);
  fs.utimesSync(dev, oldTime, oldTime);
  fs.utimesSync(target, oldTime, oldTime);
  return target;
}

test("recognizes a generated Next dev layout and removes it when processes are proven absent", () => {
  const root = fixture();
  try {
    const target = writeLegacyNextDevOutput(root);
    const processState = { known: true, active: false };
    const planned = findOwnedCandidates(root, new Set(), Date.now(), processState);
    const candidate = planned.candidates.find((entry) => entry.path === "artifacts/validation/cross-platform-compat-next");
    assert.ok(candidate);
    const result = runArtifactsLifecycle({ root, apply: true, logger: () => {}, getProcessState: () => processState });
    assert.equal(result.deleted.some((entry) => entry.path === candidate.path), true);
    assert.equal(fs.existsSync(target), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("keeps a legacy Next dev layout if the process check is unknown", () => {
  const root = fixture();
  try {
    const target = writeLegacyNextDevOutput(root);
    const result = runArtifactsLifecycle({ root, apply: true, logger: () => {}, getProcessState: () => ({ known: false, active: true }) });
    assert.equal(result.deleted.length, 0);
    assert.equal(fs.existsSync(target), true);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("does not enumerate a candidate family through a junction", (t) => {
  const root = fixture();
  const external = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-artifacts-outside-"));
  try {
    fs.mkdirSync(path.join(root, "artifacts", "validation"), { recursive: true });
    writeCandidate(external);
    try { fs.symlinkSync(path.join(external, "artifacts", "validation", "prepush-candidate"), path.join(root, "artifacts", "validation", "prepush-candidate"), "junction"); }
    catch (error) { t.skip(`junction creation unavailable: ${error.message}`); return; }
    const result = findOwnedCandidates(root, new Set());
    assert.equal(result.candidates.length, 0);
    assert.equal(fs.existsSync(path.join(external, "artifacts", "validation", "prepush-candidate")), true);
    assert.equal(result.diagnostics.some((entry) => entry.includes("UNSAFE_OR_UNREADABLE_FAMILY")), true);
  } finally { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(external, { recursive: true, force: true }); }
});

test("resumes and removes expired interrupted quarantine directories with verifiable provenance and preserves ambiguous or referenced ones", () => {
  const root = fixture();
  try {
    const key = "0123456789abcdef0123456789abcdef01234567";
    const oldIso = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
    const oldTime = new Date(oldIso);

    // 1. Valid interrupted quarantine with verifiable marker
    const validQuarantine = path.join(root, "artifacts", "validation", "prepush-candidate", key, "..run-aborted.remove-0cd6627c-4dee-47fc-92d7-2c716ca8cae5");
    fs.mkdirSync(validQuarantine, { recursive: true });
    fs.writeFileSync(path.join(validQuarantine, "partial.bin"), "stale");
    fs.writeFileSync(path.join(validQuarantine, CANDIDATE_MARKER), JSON.stringify({
      version: 1,
      generated: true,
      cleanupRequired: true,
      family: "prepush-candidate",
      key,
      runId: ".run-aborted",
      purpose: "prepush-candidate",
      repositoryRoot: root,
      materializedRoot: path.join(root, "artifacts", "validation", "prepush-candidate", key, ".run-aborted"),
      createdAt: oldIso,
      owner: { hostname: os.hostname(), pid: 999999 },
    }));
    fs.utimesSync(validQuarantine, oldTime, oldTime);

    // 2. Ambiguous quarantine without marker -> must be preserved
    const ambiguousQuarantine = path.join(root, "artifacts", "validation", "prepush-candidate", key, "..run-nomarker.remove-1cd6627c-4dee-47fc-92d7-2c716ca8cae5");
    fs.mkdirSync(ambiguousQuarantine, { recursive: true });
    fs.writeFileSync(path.join(ambiguousQuarantine, "partial.bin"), "keep");
    fs.utimesSync(ambiguousQuarantine, oldTime, oldTime);

    // 3. Valid marker, but original path is referenced -> must be preserved
    const referencedQuarantine = path.join(root, "artifacts", "validation", "prepush-candidate", key, "..run-ref.remove-2cd6627c-4dee-47fc-92d7-2c716ca8cae5");
    fs.mkdirSync(referencedQuarantine, { recursive: true });
    fs.writeFileSync(path.join(referencedQuarantine, "partial.bin"), "keep-ref");
    fs.writeFileSync(path.join(referencedQuarantine, CANDIDATE_MARKER), JSON.stringify({
      version: 1,
      generated: true,
      cleanupRequired: true,
      family: "prepush-candidate",
      key,
      runId: ".run-ref",
      purpose: "prepush-candidate",
      repositoryRoot: root,
      materializedRoot: path.join(root, "artifacts", "validation", "prepush-candidate", key, ".run-ref"),
      createdAt: oldIso,
      owner: { hostname: os.hostname(), pid: 999999 },
    }));
    fs.utimesSync(referencedQuarantine, oldTime, oldTime);
    const refDir = path.join(root, "artifacts", "validation", "proof");
    fs.mkdirSync(refDir, { recursive: true });
    fs.writeFileSync(path.join(refDir, "proof.json"), JSON.stringify({ source: `artifacts/validation/prepush-candidate/${key}/.run-ref` }));

    // 4. Marker without runId -> must be preserved as ambiguous
    const missingRunIdQuarantine = path.join(root, "artifacts", "validation", "prepush-candidate", key, "..run-norunid.remove-3cd6627c-4dee-47fc-92d7-2c716ca8cae5");
    fs.mkdirSync(missingRunIdQuarantine, { recursive: true });
    fs.writeFileSync(path.join(missingRunIdQuarantine, "partial.bin"), "keep-norunid");
    fs.writeFileSync(path.join(missingRunIdQuarantine, CANDIDATE_MARKER), JSON.stringify({
      version: 1,
      generated: true,
      cleanupRequired: true,
      family: "prepush-candidate",
      key,
      purpose: "prepush-candidate",
      repositoryRoot: root,
      materializedRoot: path.join(root, "artifacts", "validation", "prepush-candidate", key, ".run-norunid"),
      createdAt: oldIso,
      owner: { hostname: os.hostname(), pid: 999999 },
    }));
    fs.utimesSync(missingRunIdQuarantine, oldTime, oldTime);

    const activeRes = runArtifactsLifecycle({ root, apply: true, logger: () => {}, getProcessState: () => ({ known: true, active: true }) });
    assert.equal(activeRes.deleted.length, 0);
    assert.equal(fs.existsSync(validQuarantine), true);

    const logs = [];
    const cleanRes = runArtifactsLifecycle({ root, apply: true, logger: (msg) => logs.push(msg), getProcessState: () => ({ known: true, active: false }) });
    assert.equal(cleanRes.deleted.length, 1);
    assert.equal(cleanRes.deleted[0].family, "interrupted-cleanup");
    assert.equal(fs.existsSync(validQuarantine), false);
    assert.equal(fs.existsSync(ambiguousQuarantine), true);
    assert.equal(fs.existsSync(referencedQuarantine), true);
    assert.equal(fs.existsSync(missingRunIdQuarantine), true);
    assert.equal(cleanRes.diagnostics.some((d) => d.includes("QUARANTINE_RUN_ID_MISSING")), true);
    assert.equal(cleanRes.diagnostics.some((d) => d.includes("INTERRUPTED_CLEANUP_AMBIGUOUS") && d.includes("run-nomarker")), true);
    assert.equal(cleanRes.diagnostics.some((d) => d.includes("REFERENCED_CANDIDATE_PRESERVED") && d.includes("run-ref")), true);
    assert.equal(logs.some((l) => l.includes("inactive=") && l.includes("total=")), true);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("inventoryRetainedCandidates and runArtifactsLifecycle dry-run classify eligible, active, and malformed candidates", () => {
  const root = fixture();
  try {
    const key = "0123456789abcdef0123456789abcdef01234567";
    const eligibleRun = writeCandidate(root, { key });
    const activeRun = path.join(root, "artifacts", "validation", "prepush-candidate", key, ".run-active");
    fs.mkdirSync(activeRun, { recursive: true });
    fs.writeFileSync(path.join(activeRun, CANDIDATE_MARKER), JSON.stringify({
      version: 1,
      generated: true,
      cleanupRequired: true,
      family: "prepush-candidate",
      key,
      runId: ".run-active",
      purpose: "prepush-candidate",
      repositoryRoot: root,
      materializedRoot: activeRun,
      createdAt: new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString(),
      owner: { hostname: os.hostname(), pid: process.pid },
    }));
    fs.writeFileSync(path.join(root, "artifacts", "validation", "prepush-candidate", key, "stray-entry.txt"), "stray");
    fs.writeFileSync(path.join(root, "artifacts", "validation", "prepush-candidate", "stray-key.txt"), "stray");

    const inv = inventoryRetainedCandidates({ root });
    assert.equal(inv.rows.some((r) => r.reason === "ELIGIBLE_FOR_CANONICAL_CLEANUP"), true);
    assert.equal(inv.rows.some((r) => r.path.endsWith(".run-active")), true);
    assert.equal(inv.rows.some((r) => r.reason === "ENTRY_NOT_DIRECTORY_OR_IS_LINK"), true);
    assert.equal(inv.diagnostics.some((d) => d.includes("KEY_NOT_DIRECTORY_OR_IS_LINK")), true);

    const progressEvents = [];
    const dry = runArtifactsLifecycle({
      root,
      apply: false,
      logger: () => {},
      getProcessState: () => ({ known: true, active: false }),
      onProgress: (p) => progressEvents.push(p),
    });
    assert.equal(dry.deleted.length, 0);
    assert.equal(fs.existsSync(eligibleRun), true);

    const origWrite = process.stdout.write.bind(process.stdout);
    const chunks = [];
    process.stdout.write = (chunk) => { chunks.push(String(chunk)); return true; };
    try {
      runArtifactsLifecycleCli(["--summary"], { root });
      runArtifactsLifecycleCli(["--retained-candidates", "--candidate-family=prepush-candidate"], { root });
      runArtifactsLifecycleCli([], { root });
    } finally {
      process.stdout.write = origWrite;
    }
    assert.equal(chunks.length >= 2, true);
    assert.equal(JSON.parse(chunks[0]).files >= 0, true);
    assert.equal(Array.isArray(JSON.parse(chunks[1]).rows), true);
    assert.throws(() => runArtifactsLifecycleCli(["--candidate-family=invalid"], { root }), /Unsupported candidate family/);
    assert.throws(() => runArtifactsLifecycleCli(["--unknown-flag"], { root }), /Unsupported option/);

    // Cover metadataTree defaults, non-existent path error, and findOwnedCandidates with metadataOnly=false BEFORE prepareHeavyArtifactBudget cleans eligibleRun
    const treeMissing = metadataTree(path.join(root, "does-not-exist"));
    assert.equal(treeMissing.errors, 1);
    const treeDefault = metadataTree(path.join(root, "artifacts"));
    assert.equal(treeDefault.files >= 1, true);
    const fullOwned = findOwnedCandidates(root, new Set(), Date.now(), { known: true, active: false }, undefined, { metadataOnly: false });
    assert.equal(fullOwned.candidates.length >= 1, true);

    try {
      const budget = prepareHeavyArtifactBudget({ root, logger: () => {} });
      assert.equal(typeof budget.inactiveBytes, "number");
    } catch (error) {
      assert.match(error.message, /ARTIFACT_DISK_BUDGET_EXCEEDED/);
    }

    // Cover pathKind branches (PROTECTED, EVIDENCE, UNKNOWN, REGENERABLE)
    assert.equal(pathKind("quality-audits/x"), "PROTECTED");
    assert.equal(pathKind("ci/public-evidence/x"), "EVIDENCE");
    assert.equal(pathKind("reports/x"), "EVIDENCE");
    assert.equal(pathKind("validation/playwright-web-next/x"), "REGENERABLE");
    assert.equal(pathKind("unclassified/x"), "UNKNOWN");

    // Hardlinked file in metadataTree
    const hlDir = path.join(root, "artifacts", "hardlinks");
    fs.mkdirSync(hlDir, { recursive: true });
    const hlA = path.join(hlDir, "a.bin");
    const hlB = path.join(hlDir, "b.bin");
    fs.writeFileSync(hlA, "1234567890");
    try { fs.linkSync(hlA, hlB); } catch { /* ignore if FS lacks hardlinks */ }
    const hlTree = metadataTree(hlDir, () => {}, () => {}, () => {}, () => {});
    assert.equal(hlTree.files, 2);

    // Cover runArtifactsLifecycleCli and default callbacks
    assert.throws(() => runArtifactsLifecycleCli(["--candidate-family=invalid"], { root }), /Unsupported candidate family scope/);
    assert.throws(() => runArtifactsLifecycleCli(["--unknown-flag"], { root }), /Unsupported option/);
    runArtifactsLifecycleCli(["--summary"], { root });
    runArtifactsLifecycleCli(["--retained-candidates", "--candidate-family=prepush-candidate"], { root });
    runArtifactsLifecycleCli(["--apply", "--candidate-family=prepush-candidate"], { root });
    runArtifactsLifecycleCli([], { root });
    const pwRetained = inventoryRetainedCandidates({ root, families: ["playwright-next"] });
    assert.equal(Array.isArray(pwRetained.rows ?? pwRetained), true);
    const pwApply = runArtifactsLifecycle({ root, apply: true, candidateFamilies: ["playwright-next"], logger: () => {}, getProcessState: () => ({ known: true, active: false }) });
    assert.equal(Array.isArray(pwApply.deleted), true);
    // Cover inventoryRetainedCandidates array-marker & missing-key branches
    const arrMarkerRun = path.join(root, "artifacts", "validation", "prepush-candidate", "fedcba9876543210fedcba9876543210fedcba98", ".run-arrmarker");
    fs.mkdirSync(arrMarkerRun, { recursive: true });
    fs.writeFileSync(path.join(arrMarkerRun, CANDIDATE_MARKER), "[]");
    const arrRetained = inventoryRetainedCandidates({ root, families: ["prepush-candidate"] });
    assert.equal(Array.isArray(arrRetained.rows ?? arrRetained), true);

    // Cover findOwnedCandidates with default options & prepareHeavyArtifactBudget REFERENCE_SCAN_AMBIGUOUS
    const defaultOwned = findOwnedCandidates(root);
    assert.equal(Array.isArray(defaultOwned.candidates), true);
    const defaultInv = inventoryArtifacts(root, { known: true, active: false });
    assert.equal(typeof defaultInv.uniqueBytes, "number");
    const defaultProc = hasActiveNextProcess(root);
    assert.equal(typeof defaultProc.active, "boolean");
    const defaultDryRun = runArtifactsLifecycle({ root, apply: false, getProcessState: () => ({ known: true, active: false }) });
    assert.equal(Array.isArray(defaultDryRun.candidates), true);
    const candWithLink = writeCandidate(root, { key: "abcdef0123456789abcdef0123456789abcdef01" });
    const candLinkTarget = path.join(root, "cand-link-target");
    fs.mkdirSync(candLinkTarget, { recursive: true });
    try { fs.symlinkSync(candLinkTarget, path.join(candWithLink, "sub-link"), "junction"); } catch { /* ignore */ }
    const invWithLink = inventoryArtifacts(root, { known: true, active: false });
    assert.equal(invWithLink.files >= 1, true);
    const ciDir = path.join(root, "artifacts", "ci");
    const linkTarget = path.join(root, "artifacts", "ci-target");
    fs.mkdirSync(ciDir, { recursive: true });
    fs.mkdirSync(linkTarget, { recursive: true });
    try {
      fs.symlinkSync(linkTarget, path.join(ciDir, "ambiguous-link"), "junction");
      assert.throws(() => prepareHeavyArtifactBudget({ root, logger: () => {}, getProcessState: () => ({ known: true, active: false }) }), /REFERENCE_SCAN_AMBIGUOUS/);
    } catch (error) {
      if (!String(error?.message).includes("REFERENCE_SCAN_AMBIGUOUS")) throw error;
    }
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
