import assert from "node:assert/strict";
import test from "node:test";
import { executeQualityPlan } from "./quality-audit-catalog.mjs";
import { consolidateQualityResults } from "./quality-audit-producers.mjs";
import { qualityExportProjection } from "./quality-export-projection.mjs";
import { qualityAuditExitCode } from "./run-quality-audit.mjs";
import { hasNativeMeasurement, qualityVerdict } from "./quality-verdict.mjs";

test("les axes de mesure, de politique et d'exécution restent indépendants", () => {
  const cases = [
    [{ status: "PASS", measurementStatus: "MEASURED", findings: ["historical"] }, "PASS", "PASS", "COMPLETE", 0, 0],
    [{ status: "FAIL", measurementStatus: "MEASURED" }, "PASS", "FAIL", "COMPLETE", 1, 1],
    [{ status: "FAIL", executionStatus: "FAIL", error: "read failed" }, "FAIL", "NOT_MEASURED", "PARTIAL", 1, 1],
    [{ status: "PASS", measurementStatus: "PARTIAL" }, "PASS", "NOT_MEASURED", "PARTIAL", 0, 1],
    [{ status: "PASS", measurementStatus: "STALE" }, "PASS", "NOT_MEASURED", "PARTIAL", 0, 1],
    [{ status: "NOT_MEASURED" }, "PASS", "NOT_MEASURED", "PARTIAL", 0, 1],
    [{ status: "NOT_MEASURED", reason: "ATTESTED_DUPLICATION_PROOF_MISSING" }, "PASS", "NOT_MEASURED", "PARTIAL", 0, 1],
    [{ measurementStatus: "NOT_APPLICABLE", reason: "outside scope" }, "PASS", "NOT_APPLICABLE", "COMPLETE", 0, 0],
    [{ measurementStatus: "NOT_APPLICABLE" }, "PASS", "NOT_MEASURED", "PARTIAL", 0, 1],
    [{ status: "PASS", measurementStatus: "invalid" }, "FAIL", "NOT_MEASURED", "PARTIAL", 1, 1],
  ];
  for (const [native, execution, policy, completeness, normalExit, strictExit] of cases) {
    const report = consolidateQualityResults(new Map([["dead-code", native]]), ["dead-code"]);
    assert.deepEqual([report.executionStatus, report.policyStatus, report.completeness], [execution, policy, completeness], JSON.stringify(native));
    assert.equal(qualityAuditExitCode({ orchestration: report }), normalExit);
    assert.equal(qualityAuditExitCode({ orchestration: report }, { strict: true }), strictExit);
  }
  const skipped = qualityVerdict({ status: "NOT_RUN", executionStatus: "NOT_RUN", measurementStatus: "NOT_RUN" }, {
    measurementStatus: "NOT_RUN", complete: false,
  });
  assert.deepEqual(skipped, { executionStatus: "NOT_RUN", policyStatus: "NOT_MEASURED" });
});

test("une erreur de producteur bloque ses dépendants et conserve les verdicts indépendants", async () => {
  const ordered = [
    { id: "reader", applicable: true, dependencies: [] },
    { id: "dependent", applicable: true, dependencies: ["reader"] },
    { id: "independent", applicable: true, dependencies: [] },
  ];
  const calls = [];
  const results = await executeQualityPlan({ ordered }, async (id) => {
    calls.push(id);
    if (id === "reader") throw new Error("invalid JSON");
    return { status: "PASS", measurementStatus: "MEASURED", findings: [] };
  });
  assert.deepEqual(calls, ["reader", "independent"]);
  const report = consolidateQualityResults(results, ordered.map(({ id }) => id));
  assert.equal(report.executionStatus, "FAIL");
  assert.equal(report.policyStatus, "NOT_MEASURED");
  assert.equal(qualityAuditExitCode({ orchestration: report }), 1);
});

test("un rapport natif incomplet ne prouve pas une mesure et une projection absente reste inconnue", () => {
  assert.equal(hasNativeMeasurement("dead-code", { status: "PASS" }), false);
  assert.equal(hasNativeMeasurement("dead-code", { currentFindings: [], comparison: {
    newFindings: [], historicalActionableFindings: [], staleKeepJustifications: [],
  } }), true);
  assert.equal(hasNativeMeasurement("duplication", { results: [{ occurrences: [], comparison: {} }] }), false);
  assert.equal(hasNativeMeasurement("cycles", { cycleObjects: [], report: {}, comparison: { added: [], stale: [] }, gateStatus: "unknown" }), false);
  const missing = qualityExportProjection(null);
  assert.equal(missing.summary.findingsAvailable, false);
  assert.equal(missing.summary.findingCount, null);
  assert.match(missing.markdown, /Findings disponibles : indisponibles/);
  const empty = qualityExportProjection({ findings: [], completeness: "COMPLETE" });
  assert.equal(empty.summary.findingsAvailable, true);
  assert.equal(empty.summary.findingCount, 0);
});

test("les politiques informatives et les dettes historiques restent visibles sans échec artificiel", async () => {
  const results = await executeQualityPlan({ ordered: [
    { id: "informative", applicable: true, dependencies: [], policy: "informational" },
  ] }, async () => ({ status: "PASS", measurementStatus: "MEASURED_NOT_RATCHETED", findings: [{ file: "a" }] }));
  const report = consolidateQualityResults(results, ["informative"]);
  assert.equal(report.policyStatus, "NOT_APPLICABLE");
  assert.equal(report.completeness, "COMPLETE");
  assert.equal(report.findings.length, 1);
  const grace = qualityVerdict({ status: "PASS_WITH_GRACE" }, { measurementStatus: "MEASURED", complete: true });
  assert.equal(grace.policyStatus, "PASS_WITH_GRACE");
});

test("--strict échoue pour toute complétude PARTIAL ou mesure NOT_MEASURED", () => {
  for (const completeness of ["PARTIAL", "COMPLETE"]) {
    const report = { executionStatus: "PASS", policyStatus: "NOT_MEASURED", completeness };
    assert.equal(qualityAuditExitCode({ orchestration: report }), 0);
    assert.equal(qualityAuditExitCode({ orchestration: report }, { strict: true }), 1);
  }
  const partial = { executionStatus: "PASS", policyStatus: "PASS", completeness: "PARTIAL" };
  assert.equal(qualityAuditExitCode({ orchestration: partial }), 0);
  assert.equal(qualityAuditExitCode({ orchestration: partial }, { strict: true }), 1);
});
