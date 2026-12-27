import assert from "node:assert/strict";

import fs from "node:fs";

import os from "node:os";

import path from "node:path";

import test from "node:test";

import { execFileSync } from "node:child_process";

import { exportAuditArchive, verifyAuditArchive } from "./audit-export-archive.mjs";

import { registerQualityAuditExport } from "./audit-export-inputs.mjs";

import {
  AUDIT_MODES,
  attentionRequired,
  buildHumanDecisionsByFile,
  enrichTopHeavyEvaluation,
  createAuditPaths,
  executeAudit,
  formatQualityAuditCliResult,
  parseAuditMode,
  parseAuditScope,
  parseCoverageDuplicationOptions,
  runQualityAudit,
  runQualityProfile,
  serialize,
} from "./run-quality-audit.mjs";

import { buildQualityFileIndex, readOfflineQualityRun } from "../reports/quality-file-index.mjs";

import { readQualityIndexZipEntries } from "../reports/quality-index-zip.mjs";

import { DUPLICATION_SCOPES } from "../checks/duplication-policy.mjs";

import { attachDuplicationBaselines, captureDuplicationBaselines, qualifyQualityFinding } from "./quality-finding-qualification.mjs";

import { parseQualitySelectors } from "./quality-audit-producers.mjs";

import { acquireRetentionLock, beginActiveAudit, createQualityProjectionPaths, endActiveAudit, listFlatQualityProjectionArtifacts, releaseRetentionLock, retainQualityAuditArtifacts, writeNewFileWithWriter } from "./quality-audit-storage.mjs";

const sha = "a".repeat(40);

const stableSnapshot = {
  auditedHead: sha,
};

const removedAuditMetadata = ["reproducible", "baselineStable", "worktreeChanged", "worktreeClean", "initialWorktreeClean"];

function assertNoRemovedAuditMetadata(value) {
  for (const field of removedAuditMetadata) assert.equal(Object.hasOwn(value, field), false, `métadonnée supprimée présente: ${field}`);
}

function temporaryQualityRoot(t) {
  const root = tempRoot();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

function tempRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-quality-audit-"));
}

function readProjectionIndex(result) {
  return JSON.parse(fs.readFileSync(result.projectionPaths.index, "utf8"));
}

function readQualityArtifacts(result) {
  const entry = result.results[0];
  return {
    entry,
    manifest: JSON.parse(fs.readFileSync(entry.paths.manifest, "utf8")),
    report: JSON.parse(fs.readFileSync(entry.paths.report, "utf8")),
  };
}

function emptyComparison() {
  return { newFindings: [], resolvedFindings: [], historicalActionableFindings: [], keepJustifiedFindings: [], staleKeepJustifications: [], currentCount: 0, baselineCount: 0, baselineFresh: true };
}

