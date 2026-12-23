import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  formatCoverageDuplicationReport,
  loadDuplicationFromProof,
  mergeDuplicationIntervals,
  resolveSelectedFiles,
  runCoverageDuplicationDiagnostic,
} from "./coverage-duplication-diagnostic.mjs";
import { projectDuplicationOccurrences } from "../checks/targeted-duplication.mjs";
import { qualifyQualityFinding } from "./quality-finding-qualification.mjs";
import {
  parseAuditMode,
  parseAuditScope,
  parseCoverageDuplicationOptions,
  runQualityAudit,
} from "./run-quality-audit.mjs";

const SHA = "a".repeat(40);

test("validated duplication proof reuse carries baseline and justification qualification", (t) => {
  const root = tempRoot();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const proofDir = path.join(root, "proof");
  fs.mkdirSync(path.join(proofDir, "runtime"), { recursive: true });
  fs.writeFileSync(path.join(proofDir, "runtime", "report.json"), JSON.stringify({
    statistics: { total: { sources: 2, lines: 20, tokens: 200, clones: 1, duplicatedLines: 5, duplicatedTokens: 50, percentage: 25, percentageTokens: 25 } },
    duplicates: [{ tokens: 50, firstFile: { name: "apps/web/src/a.ts", start: 1, end: 5 },
      secondFile: { name: "apps/web/src/b.ts", start: 2, end: 6 } }],
  }));
  fs.writeFileSync(path.join(proofDir, "runtime", "report.sarif"), JSON.stringify({ runs: [{ results: [{
    partialFingerprints: { "jscpdCloneHash/v1": "1234567890abcdef" },
    locations: [{ physicalLocation: { artifactLocation: { uri: "apps/web/src/a.ts" }, region: { startLine: 1, endLine: 5 } } }],
    relatedLocations: [{ physicalLocation: { artifactLocation: { uri: "apps/web/src/b.ts" }, region: { startLine: 2, endLine: 6 } } }],
  }] }] }));
  const loaded = loadDuplicationFromProof({ root, auditedSha: SHA, proofValidator: () => ({
    proofFile: path.join(proofDir, "proof.json"),
    proof: { scopes: [{ name: "runtime", fingerprints: ["1234567890abcdef"], execution: { status: "PASS" },
      ratchetStatus: "PASS", failures: [], report: { jsonPath: "runtime/report.json", sarifPath: "runtime/report.sarif" } }] },
    qualificationBaselines: { runtime: ["1234567890abcdef"] },
    justificationReport: { classifications: { KEEP_INTENTIONAL: ["runtime:1234567890abcdef"] }, stale: [] },
  }) });
  assert.deepEqual(loaded.qualificationBaselines, { runtime: ["1234567890abcdef"] });
  assert.deepEqual(loaded.results[0].qualifiedNewFingerprints, []);
  assert.equal(loaded.justificationReport.classifications.KEEP_INTENTIONAL[0], "runtime:1234567890abcdef");
  assert.equal(loaded.results[0].execution.status, "PASS");
  const projected = projectDuplicationOccurrences(loaded, ["apps/web/src/a.ts"]);
  assert.equal(projected.measurementStatus, "PARTIAL");
  assert.equal(projected.globalAttestation, false);
  assert.equal(projected.results[0].applicationComparison.measurementValid, true);
  const qualification = qualifyQualityFinding({ scope: "runtime", fingerprint: "1234567890abcdef" }, "duplication", projected);
  assert.equal(qualification.baselineStatus, "HISTORICAL");
  assert.equal(qualification.disposition, "JUSTIFIED");
  assert.equal(qualification.justificationRef,
    "scripts/checks/duplication-justifications.json#runtime:1234567890abcdef");
  assert.equal(loadDuplicationFromProof({ root, auditedSha: SHA, proofValidator: () => { throw new Error("invalid proof"); } }), null);
});

function tempRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "cmm-cov-dup-test-"));
}

