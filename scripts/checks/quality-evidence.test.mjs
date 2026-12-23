import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { isolateTestRepositoryEnvironment } from "../ci/test-repository-environment.mjs";

import { buildQualitySummary, collectQualityEvidence, validateQualityEvidence } from "../ci/write-quality-summary.mjs";
import { collectSecurityEvidence } from "../ci/write-security-summary.mjs";
import { getArtifactReservationSummary, reserveArtifactFamily } from "../ci/candidate-lifecycle.mjs";
import { readQualityEvidence, SECURITY_EVIDENCE_RELATIVE_ROOT, validateQualityEvidenceForGate, writeQualityEvidence } from "./quality-evidence.mjs";
import { complexityEvidenceIdentity } from "./check-complexity-policy.mjs";

isolateTestRepositoryEnvironment();

const PASS_SHA = "0123456789abcdef0123456789abcdef01234567";
const FAIL_SHA = "fedcba9876543210fedcba9876543210fedcba98";
const REPOSITORY_ROOT = path.resolve(import.meta.dirname, "../..");
const SUMMARY_SCRIPT = path.join(REPOSITORY_ROOT, "scripts", "ci", "write-quality-summary.mjs");
const CURRENT_SHA = execFileSync("git", ["rev-parse", "HEAD"], { cwd: REPOSITORY_ROOT, encoding: "utf8" }).trim();
const QUALITY_GATES = ["dead-code", "complexity", "duplication-runtime", "duplication-tests", "duplication-fixtures-data", "cycles"];

function measuredGate(key) {
  const identity = key.startsWith("duplication-")
    ? { gate: "duplication", scope: key.slice(12).replace("fixtures-data", "fixtures/data") }
    : { gate: key };
  const metrics = {
    "dead-code": { currentFindings: 4, historicalActionable: 4 },
    complexity: { measuredFunctions: 10, violations: 0, baselineStale: 0 },
    duplication: { files: 2, lines: 20, tokens: 100, clones: 1, duplicatedLines: 2, duplicatedTokens: 10, percentage: 10, percentageTokens: 10 },
    cycles: { currentCycles: 1, newCycles: 0, baselineStale: 0, unresolvedInternalImports: 0 },
  }[identity.gate];
  return { ...identity, metrics, ...(key === "cycles" ? { details: { completeness: "COMPLETE" } } : {}) };
}

function temporaryRepository() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-quality-evidence-"));
}

function writeCompleteEvidence(repositoryRoot, { evidenceRoot = "artifacts/ci/quality-evidence", candidateSha = CURRENT_SHA, status = "PASS", baselineSourceCommit = CURRENT_SHA, failingGate = null } = {}) {
  for (const gate of QUALITY_GATES) {
    writeQualityEvidence({
      repositoryRoot,
      evidenceRoot,
      fileKey: gate,
      ...measuredGate(gate),
      candidateSha,
      status: gate === failingGate ? "FAIL" : status,
      baseline: { sourceCommit: baselineSourceCommit },
    });
  }
}

function runSummary(root, { candidateSha = CURRENT_SHA, prepare = () => {} } = {}) {
  const evidenceRoot = path.join(root, "evidence");
  prepare(evidenceRoot);
  return spawnSync(process.execPath, [SUMMARY_SCRIPT], {
    cwd: REPOSITORY_ROOT,
    encoding: "utf8",
    env: {
      ...process.env,
      CANDIDATE_SHA: candidateSha,
      QUALITY_EVIDENCE_ROOT: evidenceRoot,
      GITHUB_STEP_SUMMARY: path.join(root, "summary.md"),
    },
  });
}

test("quality evidence preserves zero metrics, status, and candidate SHA", () => {
  const root = temporaryRepository();
  writeQualityEvidence({
    repositoryRoot: root,
    gate: "complexity",
    candidateSha: PASS_SHA,
    status: "PASS",
    metrics: { measuredFunctions: 0, violations: 0, baselineStale: 0 },
    newFindings: 0,
    baseline: { sourceCommit: PASS_SHA },
  });

  const evidence = readQualityEvidence({ repositoryRoot: root, fileKey: "complexity" });
  assert.equal(evidence.status, "PASS");
  assert.equal(evidence.candidateSha, PASS_SHA);
  assert.equal(evidence.metrics.violations, 0);
  assert.equal(evidence.newFindings, 0);
  assert.equal(evidence.executed, true);
});

