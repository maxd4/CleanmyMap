import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";

import {
  canonicalizeJscpdReports,
  compareDuplicationMetrics,
  DUPLICATION_POLICY_FINGERPRINT,
  DUPLICATION_TOOL_VERSION,
} from "../checks/duplication-policy.mjs";
import { isPathAdmissibleForDuplicationScope } from "../checks/duplication-policy.mjs";
import { isolateTestRepositoryEnvironment } from "./test-repository-environment.mjs";
import {
  DUPLICATION_PUBLICATION_SCHEMA_VERSION,
  isDuplicationRelevantFile,
  runDuplicationPublicationGate,
  validateDuplicationPublicationProof,
  writeDuplicationPublicationProof,
} from "./duplication-publication.mjs";

const REPOSITORY_ROOT = resolve(import.meta.dirname, "../..");
const SCOPES = ["runtime", "tests", "fixtures/data", "sql-tests"];
const CANONICAL_METRICS_BASELINE = JSON.parse(readFileSync(join(REPOSITORY_ROOT, "scripts/checks/duplication-metrics-baseline.json"), "utf8"));
isolateTestRepositoryEnvironment();
const registry = JSON.parse(readFileSync(join(REPOSITORY_ROOT, "scripts/checks/duplication-justifications.json"), "utf8"));
// The fixture only includes pairs that the current scope can actually scan.
const fixtureClassifications = new Set();
const CANONICAL_JUSTIFICATIONS = { ...registry, justifications: registry.justifications.filter((entry) => {
  const paths = evidencePaths(entry.evidence).slice(0, 2);
  if (paths.length !== 2 || !paths.every((file) => isPathAdmissibleForDuplicationScope(fixturePath(file), entry.scope))) return false;
  // Exercise each scope and classification without replaying the entire durable registry in every test.
  const identity = `${entry.scope}:${entry.classification}`;
  if (fixtureClassifications.has(identity)) return false;
  fixtureClassifications.add(identity);
  return true;
}) };
const CANONICAL_NATIVE_BASELINES = {
  runtime: JSON.parse(readFileSync(join(REPOSITORY_ROOT, "scripts/checks/duplication-runtime-baseline.json"), "utf8")),
  tests: JSON.parse(readFileSync(join(REPOSITORY_ROOT, "scripts/checks/duplication-tests-baseline.json"), "utf8")),
  "fixtures/data": JSON.parse(readFileSync(join(REPOSITORY_ROOT, "scripts/checks/duplication-data-baseline.json"), "utf8")),
  "sql-tests": JSON.parse(readFileSync(join(REPOSITORY_ROOT, "scripts/checks/duplication-sql-tests-baseline.json"), "utf8")),
};

function git(args, cwd = REPOSITORY_ROOT) {
  return execFileSync("git", args, { cwd, encoding: "utf8" }).trim();
}