test("CLI parser supports coverage-duplication with web, mobile, node, python, all and flags", () => {
  assert.equal(parseAuditMode(["coverage-duplication"]), "coverage-duplication");
  assert.equal(parseAuditScope(["coverage-duplication", "--scope=node"]), "node");
  assert.equal(parseAuditScope(["coverage-duplication", "--scope=python"]), "python");
  assert.equal(parseAuditScope(["coverage-duplication", "--scope=web"]), "web");
  assert.equal(parseAuditScope(["coverage-duplication", "--scope=mobile"]), "mobile");
  assert.equal(parseAuditScope(["coverage-duplication"]), "all");
  assert.deepEqual(
    parseCoverageDuplicationOptions(["coverage-duplication", "--files=a.ts,b.py", "--file=c.mjs", "--base-ref=origin/main", "--measure"]),
    { files: ["a.ts", "b.py", "c.mjs"], hasExplicitFiles: true, baseRef: "origin/main", changed: false, measure: true },
  );
  assert.deepEqual(
    parseCoverageDuplicationOptions(["coverage-duplication", "--files="]),
    { files: [], hasExplicitFiles: true, baseRef: null, changed: false, measure: false },
  );
});

test("mergeDuplicationIntervals avoids double-counting overlapping line ranges including identical intervals", () => {
  const counterExample = mergeDuplicationIntervals([
    { startLine: 1, endLine: 10, tokens: 100 },
    { startLine: 1, endLine: 10, tokens: 100 },
    { startLine: 6, endLine: 15, tokens: 100 },
  ]);
  assert.equal(counterExample.duplicatedLines, 15);
  assert.equal(counterExample.duplicatedTokens, 150);
  assert.equal(counterExample.rawCloneTokens, 300);
  assert.equal(counterExample.tokenMeasurementMode, "ESTIMATED_UNIFORM_OVERLAP");

  const merged = mergeDuplicationIntervals([
    { startLine: 10, endLine: 20, tokens: 110 },
    { startLine: 15, endLine: 25, tokens: 110 },
    { startLine: 30, endLine: 34, tokens: 50 },
  ]);
  assert.equal(merged.duplicatedLines, 21); // [10..25] (16) + [30..34] (5)
  assert.equal(merged.duplicatedTokens, 210); // 110 + 50 (for 5 new lines) + 50
  assert.deepEqual(merged.mergedIntervals, [
    { startLine: 10, endLine: 25 },
    { startLine: 30, endLine: 34 },
  ]);
});

test("resolveSelectedFiles filters by scope and supports baseRef diff", () => {
  const files = resolveSelectedFiles({
    scope: "python",
    baseRef: "origin/main",
    gitRunner: () => "apps/web/src/a.ts\nmaintenance/python/src/analytics.py\nscripts/checks/b.mjs\n",
  });
  assert.deepEqual(files, ["maintenance/python/src/analytics.py"]);
});

