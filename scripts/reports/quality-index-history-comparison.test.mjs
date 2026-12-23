import assert from "node:assert/strict";
import test from "node:test";

import { buildQualityAuditHistoryComparison, compareConsolidatedQualityDebt } from "./quality-index-history-comparison.mjs";
import { normalizeQualityFinding } from "../audits/quality-audit-producers.mjs";
import { queryQualityIndex } from "./quality-index-query.mjs";
import { runQualityFileIndexCli } from "./quality-index-cli.mjs";

const currentSha = "a".repeat(40);
const previousSha = "b".repeat(40);
const file = "scripts/reports/fixture.mjs";
const engine = { name: "eslint-plugin-sonarjs", version: "3.0.0", eslint: "9.0.0", node: "v24.0.0" };
const rules = { "sonarjs/cognitive-complexity": { thresholdTarget: 15, enforcement: "informational" } };
const policy = { controlFlowStructure: "descriptive" };

function run({ sha, runId, functions = [], measurementStatus = "MEASURED_NOT_RATCHETED", provenance = "COMMITTED_SNAPSHOT", schemaVersion = 1, engineOverride = engine, rulesOverride = rules, policyOverride = policy, sourceRoots = ["scripts"] } = {}) {
  const metrics = [];
  const cognitive = [];
  const profiles = [];
  const findings = [];
  for (const entry of functions) {
    const identity = entry.identity;
    const location = { functionStartLine: entry.startLine ?? 2, functionEndLine: entry.endLine ?? 8, line: entry.startLine ?? 2 };
    metrics.push({ metric: "complexity", path: file, functionIdentity: identity, value: entry.complexity, ...location });
    metrics.push({ metric: "functionLength", path: file, functionIdentity: identity, value: entry.length, ...location });
    cognitive.push({ metric: "cognitiveComplexity", path: file, functionIdentity: identity, function: entry.name, value: entry.cognitive, ...location });
    if (entry.controlFlow !== false) profiles.push({
      status: "PRESENT",
      path: file,
      functionIdentity: identity,
      functionStartLine: entry.startLine ?? 2,
      functionEndLine: entry.endLine ?? 8,
      decisionPoints: entry.decisionPoints ?? 2,
      maxDecisionNestingDepth: entry.maxDepth ?? 1,
      nestedDecisionCount: entry.nestedCount ?? 0,
      busiestSubtree: { decisionPoints: entry.busiest ?? 2 },
      decisionSubtrees: [{ index: 0, kind: "IfStatement", decisionPoints: entry.busiest ?? 2 }],
    });
    for (const ruleId of entry.findings ?? []) findings.push({ file, functionIdentity: identity, ruleId });
  }
  const maintainability = {
    schemaVersion,
    kind: "quality-maintainability",
    status: "PASS",
    measurementStatus,
    readProvenance: provenance,
    engine: engineOverride,
    sourceRoots,
    rules: rulesOverride,
    policy: policyOverride,
    metrics: cognitive,
    findings,
    controlFlowProfiles: profiles,
    maintainabilityStatuses: [{ path: file, status: measurementStatus === "MEASURED_NOT_RATCHETED" ? "PRESENT" : "NOT_MEASURED", reason: measurementStatus === "MEASURED_NOT_RATCHETED" ? null : "PARSER_FAILED" }],
  };
  return {
    auditedSha: sha,
    runId,
    reports: {
      complexity: { metrics },
      maintainability,
    },
    manifests: { maintainability: { readProvenance: provenance, status: "PASS" } },
  };
}