function fixtureResult(audit) {
  if (audit === "scope-integrity") return { schemaVersion: 1, kind: "quality-scope-integrity", status: "PASS", scope: "all", auditedSha: sha, summary: { toolCounts: {} }, findings: [], files: [] };
  if (audit === "dead-code") return { currentFindings: [], baseline: { findings: [] }, justifications: { justifications: [] }, comparison: emptyComparison(), status: "PASS" };
  if (audit === "duplication") return { status: "PASS", results: [{ scopeName: "runtime", metrics: { clones: 0, duplicatedLines: 0, duplicatedTokens: 0, newClones: 0 }, comparison: { status: "PASS", failures: [] } }], justificationReport: { stale: [] } };
  if (audit === "top-heavy") return { status: "PASS", rows: [], proximityRows: [], radarProjection: { rows: [] }, evaluation: { blockingFindings: [], reviewWarnings: [], reviewImprovements: [], staleReviewBaselineEntries: [], staleBaselineEntries: [] } };
  if (audit === "complexity") return { status: "PASS", metrics: [], result: { failures: [], stale: [], improvements: [], reviews: [] } };
  if (audit === "maintainability") return { schemaVersion: 1, kind: "quality-maintainability", status: "PASS", blocking: false, measurementStatus: "MEASURED_NOT_RATCHETED", summary: { filesMeasured: 0, functionsMeasured: 0, cognitiveComplexityFunctions: 0, cognitiveComplexityAboveTarget: 0, localMaintainabilityFindings: 0, findingsByRule: {} }, rules: {}, metrics: [], findings: [], diagnostics: [] };
  if (audit === "type-safety") return { schemaVersion: 1, kind: "quality-type-safety", status: "PASS", blocking: false, measurementStatus: "MEASURED_NOT_RATCHETED", summary: { filesInScope: 0, filesMeasured: 0, filesWithTypedCoverage: 0, findings: 0, findingsByFamily: { TYPE_SAFETY: 0, ASYNC_SAFETY: 0 }, findingsByRule: {}, historicalFindings: 0, newCandidateFindings: 0, documentedExceptions: 0, elapsedMs: 0 }, coverage: [], findings: [], diagnostics: [] };
  if (audit === "hotspots") return { schemaVersion: 1, kind: "quality-hotspots", status: "PASS", blocking: false, measurementStatus: "MEASURED", methodology: { historyWindowDays: 180 }, summary: { filesMeasured: 0, highActivityFiles: 0, hotspotCandidates: 0, regressionRecurrence: "NOT_MEASURED" }, files: [], diagnostics: [] };
  if (audit === "testability") return { schemaVersion: 1, kind: "quality-testability", status: "PASS", blocking: false, measurementStatus: "NOT_MEASURED", summary: { domainsMeasured: 0, criticalDomainsWithoutSufficientEvidence: 0 }, files: [], domains: [], diagnostics: [] };
  if (audit === "structure") return { schemaVersion: 1, kind: "quality-structure", status: "PASS", blocking: false, measurementStatus: "MEASURED", summary: { foldersMeasured: 0, foldersWithSignals: 0, foldersRequiringReview: 0, descriptiveSignals: 0, importEdgesMeasured: 0 }, folders: [], foldersRequiringReview: [], diagnostics: [] };
  if (audit === "coverage") return { schemaVersion: 1, kind: "quality-coverage-insights", status: "PASS", blocking: false, measurementStatus: "NOT_MEASURED", thresholds: { coverageWarningPct: 80, duplicationWarningPct: 3 }, summary: { scopes: 0, scopesMeasured: 0, warnings: 0, diagnosticCount: 0, topUncoveredBranchFiles: [], elapsedMs: 0 }, scopes: [], duplication: { state: "NOT_MEASURED", scopes: [], warnings: [], diagnostics: [] }, warnings: [], diagnostics: [] };
  if (audit === "ui-density") return { schemaVersion: 1, kind: "quality-ui-density", status: "PASS", blocking: false, measurementStatus: "MEASURED", scope: "all", auditedHead: sha, readProvenance: "COMMITTED_SNAPSHOT", summary: { filesMeasured: 1, filesNotMeasured: 0, componentsMeasured: 1, staticTextCharacters: 100, dynamicOrConditionalLocations: 1, signals: 2, byPriority: { P1_REVIEW: 0, P2_REVIEW: 2, P3_REVIEW: 0 }, bySurface: { transactional: 1 } }, files: [], diagnostics: [] };
  return { gateStatus: "PASS", status: "PASS", cycles: [], cycleObjects: [], comparison: { added: [], stale: [] } };
}

function duplicationScopedFixture({ scope = "web", applicationStatus = "PASS", transverseStatus = "PASS", stale = [] } = {}) {
  const applicationFailures = applicationStatus === "FAIL" ? [`new ${scope} clone fingerprints detected (1)`] : [];
  const transverseFailures = transverseStatus === "FAIL" ? ["monorepo duplication ratchet exceeded"] : [];
  return {
    scope,
    status: "FAIL",
    results: [{
      scopeName: "runtime",
      metrics: { clones: transverseStatus === "FAIL" ? 1 : 0, duplicatedLines: 0, duplicatedTokens: 0, newClones: transverseStatus === "FAIL" ? 1 : 0 },
      comparison: { status: transverseStatus, failures: transverseFailures },
      applicationComparison: { status: applicationStatus, failures: applicationFailures, diagnostics: [], measurementStatus: "PASS", measurementValid: true, newFingerprints: applicationFailures.length ? ["app-fingerprint"] : [], transverse: { status: transverseStatus, failures: transverseFailures } },
    }],
    justificationReport: { stale, staleKeepIntentional: stale, staleNoActionNoise: [] },
  };
}