test("default mode reuses compatible duplication proof and attested coverage without running tests", async () => {
  const root = tempRoot();
  try {
    const proofDir = path.join(root, "artifacts", "duplication-publication", SHA, "run-1");
    fs.mkdirSync(path.join(proofDir, "runtime"), { recursive: true });
    fs.writeFileSync(path.join(proofDir, "runtime", "jscpd-report.json"), JSON.stringify({
      statistics: { total: { sources: 2, lines: 100, tokens: 1000, clones: 1, duplicatedLines: 10, duplicatedTokens: 80, percentage: 10, percentageTokens: 8 } },
      duplicates: [{
        tokens: 80,
        firstFile: { name: "apps/web/src/lib/authz.ts", start: 10, end: 19 },
        secondFile: { name: "apps/mobile/shared/id.ts", start: 5, end: 14 },
      }],
    }));
    fs.writeFileSync(path.join(proofDir, "runtime", "jscpd-report.sarif"), JSON.stringify({
      runs: [{
        results: [{
          partialFingerprints: { "jscpdCloneHash/v1": "1234567890abcdef" },
          locations: [{ physicalLocation: { artifactLocation: { uri: "apps/web/src/lib/authz.ts" }, region: { startLine: 10, endLine: 19 } } }],
          relatedLocations: [{ physicalLocation: { artifactLocation: { uri: "apps/mobile/shared/id.ts" }, region: { startLine: 5, endLine: 14 } } }],
        }],
      }],
    }));

    let duplicationRunnerCalled = false;
    let spawnCalled = false;
    const report = await runCoverageDuplicationDiagnostic({
      root,
      auditedSha: SHA,
      scope: "web",
      files: ["apps/web/src/lib/authz.ts", "apps/web/src/components/ui/button.tsx"],
      proofValidator: () => ({
        status: "PASS",
        proofFile: path.join(proofDir, "duplication-publication-proof.json"),
        proof: {
          scopes: [{
            name: "runtime",
            ratchetStatus: "PASS",
            failures: [],
            report: { jsonPath: "runtime/jscpd-report.json", sarifPath: "runtime/jscpd-report.sarif" },
          }],
        },
      }),
      duplicationRunner: () => {
        duplicationRunnerCalled = true;
        return { results: [] };
      },
      spawnFn: () => {
        spawnCalled = true;
        return { status: 0 };
      },
      coverageRunner: () => ({
        measurementStatus: "MEASURED",
        scopes: [{
          scope: "web",
          state: "MEASURED",
          files: [
            {
              path: "apps/web/src/lib/authz.ts",
              metrics: {
                statements: { covered: 60, total: 100, pct: 60, state: "MEASURED" },
                lines: { covered: 60, total: 100, pct: 60, state: "MEASURED" },
                functions: { covered: 6, total: 10, pct: 60, state: "MEASURED" },
                branches: { covered: 10, total: 20, pct: 50, state: "MEASURED" },
              },
              uncoveredLines: [12, 14],
              uncoveredFunctions: ["checkAdmin"],
              uncoveredBranchLines: [12],
            },
            {
              path: "apps/web/src/components/ui/button.tsx",
              metrics: {
                statements: { covered: 95, total: 100, pct: 95, state: "MEASURED" },
                lines: { covered: 95, total: 100, pct: 95, state: "MEASURED" },
                functions: { covered: 10, total: 10, pct: 100, state: "MEASURED" },
                branches: { covered: 19, total: 20, pct: 95, state: "MEASURED" },
              },
              uncoveredLines: [],
              uncoveredFunctions: [],
              uncoveredBranchLines: [],
            },
          ],
        }],
      }),
    });

    assert.equal(duplicationRunnerCalled, false);
    assert.equal(spawnCalled, false);
    assert.equal(report.provenance.duplication.source, "PUBLICATION_PROOF");
    assert.equal(report.files.length, 2);

    // authz.ts (security, low coverage, cross-runtime clone with mobile) must rank #1
    const top = report.files[0];
    assert.equal(top.path, "apps/web/src/lib/authz.ts");
    assert.equal(top.priorityRank, 1);
    assert.equal(top.runtime, "web");
    assert.equal(top.riskCategory, "security");
    assert.equal(top.receptionVerdict, "FAIL");
    assert.equal(top.duplication.duplicatedLines, 10);
    assert.deepEqual(top.duplication.homologueFiles, ["apps/mobile/shared/id.ts"]);
    assert.equal(top.duplication.occurrences[0].isCrossRuntime, true);
    assert.equal(top.coverage.branches.covered, 10);
    assert.equal(top.coverage.branches.total, 20);
    assert.equal(top.coverage.branches.nominalTarget, 80);

    const second = report.files[1];
    assert.equal(second.path, "apps/web/src/components/ui/button.tsx");
    assert.equal(second.receptionVerdict, "PASS");

    const formatted = formatCoverageDuplicationReport(report);
    assert.match(formatted, /COVERAGE_DUPLICATION_DIAGNOSTIC scope=web/);
    assert.match(formatted, /apps\/web\/src\/lib\/authz\.ts/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("explicit --measure passes exact flags for web/node/python and rejects unvalidated producer reports", async () => {
  const root = tempRoot();
  try {
    const spawned = [];
    let covCalls = 0;
    const report = await runCoverageDuplicationDiagnostic({
      root,
      auditedSha: SHA,
      scope: "all",
      measure: true,
      files: ["apps/web/src/a.ts", "scripts/checks/b.mjs", "maintenance/python/src/c.py"],
      proofValidator: () => { throw new Error("missing proof"); },
      duplicationRunner: () => ({ results: [] }),
      spawnFn: (_exe, args) => {
        spawned.push(args);
        return { status: 0 };
      },
      coverageRunner: () => {
        covCalls += 1;
        return {
          measurementStatus: covCalls === 1 ? "MIXED" : "MEASURED",
          scopes: [
            { scope: "web", state: covCalls === 1 ? "NOT_MEASURED" : "MEASURED", files: [] },
            { scope: "node", state: "MEASURED", files: [] },
            { scope: "python", state: covCalls === 1 ? "NOT_MEASURED" : "NOT_MEASURED", files: [] },
          ],
        };
      },
    });

    const webCall = spawned.find((a) => a[0].endsWith("run-targeted-web-coverage.mjs"));
    assert.ok(webCall);
    assert.ok(webCall.includes(`--base-ref=${SHA}`));
    assert.ok(webCall.includes("--zone-files=apps/web/src/a.ts"));
    assert.ok(webCall.includes("--measure-only"));

    const pyCall = spawned.find((a) => a[0].endsWith("run-python-coverage.mjs"));
    assert.ok(pyCall);
    assert.ok(pyCall.includes("--measure"));

    assert.equal(report.selection.measurementActions.find((a) => a.runtime === "node")?.status, "REUSED_ATTESTED");
    assert.equal(report.selection.measurementActions.find((a) => a.runtime === "web")?.status, "MEASURED");
    assert.equal(report.selection.measurementActions.find((a) => a.runtime === "python")?.status, "PRODUCER_REPORT_INVALID");
    assert.equal(report.measurementStatus, "FAILED");
    assert.equal(report.status, "FAIL");
    assert.equal(report.receptionStatus, "PARTIEL");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("empty selection never triggers global audit and excluded files are never marked MEASURED", async () => {
  const root = tempRoot();
  try {
    let dupCalled = false;
    let covCalled = false;
    const emptyReport = await runCoverageDuplicationDiagnostic({
      root,
      auditedSha: SHA,
      scope: "web",
      hasExplicitFiles: true,
      files: [],
      coverageRunner: () => { covCalled = true; return { scopes: [] }; },
      duplicationRunner: () => { dupCalled = true; return { results: [] }; },
    });
    assert.equal(emptyReport.status, "EMPTY_SELECTION");
    assert.equal(emptyReport.selection.empty, true);
    assert.equal(emptyReport.files.length, 0);
    assert.equal(covCalled, false);
    assert.equal(dupCalled, false);

    const excludedReport = await runCoverageDuplicationDiagnostic({
      root,
      auditedSha: SHA,
      scope: "all",
      files: ["documentation/development/TESTING.md"],
      proofValidator: () => { throw new Error("no proof"); },
      duplicationRunner: () => ({ results: [{ scopeName: "runtime", duplicates: [], occurrences: [], execution: { status: "PASS" } }] }),
      coverageRunner: () => ({ measurementStatus: "NOT_MEASURED", scopes: [] }),
    });
    assert.equal(excludedReport.files.length, 1);
    assert.equal(excludedReport.files[0].duplication.state, "EXCLUDED_FROM_SCOPE");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("runQualityAudit('coverage-duplication') writes manifest, report and summary under artifacts/quality-audits", async () => {
  const root = tempRoot();
  try {
    const result = await runQualityAudit("coverage-duplication", {
      root,
      runId: "run-cov-dup-test",
      scope: "python",
      snapshot: () => ({ auditedHead: SHA }),
      coverageDuplicationOptions: {
        files: ["maintenance/python/src/analytics.py"],
        proofValidator: () => { throw new Error("no proof"); },
        duplicationRunner: () => ({ results: [] }),
        coverageRunner: () => ({
          measurementStatus: "NOT_MEASURED",
          scopes: [{ scope: "python", state: "NOT_MEASURED", files: [] }],
        }),
      },
    });
    assert.equal(result.mode, "coverage-duplication");
    assert.equal(result.scope, "python");
    const shaRoot = path.join(root, "artifacts", "quality-audits", SHA);
    assert.equal(fs.existsSync(path.join(shaRoot, "coverage-duplication--run-cov-dup-test--manifest.json")), true);
    assert.equal(fs.existsSync(path.join(shaRoot, "coverage-duplication--run-cov-dup-test--report.json")), true);
    assert.equal(fs.existsSync(path.join(shaRoot, "coverage-duplication--run-cov-dup-test--summary.md")), true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("JSCPD_SCOPED_RUN hashes real JSON+SARIF artifacts without ReferenceError and tracks candidateTreeVerified", async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-cov-dup-hash-"));
  const sha = "c".repeat(40);
  const treeSha = "d".repeat(40);
  try {
    const jscpdDir = path.join(tmpRoot, "artifacts", "quality-audits", sha, "jscpd-scoped");
    fs.mkdirSync(jscpdDir, { recursive: true });
    const jsonPath = path.join(jscpdDir, "runtime.json");
    const sarifPath = path.join(jscpdDir, "runtime.sarif");
    fs.writeFileSync(jsonPath, JSON.stringify({ duplicates: [] }), "utf8");
    fs.writeFileSync(sarifPath, JSON.stringify({ runs: [{ results: [] }] }), "utf8");

    const duplicationRunner = () => ({
        toolVersion: { actual: "5.4.3" },
        results: [{
          scopeName: "runtime",
          occurrences: [],
          metrics: { clones: 0 },
          execution: { status: "PASS", exitCode: 0, signal: null },
          reportArtifacts: { jsonPath, sarifPath },
        }],
      });

    const cleanDiag = await runCoverageDuplicationDiagnostic({
      root: tmpRoot,
      auditedSha: sha,
      scope: "node",
      files: ["scripts/checks/a.mjs"],
      hasExplicitFiles: true,
      gitRunner: (args) => (args[0] === "rev-parse" ? treeSha : ""),
      coverageRunner: () => ({ measurementStatus: "NOT_MEASURED", scopes: [], files: [] }),
      duplicationRunner,
    });

    assert.equal(cleanDiag.provenance.duplication.source, "JSCPD_SCOPED_RUN");
    assert.equal(cleanDiag.provenance.duplication.candidateTreeSha, treeSha);
    assert.equal(cleanDiag.provenance.duplication.candidateTreeVerified, true);
    assert.equal(cleanDiag.provenance.duplication.reportArtifacts.length, 1);
    assert.match(cleanDiag.provenance.duplication.reportArtifacts[0].jsonSha256, /^[0-9a-f]{64}$/);
    assert.match(cleanDiag.provenance.duplication.reportArtifacts[0].sarifSha256, /^[0-9a-f]{64}$/);

    const dirtyDiag = await runCoverageDuplicationDiagnostic({
      root: tmpRoot,
      auditedSha: sha,
      scope: "node",
      files: ["scripts/checks/a.mjs"],
      hasExplicitFiles: true,
      gitRunner: (args) => (args[0] === "rev-parse" ? treeSha : " M scripts/checks/a.mjs\n"),
      coverageRunner: () => ({ measurementStatus: "NOT_MEASURED", scopes: [], files: [] }),
      duplicationRunner,
    });
    assert.equal(dirtyDiag.provenance.duplication.candidateTreeVerified, false);
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