function debtRun({ sha, runId, findings = [], scope = "all", toolVersion = "dead-code-6.40.0", rules = { stable: true }, producers = ["dead-code"], completeness = "COMPLETE", executionStatus = "PASS", exceptionReviews = [] } = {}) {
  const producerReports = Object.fromEntries(producers.map((id) => [id, {
    schemaVersion: 1,
    toolVersion: id === "dead-code" ? toolVersion : `${id}-v1`,
    scope,
    rules,
    policy: { baseline: 1 },
  }]));
  const producerInventory = producers.map((id) => ({
    id,
    measurementStatus: "MEASURED",
    readProvenance: "COMMITTED_SNAPSHOT",
  }));
  return {
    auditedSha: sha,
    runId,
    root: null,
    reports: {
      ...producerReports,
      "profile-all": {
        schemaVersion: 1,
        auditedSha: sha,
        runId,
        completeness,
        executionStatus,
        producers: producerInventory,
        findings,
        exceptionReviews,
        contract: { requestedScope: { scope } },
      },
    },
    manifests: {},
  };
}

test("compare la dette consolidée sans confondre finding nouveau, persistant et résolu", () => {
  const previous = debtRun({ sha: previousSha, runId: "old", findings: [
    { id: "persistent", defectId: "persistent", sources: ["dead-code"] },
    { id: "resolved", defectId: "resolved", sources: ["dead-code"] },
  ] });
  const current = debtRun({ sha: currentSha, runId: "new", findings: [
    { id: "persistent", defectId: "persistent", sources: ["dead-code"] },
    { id: "new", defectId: "new", sources: ["dead-code"] },
  ] });
  const comparison = compareConsolidatedQualityDebt({ currentRun: current, previousRun: previous, renameEvidenceAvailable: true });
  assert.equal(comparison.state, "PRESENT");
  assert.deepEqual(comparison.summary, { new: 1, persistent: 1, resolved: 1, renamed: 0, ambiguous: 0, potentiallyReappeared: null });
  assert.equal(comparison.reappeared.state, "NOT_MEASURED");
  assert.equal(comparison.reappeared.reason, "THIRD_COMPATIBLE_CAMPAIGN_REQUIRED");
});

test("une troisième campagne compatible distingue une réapparition d'un finding nouveau", () => {
  const older = debtRun({ sha: "c".repeat(40), runId: "older", findings: [
    { id: "returned", defectId: "returned", sources: ["dead-code"] },
  ] });
  const previous = debtRun({ sha: previousSha, runId: "old", findings: [] });
  const current = debtRun({ sha: currentSha, runId: "new", findings: [
    { id: "returned", defectId: "returned", sources: ["dead-code"] },
  ] });
  const comparison = compareConsolidatedQualityDebt({
    currentRun: current,
    previousRun: previous,
    renameEvidenceAvailable: true,
    olderRun: older,
    olderToPreviousRenameEvidenceAvailable: true,
    olderToCurrentRenameEvidenceAvailable: true,
  });
  assert.equal(comparison.reappeared.state, "PRESENT");
  assert.deepEqual(comparison.reappeared.findings, ["returned"]);
  assert.equal(comparison.reappeared.count, 1);
  assert.equal(comparison.summary.potentiallyReappeared, 1);
  assert.deepEqual(comparison.findings.new, []);
});

test("les renames Git prouvés gardent l'identité native et les répétitions ambiguës restent qualifiées", () => {
  const oldFinding = { ...normalizeQualityFinding({ file: "src/old.ts", type: "exports", name: "legacy" }, "dead-code", ["src/old.ts"]), disposition: "JUSTIFIED", justificationRef: "registry:dead-code#legacy" };
  const movedFinding = { ...normalizeQualityFinding({ file: "src/new.ts", type: "exports", name: "legacy" }, "dead-code", ["src/new.ts"]), disposition: "JUSTIFIED", justificationRef: "registry:dead-code#legacy" };
  const previous = debtRun({ sha: previousSha, runId: "old", findings: [oldFinding] });
  const current = debtRun({ sha: currentSha, runId: "new", findings: [movedFinding] });
  const renamed = compareConsolidatedQualityDebt({ currentRun: current, previousRun: previous, renames: new Map([["src/old.ts", "src/new.ts"]]), renameEvidenceAvailable: true });
  assert.equal(renamed.summary.renamed, 1);
  assert.equal(renamed.summary.new, 0);
  assert.equal(renamed.summary.resolved, 0);
  assert.deepEqual(renamed.exceptions.added, []);

  const duplicate = compareConsolidatedQualityDebt({
    currentRun: debtRun({ sha: currentSha, runId: "new", findings: [movedFinding, movedFinding] }),
    previousRun: previous,
    renames: new Map([["src/old.ts", "src/new.ts"]]),
    renameEvidenceAvailable: true,
  });
  assert.equal(duplicate.summary.ambiguous, 1);
});

