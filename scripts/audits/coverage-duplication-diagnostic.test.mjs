import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  formatCoverageDuplicationReport,
  mergeDuplicationIntervals,
  resolveSelectedFiles,
  runCoverageDuplicationDiagnostic,
} from "./coverage-duplication-diagnostic.mjs";
import {
  parseAuditMode,
  parseAuditScope,
  parseCoverageDuplicationOptions,
  runQualityAudit,
} from "./run-quality-audit.mjs";

const SHA = "a".repeat(40);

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
    { files: ["a.ts", "b.py", "c.mjs"], baseRef: "origin/main", changed: false, measure: true },
  );
});

test("mergeDuplicationIntervals avoids double-counting overlapping line ranges", () => {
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

test("explicit --measure invokes only missing targeted producers and skips already-attested scopes", async () => {
  const root = tempRoot();
  try {
    const spawned = [];
    let covCalls = 0;
    const report = await runCoverageDuplicationDiagnostic({
      root,
      auditedSha: SHA,
      scope: "all",
      measure: true,
      files: ["apps/web/src/a.ts", "scripts/checks/b.mjs"],
      proofValidator: () => { throw new Error("missing proof"); },
      duplicationRunner: () => ({ results: [] }),
      spawnFn: (exe, args) => {
        spawned.push(args[0]);
        return { status: 0 };
      },
      coverageRunner: () => {
        covCalls += 1;
        return {
          measurementStatus: covCalls === 1 ? "MIXED" : "MEASURED",
          scopes: [
            { scope: "web", state: "MEASURED", files: [] },
            { scope: "node", state: covCalls === 1 ? "NOT_MEASURED" : "MEASURED", files: [] },
          ],
        };
      },
    });

    assert.equal(spawned.length, 1);
    assert.match(spawned[0], /run-node-coverage\.mjs$/);
    assert.equal(report.selection.measurementActions.find((a) => a.runtime === "web")?.status, "REUSED_ATTESTED");
    assert.equal(report.selection.measurementActions.find((a) => a.runtime === "node")?.status, "MEASURED");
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
