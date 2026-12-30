import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import test from "node:test";
import { pruneArtifactRetention, RAW_RETENTION_MS, DIAGNOSTIC_RETENTION_MS, recordDeploymentProof, resolveReferencedArtifacts } from "./artifact-retention.mjs";
import { runArtifactsLifecycleCli } from "./artifacts-lifecycle.mjs";
import { ARTIFACT_STORAGE_LIMITS } from "../ci/artifact-storage-policy.mjs";

const SHA = "0123456789abcdef0123456789abcdef01234567";
const DAY_MS = 24 * 60 * 60 * 1000;
const processState = { known: true, active: false };
const deploymentProof = (digit) => ({ verified: true, sha: digit.repeat(40), deploymentId: "dpl_" + digit });

test("heavy artifact blocking threshold matches the inactive retention target", () => {
  assert.equal(ARTIFACT_STORAGE_LIMITS.blockInactiveBytes, ARTIFACT_STORAGE_LIMITS.targetInactiveBytes);
});

function seedDeploymentProofPair(root) {
  recordDeploymentProof(root, deploymentProof("1"));
  const pair = recordDeploymentProof(root, deploymentProof("2"));
  return {
    ...pair,
    before: [fs.readFileSync(pair.currentPath), fs.readFileSync(pair.previousPath)],
    journal: path.join(path.dirname(pair.currentPath), "..", "vercel-production-proof.rollback.json"),
  };
}

function assertRestoredProofPair(pair) {
  assert.deepEqual(fs.readFileSync(pair.currentPath), pair.before[0]);
  assert.deepEqual(fs.readFileSync(pair.previousPath), pair.before[1]);
  assert.equal(fs.existsSync(pair.journal), false);
}