test("refuse les comparaisons de dette si le scope, le producteur ou sa version/configuration divergent", () => {
  const previous = debtRun({ sha: previousSha, runId: "old" });
  assert.equal(compareConsolidatedQualityDebt({ currentRun: debtRun({ sha: currentSha, runId: "new", scope: "web" }), previousRun: previous }).reason, "QUALITY_SCOPE_NOT_COMPARABLE");
  assert.equal(compareConsolidatedQualityDebt({ currentRun: debtRun({ sha: currentSha, runId: "new", toolVersion: "dead-code-7.0.0" }), previousRun: previous }).reason, "PRODUCER_VERSION_NOT_COMPARABLE");
  assert.equal(compareConsolidatedQualityDebt({ currentRun: debtRun({ sha: currentSha, runId: "new", rules: { stable: true, threshold: 12 } }), previousRun: previous }).reason, "PRODUCER_CONFIGURATION_NOT_COMPARABLE");
  assert.equal(compareConsolidatedQualityDebt({ currentRun: debtRun({ sha: currentSha, runId: "new", producers: ["dead-code", "cycles"] }), previousRun: previous }).reason, "PRODUCER_INVENTORY_NOT_COMPARABLE");
  assert.equal(compareConsolidatedQualityDebt({ currentRun: debtRun({ sha: currentSha, runId: "new", completeness: "PARTIAL" }), previousRun: previous }).reason, "CURRENT_CONSOLIDATED_QUALITY_NOT_COMPLETE");
  assert.equal(compareConsolidatedQualityDebt({ currentRun: debtRun({ sha: currentSha, runId: "new" }), previousRun: previous }).reason, "RENAME_HISTORY_UNAVAILABLE; APPEARANCE_CHANGES_NOT_CLASSIFIED");
});

test("signale les exceptions ajoutées et les réexamens obsolètes sans les compter comme résolution de dette", () => {
  const previous = debtRun({ sha: previousSha, runId: "old", findings: [{ id: "finding", defectId: "finding", sources: ["dead-code"], disposition: "ACTIONABLE" }], exceptionReviews: [] });
  const current = debtRun({ sha: currentSha, runId: "new", findings: [{ id: "finding", defectId: "finding", sources: ["dead-code"], disposition: "JUSTIFIED", justificationRef: "registry:dead-code#finding" }], exceptionReviews: [{ producer: "dead-code", status: "STALE", identity: "old-exception" }] });
  const comparison = compareConsolidatedQualityDebt({ currentRun: current, previousRun: previous, renameEvidenceAvailable: true });
  assert.equal(comparison.exceptions.added.length, 1);
  assert.deepEqual(comparison.exceptions.obsolete, [{ producer: "dead-code", status: "STALE", identity: "old-exception" }]);
  assert.equal(comparison.summary.resolved, 0);
});