function createFixtureRepository() {
  const repoRoot = mkdtempSync(join(tmpdir(), "cleanmymap-dup-pub-repo-"));
  git(["init"], repoRoot);
  git(["config", "user.email", "test@example.com"], repoRoot);
  git(["config", "user.name", "Test"], repoRoot);
  for (const rel of [
    "scripts/checks/duplication-policy.mjs",
    "scripts/checks/check-duplication.mjs",
    "scripts/checks/duplication-runtime-baseline.json",
    "scripts/checks/duplication-tests-baseline.json",
    "scripts/checks/duplication-data-baseline.json",
    "scripts/checks/duplication-sql-tests-baseline.json",
  ]) {
    mkdirSync(dirname(join(repoRoot, rel)), { recursive: true });
    copyFileSync(join(REPOSITORY_ROOT, rel), join(repoRoot, rel));
  }
  writeFileSync(join(repoRoot, "scripts/checks/duplication-metrics-baseline.json"), JSON.stringify(CANONICAL_METRICS_BASELINE));
  writeFileSync(join(repoRoot, "scripts/checks/duplication-justifications.json"), JSON.stringify(CANONICAL_JUSTIFICATIONS));
  git(["add", "."], repoRoot);
  git(["commit", "-m", "base"], repoRoot);
  const baseSha = git(["rev-parse", "HEAD"], repoRoot);

  const updatedBaseline = { ...CANONICAL_METRICS_BASELINE, sourceCommit: baseSha };
  writeFileSync(join(repoRoot, "scripts/checks/duplication-metrics-baseline.json"), JSON.stringify(updatedBaseline));
  const updatedJustifications = {
    ...CANONICAL_JUSTIFICATIONS,
    justifications: CANONICAL_JUSTIFICATIONS.justifications.map((j) => ({ ...j, reviewedRef: baseSha })),
  };
  writeFileSync(join(repoRoot, "scripts/checks/duplication-justifications.json"), JSON.stringify(updatedJustifications));

  for (const j of CANONICAL_JUSTIFICATIONS.justifications) {
    for (const rawPath of evidencePaths(j.evidence).slice(0, 2)) {
      const normalized = rawPath.replaceAll("\\", "/").replace(/^\.\//, "");
      const targetRel = /^(?:apps|scripts|maintenance|e2e)\//.test(normalized)
        ? normalized
        : `apps/web/src/${normalized}`;
      const full = join(repoRoot, ...targetRel.split("/"));
      mkdirSync(dirname(full), { recursive: true });
      writeFileSync(full, "// fixture\n");
    }
  }
  git(["add", "."], repoRoot);
  git(["commit", "-m", "candidate"], repoRoot);
  const candidateSha = git(["rev-parse", "HEAD"], repoRoot);
  return {
    repoRoot,
    baseSha,
    candidateSha,
    metricsBaseline: updatedBaseline,
    cleanup: () => rmSync(repoRoot, { recursive: true, force: true }),
  };
}

const FIXTURE_REPO = createFixtureRepository();
test.after(() => FIXTURE_REPO.cleanup());

function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

function evidencePaths(evidence) {
  const lineReferences = [...evidence.matchAll(/(?:^| et )([^:;]+):\d+-\d+/g)]
    .map((match) => match[1].trim());
  if (lineReferences.length >= 2) return lineReferences;
  return [...evidence.matchAll(/[A-Za-z0-9_.\[\]-]+(?:\/[A-Za-z0-9_.\[\]-]+)+/g)]
    .map((match) => match[0].replace(/[.,;]+$/, ""));
}

function fixturePath(rawPath) {
  const normalized = rawPath.replaceAll("\\", "/").replace(/^\.\//, "");
  return /^(?:apps|scripts|maintenance|e2e)\//.test(normalized) ? normalized : `apps/web/src/${normalized}`;
}

function fixtureResults(root, metricsByScope = {}, executionByScope = {}) {
  return SCOPES.map((scope, index) => {
    const justifications = CANONICAL_JUSTIFICATIONS.justifications.filter((justification) => justification.scope === scope);
    const fingerprints = justifications.map((justification) => justification.fingerprint);
    const qualifiedNewFingerprints = fingerprints
      .filter((fingerprint) => !Object.hasOwn(CANONICAL_NATIVE_BASELINES[scope].fingerprints, fingerprint))
      .sort();
    const occurrences = justifications.map((justification, occurrenceIndex) => {
      const paths = evidencePaths(justification.evidence);
      assert.ok(paths.length >= 2, `fixture evidence must expose two source paths for ${justification.fingerprint}`);
      return {
        fingerprint: justification.fingerprint,
        occurrenceA: { path: paths[0], startLine: 10 + occurrenceIndex, endLine: 14 + occurrenceIndex },
        occurrenceB: { path: paths[1], startLine: 31 + occurrenceIndex, endLine: 35 + occurrenceIndex },
      };
    });
    const reportRoot = join(root, "reports", scope);
    mkdirSync(reportRoot, { recursive: true });
    const jsonPath = join(reportRoot, "jscpd-report.json");
    const sarifPath = join(reportRoot, "jscpd-report.sarif");
    const metrics = {
      files: 1,
      lines: 100,
      tokens: 100,
      clones: fingerprints.length,
      duplicatedLines: 0,
      duplicatedTokens: 0,
      percentage: 0,
      percentageTokens: 0,
      newClones: 0,
      ...metricsByScope[scope],
    };
    const reportMetrics = { ...metrics, newClones: metrics.newClones + qualifiedNewFingerprints.length };
    writeFileSync(jsonPath, JSON.stringify({
      statistics: { total: { sources: reportMetrics.files, ...reportMetrics } },
      duplicates: occurrences.map((occurrence) => ({
        firstFile: { name: occurrence.occurrenceA.path, start: occurrence.occurrenceA.startLine, end: occurrence.occurrenceA.endLine },
        secondFile: { name: occurrence.occurrenceB.path, start: occurrence.occurrenceB.startLine, end: occurrence.occurrenceB.endLine },
      })),
      scope,
      index,
    }));
    writeFileSync(sarifPath, JSON.stringify({
      runs: [{ results: occurrences.map((occurrence) => ({
        partialFingerprints: { "jscpdCloneHash/v1": occurrence.fingerprint },
        locations: [
          { physicalLocation: { artifactLocation: { uri: occurrence.occurrenceA.path }, region: { startLine: occurrence.occurrenceA.startLine, endLine: occurrence.occurrenceA.endLine } } },
          { physicalLocation: { artifactLocation: { uri: occurrence.occurrenceB.path }, region: { startLine: occurrence.occurrenceB.startLine, endLine: occurrence.occurrenceB.endLine } } },
        ],
      })) }],
    }));
    return {
      scopeName: scope,
      metrics,
      fingerprints: new Set(fingerprints),
      occurrences,
      qualifiedNewFingerprints,
      execution: executionByScope[scope] ?? { status: "PASS", exitCode: 0, signal: null },
      comparison: { status: "PASS", failures: [] },
      reportArtifacts: { jsonPath, sarifPath },
    };
  });
}

function rewriteJsonReportAndRefreshHash(root, candidateSha, runId, scopeName, mutate, mutateSarif = null) {
  const proofPath = join(root, candidateSha, runId, "duplication-publication-proof.json");
  const proofDirectory = join(root, candidateSha, runId);
  const reportPath = join(proofDirectory, scopeName, "jscpd-report.json");
  const report = JSON.parse(readFileSync(reportPath, "utf8"));
  mutate(report);
  writeFileSync(reportPath, JSON.stringify(report));
  const proof = JSON.parse(readFileSync(proofPath, "utf8"));
  const proofScope = proof.scopes.find((scope) => scope.name === scopeName);
  proofScope.report.jsonSha256 = sha256(readFileSync(reportPath));
  if (mutateSarif) {
    const sarifPath = join(proofDirectory, scopeName, "jscpd-report.sarif");
    const sarif = JSON.parse(readFileSync(sarifPath, "utf8"));
    mutateSarif(sarif);
    writeFileSync(sarifPath, JSON.stringify(sarif));
    proofScope.report.sarifSha256 = sha256(readFileSync(sarifPath));
  }
  writeFileSync(proofPath, JSON.stringify(proof));
  return proofPath;
}

function fixtureBaseline() {
  return {
    sourceCommit: FIXTURE_REPO.metricsBaseline.sourceCommit,
    scopes: FIXTURE_REPO.metricsBaseline.scopes,
  };
}

function fixtureJustifications() {
  return {
    stale: [],
    keepIntentional: CANONICAL_JUSTIFICATIONS.justifications.filter(({ classification }) => classification === "KEEP_INTENTIONAL").length,
    noActionNoise: CANONICAL_JUSTIFICATIONS.justifications.filter(({ classification }) => classification === "NO_ACTION_NOISE").length,
  };
}

test("publication proof binds all scopes, reports, source files and candidate tree", () => {
  const root = mkdtempSync(join(tmpdir(), "cleanmymap-duplication-publication-"));
  try {
    const candidateSha = FIXTURE_REPO.candidateSha;
    const { proof, proofPath } = writeDuplicationPublicationProof({
      repositoryRoot: FIXTURE_REPO.repoRoot,
      candidateSha,
      results: fixtureResults(root),
      baseline: fixtureBaseline(),
      justificationReport: fixtureJustifications(),
      toolVersion: { actual: DUPLICATION_TOOL_VERSION },
      candidateScope: "DYNAMIC_CANDIDATE",
      publicationRoot: root,
      runId: "run-test-valid",
    });
    assert.equal(proof.schemaVersion, DUPLICATION_PUBLICATION_SCHEMA_VERSION);
    assert.equal(proof.policyFingerprint, DUPLICATION_POLICY_FINGERPRINT);
    assert.deepEqual(proof.scopes.map((scope) => scope.name).sort(), SCOPES.slice().sort());
    assert.equal(validateDuplicationPublicationProof({ repositoryRoot: FIXTURE_REPO.repoRoot, candidateSha, publicationRoot: root }).proofFile, proofPath);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("publication proof revalidates JSON/SARIF occurrence count after report hashes pass", () => {
  const root = mkdtempSync(join(tmpdir(), "cleanmymap-duplication-publication-occurrence-count-"));
  try {
    const candidateSha = FIXTURE_REPO.candidateSha;
    const results = fixtureResults(root);
    const { proofPath } = writeDuplicationPublicationProof({
      repositoryRoot: FIXTURE_REPO.repoRoot,
      candidateSha,
      results,
      baseline: fixtureBaseline(),
      justificationReport: fixtureJustifications(),
      toolVersion: { actual: DUPLICATION_TOOL_VERSION },
      candidateScope: "DYNAMIC_CANDIDATE",
      publicationRoot: root,
      runId: "run-test-occurrence-count",
    });
    rewriteJsonReportAndRefreshHash(root, candidateSha, "run-test-occurrence-count", "runtime", (report) => {
      report.duplicates = [];
    });
    assert.throws(
      () => validateDuplicationPublicationProof({ repositoryRoot: FIXTURE_REPO.repoRoot, candidateSha, publicationRoot: root }),
      /occurrence projection mismatch/,
    );
    assert.ok(proofPath);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("publication proof rejects invalid and incoherent occurrence locations", () => {
  const root = mkdtempSync(join(tmpdir(), "cleanmymap-duplication-publication-occurrence-location-"));
  try {
    const candidateSha = FIXTURE_REPO.candidateSha;
    const results = fixtureResults(root);
    writeDuplicationPublicationProof({
      repositoryRoot: FIXTURE_REPO.repoRoot,
      candidateSha,
      results,
      baseline: fixtureBaseline(),
      justificationReport: fixtureJustifications(),
      toolVersion: { actual: DUPLICATION_TOOL_VERSION },
      candidateScope: "DYNAMIC_CANDIDATE",
      publicationRoot: root,
      runId: "run-test-occurrence-location",
    });
    rewriteJsonReportAndRefreshHash(root, candidateSha, "run-test-occurrence-location", "runtime", (report) => {
      report.duplicates[0].firstFile.start = 0;
    });
    assert.throws(
      () => validateDuplicationPublicationProof({ repositoryRoot: FIXTURE_REPO.repoRoot, candidateSha, publicationRoot: root }),
      /invalid JSON source location/,
    );

    const secondRoot = mkdtempSync(join(tmpdir(), "cleanmymap-duplication-publication-occurrence-incoherent-"));
    try {
      writeDuplicationPublicationProof({
        repositoryRoot: FIXTURE_REPO.repoRoot,
        candidateSha,
        results: fixtureResults(secondRoot),
        baseline: fixtureBaseline(),
        justificationReport: fixtureJustifications(),
        toolVersion: { actual: DUPLICATION_TOOL_VERSION },
        candidateScope: "DYNAMIC_CANDIDATE",
        publicationRoot: secondRoot,
        runId: "run-test-occurrence-incoherent",
      });
      rewriteJsonReportAndRefreshHash(secondRoot, candidateSha, "run-test-occurrence-incoherent", "runtime", (report) => {
        report.duplicates[0].firstFile.name = "apps/web/src/incoherent.ts";
      });
      assert.throws(
        () => validateDuplicationPublicationProof({ repositoryRoot: FIXTURE_REPO.repoRoot, candidateSha, publicationRoot: secondRoot }),
        /first source location differs between JSON and SARIF/,
      );
    } finally {
      rmSync(secondRoot, { recursive: true, force: true });
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("publication proof rejects justification evidence that does not cover both current occurrences", () => {
  const root = mkdtempSync(join(tmpdir(), "cleanmymap-duplication-publication-occurrence-evidence-"));
  try {
    const candidateSha = FIXTURE_REPO.candidateSha;
    writeDuplicationPublicationProof({
      repositoryRoot: FIXTURE_REPO.repoRoot,
      candidateSha,
      results: fixtureResults(root),
      baseline: fixtureBaseline(),
      justificationReport: fixtureJustifications(),
      toolVersion: { actual: DUPLICATION_TOOL_VERSION },
      candidateScope: "DYNAMIC_CANDIDATE",
      publicationRoot: root,
      runId: "run-test-occurrence-evidence",
    });
    rewriteJsonReportAndRefreshHash(root, candidateSha, "run-test-occurrence-evidence", "runtime", (report) => {
      report.duplicates[0].firstFile.name = "apps/web/src/not-reviewed-a.ts";
      report.duplicates[0].secondFile.name = "apps/web/src/not-reviewed-b.ts";
    }, (sarif) => {
      const locations = sarif.runs[0].results[0].locations;
      locations[0].physicalLocation.artifactLocation.uri = "apps/web/src/not-reviewed-a.ts";
      locations[1].physicalLocation.artifactLocation.uri = "apps/web/src/not-reviewed-b.ts";
    });
    assert.throws(
      () => validateDuplicationPublicationProof({ repositoryRoot: FIXTURE_REPO.repoRoot, candidateSha, publicationRoot: root }),
      /CURRENT occurrence pair/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("publication proof rejects a new fingerprint that is absent from the durable registry", () => {
  const root = mkdtempSync(join(tmpdir(), "cleanmymap-duplication-publication-unqualified-"));
  try {
    const candidateSha = FIXTURE_REPO.candidateSha;
    writeDuplicationPublicationProof({
      repositoryRoot: FIXTURE_REPO.repoRoot,
      candidateSha,
      results: fixtureResults(root),
      baseline: fixtureBaseline(),
      justificationReport: fixtureJustifications(),
      toolVersion: { actual: DUPLICATION_TOOL_VERSION },
      candidateScope: "DYNAMIC_CANDIDATE",
      publicationRoot: root,
      runId: "run-test-unqualified",
    });
    const newFingerprint = "abcdef0123456789";
    rewriteJsonReportAndRefreshHash(root, candidateSha, "run-test-unqualified", "runtime", (report) => {
      report.statistics.total.clones += 1;
      report.duplicates.push({
        firstFile: { name: "apps/web/src/unqualified-a.ts", start: 1, end: 5 },
        secondFile: { name: "apps/web/src/unqualified-b.ts", start: 7, end: 11 },
      });
    }, (sarif) => {
      sarif.runs[0].results.push({
        partialFingerprints: { "jscpdCloneHash/v1": newFingerprint },
        locations: [
          { physicalLocation: { artifactLocation: { uri: "apps/web/src/unqualified-a.ts" }, region: { startLine: 1, endLine: 5 } } },
          { physicalLocation: { artifactLocation: { uri: "apps/web/src/unqualified-b.ts" }, region: { startLine: 7, endLine: 11 } } },
        ],
      });
    });
    const proofPath = join(root, candidateSha, "run-test-unqualified", "duplication-publication-proof.json");
    const proof = JSON.parse(readFileSync(proofPath, "utf8"));
    const runtimeScope = proof.scopes.find((scope) => scope.name === "runtime");
    runtimeScope.fingerprints.push(newFingerprint);
    runtimeScope.metrics.clones += 1;
    writeFileSync(proofPath, JSON.stringify(proof));
    assert.throws(
      () => validateDuplicationPublicationProof({ repositoryRoot: FIXTURE_REPO.repoRoot, candidateSha, publicationRoot: root }),
      /unqualified new fingerprints/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("publication proof records jscpd execution and rejects non-successful execution metadata", () => {
  const root = mkdtempSync(join(tmpdir(), "cleanmymap-duplication-publication-execution-"));
  try {
    const candidateSha = FIXTURE_REPO.candidateSha;
    const results = fixtureResults(root, {}, { runtime: { status: "FAIL", exitCode: 1, signal: null } });
    const { proofPath } = writeDuplicationPublicationProof({
      repositoryRoot: FIXTURE_REPO.repoRoot,
      candidateSha,
      results,
      baseline: fixtureBaseline(),
      justificationReport: fixtureJustifications(),
      toolVersion: { actual: DUPLICATION_TOOL_VERSION },
      candidateScope: "DYNAMIC_CANDIDATE",
      publicationRoot: root,
      runId: "run-test-execution",
    });
    const proof = JSON.parse(readFileSync(proofPath, "utf8"));
    assert.deepEqual(proof.scopes[0].execution, { status: "FAIL", exitCode: 1, signal: null });
    assert.throws(
      () => validateDuplicationPublicationProof({ repositoryRoot: FIXTURE_REPO.repoRoot, candidateSha, publicationRoot: root }),
      /execution status contradicts the scope ratchet status/,
    );

    proof.scopes[0].ratchetStatus = "FAIL";
    proof.scopes[0].failures = ["jscpd execution failed (exit 1)"];
    writeFileSync(proofPath, JSON.stringify(proof));
    assert.throws(
      () => validateDuplicationPublicationProof({ repositoryRoot: FIXTURE_REPO.repoRoot, candidateSha, publicationRoot: root }),
      /jscpd execution was not successful/,
    );

    proof.scopes[0].execution = null;
    writeFileSync(proofPath, JSON.stringify(proof));
    assert.throws(
      () => validateDuplicationPublicationProof({ repositoryRoot: FIXTURE_REPO.repoRoot, candidateSha, publicationRoot: root }),
      /execution metadata is incomplete/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("publication proof rejects a modified report and an incompatible policy fingerprint", () => {
  const root = mkdtempSync(join(tmpdir(), "cleanmymap-duplication-publication-invalid-"));
  try {
    const candidateSha = FIXTURE_REPO.candidateSha;
    const { proofPath } = writeDuplicationPublicationProof({
      repositoryRoot: FIXTURE_REPO.repoRoot,
      candidateSha,
      results: fixtureResults(root),
      baseline: fixtureBaseline(),
      justificationReport: fixtureJustifications(),
      toolVersion: { actual: DUPLICATION_TOOL_VERSION },
      candidateScope: "DYNAMIC_CANDIDATE",
      publicationRoot: root,
      runId: "run-test-invalid",
    });
    const proofDirectory = join(root, candidateSha, "run-test-invalid");
    writeFileSync(join(proofDirectory, "runtime", "jscpd-report.json"), "tampered\n");
    assert.throws(
      () => validateDuplicationPublicationProof({ repositoryRoot: FIXTURE_REPO.repoRoot, candidateSha, publicationRoot: root }),
      /stale or invalid.*hash mismatch/,
    );
    writeFileSync(join(proofDirectory, "runtime", "jscpd-report.json"), JSON.stringify({ scope: "runtime", index: 0 }));
    const proof = JSON.parse(readFileSync(proofPath, "utf8"));
    proof.policyFingerprint = "0".repeat(64);
    writeFileSync(proofPath, JSON.stringify(proof));
    assert.throws(
      () => validateDuplicationPublicationProof({ repositoryRoot: FIXTURE_REPO.repoRoot, candidateSha, publicationRoot: root }),
      /stale or invalid.*policy fingerprint/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("publication proof rejects a ratchet FAIL instead of promoting it to PASS", () => {
  const root = mkdtempSync(join(tmpdir(), "cleanmymap-duplication-publication-fail-"));
  try {
    const candidateSha = FIXTURE_REPO.candidateSha;
    const baseline = fixtureBaseline();
    const results = fixtureResults(root, {
      runtime: {
        lines: baseline.scopes.runtime.lines,
        tokens: baseline.scopes.runtime.tokens,
        duplicatedLines: baseline.scopes.runtime.duplicatedLines + 81,
        duplicatedTokens: baseline.scopes.runtime.duplicatedTokens + 801,
        percentage: ((baseline.scopes.runtime.duplicatedLines + 81) / baseline.scopes.runtime.lines) * 100,
        percentageTokens: ((baseline.scopes.runtime.duplicatedTokens + 801) / baseline.scopes.runtime.tokens) * 100,
      },
    });
    results[0].comparison = compareDuplicationMetrics(results[0].metrics, baseline.scopes.runtime, "runtime");
    const { proof } = writeDuplicationPublicationProof({
      repositoryRoot: FIXTURE_REPO.repoRoot,
      candidateSha,
      results,
      baseline,
      justificationReport: fixtureJustifications(),
      toolVersion: { actual: DUPLICATION_TOOL_VERSION },
      candidateScope: "DYNAMIC_CANDIDATE",
      publicationRoot: root,
      runId: "run-test-fail",
    });
    assert.equal(proof.status, "FAIL");
    assert.throws(
      () => validateDuplicationPublicationProof({ repositoryRoot: FIXTURE_REPO.repoRoot, candidateSha, publicationRoot: root }),
      /Duplication ratchet status is FAIL/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("publication proof rejects a FAIL manifest changed to PASS", () => {
  const root = mkdtempSync(join(tmpdir(), "cleanmymap-duplication-publication-forged-status-"));
  try {
    const candidateSha = FIXTURE_REPO.candidateSha;
    const baseline = fixtureBaseline();
    const results = fixtureResults(root, {
      runtime: {
        lines: baseline.scopes.runtime.lines,
        tokens: baseline.scopes.runtime.tokens,
        duplicatedLines: baseline.scopes.runtime.duplicatedLines + 81,
        duplicatedTokens: baseline.scopes.runtime.duplicatedTokens + 801,
        percentage: ((baseline.scopes.runtime.duplicatedLines + 81) / baseline.scopes.runtime.lines) * 100,
        percentageTokens: ((baseline.scopes.runtime.duplicatedTokens + 801) / baseline.scopes.runtime.tokens) * 100,
      },
    });
    results[0].comparison = compareDuplicationMetrics(results[0].metrics, baseline.scopes.runtime, "runtime");
    const { proofPath } = writeDuplicationPublicationProof({
      repositoryRoot: FIXTURE_REPO.repoRoot,
      candidateSha,
      results,
      baseline,
      justificationReport: fixtureJustifications(),
      toolVersion: { actual: DUPLICATION_TOOL_VERSION },
      candidateScope: "DYNAMIC_CANDIDATE",
      publicationRoot: root,
      runId: "run-test-forged-status",
    });
    const proof = JSON.parse(readFileSync(proofPath, "utf8"));
    proof.status = "PASS";
    writeFileSync(proofPath, JSON.stringify(proof));
    assert.throws(
      () => validateDuplicationPublicationProof({ repositoryRoot: FIXTURE_REPO.repoRoot, candidateSha, publicationRoot: root }),
      /global status is incoherent|ratchet status is FAIL/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("publication proof rejects a scope FAIL hidden behind a global PASS", () => {
  const root = mkdtempSync(join(tmpdir(), "cleanmymap-duplication-publication-forged-scope-"));
  try {
    const candidateSha = FIXTURE_REPO.candidateSha;
    const { proofPath } = writeDuplicationPublicationProof({
      repositoryRoot: FIXTURE_REPO.repoRoot,
      candidateSha,
      results: fixtureResults(root),
      baseline: fixtureBaseline(),
      justificationReport: fixtureJustifications(),
      toolVersion: { actual: DUPLICATION_TOOL_VERSION },
      candidateScope: "DYNAMIC_CANDIDATE",
      publicationRoot: root,
      runId: "run-test-forged-scope",
    });
    const proof = JSON.parse(readFileSync(proofPath, "utf8"));
    proof.scopes[0].ratchetStatus = "FAIL";
    proof.status = "PASS";
    writeFileSync(proofPath, JSON.stringify(proof));
    assert.throws(
      () => validateDuplicationPublicationProof({ repositoryRoot: FIXTURE_REPO.repoRoot, candidateSha, publicationRoot: root }),
      /ratchet status is incoherent|global status is incoherent/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("publication proof rejects stale justifications declared with global PASS", () => {
  const root = mkdtempSync(join(tmpdir(), "cleanmymap-duplication-publication-stale-justification-"));
  try {
    const candidateSha = FIXTURE_REPO.candidateSha;
    const { proofPath } = writeDuplicationPublicationProof({
      repositoryRoot: FIXTURE_REPO.repoRoot,
      candidateSha,
      results: fixtureResults(root),
      baseline: fixtureBaseline(),
      justificationReport: fixtureJustifications(),
      toolVersion: { actual: DUPLICATION_TOOL_VERSION },
      candidateScope: "DYNAMIC_CANDIDATE",
      publicationRoot: root,
      runId: "run-test-stale-justification",
    });
    const proof = JSON.parse(readFileSync(proofPath, "utf8"));
    proof.justificationStatus.stale = ["runtime:deadbeefdeadbeef"];
    proof.status = "PASS";
    writeFileSync(proofPath, JSON.stringify(proof));
    assert.throws(
      () => validateDuplicationPublicationProof({ repositoryRoot: FIXTURE_REPO.repoRoot, candidateSha, publicationRoot: root }),
      /justification status is incoherent|global status is incoherent/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("publication proof accepts coherent PASS and PASS_WITH_GRACE statuses", () => {
  const root = mkdtempSync(join(tmpdir(), "cleanmymap-duplication-publication-grace-"));
  try {
    const candidateSha = FIXTURE_REPO.candidateSha;
    const baseline = fixtureBaseline();
    const results = fixtureResults(root, {
      runtime: {
        lines: baseline.scopes.runtime.lines,
        tokens: baseline.scopes.runtime.tokens,
        duplicatedLines: baseline.scopes.runtime.duplicatedLines + 1,
        duplicatedTokens: baseline.scopes.runtime.duplicatedTokens + 1,
        percentage: ((baseline.scopes.runtime.duplicatedLines + 1) / baseline.scopes.runtime.lines) * 100,
        percentageTokens: ((baseline.scopes.runtime.duplicatedTokens + 1) / baseline.scopes.runtime.tokens) * 100,
      },
    });
    results[0].comparison = compareDuplicationMetrics(results[0].metrics, baseline.scopes.runtime, "runtime");
    const { proof, proofPath } = writeDuplicationPublicationProof({
      repositoryRoot: FIXTURE_REPO.repoRoot,
      candidateSha,
      results,
      baseline,
      justificationReport: fixtureJustifications(),
      toolVersion: { actual: DUPLICATION_TOOL_VERSION },
      candidateScope: "DYNAMIC_CANDIDATE",
      publicationRoot: root,
      runId: "run-test-grace",
    });
    assert.equal(proof.status, "PASS_WITH_GRACE");
    assert.equal(validateDuplicationPublicationProof({ repositoryRoot: FIXTURE_REPO.repoRoot, candidateSha, publicationRoot: root }).proofFile, proofPath);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the publication gate is required only for duplication-relevant candidates", () => {
  assert.equal(isDuplicationRelevantFile("documentation/development/testing-quality-structure.md"), false);
  assert.equal(isDuplicationRelevantFile("apps/web/src/lib/example.ts"), true);
  assert.equal(isDuplicationRelevantFile("apps/web/scripts/example.mjs"), true);
  assert.equal(isDuplicationRelevantFile("maintenance/python/src/example.py"), true);
  assert.equal(isDuplicationRelevantFile("apps/web/supabase/tests/example.pgtap.sql"), true);
  assert.equal(isDuplicationRelevantFile("scripts/checks/duplication-policy.mjs"), true);
  const result = runDuplicationPublicationGate({
    repositoryRoot: FIXTURE_REPO.repoRoot,
    candidateSha: FIXTURE_REPO.candidateSha,
    changedFiles: ["documentation/development/testing-quality-structure.md"],
  });
  assert.equal(result.status, "NOT_REQUIRED");
});

test("publication proof is portable across producer and consumer checkouts", () => {
  const producerRoot = "/producer/checkout";
  const tempArtifacts = mkdtempSync(join(tmpdir(), "cleanmymap-dup-pub-producer-"));
  const sharedProofRoot = mkdtempSync(join(tmpdir(), "cleanmymap-dup-pub-artifacts-"));
  try {
    const candidateSha = FIXTURE_REPO.candidateSha;
    const results = fixtureResults(tempArtifacts);
    // Simulate raw jscpd --absolute output from a different POSIX producer checkout
    for (const result of results) {
      if (result.scopeName !== "runtime") continue;
      const json = JSON.parse(readFileSync(result.reportArtifacts.jsonPath, "utf8"));
      const sarif = JSON.parse(readFileSync(result.reportArtifacts.sarifPath, "utf8"));
      for (const dup of json.duplicates) {
        if (dup.firstFile.name.startsWith("apps/")) {
          dup.firstFile.name = `${producerRoot}/${dup.firstFile.name}`;
        }
        if (dup.secondFile.name.startsWith("apps/")) {
          dup.secondFile.name = `${producerRoot}/${dup.secondFile.name}`;
        }
      }
      for (const res of sarif.runs[0].results) {
        if (res.locations[0].physicalLocation.artifactLocation.uri.startsWith("apps/")) {
          res.locations[0].physicalLocation.artifactLocation.uri = `${producerRoot}/${res.locations[0].physicalLocation.artifactLocation.uri}`;
        }
        if (res.locations[1].physicalLocation.artifactLocation.uri.startsWith("apps/")) {
          res.locations[1].physicalLocation.artifactLocation.uri = `${producerRoot}/${res.locations[1].physicalLocation.artifactLocation.uri}`;
        }
      }
      writeFileSync(result.reportArtifacts.jsonPath, JSON.stringify(json));
      writeFileSync(result.reportArtifacts.sarifPath, JSON.stringify(sarif));
    }

    const previousScope = process.env.CMM_VALIDATION_SCOPE;
    process.env.CMM_VALIDATION_SCOPE = "CI_CANDIDATE";
    let written;
    try {
      // Producer canonicalizes from its known producerRoot before writing proof
      for (const result of results) {
        if (result.scopeName !== "runtime") continue;
        const rawJ = JSON.parse(readFileSync(result.reportArtifacts.jsonPath, "utf8"));
        const rawS = JSON.parse(readFileSync(result.reportArtifacts.sarifPath, "utf8"));
        const canon = canonicalizeJscpdReports(rawJ, rawS, producerRoot);
        writeFileSync(result.reportArtifacts.jsonPath, JSON.stringify(canon.report));
        writeFileSync(result.reportArtifacts.sarifPath, JSON.stringify(canon.sarifReport));
      }
      written = writeDuplicationPublicationProof({
        repositoryRoot: FIXTURE_REPO.repoRoot,
        candidateSha,
        results,
        baseline: fixtureBaseline(),
        justificationReport: fixtureJustifications(),
        toolVersion: { actual: DUPLICATION_TOOL_VERSION },
        publicationRoot: sharedProofRoot,
        runId: "run-test-portable",
      });
    } finally {
      if (previousScope === undefined) delete process.env.CMM_VALIDATION_SCOPE;
      else process.env.CMM_VALIDATION_SCOPE = previousScope;
    }

    assert.equal(written.proof.candidateScope, "CI_CANDIDATE");
    const persistedJson = JSON.parse(readFileSync(join(sharedProofRoot, candidateSha, "run-test-portable", "runtime", "jscpd-report.json"), "utf8"));
    for (const dup of persistedJson.duplicates) {
      assert.equal(dup.firstFile.name.startsWith("/producer/"), false);
      assert.equal(dup.secondFile.name.includes("C:\\producer"), false);
    }

    const validated = validateDuplicationPublicationProof({
      repositoryRoot: FIXTURE_REPO.repoRoot,
      candidateSha,
      publicationRoot: sharedProofRoot,
    });
    assert.equal(validated.status, "PASS");
    assert.equal(validated.proofFile, written.proofPath);

    const gateResult = runDuplicationPublicationGate({
      repositoryRoot: FIXTURE_REPO.repoRoot,
      candidateSha,
      changedFiles: ["apps/web/src/lib/example.ts"],
      publicationRoot: sharedProofRoot,
    });
    assert.equal(gateResult.status, "PASS");
    assert.deepEqual(gateResult.relevantFiles, ["apps/web/src/lib/example.ts"]);
  } finally {
    rmSync(tempArtifacts, { recursive: true, force: true });
    rmSync(sharedProofRoot, { recursive: true, force: true });
  }
});

test("publication proof rejects nonexistent or non-admissible occurrences even when report hashes are recalculated", () => {
  const root = mkdtempSync(join(tmpdir(), "cleanmymap-dup-pub-nonexistent-"));
  try {
    const candidateSha = FIXTURE_REPO.candidateSha;
    writeDuplicationPublicationProof({
      repositoryRoot: FIXTURE_REPO.repoRoot,
      candidateSha,
      results: fixtureResults(root),
      baseline: fixtureBaseline(),
      justificationReport: fixtureJustifications(),
      toolVersion: { actual: DUPLICATION_TOOL_VERSION },
      candidateScope: "DYNAMIC_CANDIDATE",
      publicationRoot: root,
      runId: "run-test-nonexistent",
    });

    // Replace an occurrence with a nonexistent path matching a known repo prefix and recalculate hashes
    rewriteJsonReportAndRefreshHash(root, candidateSha, "run-test-nonexistent", "runtime", (report) => {
      report.duplicates[0].firstFile.name = "apps/web/src/lib/nonexistent.ts";
    }, (sarif) => {
      sarif.runs[0].results[0].locations[0].physicalLocation.artifactLocation.uri = "apps/web/src/lib/nonexistent.ts";
    });
    // Also update justification evidence? No, use a justified entry that matches substring? Even if justification matches, nonexistent path must be rejected!
    assert.throws(
      () => validateDuplicationPublicationProof({ repositoryRoot: FIXTURE_REPO.repoRoot, candidateSha, publicationRoot: root }),
      /not an admissible file of candidate|CURRENT occurrence pair/,
    );

    // Test with an existing file in Git that is NOT admissible for runtime scope (e.g. a test file) while keeping justification valid via a second run
    const root2 = mkdtempSync(join(tmpdir(), "cleanmymap-dup-pub-inadmissible-"));
    try {
      const results2 = fixtureResults(root2);
      writeDuplicationPublicationProof({
        repositoryRoot: FIXTURE_REPO.repoRoot,
        candidateSha,
        results: results2,
        baseline: fixtureBaseline(),
        justificationReport: fixtureJustifications(),
        toolVersion: { actual: DUPLICATION_TOOL_VERSION },
        candidateScope: "DYNAMIC_CANDIDATE",
        publicationRoot: root2,
        runId: "run-test-inadmissible",
      });
      // Mutate a runtime occurrence to /outside/apps/web/src/lib/nonexistent.ts and recalculate hashes -> rejected!
      rewriteJsonReportAndRefreshHash(root2, candidateSha, "run-test-inadmissible", "runtime", (report) => {
        report.duplicates[0].firstFile.name = "/outside/apps/web/src/lib/nonexistent.ts";
      }, (sarif) => {
        sarif.runs[0].results[0].locations[0].physicalLocation.artifactLocation.uri = "/outside/apps/web/src/lib/nonexistent.ts";
      });
      assert.throws(
        () => validateDuplicationPublicationProof({ repositoryRoot: FIXTURE_REPO.repoRoot, candidateSha, publicationRoot: root2 }),
        /invalid JSON source location/,
      );
    } finally {
      rmSync(root2, { recursive: true, force: true });
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("publication proof rejects incompatible schemas, tampered manifests, and incoherent baselines", () => {
  const root = mkdtempSync(join(tmpdir(), "cleanmymap-dup-pub-rejections-"));
  try {
    const candidateSha = FIXTURE_REPO.candidateSha;
    assert.throws(
      () => validateDuplicationPublicationProof({ repositoryRoot: FIXTURE_REPO.repoRoot, candidateSha: "short", publicationRoot: root }),
      /complete candidate SHA/,
    );
    assert.throws(
      () => validateDuplicationPublicationProof({ repositoryRoot: FIXTURE_REPO.repoRoot, candidateSha, publicationRoot: root }),
      /proof is missing/,
    );
    assert.throws(
      () => writeDuplicationPublicationProof({
        repositoryRoot: FIXTURE_REPO.repoRoot,
        candidateSha,
        results: [{ scopeName: "runtime", metrics: {}, comparison: { status: "PASS", failures: [] }, fingerprints: new Set() }],
        baseline: fixtureBaseline(),
        justificationReport: fixtureJustifications(),
        publicationRoot: root,
        runId: "run-test-missing-artifacts",
      }),
      /cannot attest reports/,
    );
    assert.throws(
      () => writeDuplicationPublicationProof({
        repositoryRoot: FIXTURE_REPO.repoRoot,
        candidateSha,
        results: [{ scopeName: "runtime", metrics: {}, comparison: { status: "PASS", failures: [] }, fingerprints: new Set(), reportArtifacts: { jsonPath: "a", sarifPath: "b" } }],
        baseline: fixtureBaseline(),
        justificationReport: fixtureJustifications(),
        publicationRoot: root,
        runId: "run-test-missing-exec",
      }),
      /execution metadata is incomplete/,
    );

    const runId = "run-test-rejections";
    const { proofPath } = writeDuplicationPublicationProof({
      repositoryRoot: FIXTURE_REPO.repoRoot,
      candidateSha,
      results: fixtureResults(root),
      baseline: fixtureBaseline(),
      justificationReport: fixtureJustifications(),
      toolVersion: { actual: DUPLICATION_TOOL_VERSION },
      candidateScope: "DYNAMIC_CANDIDATE",
      publicationRoot: root,
      runId,
    });
    const originalProofText = readFileSync(proofPath, "utf8");
    const restoreProof = () => writeFileSync(proofPath, originalProofText);

    const mutateAndAssert = (mutate, pattern) => {
      restoreProof();
      const proof = JSON.parse(originalProofText);
      mutate(proof);
      writeFileSync(proofPath, JSON.stringify(proof));
      assert.throws(
        () => validateDuplicationPublicationProof({ repositoryRoot: FIXTURE_REPO.repoRoot, candidateSha, publicationRoot: root }),
        pattern,
      );
    };

    mutateAndAssert((p) => { p.schemaVersion = 999; }, /schema is incompatible/);
    mutateAndAssert((p) => { p.candidateSha = "0".repeat(40); }, /candidate mismatch/);
    mutateAndAssert((p) => { p.candidateScope = "WORKTREE"; }, /unsupported candidate scope/);
    mutateAndAssert((p) => { p.toolVersion = "0.0.0"; }, /tool identity is incompatible/);
    mutateAndAssert((p) => { p.scopes.pop(); }, /canonical scopes/);
    mutateAndAssert((p) => { p.sourceFiles.pop(); }, /source manifest is incomplete/);
    mutateAndAssert((p) => { p.sourceFiles[0].path = p.sourceFiles[1].path; }, /canonical owner files/);
    mutateAndAssert((p) => { p.sourceFiles[0].sha256 = "bad"; }, /source manifest is malformed/);
    mutateAndAssert((p) => { p.sourceFiles[0].sha256 = "0".repeat(64); }, /source changed for candidate/);
    mutateAndAssert((p) => { p.scopes[0].report.jsonSha256 = "bad"; }, /report manifest is incomplete/);
    mutateAndAssert((p) => { p.scopes[0].report.jsonPath = "../escape.json"; }, /report path is unsafe/);
    mutateAndAssert((p) => { p.scopes[0].report.jsonPath = "runtime/missing.json"; }, /report is missing/);
    mutateAndAssert((p) => { p.baselineSourceCommit = "0".repeat(40); }, /baseline source commit is incoherent/);
    mutateAndAssert((p) => { p.scopes[0].fingerprints = ["deadbeefdeadbeef"]; }, /fingerprints are incoherent/);
    mutateAndAssert((p) => { p.scopes[0].qualifiedNewFingerprints = ["deadbeefdeadbeef"]; }, /qualified fingerprints are incoherent/);
    mutateAndAssert((p) => { p.scopes[0].metrics.lines += 1; }, /metrics are incoherent/);
    mutateAndAssert((p) => { p.scopes[0].baseline.sourceCommit = "0".repeat(40); }, /baseline is incoherent/);
    mutateAndAssert((p) => { p.scopes[0].baseline.scope.lines += 1; }, /baseline is incoherent/);

    writeFileSync(proofPath, "{not-valid-json");
    assert.throws(
      () => validateDuplicationPublicationProof({ repositoryRoot: FIXTURE_REPO.repoRoot, candidateSha, publicationRoot: root }),
      /proof is unreadable/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("duplication-publication CLI entrypoint enforces gate on real arguments and exits 1 when blocked", () => {
  const root = mkdtempSync(join(tmpdir(), "cleanmymap-dup-pub-cli-"));
  const scriptPath = join(REPOSITORY_ROOT, "scripts/ci/duplication-publication.mjs");
  try {
    const notRequiredOut = execFileSync(process.execPath, [
      scriptPath,
      "--candidate-ref=HEAD",
      "--changed-file=documentation/development/testing-quality-structure.md",
    ], {
      cwd: FIXTURE_REPO.repoRoot,
      encoding: "utf8",
      env: { ...process.env, CMM_DUPLICATION_PUBLICATION_ROOT: root },
    });
    assert.match(notRequiredOut, /DUPLICATION_PUBLICATION_GATE: NOT_REQUIRED/);

    const candidateSha = FIXTURE_REPO.candidateSha;
    writeDuplicationPublicationProof({
      repositoryRoot: FIXTURE_REPO.repoRoot,
      candidateSha,
      results: fixtureResults(root),
      baseline: fixtureBaseline(),
      justificationReport: fixtureJustifications(),
      toolVersion: { actual: DUPLICATION_TOOL_VERSION },
      candidateScope: "DYNAMIC_CANDIDATE",
      publicationRoot: root,
      runId: "run-test-cli-pass",
    });
    const passOut = execFileSync(process.execPath, [
      scriptPath,
      "--candidate-ref=HEAD",
      "--changed-file=apps/web/src/lib/example.ts",
    ], {
      cwd: FIXTURE_REPO.repoRoot,
      encoding: "utf8",
      env: { ...process.env, CMM_DUPLICATION_PUBLICATION_ROOT: root },
    });
    assert.match(passOut, /DUPLICATION_PUBLICATION_GATE: PASS/);

    const emptyRoot = join(root, "empty-proofs");
    mkdirSync(emptyRoot, { recursive: true });
    assert.throws(() => execFileSync(process.execPath, [
      scriptPath,
      "--candidate-ref=HEAD",
      "--base-ref=HEAD~1",
    ], {
      cwd: FIXTURE_REPO.repoRoot,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, CMM_DUPLICATION_PUBLICATION_ROOT: emptyRoot },
    }), (error) => {
      assert.equal(error.status, 1);
      assert.match(String(error.stderr), /DUPLICATION_PUBLICATION_GATE_BLOCKED|NOT_REQUIRED/);
      return true;
    });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("publication refuses a measured scope with zero denominators", () => {
  const root = mkdtempSync(join(tmpdir(), "cleanmymap-dup-pub-empty-"));
  try {
    const results = fixtureResults(root, { runtime: { files: 0, lines: 0, tokens: 0 } });
    assert.throws(() => writeDuplicationPublicationProof({
      repositoryRoot: FIXTURE_REPO.repoRoot,
      candidateSha: FIXTURE_REPO.candidateSha,
      results,
      baseline: fixtureBaseline(),
      justificationReport: fixtureJustifications(),
      toolVersion: { actual: DUPLICATION_TOOL_VERSION },
      candidateScope: "DYNAMIC_CANDIDATE",
      publicationRoot: root,
      runId: "run-empty-scope",
    }), /positive totals/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
