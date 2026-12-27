import assert from "node:assert/strict";

import crypto from "node:crypto";

import fs from "node:fs";

import os from "node:os";

import path from "node:path";

import test from "node:test";

import {
  buildArchitectureCouplingProjection,
  buildQualityFileIndex,
  buildQualityFileIndexMarkdown,
  filterCoverageZoneCatalog,
  generateCoverageZoneCatalog,
  generateQualityFileIndex,
  readOfflineQualityRun,
} from "./quality-file-index.mjs";

import { createAuditPaths, listFlatQualityProjectionArtifacts } from "../audits/quality-audit-storage.mjs";

import { resolveArchitectureEdge } from "./quality-index-architecture.mjs";

import { stableId } from "./quality-index-primitives.mjs";

const sha = "c".repeat(40);

const runId = "projection-run";

const fileA = "apps/web/src/a.ts";

const fileB = "apps/web/src/b.ts";

const testFile = "apps/web/src/a.test.ts";

const dataFile = "apps/web/src/data/config.ts";

function architectureProjectionFixture() {
  const ui = "apps/web/src/components/entry.tsx";
  const domain = "apps/web/src/lib/domain/value.ts";
  const infrastructure = "apps/web/src/lib/supabase/adapter.ts";
  const testFile = "apps/web/src/components/entry.test.tsx";
  const nodes = [
    { path: ui, domain: "components", layer: "ui", effectiveLayer: "ui", sourceKind: "runtime", clientEntry: true, clientReachable: true, serverBoundary: false, publicFacade: false, facadeOwner: null },
    { path: domain, domain: "domain", layer: "domain", effectiveLayer: "domain", sourceKind: "runtime", clientEntry: false, clientReachable: false, serverBoundary: false, publicFacade: false, facadeOwner: null },
    { path: infrastructure, domain: "supabase", layer: "infrastructure", effectiveLayer: "infrastructure", sourceKind: "runtime", clientEntry: false, clientReachable: false, serverBoundary: false, publicFacade: true, facadeOwner: "apps/web/src/lib/supabase" },
    { path: testFile, domain: "components", layer: "test", effectiveLayer: "test", sourceKind: "test", clientEntry: false, clientReachable: false, serverBoundary: false, publicFacade: false, facadeOwner: null },
  ];
  const edge = (from, to, kind, sourceKind, line, flags = {}) => ({
    from, to, kind, sourceKind, form: "import", specifier: `./${path.basename(to, path.extname(to))}`, line,
    fromDomain: nodes.find((node) => node.path === from).domain,
    toDomain: nodes.find((node) => node.path === to).domain,
    fromLayer: nodes.find((node) => node.path === from).layer,
    toLayer: nodes.find((node) => node.path === to).layer,
    fromEffectiveLayer: nodes.find((node) => node.path === from).effectiveLayer,
    toEffectiveLayer: nodes.find((node) => node.path === to).effectiveLayer,
    crossDomain: true,
    targetsPublicFacade: false,
    importsOwnFacade: false,
    uiToInfrastructure: false,
    domainToUi: false,
    invertedLayer: false,
    ...flags,
  });
  const edges = [
    edge(ui, domain, "runtime", "runtime", 4, { crossDomain: true }),
    edge(ui, infrastructure, "runtime", "runtime", 5, { crossDomain: true, targetsPublicFacade: true, uiToInfrastructure: true }),
    edge(testFile, domain, "type-only", "test", 2, { crossDomain: true }),
  ];
  const graph = {
    gitSha: sha,
    provenance: { gitRef: sha, measuredSource: "git", verified: true },
    nodes,
    edges,
    summary: { files: nodes.length, imports: edges.length, unresolvedInternalImports: 1, crossDomainImports: 3, uiToInfrastructure: 1 },
    findings: { unresolvedInternal: [{ from: ui, specifier: "@/missing", line: 8 }] },
    domains: [
      { domain: "components", layers: ["ui", "test"], files: 2, runtimeFanIn: 0, runtimeFanOut: 2, typeOnlyFanIn: 0, typeOnlyFanOut: 0, testFanIn: 0, testFanOut: 1 },
      { domain: "domain", layers: ["domain"], files: 1, runtimeFanIn: 1, runtimeFanOut: 0, typeOnlyFanIn: 0, typeOnlyFanOut: 0, testFanIn: 1, testFanOut: 0 },
      { domain: "supabase", layers: ["infrastructure"], files: 1, runtimeFanIn: 1, runtimeFanOut: 0, typeOnlyFanIn: 0, typeOnlyFanOut: 0, testFanIn: 0, testFanOut: 0 },
    ],
  };
  const violation = { id: "boundary-1", signature: "UI_TO_INFRASTRUCTURE|fixture", rule: "UI_TO_INFRASTRUCTURE", from: ui, to: infrastructure, kind: "runtime", sourceKind: "runtime", specifier: "./adapter", line: 5 };
  return buildArchitectureCouplingProjection({ graph, boundary: { status: "FAIL", currentViolations: [violation], newViolations: [violation], reintroduced: [], staleExceptions: [], invalidExceptions: [] } });
}