test("global and Web complexity evidence retain distinct identities in either write order", () => {
  const root = temporaryRepository();
  try {
    for (const order of [["all", "web"], ["web", "all"]]) {
      const evidenceRoot = path.join(root, order.join("-"));
      for (const scope of order) {
        const identity = complexityEvidenceIdentity(scope);
        writeQualityEvidence({
          repositoryRoot: root,
          evidenceRoot,
          ...identity,
          candidateSha: PASS_SHA,
          status: "PASS",
          metrics: { measuredFunctions: scope === "all" ? 20 : 8, violations: 0, baselineStale: 0 },
          baseline: { sourceCommit: PASS_SHA },
        });
      }
      const globalEvidence = readQualityEvidence({ repositoryRoot: root, evidenceRoot, fileKey: "complexity" });
      const webEvidence = readQualityEvidence({ repositoryRoot: root, evidenceRoot, fileKey: "complexity-web" });
      assert.equal(globalEvidence.scope, "all");
      assert.equal(globalEvidence.metrics.measuredFunctions, 20);
      assert.equal(webEvidence.scope, "web");
      assert.equal(webEvidence.metrics.measuredFunctions, 8);
      const failures = validateQualityEvidence({ candidateSha: PASS_SHA, evidenceByKey: { complexity: webEvidence }, gitRunner: () => undefined });
      assert.ok(failures.some((failure) => failure.startsWith("complexity: evidence identity does not match")));
      assert.match(buildQualitySummary({ candidateSha: PASS_SHA, evidenceByKey: { complexity: webEvidence }, gitRunner: () => undefined }), /\| complexity \| NOT_RUN \|/);
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("global complexity accepts historical missing scope and all, but rejects contradictory and targeted scopes", () => {
  const base = { schemaVersion: 1, ...measuredGate("complexity"), candidateSha: PASS_SHA, executed: true,
    status: "PASS", baseline: { sourceCommit: PASS_SHA } };
  for (const evidence of [base, { ...base, scope: "all" }]) {
    assert.deepEqual(validateQualityEvidenceForGate({ evidence, candidateSha: PASS_SHA, expectedKey: "complexity", gitRunner: () => undefined }), []);
    assert.match(buildQualitySummary({ candidateSha: PASS_SHA, evidenceByKey: { complexity: evidence }, gitRunner: () => undefined }), /\| complexity \| PASS \|/);
  }
  for (const evidence of [
    { ...base, details: { scope: "web" } },
    { ...base, scope: "all", details: { scope: "web" } },
    { ...base, scope: "web" },
  ]) {
    assert.ok(validateQualityEvidenceForGate({ evidence, candidateSha: PASS_SHA, expectedKey: "complexity", gitRunner: () => undefined }).length > 0);
    assert.match(buildQualitySummary({ candidateSha: PASS_SHA, evidenceByKey: { complexity: evidence }, gitRunner: () => undefined }), /\| complexity \| NOT_RUN \|/);
  }
});

test("canonical quality evidence reserves its slot, rejects a competing writer, and releases on completion", () => {
  const root = temporaryRepository();
  let reservation;
  try {
    const outputPath = path.join(root, "artifacts", "ci", "quality-evidence", "cycles");
    reservation = reserveArtifactFamily({ repositoryRoot: root, family: "ci", type: "quality-evidence", runId: "cycles",
      outputPath, maximumBytes: 16 * 1024 });
    assert.throws(() => writeQualityEvidence({ repositoryRoot: root, fileKey: "cycles", gate: "cycles", candidateSha: PASS_SHA,
      status: "PASS", metrics: { unresolvedInternalImports: 0 }, details: { completeness: "COMPLETE" } }), /ARTIFACT_OUTPUT_ALREADY_RESERVED/);
    reservation.release();
    reservation = null;
    const written = writeQualityEvidence({ repositoryRoot: root, fileKey: "cycles", gate: "cycles", candidateSha: PASS_SHA,
      status: "PASS", metrics: { unresolvedInternalImports: 0 }, details: { completeness: "COMPLETE" } });
    assert.equal(written, path.join(outputPath, "evidence.json"));
    assert.equal(getArtifactReservationSummary(root, "ci").reservations, 0);
    assert.equal(JSON.parse(fs.readFileSync(written, "utf8")).candidateSha, PASS_SHA);
    const securityPath = writeQualityEvidence({ repositoryRoot: root, evidenceRoot: SECURITY_EVIDENCE_RELATIVE_ROOT,
      fileKey: "secret-audit", gate: "secrets", candidateSha: PASS_SHA, status: "PASS", metrics: { warningCount: 0 } });
    assert.equal(securityPath, path.join(root, "artifacts", "ci", "security-evidence", "secret-audit", "evidence.json"));
    assert.equal(collectSecurityEvidence({ repositoryRoot: root, evidenceRoot: SECURITY_EVIDENCE_RELATIVE_ROOT, gateKeys: ["secrets"] }).secrets.status, "PASS");
  } finally {
    reservation?.release();
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("canonical quality evidence refuses a saturated CI family without replacing existing data", () => {
  const root = temporaryRepository();
  try {
    const protectedFile = path.join(root, "artifacts", "ci", "protected", "proof.bin");
    fs.mkdirSync(path.dirname(protectedFile), { recursive: true });
    const descriptor = fs.openSync(protectedFile, "w");
    fs.ftruncateSync(descriptor, 768 * 1024 ** 2);
    fs.closeSync(descriptor);
    assert.throws(() => writeQualityEvidence({ repositoryRoot: root, fileKey: "cycles", gate: "cycles", candidateSha: PASS_SHA,
      status: "PASS", metrics: { unresolvedInternalImports: 0 }, details: { completeness: "COMPLETE" } }), /ARTIFACT_FAMILY_BUDGET_EXCEEDED/);
    assert.equal(fs.existsSync(path.join(root, "artifacts", "ci", "quality-evidence", "cycles", "evidence.json")), false);
    assert.equal(fs.statSync(protectedFile).size, 768 * 1024 ** 2);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("quality evidence rejects oversized details before writing", () => {
  const root = temporaryRepository();
  try {
    assert.throws(() => writeQualityEvidence({ repositoryRoot: root, fileKey: "cycles", gate: "cycles", candidateSha: PASS_SHA,
      status: "PASS", metrics: {}, details: { diagnostic: "x".repeat(256 * 1024) } }), /QUALITY_EVIDENCE_SIZE_LIMIT_EXCEEDED/);
    assert.equal(fs.existsSync(path.join(root, "artifacts", "ci", "quality-evidence", "cycles", "evidence.json")), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("a failing gate remains FAIL in the compact evidence", () => {
  const root = temporaryRepository();
  writeQualityEvidence({
    repositoryRoot: root,
    gate: "dead-code",
    candidateSha: FAIL_SHA,
    status: "FAIL",
    metrics: { currentFindings: 2, historicalActionable: 1 },
    newFindings: 1,
    baseline: { sourceCommit: FAIL_SHA },
  });

  const evidence = readQualityEvidence({ repositoryRoot: root, fileKey: "dead-code" });
  assert.equal(evidence.status, "FAIL");
  const summary = buildQualitySummary({
    candidateSha: FAIL_SHA,
    evidenceByKey: { "dead-code": evidence },
    gitRunner: () => undefined,
  });
  assert.match(summary, /\| dead-code \| FAIL \|/);
  assert.match(summary, /\| dead-code \| FAIL \| current 2, historical 1 \| resolved — \| 1 \|/);
});

test("missing or candidate-mismatched evidence is reported as NOT_RUN", () => {
  const root = temporaryRepository();
  writeQualityEvidence({
    repositoryRoot: root,
    gate: "cycles",
    candidateSha: FAIL_SHA,
    status: "PASS",
    metrics: { currentCycles: 0 },
    newFindings: 0,
  });
  const evidence = collectQualityEvidence({ repositoryRoot: root, evidenceRoot: "artifacts/ci/quality-evidence" });
  const summary = buildQualitySummary({ candidateSha: PASS_SHA, evidenceByKey: evidence });
  assert.match(summary, /\| cycles \| NOT_RUN \|/);
  assert.match(summary, /\| dead-code \| NOT_RUN \|/);
});

test("PASS_WITH_GRACE is an accepted quality result", () => {
  const evidenceByKey = Object.fromEntries(QUALITY_GATES.map((gate) => [gate, {
    schemaVersion: 1,
    ...measuredGate(gate),
    candidateSha: PASS_SHA,
    executed: true,
    status: "PASS_WITH_GRACE",
    baseline: { sourceCommit: PASS_SHA },
  }]));
  const failures = validateQualityEvidence({
    candidateSha: PASS_SHA,
    evidenceByKey,
    gitRunner: () => undefined,
  });
  assert.deepEqual(failures, []);
  assert.match(buildQualitySummary({ candidateSha: PASS_SHA, evidenceByKey, gitRunner: () => undefined }), /\| cycles \| PASS_WITH_GRACE \|/);
});

test("PASS_WITH_WARNINGS remains an accepted, visible quality result", () => {
  const evidenceByKey = Object.fromEntries(QUALITY_GATES.map((gate) => [gate, {
    schemaVersion: 1, ...measuredGate(gate), candidateSha: PASS_SHA, executed: true,
    status: "PASS_WITH_WARNINGS", baseline: { sourceCommit: PASS_SHA },
    details: { ...measuredGate(gate).details, warnings: [{ rationale: "documentary ambiguity" }] },
  }]));
  const failures = validateQualityEvidence({ candidateSha: PASS_SHA, evidenceByKey, gitRunner: () => undefined });
  assert.deepEqual(failures, []);
  assert.match(buildQualitySummary({ candidateSha: PASS_SHA, evidenceByKey, gitRunner: () => undefined }), /PASS_WITH_WARNINGS/);
});

test("CI refuses missing measurements, wrong gate identities and scoped evidence for global gates", () => {
  const evidenceByKey = Object.fromEntries(QUALITY_GATES.map((key) => [key, {
    schemaVersion: 1, ...measuredGate(key), candidateSha: PASS_SHA, executed: true,
    status: "PASS", baseline: { sourceCommit: PASS_SHA },
  }]));
  const validate = () => validateQualityEvidence({ candidateSha: PASS_SHA, evidenceByKey, gitRunner: () => undefined });
  assert.deepEqual(validate(), []);
  evidenceByKey["dead-code"].metrics = {};
  evidenceByKey["duplication-runtime"].scope = "tests";
  evidenceByKey.cycles.scope = "web";
  evidenceByKey.complexity.gate = "dead-code";
  const failures = validate().join("\n");
  assert.match(failures, /dead-code: measurement currentFindings is missing or invalid/);
  assert.match(failures, /duplication\/runtime: evidence identity does not match/);
  assert.match(failures, /cycles: evidence identity does not match/);
  assert.match(failures, /complexity: evidence identity does not match/);
  evidenceByKey.complexity = { ...measuredGate("complexity"), schemaVersion: 1, candidateSha: PASS_SHA,
    executed: true, status: "PASS", baseline: { sourceCommit: PASS_SHA }, scope: "mobile" };
  const summary = buildQualitySummary({ candidateSha: PASS_SHA, evidenceByKey, gitRunner: () => undefined });
  for (const label of ["dead-code", "duplication/runtime", "cycles", "complexity"]) {
    assert.ok(summary.includes(`| ${label} | NOT_RUN |`));
  }
});

test("CI distinguishes technical states and accepts historical debt with a passing ratchet", () => {
  const evidence = { schemaVersion: 1, ...measuredGate("dead-code"), candidateSha: PASS_SHA,
    executed: true, status: "PASS", baseline: { sourceCommit: PASS_SHA } };
  const validate = (entry) => validateQualityEvidenceForGate({ evidence: entry, candidateSha: PASS_SHA,
    expectedKey: "dead-code", gitRunner: () => undefined });
  assert.deepEqual(validate(evidence), []);
  for (const status of ["FAIL", "BLOCKED", "NOT_RUN", "SKIPPED_BY_SCOPE", "SKIPPED_BY_POLICY"]) {
    assert.ok(validate({ ...evidence, status, executed: status === "FAIL" }).length, status);
  }
  assert.ok(validate(null).length);
});

test("BLOCKED is a distinct non-passing evidence state", () => {
  const root = temporaryRepository();
  try {
    const file = writeQualityEvidence({ repositoryRoot: root, gate: "cycles", candidateSha: PASS_SHA, status: "BLOCKED", metrics: {},
      baseline: { sourceCommit: PASS_SHA } });
    const evidence = JSON.parse(fs.readFileSync(file, "utf8"));
    assert.equal(evidence.status, "BLOCKED");
    assert.equal(evidence.executed, false);
    assert.match(validateQualityEvidenceForGate({ evidence, candidateSha: PASS_SHA, gitRunner: () => undefined }).join(" "), /ratchet status is BLOCKED/);
    assert.match(buildQualitySummary({ candidateSha: PASS_SHA, evidenceByKey: { cycles: evidence }, gitRunner: () => undefined }), /\| cycles \| BLOCKED \|/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("SKIPPED_BY_POLICY is rejected when no active policy authorizes it and accepted only when authorized", () => {
  const root = temporaryRepository();
  const evidencePath = writeQualityEvidence({
    repositoryRoot: root,
    gate: "cycles",
    candidateSha: PASS_SHA,
    status: "SKIPPED_BY_POLICY",
    metrics: {},
    details: { reason: "fixture policy" },
  });
  const evidence = JSON.parse(fs.readFileSync(evidencePath, "utf8"));
  assert.equal(evidence.status, "SKIPPED_BY_POLICY");
  assert.equal(evidence.executed, false);
  assert.deepEqual(
    validateQualityEvidenceForGate({ evidence, candidateSha: PASS_SHA }),
    ["SKIPPED_BY_POLICY is not authorized for gate cycles"],
  );
  assert.deepEqual(
    validateQualityEvidenceForGate({
      evidence,
      candidateSha: PASS_SHA,
      isPolicySkipped: (gate) => gate === "cycles",
    }),
    [],
  );
  const authorized = { candidateSha: PASS_SHA, evidenceByKey: { cycles: evidence }, isPolicySkipped: (gate) => gate === "cycles" };
  assert.deepEqual(validateQualityEvidenceForGate({ evidence, candidateSha: PASS_SHA, expectedKey: "cycles",
    isPolicySkipped: authorized.isPolicySkipped, gitRunner: () => undefined }), []);
  const summary = buildQualitySummary({ ...authorized, gitRunner: () => undefined });
  assert.match(summary, /\| cycles \| SKIPPED_BY_POLICY \|/);
  const rejectedSummary = buildQualitySummary({ candidateSha: PASS_SHA, evidenceByKey: { cycles: evidence }, gitRunner: () => undefined });
  assert.match(rejectedSummary, /\| cycles \| NOT_RUN \|/);
});

test("cycles PASS evidence is rejected when completeness is partial or unresolved imports exist", () => {
  const root = temporaryRepository();
  try {
    const partialPath = writeQualityEvidence({
      repositoryRoot: root,
      gate: "cycles",
      candidateSha: PASS_SHA,
      status: "PASS",
      metrics: { currentCycles: 1, newCycles: 0, baselineStale: 0, unresolvedInternalImports: 0 },
      details: { completeness: "PARTIAL" },
      baseline: { sourceCommit: PASS_SHA },
    });
    const partialEvidence = JSON.parse(fs.readFileSync(partialPath, "utf8"));
    const failures = validateQualityEvidenceForGate({ evidence: partialEvidence, candidateSha: PASS_SHA, gitRunner: () => undefined });
    assert.ok(failures.some((line) => line.includes("completeness is not COMPLETE")));
    assert.deepEqual(validateQualityEvidenceForGate({ evidence: partialEvidence, candidateSha: PASS_SHA,
      expectedKey: "cycles", gitRunner: () => undefined }), ["cycles evidence completeness is not COMPLETE (PARTIAL)"]);
    assert.match(buildQualitySummary({ candidateSha: PASS_SHA, evidenceByKey: { cycles: partialEvidence }, gitRunner: () => undefined }), /\| cycles \| NOT_RUN \|/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("summary and validator reject divergent baseline, candidate SHA and missing measurements consistently", () => {
  const complete = { schemaVersion: 1, ...measuredGate("cycles"), candidateSha: PASS_SHA, executed: true,
    status: "PASS", baseline: { sourceCommit: PASS_SHA } };
  const cases = [
    { name: "non-ancestor baseline", evidence: { ...complete, baseline: { sourceCommit: FAIL_SHA } }, gitRunner: (args) => { if (args[0] === "merge-base") throw new Error("not an ancestor"); } },
    { name: "candidate SHA mismatch", evidence: { ...complete, candidateSha: FAIL_SHA }, gitRunner: () => undefined },
    { name: "missing metrics", evidence: { ...complete, metrics: {} }, gitRunner: () => undefined },
    { name: "missing baseline", evidence: { ...complete, baseline: null }, gitRunner: () => undefined },
  ];
  for (const entry of cases) {
    const failures = validateQualityEvidenceForGate({ evidence: entry.evidence, candidateSha: PASS_SHA,
      expectedKey: "cycles", gitRunner: entry.gitRunner });
    assert.ok(failures.length > 0, entry.name);
    const summary = buildQualitySummary({ candidateSha: PASS_SHA, evidenceByKey: { cycles: entry.evidence }, gitRunner: entry.gitRunner });
    assert.match(summary, /\| cycles \| NOT_RUN \|/, entry.name);
  }
});

test("the summary command fails on a FAIL evidence", () => {
  const root = temporaryRepository();
  try {
    const result = runSummary(root, { prepare: (evidenceRoot) => writeCompleteEvidence(REPOSITORY_ROOT, { evidenceRoot, failingGate: "cycles" }) });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /cycles: ratchet status is FAIL/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("the summary command fails on an obsolete baseline", () => {
  const root = temporaryRepository();
  try {
    const result = runSummary(root, { prepare: (evidenceRoot) => writeCompleteEvidence(REPOSITORY_ROOT, { evidenceRoot, baselineSourceCommit: "0".repeat(40) }) });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /baseline .* is not an ancestor/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("the summary command fails when evidence is missing", () => {
  const root = temporaryRepository();
  try {
    const result = runSummary(root);
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /evidence is missing/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("the summary command fails when a passing gate has no measurement", () => {
  const root = temporaryRepository();
  try {
    const result = runSummary(root, { prepare: (evidenceRoot) => {
      writeCompleteEvidence(REPOSITORY_ROOT, { evidenceRoot });
      writeQualityEvidence({ repositoryRoot: REPOSITORY_ROOT, evidenceRoot, fileKey: "dead-code",
        gate: "dead-code", candidateSha: CURRENT_SHA, status: "PASS", metrics: {},
        baseline: { sourceCommit: CURRENT_SHA } });
    } });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /dead-code: measurement currentFindings is missing or invalid/);
    assert.match(fs.readFileSync(path.join(root, "summary.md"), "utf8"), /\| dead-code \| NOT_RUN \|/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("the summary command fails when evidence belongs to another candidate", () => {
  const root = temporaryRepository();
  try {
    const result = runSummary(root, {
      prepare: (evidenceRoot) => writeCompleteEvidence(REPOSITORY_ROOT, { evidenceRoot, candidateSha: FAIL_SHA }),
    });
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /evidence is missing, malformed, or attached to another candidate/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("check-cycles écrit cycles.json et write-quality-summary le consomme sans NOT_RUN", () => {
  const root = temporaryRepository();
  const evidenceRoot = path.join(root, "evidence");
  try {
    const cyclesScript = path.join(REPOSITORY_ROOT, "scripts", "checks", "check-cycles.mjs");
    const run = spawnSync(process.execPath, [cyclesScript], {
      cwd: REPOSITORY_ROOT,
      encoding: "utf8",
      env: {
        ...process.env,
        CANDIDATE_SHA: CURRENT_SHA,
        QUALITY_EVIDENCE_ROOT: evidenceRoot,
      },
    });
    assert.ok(run.status === 0 || (run.status === 1 && /NEW_CYCLE:|STALE_CYCLE_BASELINE:/.test(run.stderr)), run.stderr);
    assert.equal(fs.existsSync(path.join(evidenceRoot, "cycles", "evidence.json")), true);
    assert.equal(fs.existsSync(path.join(evidenceRoot, "cycles-all", "evidence.json")), false);
    const collected = collectQualityEvidence({ repositoryRoot: REPOSITORY_ROOT, evidenceRoot });
    const failures = validateQualityEvidenceForGate({ evidence: collected.cycles, candidateSha: CURRENT_SHA, repositoryRoot: REPOSITORY_ROOT });
    if (run.status === 0) assert.deepEqual(failures, []);
    else {
      assert.equal(collected.cycles.status, "FAIL");
      assert.ok(failures.some((failure) => failure.includes("ratchet status is FAIL")));
    }
    assert.equal(collected.cycles.details?.provenance?.verified, true);
    assert.equal(collected.cycles.details?.provenance?.measuredSource, "git");
    const summary = buildQualitySummary({ candidateSha: CURRENT_SHA, evidenceByKey: collected });
    assert.match(summary, run.status === 0 ? /\| cycles \| PASS \|/ : /\| cycles \| FAIL \|/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