test("conserve une exception historique quand l’ancien finding n’avait pas encore de defectId natif", () => {
  const native = normalizeQualityFinding({ file: "src/legacy.ts", type: "exports", name: "legacy" }, "dead-code", ["src/legacy.ts"]);
  const historical = {
    ...native,
    id: "legacy-report-id",
    disposition: "JUSTIFIED",
    justificationRef: "registry:dead-code#historical-legacy",
  };
  delete historical.defectId;
  const equivalent = {
    ...native,
    disposition: "JUSTIFIED",
    justificationRef: "registry:dead-code#historical-legacy",
  };

  const comparison = compareConsolidatedQualityDebt({
    previousRun: debtRun({ sha: previousSha, runId: "old", findings: [historical] }),
    currentRun: debtRun({ sha: currentSha, runId: "new", findings: [equivalent] }),
    renameEvidenceAvailable: true,
  });

  assert.deepEqual(comparison.summary, { new: 0, persistent: 1, resolved: 0, renamed: 0, ambiguous: 0, potentiallyReappeared: null });
  assert.deepEqual(comparison.exceptions.added, []);
  assert.deepEqual(comparison.exceptions.obsolete, []);
});

test("compte une justification réellement nouvelle et laisse les collisions ambiguës non rapprochées", () => {
  const native = normalizeQualityFinding({ file: "src/legacy.ts", type: "exports", name: "legacy" }, "dead-code", ["src/legacy.ts"]);
  const historical = { ...native, disposition: "JUSTIFIED", justificationRef: "registry:dead-code#legacy" };
  const newNative = normalizeQualityFinding({ file: "src/new.ts", type: "exports", name: "new" }, "dead-code", ["src/new.ts"]);
  const newlyJustified = { ...newNative, disposition: "JUSTIFIED", justificationRef: "registry:dead-code#new" };
  const comparison = compareConsolidatedQualityDebt({
    previousRun: debtRun({ sha: previousSha, runId: "old", findings: [historical] }),
    currentRun: debtRun({ sha: currentSha, runId: "new", findings: [historical, newlyJustified] }),
    renameEvidenceAvailable: true,
  });
  assert.equal(comparison.exceptions.added.length, 1);
  assert.equal(comparison.exceptions.added[0].justificationRef, "registry:dead-code#new");

  const collision = compareConsolidatedQualityDebt({
    previousRun: debtRun({ sha: previousSha, runId: "old", findings: [historical] }),
    currentRun: debtRun({ sha: currentSha, runId: "new", findings: [historical, { ...historical, id: "collision-copy" }] }),
    renameEvidenceAvailable: true,
  });
  assert.equal(collision.summary.ambiguous, 1);
  assert.deepEqual(collision.exceptions.added, []);
});

test("la CLI offline transmet le troisième run historique et exige ses deux identités", async () => {
  let received = null;
  const originalLog = console.log;
  const originalError = console.error;
  const originalExitCode = process.exitCode;
  console.log = () => {};
  const errors = [];
  console.error = (message) => errors.push(String(message));
  try {
    await runQualityFileIndexCli({
      args: ["--offline", "--sha=current", "--run-id=current-run", "--previous-sha=previous", "--previous-run-id=previous-run", "--history-sha=older", "--history-run-id=older-run"],
      generate: async (options) => { received = options; return { paths: { index: "index.json", summary: "summary.md" }, bundle: null }; },
    });
    assert.equal(received.historySha, "older");
    assert.equal(received.historyRunId, "older-run");
    await runQualityFileIndexCli({
      args: ["--offline", "--sha=current", "--run-id=current-run", "--history-sha=older"],
      generate: async () => { throw new Error("must not run"); },
    });
    assert.match(errors[0], /La troisième campagne exige/);
  } finally {
    console.log = originalLog;
    console.error = originalError;
    process.exitCode = originalExitCode;
  }
});

test("la vue evolution expose la progression de dette consolidée et garde les champs absents NOT_MEASURED", () => {
  const debt = { state: "PRESENT", comparability: "FULL", summary: { new: 2, persistent: 5, resolved: 1, renamed: 1, ambiguous: 0, potentiallyReappeared: null } };
  const measured = queryQualityIndex({ comparison: { state: "PRESENT", comparability: "FULL", candidates: [], debt } }, { view: "evolution" });
  assert.deepEqual(measured.measurement.debt, debt);
  const unavailable = queryQualityIndex({}, { view: "evolution" });
  assert.equal(unavailable.measurement.debt.state, "NOT_MEASURED");
  assert.equal(unavailable.measurement.debt.summary.new, "NOT_MEASURED");
});