function tempRoot() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-quality-index-"));
}

function reports() {
  return {
    "top-heavy": {
      status: "PASS",
      rows: [{ file: fileA, kind: "runtime", lines: 610, bytes: 46_000, generated: false }],
      baseline: { allowed: [], review: [{ path: fileA, maxLines: 600, maxBytes: 45 * 1024, status: "IMPROVED" }] },
      evaluation: { blockingFindings: [], reviewRatchetViolations: [] },
    },
    complexity: {
      status: "FAIL",
      metrics: [
        { metric: "complexity", path: fileA, value: 22, line: 5, endLine: 5 },
        { metric: "functionLength", path: fileA, value: 31, line: 10, endLine: 40 },
        { metric: "complexity", path: fileB, value: 4, line: 3, endLine: 3 },
      ],
      result: {
        failures: [{ metric: "complexity", path: fileA, value: 22, line: 5 }],
        reviews: [{ metric: "functionLength", path: fileA, value: 31, line: 10, endLine: 40 }],
        improvements: [],
        stale: [],
      },
    },
    "dead-code": {
      status: "FAIL",
      currentFindings: [{ file: fileA, type: "export", name: "unusedExport" }],
      baseline: { findings: [] },
      justifications: { justifications: [] },
      comparison: {
        currentCount: 1,
        newFindings: [{ file: fileA, type: "export", name: "unusedExport" }],
        historicalActionableFindings: [],
        keepJustifiedFindings: [],
        resolvedFindings: [],
        staleKeepJustifications: [],
      },
    },
    duplication: {
      status: "FAIL",
      results: [{
        scopeName: "runtime",
        metrics: { clones: 1, duplicatedLines: 4, duplicatedTokens: 20, newClones: 1 },
        fingerprints: ["fp-shared"],
        occurrences: [{
          fingerprint: "fp-shared",
          occurrenceA: { path: fileA, startLine: 12, endLine: 15 },
          occurrenceB: { path: fileB, startLine: 22, endLine: 25 },
        }],
      }],
      justificationReport: { classifications: {}, classificationCounts: {} },
    },
    cycles: {
      status: "FAIL",
      cycleObjects: [{ files: [fileA, fileB], edges: [[fileA, fileB], [fileB, fileA]] }],
      comparison: { added: [], stale: [] },
    },
  };
}

function manifests() {
  return Object.fromEntries(["dead-code", "duplication", "top-heavy", "complexity", "cycles"].map((audit) => [audit, {
    schemaVersion: 1,
    audit,
    runId,
    auditedHead: sha,
    originMain: sha,
    baselineStable: true,
    worktreeClean: true,
    readProvenance: audit === "top-heavy" ? "COMMITTED_SNAPSHOT" : "WORKTREE_LIVE",
    reproducible: true,
    resultClass: "REPRODUCIBLE",
    status: reports()[audit].status,
    attentionRequired: reports()[audit].status === "FAIL",
    generatedAt: "2026-10-21T20:00:00.000Z",
  }]));
}

function aggregateManifest() {
  return {
    schemaVersion: 1,
    audit: "all",
    runId,
    auditedHead: sha,
    originMain: sha,
    baselineStable: true,
    worktreeClean: true,
    readProvenance: "MIXED",
    reproducible: true,
    resultClass: "REPRODUCIBLE",
    status: "FAIL",
    attentionRequired: true,
    generatedAt: "2026-10-21T20:00:00.000Z",
  };
}