function fixtureDocumentation(auditedHead = sha, runId = "documentation-run") {
  const document = {
    path: "README.md",
    domain: "root",
    lifecycle: { statuses: [], source: "NOT_STATED" },
    lines: 10,
    bytes: 120,
    headingCount: 1,
    maxHeadingDepth: 1,
    sections: [{ title: "Readme", depth: 1, startLine: 1, endLine: 10, lines: 10 }],
    largestSection: { title: "Readme", depth: 1, startLine: 1, endLine: 10, lines: 10 },
    internalLinks: { count: 0, items: [], invalid: [] },
    level: "NONE",
  };
  return {
    schemaVersion: 1,
    kind: "documentation-maintainability",
    status: "PASS",
    attentionRequired: false,
    auditedHead,
    runId,
    provenance: "COMMITTED_SNAPSHOT",
    thresholds: { surveillance: 601, reviewRequired: 1_001, architectureReview: 1_501 },
    documents: [document],
    ranking: [document],
    summary: { trackedDocuments: 1, surveillance: 0, reviewRequired: 0, architectureReview: 0, invalidReferences: 0 },
  };
}

function complexityEngineResult() {
  return {
    baseline: { entries: [] },
    metrics: [{ metric: "complexity", path: "apps/web/src/fixture.ts", value: 23 }],
    result: { failures: [{ key: "fixture-complexity" }], reviews: [], improvements: [], stale: [] },
    status: "FAIL",
  };
}

function cycleEngineResult() {
  return {
    baseline: { cycles: [] },
    report: { status: "clean", enumeration: "complete", cycles: [] },
    cycles: ["fixture-cycle"],
    cycleObjects: [],
    comparison: { added: [], stale: [] },
    gateStatus: "PASS",
  };
}

const qualityAudits = ["dead-code", "duplication", "top-heavy", "complexity", "cycles", "maintainability", "type-safety", "hotspots", "testability", "structure", "coverage", "ui-density"];

function qualityFixtureManifest(audit, auditedHead, runId, generatedAt) {
  return {
    schemaVersion: 1,
    audit,
    runId,
    auditedHead,
    originMain: auditedHead,
    baselineStable: true,
    worktreeClean: true,
    readProvenance: "COMMITTED_SNAPSHOT",
    worktreeChanged: false,
    reproducible: true,
    resultClass: "REPRODUCIBLE",
    status: "PASS",
    attentionRequired: false,
    generatedAt,
  };
}

function writeFlatQualityRun(root, auditedHead, runId, generatedAt, audits = qualityAudits) {
  const shaRoot = path.join(root, "artifacts", "quality-audits", auditedHead);
  fs.mkdirSync(shaRoot, { recursive: true });
  for (const audit of audits) {
    const manifest = qualityFixtureManifest(audit, auditedHead, runId, generatedAt);
    const prefix = `${audit}--${runId}`;
    fs.writeFileSync(path.join(shaRoot, `${prefix}--manifest.json`), `${JSON.stringify(manifest)}\n`);
    fs.writeFileSync(path.join(shaRoot, `${prefix}--report.json`), JSON.stringify(fixtureResult(audit)));
    fs.writeFileSync(path.join(shaRoot, `${prefix}--summary.md`), `# ${audit}\n`);
  }
}

function writeRecentQualityRuns(root, { first = 1, end = 4, dayOffset = 1 } = {}) {
  for (let index = first; index < end; index += 1) {
    writeFlatQualityRun(root, String(index).repeat(40), `run-${index}`, `2026-10-0${index + dayOffset}T00:00:00.000Z`);
  }
}

function seedQualityRetention(root, { all = false } = {}) {
  const oldest = "0".repeat(40);
  const runId = "run-old";
  writeFlatQualityRun(root, oldest, runId, "2026-10-01T00:00:00.000Z", all ? [...qualityAudits, "all"] : qualityAudits);
  return { oldest, projection: createQualityProjectionPaths({ root, auditedHead: oldest, runId }) };
}

async function retainAfterRecentRuns(root, oldest) {
  const before = snapshotShaFiles(root, oldest);
  writeRecentQualityRuns(root);
  const retention = await retainQualityAuditArtifacts({ root });
  return { before, retention };
}