test("compare exactement les fonctions et expose augmentations, diminutions, signaux locaux et structure", () => {
  const previous = run({ sha: previousSha, runId: "old", functions: [{ identity: "named:prepare#1", name: "prepare", complexity: 4, cognitive: 3, length: 8, decisionPoints: 2, findings: ["sonarjs/no-collapsible-if"] }] });
  const current = run({ sha: currentSha, runId: "new", functions: [{ identity: "named:prepare#1", name: "prepare", complexity: 7, cognitive: 1, length: 10, decisionPoints: 4, busiest: 4, maxDepth: 2, nestedCount: 1, findings: ["sonarjs/no-redundant-boolean"] }] });

  const comparison = buildQualityAuditHistoryComparison({ currentRun: current, previousRun: previous, requested: true });
  assert.equal(comparison.state, "PRESENT");
  assert.equal(comparison.comparability, "FULL");
  assert.equal(comparison.summary.functionsChanged, 1);
  const entry = comparison.functions[0];
  assert.deepEqual(entry.metrics.complexity, { state: "PRESENT", previous: 4, current: 7, delta: 3, direction: "INCREASE", metric: "complexity" });
  assert.equal(entry.metrics.cognitiveComplexity.direction, "DECREASE");
  assert.equal(entry.metrics.functionLength.direction, "INCREASE");
  assert.deepEqual(entry.localMaintainability.added, ["sonarjs/no-redundant-boolean"]);
  assert.deepEqual(entry.localMaintainability.removed, ["sonarjs/no-collapsible-if"]);
  assert.equal(entry.controlFlow.metrics.maxDecisionNestingDepth.direction, "INCREASE");
  assert.equal(entry.controlFlow.subtreeDistribution.direction, "CHANGED");
});

test("conserve une fonction inchangée et ne rapproche pas une fonction renommée", () => {
  const previous = run({ sha: previousSha, runId: "old", functions: [
    { identity: "named:same#1", name: "same", complexity: 2, cognitive: 1, length: 4 },
    { identity: "named:oldName#1", name: "oldName", complexity: 3, cognitive: 2, length: 5 },
  ] });
  const current = run({ sha: currentSha, runId: "new", functions: [
    { identity: "named:same#1", name: "same", complexity: 2, cognitive: 1, length: 4 },
    { identity: "named:newName#1", name: "newName", complexity: 3, cognitive: 2, length: 5 },
  ] });

  const comparison = buildQualityAuditHistoryComparison({ currentRun: current, previousRun: previous, requested: true });
  assert.equal(comparison.summary.functionsUnchanged, 1);
  assert.equal(comparison.summary.functionsChanged, 0);
  assert.equal(comparison.summary.functionsNotComparable, 2);
  assert.ok(comparison.unmatchedFunctions.every((entry) => entry.reason === "FUNCTION_IDENTITY_NOT_FOUND"));
});

test("reste NOT_MEASURED lorsque l'ancien run manque ou n'est pas mesurable", () => {
  const current = run({ sha: currentSha, runId: "new", functions: [] });
  const unavailable = buildQualityAuditHistoryComparison({ currentRun: current, previousRunError: new Error("artefact absent"), requested: true });
  assert.equal(unavailable.state, "NOT_MEASURED");
  assert.equal(unavailable.reason, "PREVIOUS_RUN_UNAVAILABLE");
  assert.deepEqual(unavailable.diagnostics, ["artefact absent"]);

  const stale = buildQualityAuditHistoryComparison({ currentRun: current, previousRun: run({ sha: previousSha, runId: "old", measurementStatus: "STALE_EVIDENCE" }), requested: true });
  assert.equal(stale.state, "NOT_MEASURED");
  assert.equal(stale.reason, "PREVIOUS_STALE_EVIDENCE");
});