function structureReport(scope = "all", overrides = {}) {
  return {
    kind: "quality-structure",
    status: "PASS",
    auditedHead: overrides.auditedHead ?? sha,
    runId: overrides.runId ?? runId,
    scope,
    folders: overrides.folders ?? [],
    foldersRequiringReview: overrides.foldersRequiringReview ?? [],
    summary: { foldersMeasured: 0, foldersRequiringReview: 0, descriptiveSignals: 0, ...overrides.summary },
    diagnostics: overrides.diagnostics ?? [],
  };
}

function buildRun() {
  const auditReports = reports();
  return {
    auditedSha: sha,
    runId,
    reports: auditReports,
    manifests: manifests(),
    aggregateManifest: aggregateManifest(),
    aggregateReport: { audits: Object.keys(auditReports).map((audit) => ({ audit, status: manifests()[audit].status })) },
    provenance: "MIXED",
  };
}

function documentationReport() {
  const document = {
    path: "README.md",
    domain: "root",
    lifecycle: { statuses: [], source: "NOT_STATED" },
    lines: 1_200,
    bytes: 24_000,
    headingCount: 4,
    maxHeadingDepth: 3,
    sections: [{ title: "Guide", depth: 1, startLine: 1, endLine: 1_200, lines: 1_200 }],
    largestSection: { title: "Guide", depth: 1, startLine: 1, endLine: 1_200, lines: 1_200 },
    internalLinks: { count: 2, items: [], invalid: [] },
    level: "REVIEW_REQUIRED",
  };
  return {
    schemaVersion: 1,
    kind: "documentation-maintainability",
    status: "PASS",
    attentionRequired: true,
    auditedHead: sha,
    runId,
    provenance: "COMMITTED_SNAPSHOT",
    thresholds: { surveillance: 601, reviewRequired: 1_001, architectureReview: 1_501 },
    documents: [document],
    ranking: [document],
    contractInventory: {
      sqlMigrations: {
        status: "VERSIONED_SOURCE_HISTORY_MEASURED",
        runtimePresence: "NOT_MEASURED",
        runtimeReason: "NO_POSTGRES_CATALOG_EVIDENCE_MATCHING_AUDITED_SHA",
        occurrences: [{ path: "apps/web/supabase/migrations/001_test.sql", line: 1, operation: "CREATE", symbol: "test_rpc" }],
      },
      excludedCandidateSources: {
        status: "MEASURED_EXCLUDED_FROM_RUNTIME_DISCOVERY",
        items: [{ path: "documentation/specs/empreinte-ia/CANDIDATS_LOT_21/apps/web/src/lib/test.ts", reason: "CANDIDATE_TREE_IS_NOT_RUNTIME_SOURCE" }],
      },
    },
    summary: { trackedDocuments: 1, surveillance: 0, reviewRequired: 1, architectureReview: 0, invalidReferences: 0 },
  };
}

function writeRun(root, run = buildRun()) {
  const shaRoot = path.join(root, "artifacts", "quality-audits", sha);
  fs.mkdirSync(shaRoot, { recursive: true });
  for (const audit of [...Object.keys(run.reports), "all"]) {
    const paths = createAuditPaths({ root, auditedHead: sha, audit, runId });
    const manifest = audit === "all" ? run.aggregateManifest : run.manifests[audit];
    const report = audit === "all" ? run.aggregateReport : run.reports[audit];
    fs.writeFileSync(paths.manifest, `${JSON.stringify(manifest)}\n`);
    fs.writeFileSync(paths.report, `${JSON.stringify(report)}\n`);
    fs.writeFileSync(paths.summary, `# ${audit}\n`);
  }
  return run;
}