test("atomic journal cleanup preserves the primary rename error and reports standalone cleanup failures", () => {
  const root = fixture();
  try {
    const pair = seedDeploymentProofPair(root);
    const renameError = new Error("JOURNAL_RENAME_FAILED");
    const cleanupError = Object.assign(new Error("JOURNAL_CLEANUP_FAILED"), { code: "EACCES" });
    for (const failRename of [true, false]) {
      let cleanupAttempted = false;
      const fsApi = {
        ...fs,
        renameSync(from, to) {
          if (failRename && to === pair.journal) throw renameError;
          return fs.renameSync(from, to);
        },
        unlinkSync(file) {
          if (file.startsWith(`${pair.journal}.tmp-`)) {
            cleanupAttempted = true;
            throw cleanupError;
          }
          return fs.unlinkSync(file);
        },
      };
      assert.throws(() => recordDeploymentProof(root, deploymentProof("3"), { fsApi }),
        (error) => error === (failRename ? renameError : cleanupError));
      assert.equal(cleanupAttempted, true);
      assert.deepEqual(fs.readFileSync(pair.currentPath), pair.before[0]);
      assert.deepEqual(fs.readFileSync(pair.previousPath), pair.before[1]);
      assert.equal(fs.existsSync(pair.journal), !failRename);
    }
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("invalid rollback journals preserve both proofs and the journal", () => {
  const root = fixture();
  try {
    const directory = path.join(root, "artifacts", "ci", "deploy-proof", "current");
    fs.mkdirSync(directory, { recursive: true });
    const current = path.join(directory, "vercel-production-proof.json");
    const previous = path.join(directory, "vercel-production-proof.previous.json");
    const journal = path.join(directory, "..", "vercel-production-proof.rollback.json");
    const proof = (digit) => JSON.stringify({ verified: true, sha: digit.repeat(40), deploymentId: "dpl_" + digit });
    fs.writeFileSync(current, proof("1"));
    fs.writeFileSync(previous, proof("2"));
    const data = { current: null, previous: null, after: { current: { size: 0, sha256: "0".repeat(64) }, previous: null } };
    const checksum = (value) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
    const invalid = [
      "{", "{}", JSON.stringify({ version: 1, current: null, previous: null }),
      JSON.stringify({ version: 2, data: { current: null }, sha256: checksum({ current: null }) }),
      JSON.stringify({ version: 2, data, sha256: "f".repeat(64) }),
      JSON.stringify({ version: 2, data, sha256: checksum(data) }),
      "x".repeat(181 * 1024),
    ];
    for (const raw of invalid) {
      fs.writeFileSync(journal, raw);
      assert.throws(() => recordDeploymentProof(root, JSON.parse(proof("3"))), /DEPLOYMENT_PROOF_/);
      assert.equal(fs.readFileSync(current, "utf8"), proof("1"));
      assert.equal(fs.readFileSync(previous, "utf8"), proof("2"));
      assert.equal(fs.readFileSync(journal, "utf8"), raw);
    }
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("interrupted permutations recover only recognized states and retain the journal until restoration succeeds", () => {
  const root = fixture();
  try {
    const proof = deploymentProof;
    const second = seedDeploymentProofPair(root);
    const [originalCurrent, originalPrevious] = second.before;
    const journalPath = second.journal;
    let captured;
    const interrupted = {
      ...fs,
      renameSync(from, to) {
        if (to === journalPath) { fs.renameSync(from, to); captured = fs.readFileSync(to); return; }
        if (to === second.currentPath) throw new Error("INTERRUPTED_CURRENT");
        if (to === second.previousPath && captured
          && fs.readFileSync(to).equals(originalCurrent)) throw new Error("INTERRUPTED_RESTORE");
        return fs.renameSync(from, to);
      },
    };
    assert.throws(() => recordDeploymentProof(root, proof("3"), { fsApi: interrupted }), /ROLLBACK_FAILED/);
    assert.ok(captured);
    assert.deepEqual(fs.readFileSync(journalPath), captured);
    const damaged = JSON.parse(captured);
    damaged.data.current.base64 = Buffer.from("changed").toString("base64");
    damaged.sha256 = createHash("sha256").update(JSON.stringify(damaged.data)).digest("hex");
    fs.writeFileSync(journalPath, JSON.stringify(damaged));
    assert.throws(() => recordDeploymentProof(root, proof("3")), /JOURNAL_INTEGRITY/);
    assert.deepEqual(fs.readFileSync(second.currentPath), originalCurrent);
    fs.writeFileSync(journalPath, captured);
    fs.writeFileSync(second.currentPath, JSON.stringify(proof("4")));
    assert.throws(() => recordDeploymentProof(root, proof("3")), /JOURNAL_STATE_MISMATCH/);
    assert.equal(JSON.parse(fs.readFileSync(second.currentPath)).deploymentId, "dpl_4");
    assert.ok(fs.existsSync(journalPath));
    fs.writeFileSync(second.currentPath, originalCurrent);
    recordDeploymentProof(root, proof("2"));
    assert.deepEqual(fs.readFileSync(second.currentPath), originalCurrent);
    assert.deepEqual(fs.readFileSync(second.previousPath), originalPrevious);
    assert.equal(fs.existsSync(journalPath), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("journal and permutation failures preserve the previous committed pair", () => {
  for (const failure of ["journal", "previous", "current-after-rename"]) {
    const root = fixture();
    try {
      const proof = deploymentProof;
      const pair = seedDeploymentProofPair(root);
      const { journal } = pair;
      let failed = false;
      const fsApi = { ...fs, renameSync(from, to) {
        const failHere = (failure === "journal" && to === journal)
          || (failure === "previous" && to === pair.previousPath)
          || (failure === "current-after-rename" && to === pair.currentPath);
        if (!failed && failHere) {
          failed = true;
          if (failure === "current-after-rename") fs.renameSync(from, to);
          throw new Error("SIMULATED_INTERRUPTION");
        }
        return fs.renameSync(from, to);
      } };
      assert.throws(() => recordDeploymentProof(root, proof("3"), { fsApi }), /SIMULATED_INTERRUPTION/);
      assertRestoredProofPair(pair);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  }
});

test("a failed current restoration remains recoverable after the previous proof was restored", () => {
  const root = fixture();
  try {
    const proof = deploymentProof;
    const pair = seedDeploymentProofPair(root);
    const { before, journal } = pair;
    let installed = false;
    const fsApi = { ...fs, renameSync(from, to) {
      if (to === pair.currentPath && installed) throw new Error("RESTORE_CURRENT_FAILED");
      fs.renameSync(from, to);
      if (to === pair.currentPath) installed = true;
    } };
    const reserve = () => ({ check() { throw new Error("BUDGET_FAILED"); }, release() {} });
    assert.throws(() => recordDeploymentProof(root, proof("3"), { fsApi, reserve }), /ROLLBACK_FAILED:BUDGET_FAILED:RESTORE_CURRENT_FAILED/);
    assert.ok(fs.existsSync(journal));
    assert.deepEqual(fs.readFileSync(pair.previousPath), before[1]);
    assert.equal(JSON.parse(fs.readFileSync(pair.currentPath)).deploymentId, "dpl_3");
    recordDeploymentProof(root, proof("2"));
    assertRestoredProofPair(pair);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("large run manifests remain readable and per-run retention preserves only the referenced run", () => {
  const root = fixture();
  try {
    const old = RAW_RETENTION_MS + 1_000;
    write(root, "artifacts/playwright/results/run-protected/trace.zip", "proof", old);
    write(root, "artifacts/playwright/results/run-expired/trace.zip", "stale", old);
    write(root, "artifacts/validation/deploy/proof-manifest.json", JSON.stringify({
      trace: "artifacts/playwright/results/run-protected/trace.zip",
      padding: "x".repeat(600 * 1024),
    }));
    const refs = resolveReferencedArtifacts(root);
    assert.equal(refs.ambiguous, false);
    assert.equal(refs.includes("artifacts/playwright/results/run-protected"), true);
    const result = pruneArtifactRetention({ root, apply: true, getProcessState: () => processState, logger: () => {} });
    assert.equal(result.deleted.some((entry) => entry.paths.includes("artifacts/playwright/results/run-expired")), true);
    assert.equal(fs.existsSync(path.join(root, "artifacts/playwright/results/run-protected/trace.zip")), true);
    assert.equal(fs.existsSync(path.join(root, "artifacts/playwright/results/run-expired")), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("publication archives expire beyond the protected recent window but preserve referenced and malformed proofs", () => {
  const root = fixture();
  const now = Date.now();
  try {
    write(root, "seed.txt", "fixture head\n");
    execFileSync("git", ["add", "seed.txt"], { cwd: root });
    execFileSync("git", ["-c", "user.name=Artifact retention test", "-c", "user.email=artifact-retention@example.invalid", "commit", "--quiet", "-m", "seed"], { cwd: root });
    const currentSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
    const coverageShas = [
      "1000000000000000000000000000000000000001",
      "1000000000000000000000000000000000000002",
      "1000000000000000000000000000000000000003",
      "1000000000000000000000000000000000000004",
    ];
    const duplicationShas = [
      "2000000000000000000000000000000000000001",
      "2000000000000000000000000000000000000002",
      "2000000000000000000000000000000000000003",
      "2000000000000000000000000000000000000004",
    ];
    const trackedSha = "2000000000000000000000000000000000000005";
    const writeProof = (family, sha, ageMs, valid = true) => {
      const coverage = family === "coverage-publication";
      const relative = coverage
        ? "artifacts/" + family + "/" + sha + "/web/coverage-publication-proof.json"
        : "artifacts/" + family + "/" + sha + "/run-12345678/duplication-publication-proof.json";
      const document = valid
        ? { kind: coverage ? "cleanmymap-coverage-publication-proof" : "cleanmymap-duplication-publication-proof", candidateSha: sha }
        : { kind: "unrecognized-proof", candidateSha: sha };
      return write(root, relative, JSON.stringify(document), ageMs);
    };
    for (const [index, sha] of coverageShas.entries()) writeProof("coverage-publication", sha, (60 - index * 8) * 24 * 60 * 60 * 1000);
    writeProof("coverage-publication", currentSha, 90 * 24 * 60 * 60 * 1000);
    for (const [index, sha] of duplicationShas.entries()) writeProof("duplication-publication", sha, (60 - index * 8) * 24 * 60 * 60 * 1000);
    writeProof("duplication-publication", trackedSha, 60 * 24 * 60 * 60 * 1000);
    write(root, `artifacts/duplication-publication/${trackedSha}/tracked-source.json`, "versioned\n");
    execFileSync("git", ["add", `artifacts/duplication-publication/${trackedSha}/tracked-source.json`], { cwd: root });
    writeProof("coverage-publication", "3000000000000000000000000000000000000001", 50 * 24 * 60 * 60 * 1000, false);
    write(root, "artifacts/ci/validation-evidence.json", JSON.stringify({
      archive: "artifacts/coverage-publication/" + coverageShas[0],
    }));

    const proofValidators = createFixtureProofValidators(root);
    const dry = pruneArtifactRetention({ root, now, proofValidators, getProcessState: () => processState, logger: () => {} });
    assert.equal(dry.plans.some((plan) => plan.paths.includes("artifacts/coverage-publication/" + coverageShas[0])), false);
    assert.equal(dry.plans.some((plan) => plan.paths.includes(`artifacts/coverage-publication/${currentSha}`)), false);
    assert.equal(dry.diagnostics.includes(`PUBLICATION_ARCHIVE_CURRENT_SHA:artifacts/coverage-publication/${currentSha}`), true);
    assert.equal(dry.diagnostics.some((entry) => entry === "PUBLICATION_ARCHIVE_REFERENCED:artifacts/coverage-publication/" + coverageShas[0]), true);
    assert.equal(dry.plans.some((plan) => plan.paths.includes("artifacts/duplication-publication/" + duplicationShas[0])), true);
    assert.equal(dry.plans.some((plan) => plan.paths.includes("artifacts/coverage-publication/3000000000000000000000000000000000000001")), false);
    assert.equal(dry.diagnostics.some((entry) => entry === "PUBLICATION_ARCHIVE_UNVERIFIED:artifacts/coverage-publication/3000000000000000000000000000000000000001"), true);
    assert.equal(dry.plans.some((plan) => plan.paths.includes(`artifacts/duplication-publication/${trackedSha}`)), false);
    assert.equal(dry.diagnostics.some((entry) => entry === `PUBLICATION_ARCHIVE_TRACKED:artifacts/duplication-publication/${trackedSha}`), true);

    const applied = pruneArtifactRetention({ root, now, apply: true, proofValidators, getProcessState: () => processState, logger: () => {} });
    assert.equal(applied.deleted.some((plan) => plan.paths.includes("artifacts/duplication-publication/" + duplicationShas[0])), true);
    assert.equal(fs.existsSync(path.join(root, "artifacts/coverage-publication", coverageShas[0])), true);
    assert.equal(fs.existsSync(path.join(root, "artifacts/duplication-publication", duplicationShas[0])), false);
    assert.equal(fs.existsSync(path.join(root, "artifacts/coverage-publication", coverageShas[3])), true);
    assert.equal(fs.existsSync(path.join(root, "artifacts/duplication-publication", trackedSha)), true);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("bounded artifact retention simulates then purges expired generated entries without touching protected data", () => {
  const root = fixture();
  const oldAge = 45 * 24 * 60 * 60 * 1000;
  const references = new Set(["artifacts/validation/targeted-coverage/node-referenced", "artifacts/sql-proof-referenced.json"]);
  const getReferences = () => ({ includes: (relative) => [...references].some((item) => item === relative || item.startsWith(`${relative}/`) || relative.startsWith(`${item}/`)) });
  const writeCompleteAudit = (sha, runId, ageMs) => {
    const generatedAt = new Date(Date.now() - ageMs).toISOString();
    const auditReport = { status: "PASS", audits: [{ audit: "complexity", status: "PASS" }] };
    const files = [
      [`all--${runId}--manifest.json`, { schemaVersion: 1, audit: "all", auditedHead: sha, runId, generatedAt, status: "PASS" }],
      [`all--${runId}--report.json`, auditReport],
      [`all--${runId}--summary.md`, "# complete\n"],
      [`complexity--${runId}--manifest.json`, { schemaVersion: 1, audit: "complexity", auditedHead: sha, runId, generatedAt, status: "PASS" }],
      [`complexity--${runId}--report.json`, { status: "PASS" }],
      [`complexity--${runId}--summary.md`, "# complexity\n"],
    ];
    for (const [name, content] of files) write(root, `artifacts/quality-audits/${sha}/${name}`, typeof content === "string" ? content : JSON.stringify(content), ageMs);
  };
  try {
    const cachePaths = Array.from({ length: 4 }, (_, index) => {
      const digest = String(index + 1).repeat(64);
      return `artifacts/quality-analysis-cache/import-graph-${digest}.json`;
    });
    cachePaths.forEach((relative, index) => write(root, relative, `cache-${index}`, index * 1_000));

    const oldAuditSha = "a".repeat(40);
    const latestAuditSha = "b".repeat(40);
    writeCompleteAudit(oldAuditSha, "run-old", oldAge);
    writeCompleteAudit(latestAuditSha, "run-latest", 60 * 60 * 1000);

    write(root, "artifacts/validation/targeted-coverage/node-old/coverage.json", "old", oldAge);
    write(root, "artifacts/validation/targeted-coverage/node-new/coverage.json", "new");
    write(root, "artifacts/validation/targeted-coverage/node-referenced/coverage.json", "referenced", oldAge);

    const sqlOld = "artifacts/sql-proof-old.json";
    const sqlReferenced = "artifacts/sql-proof-referenced.json";
    const lotOld = "artifacts/lot02-old/summary.json";
    const tracked = "artifacts/ci-evidence-tracked.txt";
    const backup = "artifacts/backups/quality-full-old.log";
    const oldRemove = "artifacts/..lifecycle.lock.remove-12345678-1234-1234-1234-123456789abc";
    const recentRemove = "artifacts/..lifecycle.lock.remove-22345678-1234-1234-1234-123456789abc";
    write(root, sqlOld, "expired", oldAge);
    write(root, sqlReferenced, "referenced", oldAge);
    write(root, lotOld, "expired", oldAge);
    write(root, tracked, "tracked", oldAge);
    write(root, backup, "backup", oldAge);
    write(root, oldRemove, "orphan", oldAge);
    write(root, recentRemove, "recent orphan", 60 * 60 * 1000);
    write(root, "artifacts/logs/quality-full-old.log", "expired log", oldAge);
    const symlinkTarget = path.join(root, "outside-target.txt");
    const symlinkPath = path.join(root, "artifacts", "sql-proof-linked");
    fs.writeFileSync(symlinkTarget, "outside");
    try { fs.symlinkSync(symlinkTarget, symlinkPath); } catch { /* symlink creation may be unavailable on this host */ }
    const hasSymlink = fs.existsSync(symlinkPath) || (() => { try { fs.lstatSync(symlinkPath); return true; } catch { return false; } })();
    execFileSync("git", ["add", "--", tracked], { cwd: root });

    const dry = pruneArtifactRetention({ root, now: Date.now(), getProcessState: () => processState, getReferences, logger: () => {} });
    assert.ok(dry.plans.some((plan) => plan.paths.includes(cachePaths[3])));
    assert.ok(dry.plans.some((plan) => plan.paths.includes(`artifacts/quality-audits/${oldAuditSha}`)));
    assert.ok(dry.plans.some((plan) => plan.paths.includes("artifacts/validation/targeted-coverage/node-old")));
    assert.ok(dry.plans.some((plan) => plan.paths.includes(sqlOld)));
    assert.ok(dry.plans.some((plan) => plan.paths.includes(lotOld.split("/").slice(0, 2).join("/"))));
    assert.ok(dry.plans.some((plan) => plan.paths.includes(oldRemove)));
    assert.ok(dry.plans.some((plan) => plan.paths.includes("artifacts/logs/quality-full-old.log")));
    assert.equal(dry.plans.some((plan) => plan.paths.includes(sqlReferenced)), false);
    assert.equal(dry.plans.some((plan) => plan.paths.includes(tracked)), false);
    assert.equal(dry.plans.some((plan) => plan.paths.includes(backup)), false);
    assert.equal(dry.plans.some((plan) => plan.paths.includes(recentRemove)), false);
    if (hasSymlink) assert.equal(dry.plans.some((plan) => plan.paths.includes("artifacts/sql-proof-linked")), false);
    assert.equal(fs.existsSync(path.join(root, cachePaths[0])), true);

    const applied = pruneArtifactRetention({ root, now: Date.now(), apply: true, getProcessState: () => processState, getReferences, logger: () => {} });
    assert.ok(applied.deleted.some((plan) => plan.paths.includes(cachePaths[3])));
    assert.ok(applied.deleted.some((plan) => plan.paths.includes(`artifacts/quality-audits/${oldAuditSha}`)));
    assert.ok(applied.deleted.some((plan) => plan.paths.includes("artifacts/validation/targeted-coverage/node-old")));
    assert.ok(applied.deleted.some((plan) => plan.paths.includes(oldRemove)));
    assert.equal(fs.existsSync(path.join(root, cachePaths[0])), true);
    assert.equal(fs.existsSync(path.join(root, cachePaths[3])), false);
    assert.equal(fs.existsSync(path.join(root, `artifacts/quality-audits/${latestAuditSha}`)), true);
    assert.equal(fs.existsSync(path.join(root, "artifacts/validation/targeted-coverage/node-new")), true);
    assert.equal(fs.existsSync(path.join(root, "artifacts/validation/targeted-coverage/node-referenced")), true);
    assert.equal(fs.existsSync(path.join(root, sqlReferenced)), true);
    assert.equal(fs.existsSync(path.join(root, tracked)), true);
    assert.equal(fs.existsSync(path.join(root, backup)), true);
    assert.equal(fs.existsSync(path.join(root, recentRemove)), true);

    const active = pruneArtifactRetention({ root, now: Date.now(), getProcessState: () => ({ known: true, active: true }), getReferences, logger: () => {} });
    assert.equal(active.plans.length, 0);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("artifact cleaner dry-run is explicit and cannot be combined with apply", () => {
  const root = fixture();
  const target = "artifacts/sql-proof-expired.json";
  try {
    write(root, target, "preserve during simulation", 45 * DAY_MS);
    assert.throws(() => runArtifactsLifecycleCli(["--dry-run", "--apply"], { root }), /Choisir --dry-run/);
    runArtifactsLifecycleCli(["--dry-run"], { root });
    assert.equal(fs.existsSync(path.join(root, target)), true);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("production publication validators reject incomplete archival proof manifests", () => {
  const root = fixture();
  const sha = "4000000000000000000000000000000000000001";
  const proofPath = "artifacts/coverage-publication/" + sha + "/web/coverage-publication-proof.json";
  try {
    write(root, proofPath, JSON.stringify({
      schemaVersion: 1,
      kind: "cleanmymap-coverage-publication-proof",
      candidateSha: sha,
      scope: "web",
    }), 60 * 24 * 60 * 60 * 1000);
    const result = pruneArtifactRetention({
      root,
      getProcessState: () => processState,
      getReferences: () => ({ includes: () => false }),
      logger: () => {},
    });
    assert.equal(result.plans.some((plan) => plan.paths.includes(`artifacts/coverage-publication/${sha}`)), false);
    assert.equal(result.diagnostics.includes(`PUBLICATION_ARCHIVE_UNVERIFIED:artifacts/coverage-publication/${sha}`), true);
    assert.equal(fs.existsSync(path.join(root, "artifacts/coverage-publication", sha)), true);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("coverage archive retention rejects a valid proof borrowed from another SHA", () => {
  const root = fixture();
  const archiveSha = "4100000000000000000000000000000000000001";
  const foreignSha = "4200000000000000000000000000000000000001";
  const relative = `artifacts/coverage-publication/${archiveSha}`;
  try {
    write(root, `${relative}/summary.json`, "archive\n", 60 * 24 * 60 * 60 * 1000);
    const result = pruneArtifactRetention({
      root,
      getProcessState: () => processState,
      getReferences: () => ({ includes: () => false }),
      logger: () => {},
      proofValidators: {
        coverage: ({ scope }) => scope === "web" ? {
          proof: { candidateSha: foreignSha },
          root: path.join(root, "artifacts", "coverage-publication", foreignSha, "web"),
        } : (() => { throw new Error("scope proof absent"); })(),
        duplication: () => { throw new Error("not requested"); },
      },
    });
    assert.equal(result.plans.some((plan) => plan.paths.includes(relative)), false);
    assert.equal(result.diagnostics.includes(`PUBLICATION_ARCHIVE_PROOF_OUTSIDE_ARCHIVE:${relative}:${foreignSha}`), true);
    assert.equal(fs.existsSync(path.join(root, relative)), true);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("architecture audit rotation removes only expired, verified runs beyond the three newest SHAs", () => {
  const root = fixture();
  const now = Date.now();
  const shas = [1, 2, 3, 4].map((n) => String(n).repeat(40));
  try {
    shas.forEach((sha, index) => write(root, `artifacts/reports/architecture/${sha}/architecture.json`, JSON.stringify({ schemaVersion: 3, sourceSha: sha }), (70 - index * 10) * 24 * 60 * 60 * 1000));
    const options = { root, now, scope: "architecture", getReferences: () => ({ includes: () => false }), logger: () => {} };
    const dry = pruneArtifactRetention(options);
    assert.deepEqual(dry.plans.map((plan) => plan.paths[0]), [`artifacts/reports/architecture/${shas[0]}`]);
    const applied = pruneArtifactRetention({ ...options, apply: true });
    assert.equal(applied.deleted.length, 1);
    assert.equal(fs.existsSync(path.join(root, "artifacts/reports/architecture", shas[0])), false);
    for (const sha of shas.slice(1)) assert.equal(fs.existsSync(path.join(root, "artifacts/reports/architecture", sha, "architecture.json")), true);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("architecture audit retention preserves unknown files and active reservations", () => {
  const root = fixture();
  const now = Date.now();
  const unknownSha = "5".repeat(40);
  const reservedSha = "6".repeat(40);
  try {
    for (const sha of [unknownSha, reservedSha]) {
      write(root, `artifacts/reports/architecture/${sha}/architecture.json`, JSON.stringify({ schemaVersion: 3, sourceSha: sha }), 70 * 24 * 60 * 60 * 1000);
    }
    write(root, `artifacts/reports/architecture/${unknownSha}/operator-note.txt`, "keep me", 70 * 24 * 60 * 60 * 1000);
    const reservations = path.join(root, "artifacts", "reports", ".artifact-reservations");
    fs.mkdirSync(reservations, { recursive: true });
    fs.writeFileSync(path.join(reservations, "active.json"), JSON.stringify({
      version: 1, token: "active-token", family: "reports", type: "architecture", runId: reservedSha,
      outputPath: `artifacts/reports/architecture/${reservedSha}`, reservedBytes: 1024,
      pid: process.pid, hostname: "remote-owner", createdAt: new Date().toISOString(),
    }));
    const result = pruneArtifactRetention({ root, now, scope: "architecture", getReferences: () => ({ includes: () => false }), logger: () => {} });
    assert.deepEqual(result.plans, []);
    assert.ok(result.diagnostics.includes(`ARCHITECTURE_AUDIT_UNVERIFIED:artifacts/reports/architecture/${unknownSha}:UNKNOWN_CONTENT_PRESERVED`));
    assert.ok(result.diagnostics.includes(`ARCHITECTURE_AUDIT_RESERVED:artifacts/reports/architecture/${reservedSha}`));
    assert.equal(fs.existsSync(path.join(root, "artifacts", "reports", "architecture", unknownSha, "operator-note.txt")), true);
    assert.equal(fs.existsSync(path.join(root, "artifacts", "reports", "architecture", reservedSha, "architecture.json")), true);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-artifact-retention-"));
  execFileSync("git", ["init", "--quiet"], { cwd: root });
  return root;
}

function createFixtureProofValidators(root) {
  const validate = (family, sha, scope = null) => {
    const base = path.join(root, "artifacts", family, sha);
    const proofName = family === "coverage-publication" ? "coverage-publication-proof.json" : "duplication-publication-proof.json";
    const candidates = family === "coverage-publication"
      ? [path.join(base, scope, proofName)]
      : fs.existsSync(base) ? fs.readdirSync(base).filter((entry) => fs.statSync(path.join(base, entry)).isDirectory()).map((entry) => path.join(base, entry, proofName)) : [];
    for (const candidate of candidates) {
      try {
        const proof = JSON.parse(fs.readFileSync(candidate, "utf8"));
        if (proof.kind === `cleanmymap-${family}-proof` && proof.candidateSha === sha) {
          return { status: "PASS", proof, root: path.dirname(candidate) };
        }
      } catch { /* test fixture proof absent or invalid */ }
    }
    throw new Error("fixture proof contract invalid");
  };
  return {
    coverage: ({ candidateSha, scope }) => validate("coverage-publication", candidateSha, scope),
    duplication: ({ candidateSha }) => validate("duplication-publication", candidateSha),
  };
}

function write(root, relative, content = "generated\n", ageMs = 0) {
  const absolute = path.join(root, relative);
  fs.mkdirSync(path.dirname(absolute), { recursive: true });
  fs.writeFileSync(absolute, content);
  const timestamp = new Date(Date.now() - ageMs);
  fs.utimesSync(absolute, timestamp, timestamp);
  return absolute;
}

function writePlaywrightCohort(root, ageMs) {
  write(root, "artifacts/playwright/results/trace.zip", "trace", ageMs);
  write(root, "artifacts/playwright/report/index.html", "report", ageMs);
  write(root, "artifacts/playwright/results.json", "{}", ageMs);
}

function clean(root, options = {}) {
  return pruneArtifactRetention({ root, apply: true, getProcessState: () => processState, logger: () => {}, getReferences: () => ({ includes: options.includes ?? (() => false) }) });
}

test("expires the complete Playwright raw report cohort after seven days and is idempotent", () => {
  const root = fixture();
  try {
    writePlaywrightCohort(root, RAW_RETENTION_MS + 1);
    const dry = pruneArtifactRetention({ root, getProcessState: () => processState, logger: () => {}, getReferences: () => ({ includes: () => false }) });
    assert.equal(dry.plans.some((plan) => plan.kind === "playwright-reports"), true);
    const first = clean(root);
    assert.equal(first.deleted.some((plan) => plan.kind === "playwright-reports"), true);
    assert.equal(fs.existsSync(path.join(root, "artifacts", "playwright")), false);
    assert.equal(clean(root).deleted.length, 0);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("preserves young, active, unknown-process and referenced raw report cohorts", () => {
  for (const scenario of ["young", "active", "unknown", "referenced"]) {
    const root = fixture();
    try {
      writePlaywrightCohort(root, scenario === "young" ? 1000 : RAW_RETENTION_MS + 1);
      const state = scenario === "active" ? { known: true, active: true } : scenario === "unknown" ? { known: false, active: true } : processState;
      const result = pruneArtifactRetention({ root, apply: true, getProcessState: () => state, logger: () => {}, getReferences: () => ({ includes: () => scenario === "referenced" }) });
      assert.equal(result.deleted.length, 0, scenario);
      assert.equal(fs.existsSync(path.join(root, "artifacts", "playwright", "results.json")), true, scenario);
    } finally { fs.rmSync(root, { recursive: true, force: true }); }
  }
});

test("expires only compact diagnostics older than thirty days", () => {
  const root = fixture();
  try {
    const body = JSON.stringify({ kind: "playwright-compact-diagnostic", execution: { scope: "PUBLIC" } });
    const expired = write(root, `artifacts/ci/playwright-diagnostics/${SHA}/old-run.json`, body, DIAGNOSTIC_RETENTION_MS + 1);
    const young = write(root, `artifacts/ci/playwright-diagnostics/${SHA}/new-run.json`, body, 1000);
    const result = clean(root);
    assert.equal(result.deleted.some((plan) => plan.paths.includes(`artifacts/ci/playwright-diagnostics/${SHA}/old-run.json`)), true);
    assert.equal(fs.existsSync(expired), false);
    assert.equal(fs.existsSync(young), true);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("expires old ordinary logs from owned log locations while preserving referenced and protected logs", () => {
  const root = fixture();
  try {
    const expired = write(root, "artifacts/old.stdout.log", "old", RAW_RETENTION_MS + 1);
    const managedLog = write(root, "artifacts/logs/runner.log", "old managed", RAW_RETENTION_MS + 1);
    const movedLog = write(root, "artifacts/reports/quality/qa/runner/run-1/runner.log", "old moved", RAW_RETENTION_MS + 1);
    const protectedLog = write(root, "artifacts/qa/proof.log", "keep", RAW_RETENTION_MS + 1);
    const result = pruneArtifactRetention({ root, apply: true, getProcessState: () => processState, logger: () => {}, getReferences: () => ({ includes: (relative) => relative === "artifacts/qa/proof.log" }) });
    assert.equal(result.deleted.some((plan) => plan.paths.includes("artifacts/old.stdout.log")), true);
    assert.equal(result.deleted.some((plan) => plan.paths.includes("artifacts/logs/runner.log")), true);
    assert.equal(result.deleted.some((plan) => plan.paths.includes("artifacts/reports/quality/qa/runner/run-1/runner.log")), true);
    assert.equal(fs.existsSync(expired), false);
    assert.equal(fs.existsSync(managedLog), false);
    assert.equal(fs.existsSync(movedLog), false);
    assert.equal(fs.readFileSync(protectedLog, "utf8"), "keep");
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("rechecks references and file identity under the lifecycle lock", () => {
  const root = fixture();
  try {
    writePlaywrightCohort(root, RAW_RETENTION_MS + 1);
    let checks = 0;
    const result = pruneArtifactRetention({ root, apply: true, getProcessState: () => processState, logger: () => {}, getReferences: () => ({ includes: () => ++checks > 1 }) });
    assert.equal(result.deleted.length, 0);
    assert.equal(fs.existsSync(path.join(root, "artifacts", "playwright", "results.json")), true);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("production reference discovery protects only the report named by a validation proof", () => {
  const root = fixture();
  try {
    writePlaywrightCohort(root, RAW_RETENTION_MS + 1);
    write(root, "artifacts/validation/deploy/proof-manifest.json", '{"report":"artifacts/playwright/report/index.html"}');
    const result = pruneArtifactRetention({ root, apply: true, getProcessState: () => processState, logger: () => {} });
    assert.ok(result.deleted.length > 0);
    assert.equal(fs.existsSync(path.join(root, "artifacts", "playwright", "report", "index.html")), true);
    assert.equal(fs.existsSync(path.join(root, "artifacts", "playwright", "results.json")), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("production resolver protects a Playwright cohort named by escaped Windows JSON paths", () => {
  const root = fixture();
  try {
    writePlaywrightCohort(root, RAW_RETENTION_MS + 1);
    write(root, "artifacts/validation/deploy/proof-manifest.json", String.raw`{"outputs":["C:\\repo\\artifacts\\playwright\\results\\trace.zip"]}`);
    const references = resolveReferencedArtifacts(root);
    assert.equal(references.includes("artifacts/playwright/results"), true);
    assert.equal(references.includes("artifacts/playwright/report"), false);
    const result = pruneArtifactRetention({ root, apply: true, getProcessState: () => processState, logger: () => {} });
    assert.ok(result.deleted.length > 0);
    assert.equal(fs.existsSync(path.join(root, "artifacts", "playwright", "results.json")), false);
    assert.equal(fs.existsSync(path.join(root, "artifacts", "playwright", "report", "index.html")), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("production resolver includes the canonical historical interaction audit", () => {
  const root = fixture();
  try {
    writePlaywrightCohort(root, RAW_RETENTION_MS + 1);
    write(root, "documentation/operations/audits/validation-transverse-interactions-2026-08-29.md", "Trace conservée : artifacts/playwright/results/trace.zip\n");
    const references = resolveReferencedArtifacts(root);
    assert.equal(references.includes("artifacts/playwright/results"), true);
    const result = pruneArtifactRetention({ root, apply: true, getProcessState: () => processState, logger: () => {} });
    assert.ok(result.deleted.length > 0);
    assert.equal(fs.existsSync(path.join(root, "artifacts", "playwright", "results", "trace.zip")), true);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("refuses retention through a junction", (t) => {
  const root = fixture();
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-retention-outside-"));
  try {
    const report = path.join(outside, "report");
    fs.mkdirSync(report);
    const timestamp = new Date(Date.now() - RAW_RETENTION_MS - 1000);
    fs.writeFileSync(path.join(report, "index.html"), "keep");
    fs.utimesSync(path.join(report, "index.html"), timestamp, timestamp);
    fs.mkdirSync(path.join(root, "artifacts", "playwright"), { recursive: true });
    try { fs.symlinkSync(report, path.join(root, "artifacts", "playwright", "report"), "junction"); }
    catch (error) { t.skip(`junction creation unavailable: ${error.message}`); return; }
    const result = clean(root);
    assert.equal(result.deleted.length, 0);
    assert.equal(fs.existsSync(path.join(report, "index.html")), true);
  } finally { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(outside, { recursive: true, force: true }); }
});

test("rotates compact diagnostics to at most two unreferenced runs per type and preserves referenced ones", () => {
  const root = fixture();
  try {
    const dir = path.join(root, "artifacts", "ci", "playwright-diagnostics", SHA);
    fs.mkdirSync(dir, { recursive: true });
    const now = Date.now();
    const files = [
      { name: "local-1-00000001-0000-4000-8000-000000000001-smoke.json", ageMs: 1_000 },
      { name: "local-2-00000002-0000-4000-8000-000000000002-smoke.json", ageMs: 2_000 },
      { name: "local-3-00000003-0000-4000-8000-000000000003-smoke.json", ageMs: 3_000 },
      { name: "local-4-00000004-0000-4000-8000-000000000004-smoke.json", ageMs: 4_000 },
    ];
    for (const item of files) {
      const target = path.join(dir, item.name);
      fs.writeFileSync(target, JSON.stringify({ kind: "playwright-compact-diagnostic", execution: { scope: "smoke" }, ok: false }));
      const ts = new Date(now - item.ageMs);
      fs.utimesSync(target, ts, ts);
    }
    const proofDir = path.join(root, "artifacts", "validation", "proof");
    fs.mkdirSync(proofDir, { recursive: true });
    fs.writeFileSync(path.join(proofDir, "proof.json"), JSON.stringify({ diag: `artifacts/ci/playwright-diagnostics/${SHA}/${files[3].name}` }));

    const result = clean(root, { includes: (candidate) => candidate.endsWith(files[3].name) });
    assert.equal(result.deleted.length, 1);
    assert.equal(result.deleted[0].paths[0].endsWith(files[2].name), true);
    assert.equal(fs.existsSync(path.join(dir, files[0].name)), true);
    assert.equal(fs.existsSync(path.join(dir, files[1].name)), true);
    assert.equal(fs.existsSync(path.join(dir, files[2].name)), false);
    assert.equal(fs.existsSync(path.join(dir, files[3].name)), true);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("atomically replaces deployment proof and keeps previous verified proof for rollback", () => {
  const root = fixture();
  try {
    const first = { version: 1, sha: "1111111111111111111111111111111111111111", deploymentId: "dpl_1", verified: true };
    const second = { version: 1, sha: "2222222222222222222222222222222222222222", deploymentId: "dpl_2", verified: true };
    const res1 = recordDeploymentProof(root, first);
    assert.equal(res1.previousPath, null);
    assert.equal(JSON.parse(fs.readFileSync(res1.currentPath, "utf8")).sha, first.sha);

    const res2 = recordDeploymentProof(root, second);
    assert.ok(res2.previousPath);
    assert.equal(JSON.parse(fs.readFileSync(res2.currentPath, "utf8")).sha, second.sha);
    assert.equal(JSON.parse(fs.readFileSync(res2.previousPath, "utf8")).sha, first.sha);

    const sameShaNewDeploy = { version: 1, sha: second.sha, deploymentId: "dpl_3", verified: true };
    const res3 = recordDeploymentProof(root, sameShaNewDeploy);
    assert.equal(JSON.parse(fs.readFileSync(res3.currentPath, "utf8")).deploymentId, "dpl_3");
    assert.equal(JSON.parse(fs.readFileSync(res3.previousPath, "utf8")).deploymentId, "dpl_2");

    assert.throws(() => recordDeploymentProof(root, { verified: false, sha: second.sha, deploymentId: "dpl_4" }), /DEPLOYMENT_PROOF_INVALID/);
    assert.throws(() => recordDeploymentProof(root, { verified: true, sha: "short", deploymentId: "dpl_4" }), /DEPLOYMENT_PROOF_INVALID/);

    // Oversized proof (> 64 KiB) must fail BEFORE replacing current or previous rollback proofs and clean up temp/reservations
    const oversized = { version: 1, sha: "3333333333333333333333333333333333333333", deploymentId: "dpl_big", verified: true, pad: "x".repeat(70 * 1024) };
    assert.throws(() => recordDeploymentProof(root, oversized), /DEPLOYMENT_PROOF_TOO_LARGE/);
    assert.equal(JSON.parse(fs.readFileSync(res3.currentPath, "utf8")).deploymentId, "dpl_3");
    assert.equal(JSON.parse(fs.readFileSync(res3.previousPath, "utf8")).deploymentId, "dpl_2");
    const deployFiles = fs.readdirSync(path.dirname(res3.currentPath));
    assert.equal(deployFiles.some((name) => name.includes(".tmp-")), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("rotates compact diagnostics by canonical metadata and protects browser-anomalies/anomalies.json references", () => {
  const root = fixture();
  try {
    const dir = path.join(root, "artifacts", "ci", "playwright-diagnostics", SHA);
    fs.mkdirSync(dir, { recursive: true });
    const now = Date.now();
    const entries = [
      { name: "11111111-1111-4111-8111-111111111111.json", ageMs: 1_000, body: JSON.stringify({ kind: "playwright-compact-diagnostic", execution: { scope: "PUBLIC" } }) },
      { name: "22222222-2222-4222-8222-222222222222.json", ageMs: 2_000, body: JSON.stringify({ kind: "playwright-compact-diagnostic", execution: { scope: "PUBLIC" } }) },
      { name: "33333333-3333-4333-8333-333333333333.json", ageMs: 3_000, body: JSON.stringify({ kind: "playwright-compact-diagnostic", execution: { scope: "PUBLIC" } }) },
      { name: "44444444-4444-4444-8444-444444444444.json", ageMs: 4_000, body: JSON.stringify({ kind: "playwright-compact-diagnostic", execution: { scope: "PUBLIC" } }) },
      { name: "55555555-5555-4555-8555-555555555555.json", ageMs: 5_000, body: JSON.stringify({ kind: "playwright-compact-diagnostic", execution: { scope: "AUTHENTICATED" } }) },
      { name: "corrupted.json", ageMs: 6_000, body: "{invalid-json" },
      { name: "unqualified.json", ageMs: 7_000, body: JSON.stringify({ ok: false }) },
    ];
    for (const item of entries) {
      const target = path.join(dir, item.name);
      fs.writeFileSync(target, item.body);
      const ts = new Date(now - item.ageMs);
      fs.utimesSync(target, ts, ts);
    }
    write(
      root,
      "documentation/operations/audits/browser-anomalies/anomalies.json",
      JSON.stringify({ anomalies: [{ id: "BA-1", diagnosticPath: `artifacts/ci/playwright-diagnostics/${SHA}/${entries[3].name}` }] }),
    );

    const refs = resolveReferencedArtifacts(root);
    assert.equal(refs.includes(`artifacts/ci/playwright-diagnostics/${SHA}/${entries[3].name}`), true);

    const result = pruneArtifactRetention({ root, apply: true, getProcessState: () => processState, logger: () => {} });
    assert.equal(result.deleted.length, 1);
    assert.equal(result.deleted[0].paths[0].endsWith(entries[2].name), true);
    assert.equal(fs.existsSync(path.join(dir, entries[3].name)), true);
    assert.equal(fs.existsSync(path.join(dir, entries[4].name)), true);
    assert.equal(fs.existsSync(path.join(dir, "corrupted.json")), true);
    assert.equal(fs.existsSync(path.join(dir, "unqualified.json")), true);
    assert.equal(result.diagnostics.some((d) => d.includes("COMPACT_DIAGNOSTIC_UNVERIFIED") && d.includes("corrupted.json")), true);
    assert.equal(result.diagnostics.some((d) => d.includes("COMPACT_DIAGNOSTIC_UNVERIFIED") && d.includes("unqualified.json") && d.includes("DIAGNOSTIC_TYPE_MISSING")), true);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("resolveReferencedArtifacts covers canonical markdown, parent-dir matching, invalid JSON, and unsafe sources", () => {
  const root = fixture();
  try {
    write(root, "documentation/operations/audits/validation-transverse-interactions-2026-08-29.md", "See ./artifacts/validation/run-1 and artifacts/ci/diag.json.");
    write(root, "artifacts/ci/ignored-notes.txt", "not a reference file");
    const refs = resolveReferencedArtifacts(root);
    assert.equal(refs.includes("artifacts/validation/run-1/nested/file.json"), true);
    assert.equal(refs.includes("artifacts/ci/diag.json"), true);
    assert.equal(refs.includes("artifacts/validation/other"), false);

    write(root, "documentation/operations/audits/browser-anomalies/anomalies.json", "{not-json");
    assert.throws(() => resolveReferencedArtifacts(root), /REFERENCE_JSON_INVALID/);

    fs.rmSync(path.join(root, "documentation/operations/audits/browser-anomalies/anomalies.json"));
    fs.mkdirSync(path.join(root, "documentation/operations/audits/browser-anomalies/anomalies.json"), { recursive: true });
    assert.throws(() => resolveReferencedArtifacts(root), /CANONICAL_REFERENCE_SOURCE_UNSAFE/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("pruneArtifactRetention handles dry-run, non-git worktree, ambiguous refs, non-object diagnostics, and unreadable prior deploy proof", () => {
  const nonGit = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-nogit-"));
  try {
    assert.deepEqual(pruneArtifactRetention({ root: nonGit }).diagnostics, ["NO_GIT_WORKTREE"]);
  } finally { fs.rmSync(nonGit, { recursive: true, force: true }); }

  const root = fixture();
  try {
    const dir = path.join(root, "artifacts", "ci", "playwright-diagnostics", SHA);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "array.json"), "[1,2,3]");
    fs.writeFileSync(path.join(dir, "typed-1.json"), JSON.stringify({ diagnosticType: "custom-diag" }));
    fs.writeFileSync(path.join(dir, "typed-2.json"), JSON.stringify({ type: "custom-diag-2" }));

    const dry = pruneArtifactRetention({
      root,
      apply: false,
      getProcessState: () => processState,
      getReferences: () => { throw new Error("scan failed"); },
    });
    assert.equal(dry.deleted.length, 0);

    const deployDir = path.join(root, "artifacts", "ci", "deploy-proof", "current");
    fs.mkdirSync(deployDir, { recursive: true });
    fs.writeFileSync(path.join(deployDir, "vercel-production-proof.json"), "{corrupted-prior");
    const proof = { version: 1, sha: "1111111111111111111111111111111111111111", deploymentId: "dpl_ok", verified: true };
    const written = recordDeploymentProof(root, proof);
    assert.equal(JSON.parse(fs.readFileSync(written.currentPath, "utf8")).deploymentId, "dpl_ok");
    assert.equal(written.previousPath, null);

    // 1. Existing previous.json size is accounted for even when current deployment is unchanged
    const pad = "y".repeat(60 * 1024);
    const p1 = { version: 1, sha: "1111111111111111111111111111111111111111", deploymentId: "dpl_p1", verified: true, pad };
    const p2 = { version: 1, sha: "2222222222222222222222222222222222222222", deploymentId: "dpl_p2", verified: true, pad };
    recordDeploymentProof(root, p1);
    const resP2 = recordDeploymentProof(root, p2);
    const savedPrevious = fs.readFileSync(resP2.previousPath);
    // Corrupt previous.json to 70 KiB and replay same current p2 -> must fail pre-mutation
    fs.writeFileSync(resP2.previousPath, "z".repeat(70 * 1024));
    assert.throws(() => recordDeploymentProof(root, p2), /DEPLOYMENT_PROOF_TOO_LARGE/);
    assert.equal(JSON.parse(fs.readFileSync(resP2.currentPath, "utf8")).deploymentId, "dpl_p2");
    fs.writeFileSync(resP2.previousPath, savedPrevious);

    // Restore valid p1 as previous, then test rename failure on 2nd rename (after previousPath was renamed)
    recordDeploymentProof(root, p1);
    const resBeforeFail = recordDeploymentProof(root, p2);
    const p3 = { version: 1, sha: "3333333333333333333333333333333333333333", deploymentId: "dpl_p3", verified: true };
    let failedCurrent = false;
    const failingRenameFs = {
      ...fs,
      renameSync(from, to) {
        if (!failedCurrent && to === resBeforeFail.currentPath) { failedCurrent = true; throw new Error("EXDEV_SIMULATED"); }
        return fs.renameSync(from, to);
      },
    };
    assert.throws(() => recordDeploymentProof(root, p3, { fsApi: failingRenameFs }), /EXDEV_SIMULATED/);
    assert.equal(JSON.parse(fs.readFileSync(resBeforeFail.currentPath, "utf8")).deploymentId, "dpl_p2");
    assert.equal(JSON.parse(fs.readFileSync(resBeforeFail.previousPath, "utf8")).deploymentId, "dpl_p1");
    assert.equal(fs.readdirSync(path.dirname(resBeforeFail.currentPath)).some((n) => n.includes(".tmp-")), false);

    // 3. reservation.check() failure must roll back both current and previous proofs and release reservation
    let released = false;
    assert.throws(() => recordDeploymentProof(root, p3, {
      reserve: () => ({
        check() { throw new Error("ARTIFACT_OUTPUT_RESERVATION_EXCEEDED:ci:999999"); },
        release() { released = true; },
      }),
    }), /ARTIFACT_OUTPUT_RESERVATION_EXCEEDED/);
    assert.equal(released, true);
    assert.equal(JSON.parse(fs.readFileSync(resBeforeFail.currentPath, "utf8")).deploymentId, "dpl_p2");
    assert.equal(JSON.parse(fs.readFileSync(resBeforeFail.previousPath, "utf8")).deploymentId, "dpl_p1");

    // 4. Counterexample: 2nd rename fails AND rollback write fails -> throws DEPLOYMENT_PROOF_ROLLBACK_FAILED, journal preserves dpl_p1 & dpl_p2, next call recovers both
    let failStage = 0;
    const failingBothFs = {
      ...fs,
      renameSync(from, to) {
        if (to === resBeforeFail.currentPath && failStage === 0) { failStage = 1; throw new Error("RENAME_2_FAILED"); }
        if (to === resBeforeFail.previousPath && failStage === 1) { failStage = 2; throw new Error("ROLLBACK_WRITE_FAILED"); }
        return fs.renameSync(from, to);
      },
    };
    assert.throws(() => recordDeploymentProof(root, p3, { fsApi: failingBothFs }), /DEPLOYMENT_PROOF_ROLLBACK_FAILED:RENAME_2_FAILED:ROLLBACK_WRITE_FAILED/);
    const recovery = recordDeploymentProof(root, p2);
    assert.equal(JSON.parse(fs.readFileSync(recovery.currentPath, "utf8")).deploymentId, "dpl_p2");
    assert.equal(JSON.parse(fs.readFileSync(recovery.previousPath, "utf8")).deploymentId, "dpl_p1");

    // 5. Legacy artifacts/deploy/ compatibility without durable duplication
    const legacyRoot = fixture();
    try {
      const legacyDir = path.join(legacyRoot, "artifacts", "deploy");
      fs.mkdirSync(legacyDir, { recursive: true });
      const legacyProof = { version: 1, sha: "4444444444444444444444444444444444444444", deploymentId: "dpl_legacy", verified: true };
      fs.writeFileSync(path.join(legacyDir, "vercel-production-proof.json"), JSON.stringify(legacyProof));
      const migrated = recordDeploymentProof(legacyRoot, p3);
      assert.equal(JSON.parse(fs.readFileSync(migrated.currentPath, "utf8")).deploymentId, "dpl_p3");
      assert.equal(JSON.parse(fs.readFileSync(migrated.previousPath, "utf8")).deploymentId, "dpl_legacy");
    } finally { fs.rmSync(legacyRoot, { recursive: true, force: true }); }

    // 6. Architecture audit preservation branches (unknown entry, tracked, bad schemaVersion, recent)
    const archRoot = fixture();
    try {
      const archDir = path.join(archRoot, "artifacts", "reports", "architecture");
      fs.mkdirSync(path.join(archDir, "not-a-sha"), { recursive: true });
      const retentionMs = 31 * 24 * 60 * 60 * 1000;
      const trackedSha = "5".repeat(40);
      write(archRoot, `artifacts/reports/architecture/${trackedSha}/architecture.json`, JSON.stringify({ schemaVersion: 3, sourceSha: trackedSha }), retentionMs);
      execFileSync("git", ["add", `artifacts/reports/architecture/${trackedSha}/architecture.json`], { cwd: archRoot });
      const badSchemaSha = "6".repeat(40);
      write(archRoot, `artifacts/reports/architecture/${badSchemaSha}/architecture.json`, JSON.stringify({ schemaVersion: 1, sourceSha: badSchemaSha }), retentionMs);
      const youngSha = "7".repeat(40);
      write(archRoot, `artifacts/reports/architecture/${youngSha}/architecture.json`, JSON.stringify({ schemaVersion: 3, sourceSha: youngSha }), 1000);
      const archPlan = pruneArtifactRetention({ root: archRoot, scope: "architecture", apply: false });
      assert.equal(archPlan.diagnostics.some((d) => d.includes("ARCHITECTURE_AUDIT_UNKNOWN_ENTRY")), true);
      assert.equal(archPlan.diagnostics.some((d) => d.includes("ARCHITECTURE_AUDIT_TRACKED")), true);
      assert.equal(archPlan.diagnostics.some((d) => d.includes("ARCHITECTURE_AUDIT_UNVERIFIED")), true);
      assert.equal(archPlan.diagnostics.some((d) => d.includes("ARCHITECTURE_AUDIT_RECENT")), true);
    } finally { fs.rmSync(archRoot, { recursive: true, force: true }); }

    // 7. Oversized diagnostic JSON and tracked ordinary log preservation
    const edgeRoot = fixture();
    try {
      const diagDir = path.join(edgeRoot, "artifacts", "ci", "playwright-diagnostics", SHA);
      fs.mkdirSync(diagDir, { recursive: true });
      fs.writeFileSync(path.join(diagDir, "oversized.json"), JSON.stringify({ kind: "playwright-compact-diagnostic", pad: "x".repeat(9 * 1024 * 1024) }));
      write(edgeRoot, "artifacts/logs/tracked.log", "keep", RAW_RETENTION_MS + 1);
      execFileSync("git", ["add", "-f", "artifacts/logs/tracked.log"], { cwd: edgeRoot });
      const edgePlan = pruneArtifactRetention({ root: edgeRoot, apply: false, getProcessState: () => processState });
      assert.equal(edgePlan.diagnostics.some((d) => d.includes("COMPACT_DIAGNOSTIC_UNVERIFIED") && d.includes("oversized.json")), true);
      assert.equal(edgePlan.diagnostics.some((d) => d.includes("ORDINARY_LOG_TRACKED")), true);
    } finally { fs.rmSync(edgeRoot, { recursive: true, force: true }); }

    // 8. artifact-references.mjs edge branches (symlink in artifacts/ci, oversized proof, max depth, unsafe canonical source)
    const refEdgeRoot = fixture();
    try {
      const deepProof = path.join(refEdgeRoot, "artifacts", "ci", "a", "b", "c", "d", "e", "f", "proof.json");
      fs.mkdirSync(path.dirname(deepProof), { recursive: true });
      fs.writeFileSync(deepProof, "{}");
      const deepRefs = resolveReferencedArtifacts(refEdgeRoot);
      assert.equal(deepRefs.ambiguous, false);
      assert.equal(deepRefs.paths.size, 0);

      const bigProof = path.join(refEdgeRoot, "artifacts", "ci", "big-proof.json");
      fs.writeFileSync(bigProof, "x".repeat(8 * 1024 * 1024 + 10));
      assert.throws(() => resolveReferencedArtifacts(refEdgeRoot), /REFERENCE_FILE_TOO_LARGE/);
      fs.rmSync(bigProof);

      const targetDir = path.join(refEdgeRoot, "tmp-target");
      fs.mkdirSync(targetDir, { recursive: true });
      const ciLink = path.join(refEdgeRoot, "artifacts", "ci", "bad-link");
      try {
        fs.symlinkSync(targetDir, ciLink, "junction");
        assert.throws(() => resolveReferencedArtifacts(refEdgeRoot), /REFERENCE_SCAN_LINK/);
        fs.rmSync(ciLink, { recursive: true, force: true });
      } catch { /* ignore if symlink disallowed */ }

      const canonDir = path.join(refEdgeRoot, "documentation", "operations", "audits", "browser-anomalies");
      fs.mkdirSync(canonDir, { recursive: true });
      const canonLink = path.join(canonDir, "anomalies.json");
      const dummyFile = path.join(refEdgeRoot, "dummy.json");
      fs.writeFileSync(dummyFile, "{}");
      try {
        fs.symlinkSync(dummyFile, canonLink, "file");
        assert.throws(() => resolveReferencedArtifacts(refEdgeRoot), /CANONICAL_REFERENCE_SOURCE_UNSAFE/);
      } catch { /* ignore if symlink disallowed */ }
    } finally { fs.rmSync(refEdgeRoot, { recursive: true, force: true }); }
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("deployment proof reads reject oversized and non-regular files and tolerate missing files", () => {
  const root = fixture();
  try {
    let missingReads = 0;
    const fsApi = { ...fs, openSync(...args) {
      try { return fs.openSync(...args); } catch (error) {
        if (error.code === "ENOENT") missingReads++;
        throw error;
      }
    } };
    const pair = recordDeploymentProof(root, deploymentProof("1"), { fsApi });
    assert.ok(missingReads > 0);
    fs.writeFileSync(pair.currentPath, Buffer.alloc(64 * 1024 + 1));
    assert.throws(() => recordDeploymentProof(root, deploymentProof("2")), /DEPLOYMENT_PROOF_TOO_LARGE/);
    fs.unlinkSync(pair.currentPath);
    fs.mkdirSync(pair.currentPath);
    assert.throws(() => recordDeploymentProof(root, deploymentProof("2")), /DEPLOYMENT_PROOF_FILE_INVALID_OR_TOO_LARGE/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("deployment proof reads reject symlinks", (t) => {
  const root = fixture();
  try {
    const pair = recordDeploymentProof(root, deploymentProof("1"));
    const target = path.join(root, "proof-target.json");
    fs.renameSync(pair.currentPath, target);
    try { fs.symlinkSync(target, pair.currentPath, "file"); } catch (error) {
      if (error.code === "EPERM" || error.code === "EACCES") { t.skip("Symlink creation unavailable"); return; }
      throw error;
    }
    assert.throws(() => recordDeploymentProof(root, deploymentProof("2")));
    assert.equal(JSON.parse(fs.readFileSync(target, "utf8")).sha, deploymentProof("1").sha);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