test("refuse le même SHA, les schémas incompatibles et WORKTREE_LIVE comme preuve immuable", () => {
  const current = run({ sha: currentSha, runId: "new", functions: [{ identity: "named:one#1", name: "one", complexity: 1, cognitive: 1, length: 2 }] });
  assert.equal(buildQualityAuditHistoryComparison({ currentRun: current, previousRun: run({ sha: currentSha, runId: "old", functions: [{ identity: "named:one#1", name: "one", complexity: 1, cognitive: 1, length: 2 }] }), requested: true }).reason, "SAME_SHA");
  assert.equal(buildQualityAuditHistoryComparison({ currentRun: current, previousRun: run({ sha: previousSha, runId: "old", schemaVersion: 2, functions: [{ identity: "named:one#1", name: "one", complexity: 1, cognitive: 1, length: 2 }] }), requested: true }).reason, "SCHEMA_NOT_COMPARABLE");
  assert.equal(buildQualityAuditHistoryComparison({ currentRun: current, previousRun: run({ sha: previousSha, runId: "old", provenance: "WORKTREE_LIVE", functions: [{ identity: "named:one#1", name: "one", complexity: 1, cognitive: 1, length: 2 }] }), requested: true }).reason, "WORKTREE_LIVE_NOT_IMMUTABLE_PROOF");
});

test("canonicalise les clés Unicode indépendamment de leur ordre d'insertion", () => {
  const firstEngine = Object.fromEntries([["é", "same"], ["e\u0301", "same"]]);
  const secondEngine = Object.fromEntries([["e\u0301", "same"], ["é", "same"]]);
  const functions = [{ identity: "named:stable#1", name: "stable", complexity: 1, cognitive: 1, length: 2 }];
  const current = run({ sha: currentSha, runId: "new", engineOverride: firstEngine, functions });
  const previous = run({ sha: previousSha, runId: "old", engineOverride: secondEngine, functions });

  const comparison = buildQualityAuditHistoryComparison({ currentRun: current, previousRun: previous, requested: true });
  assert.equal(comparison.comparability, "FULL");
});

test("conserve les incompatibilités réelles de version et de politique", () => {
  const baseline = run({ sha: previousSha, runId: "old" });
  const engineChanged = run({ sha: currentSha, runId: "new", engineOverride: { ...engine, version: "3.1.0" } });
  const policyChanged = run({ sha: currentSha, runId: "new", policyOverride: { ...policy, controlFlowStructure: "changed" } });

  assert.equal(buildQualityAuditHistoryComparison({ currentRun: engineChanged, previousRun: baseline, requested: true }).reason, "ENGINE_VERSION_NOT_COMPARABLE");
  assert.equal(buildQualityAuditHistoryComparison({ currentRun: policyChanged, previousRun: baseline, requested: true }).reason, "POLICY_DEFINITIONS_NOT_COMPARABLE");
});

test("reste déterministe et conserve NOT_MEASURED pour une mesure partielle", () => {
  const previous = run({ sha: previousSha, runId: "old", functions: [{ identity: "named:one#1", name: "one", complexity: 1, cognitive: 1, length: 2, controlFlow: false }] });
  const current = run({ sha: currentSha, runId: "new", functions: [{ identity: "named:one#1", name: "one", complexity: 1, cognitive: 1, length: 2 }] });
  const first = buildQualityAuditHistoryComparison({ currentRun: current, previousRun: previous, requested: true });
  const second = buildQualityAuditHistoryComparison({ currentRun: current, previousRun: previous, requested: true });
  assert.equal(first.comparability, "PARTIAL");
  assert.equal(first.functions[0].controlFlow.state, "NOT_MEASURED");
  assert.deepEqual(first, second);
  assert.equal(buildQualityAuditHistoryComparison({ currentRun: current, requested: false }).reason, "HISTORICAL_RUN_NOT_REQUESTED");
});