function decisionTriageFixtureRun() {
  const run = buildRun();
  const uiFile = "apps/web/src/components/triage-card.tsx";
  const authzFile = "apps/web/src/lib/authz/triage-guard.ts";
  run.reports["top-heavy"].readProvenance = "COMMITTED_SNAPSHOT";
  run.reports["top-heavy"].rows.push({ file: uiFile, kind: "runtime", lines: 610, bytes: 46_000, generated: false });
  run.reports["top-heavy"].baseline.review.push({ path: uiFile, maxLines: 600, maxBytes: 45 * 1024, status: "IMPROVED" });
  run.reports.hotspots = {
    status: "PASS",
    kind: "quality-hotspots",
    readProvenance: "COMMITTED_SNAPSHOT",
    methodology: { historyWindowDays: 180 },
    files: [{
      file: uiFile,
      activity: { commits: 6, substantiveChanges: 2, addedLines: 100, deletedLines: 20, highActivity: true },
      structuralDebt: { state: "PRESENT", signals: ["top-heavy"], signalCount: 1 },
      regressionRecurrence: { state: "NOT_MEASURED" },
      hotspotCandidate: true,
      severity: "informational",
    }],
    summary: { trackedFilesExamined: 4, filesReported: 1, highActivityFiles: 1, hotspotCandidates: 1, structuralDebtFiles: 1 },
    diagnostics: [],
  };
  run.reports.complexity.metrics.push({ metric: "complexity", path: authzFile, value: 99, line: 8, endLine: 80, functionIdentity: "authorizeTriage" });
  run.reports.complexity.result.failures.push({ metric: "complexity", path: authzFile, value: 99, line: 8, type: "failures" });
  run.reports.complexity.result.stale.push({ metric: "complexity", path: fileA, value: null, line: null, type: "stale" });
  const occurrence = (fingerprint, occurrenceA, occurrenceB) => ({ fingerprint, occurrenceA, occurrenceB });
  run.reports.duplication = {
    status: "FAIL",
    results: [{
      scopeName: "runtime",
      metrics: { clones: 4, duplicatedLines: 16, duplicatedTokens: 80, newClones: 3 },
      fingerprints: ["fp-shared", "fp-second", "fp-authz"],
      occurrences: [
        occurrence("fp-shared", { path: fileA, startLine: 12, endLine: 15 }, { path: fileB, startLine: 22, endLine: 25 }),
        occurrence("fp-shared", { path: fileA, startLine: 14, endLine: 18 }, { path: fileB, startLine: 24, endLine: 28 }),
        occurrence("fp-second", { path: fileA, startLine: 50, endLine: 53 }, { path: fileB, startLine: 60, endLine: 63 }),
        occurrence("fp-authz", { path: uiFile, startLine: 10, endLine: 14 }, { path: authzFile, startLine: 20, endLine: 24 }),
      ],
    }],
    justificationReport: {
      classifications: { KEEP_INTENTIONAL: ["runtime:fp-second"], NO_ACTION_NOISE: [] },
      classificationCounts: { KEEP_INTENTIONAL: 1, NO_ACTION_NOISE: 0 },
    },
  };
  run.reports.cycles = { status: "SKIPPED_BY_POLICY", reason: "CURRENT_POLICY", cycleObjects: [], comparison: { added: [], stale: [] } };
  return { run, uiFile, authzFile };
}

function criticalTriageCandidate(finding = {}) {
  const run = buildRun();
  const criticalPath = "apps/web/src/lib/authz/critical-triage.ts";
  const metric = { metric: "complexity", path: criticalPath, value: 99, line: 8, ...finding };
  run.reports.complexity.metrics = [metric];
  run.reports.complexity.result.failures = [{ type: "failures", ...metric }];
  const index = buildQualityFileIndex({ run, mode: "OFFLINE" });
  return index.triage.decision.candidates.find((candidate) => candidate.auditCategory === "complexity" && candidate.files.includes(criticalPath));
}

export { assert, crypto, fs, os, path, test, buildArchitectureCouplingProjection, buildQualityFileIndex, buildQualityFileIndexMarkdown, filterCoverageZoneCatalog, generateCoverageZoneCatalog, generateQualityFileIndex, readOfflineQualityRun, createAuditPaths, listFlatQualityProjectionArtifacts, resolveArchitectureEdge, stableId, sha, runId, fileA, fileB, testFile, dataFile, architectureProjectionFixture, tempRoot, reports, manifests, aggregateManifest, structureReport, buildRun, documentationReport, writeRun, decisionTriageFixtureRun, criticalTriageCandidate };