function writeCompleteAllQualityRun(root, auditedHead, runId, generatedAt, { status = "PASS", failedAudit = null, withProjection = false } = {}) {
  const allAudits = [...qualityAudits, "all"];
  writeFlatQualityRun(root, auditedHead, runId, generatedAt, allAudits);
  const shaRoot = path.join(root, "artifacts", "quality-audits", auditedHead);
  const manifests = qualityAudits.map((audit) => {
    const manifestPath = path.join(shaRoot, `${audit}--${runId}--manifest.json`);
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    if (audit === failedAudit) {
      manifest.status = "FAIL";
      manifest.resultClass = "FAILURE";
    }
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest)}\n`);
    return manifest;
  });
  const allManifestPath = path.join(shaRoot, `all--${runId}--manifest.json`);
  const allManifest = JSON.parse(fs.readFileSync(allManifestPath, "utf8"));
  allManifest.status = status;
  allManifest.resultClass = status === "FAIL" ? "FAILURE" : "MEASURED";
  fs.writeFileSync(allManifestPath, `${JSON.stringify(allManifest)}\n`);
  fs.writeFileSync(path.join(shaRoot, `all--${runId}--report.json`), JSON.stringify({
    status,
    attentionRequired: status === "FAIL",
    audits: manifests.map((manifest) => ({ audit: manifest.audit, status: manifest.status })),
  }));
  fs.writeFileSync(path.join(shaRoot, `all--${runId}--summary.md`), `# all ${status}\n`);
  if (withProjection) {
    const projection = createQualityProjectionPaths({ root, auditedHead, runId });
    fs.writeFileSync(projection.index, JSON.stringify({ schemaVersion: 1, kind: "quality-file-index", auditedHead, runId }));
    fs.writeFileSync(projection.summary, "# quality index\n");
    fs.writeFileSync(projection.bundle, Buffer.from("PK\\x03\\x04fixture"));
  }
}

function writeLegacyQualityRun(root, auditedHead, runId, generatedAt) {
  for (const audit of qualityAudits) {
    const target = path.join(root, "artifacts", "quality-audits", auditedHead, runId, audit);
    fs.mkdirSync(target, { recursive: true });
    const manifest = qualityFixtureManifest(audit, auditedHead, runId, generatedAt);
    fs.writeFileSync(path.join(target, "manifest.json"), `${JSON.stringify(manifest)}\n`);
    fs.writeFileSync(path.join(target, "report.json"), JSON.stringify(fixtureResult(audit)));
    fs.writeFileSync(path.join(target, "summary.md"), `# ${audit}\n`);
  }
}

function snapshotShaFiles(root, auditedHead) {
  const shaRoot = path.join(root, "artifacts", "quality-audits", auditedHead);
  return new Map(fs.readdirSync(shaRoot).filter((name) => fs.statSync(path.join(shaRoot, name)).isFile()).map((name) => [name, fs.readFileSync(path.join(shaRoot, name)).toString("base64")]));
}

function runDocumentationQualityFixture(root, runId, documentationRunner) {
  return runQualityAudit("all", {
    root, runId, documentationRunner,
    snapshot: () => stableSnapshot,
    engine: async (audit) => fixtureResult(audit),
  });
}







export { assert, fs, os, path, test, execFileSync, exportAuditArchive, verifyAuditArchive, registerQualityAuditExport, AUDIT_MODES, attentionRequired, buildHumanDecisionsByFile, enrichTopHeavyEvaluation, createAuditPaths, executeAudit, formatQualityAuditCliResult, parseAuditMode, parseAuditScope, parseCoverageDuplicationOptions, runQualityAudit, runQualityProfile, serialize, buildQualityFileIndex, readOfflineQualityRun, readQualityIndexZipEntries, DUPLICATION_SCOPES, attachDuplicationBaselines, captureDuplicationBaselines, qualifyQualityFinding, parseQualitySelectors, acquireRetentionLock, beginActiveAudit, createQualityProjectionPaths, endActiveAudit, listFlatQualityProjectionArtifacts, releaseRetentionLock, retainQualityAuditArtifacts, writeNewFileWithWriter, sha, stableSnapshot, removedAuditMetadata, assertNoRemovedAuditMetadata, temporaryQualityRoot, tempRoot, readProjectionIndex, readQualityArtifacts, emptyComparison, fixtureResult, duplicationScopedFixture, fixtureDocumentation, complexityEngineResult, cycleEngineResult, qualityAudits, qualityFixtureManifest, writeFlatQualityRun, writeRecentQualityRuns, seedQualityRetention, retainAfterRecentRuns, writeCompleteAllQualityRun, writeLegacyQualityRun, snapshotShaFiles, runDocumentationQualityFixture };
