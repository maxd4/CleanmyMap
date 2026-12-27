import * as support from "./quality-file-index.test-support.mjs";
const { assert, crypto, fs, os, path, test, buildArchitectureCouplingProjection, buildQualityFileIndex, buildQualityFileIndexMarkdown, filterCoverageZoneCatalog, generateCoverageZoneCatalog, generateQualityFileIndex, readOfflineQualityRun, createAuditPaths, listFlatQualityProjectionArtifacts, resolveArchitectureEdge, stableId, sha, runId, fileA, fileB, testFile, dataFile, architectureProjectionFixture, tempRoot, reports, manifests, aggregateManifest, structureReport, buildRun, documentationReport, writeRun, decisionTriageFixtureRun, criticalTriageCandidate } = support;

test("écarte les structures fournies périmées sans contaminer les compteurs ni le Markdown", () => {
  const run = buildRun();
  run.aggregateManifest.scope = "all";
  run.aggregateReport.scope = "all";
  const architecture = architectureProjectionFixture();
  const staleFolder = {
    path: "apps/web/src/stale-structure",
    files: { direct: 30, recursive: 31 },
    concentration: { directFileShare: "96%" },
    functionalGroups: ["api", "ui"],
    signalFamilies: ["DIRECT_CONCENTRATION", "FUNCTIONAL_GROUPS"],
    imports: { outgoing: 2, incoming: 1 },
    review: { recommendation: "REVIEW_STRUCTURE" },
  };
  const staleCases = [
    { label: "SHA", candidate: structureReport("all", { auditedHead: "d".repeat(40) }) },
    { label: "runId", candidate: structureReport("all", { runId: "stale-run" }) },
  ];

  for (const { label, candidate } of staleCases) {
    candidate.foldersRequiringReview = [staleFolder];
    candidate.summary = { foldersMeasured: 1, foldersRequiringReview: 1, descriptiveSignals: 2 };
    const index = buildQualityFileIndex({ run, architecture: { ...architecture, structure: candidate } });
    const markdown = buildQualityFileIndexMarkdown(index);

    assert.equal(index.architecture.structure, undefined, `${label} structure must be rejected`);
    assert.equal(index.globalCounts.structureFoldersRequiringReview, 0);
    assert.equal(index.globalCounts.structureDescriptiveSignals, 0);
    assert.doesNotMatch(markdown, /stale-structure/);
    assert.match(markdown, /Dossiers avec revue concordante : \*\*NOT_MEASURED\*\*/);
  }

  const wrongScope = structureReport("web", { foldersRequiringReview: [staleFolder] });
  assert.throws(
    () => buildQualityFileIndex({ run, architecture: { ...architecture, structure: wrongScope } }),
    /scope architecture\.structure/,
  );
});

test("projette uniquement la structure valide fournie ou archivée pour le run exact", () => {
  const run = buildRun();
  run.aggregateManifest.scope = "all";
  run.aggregateReport.scope = "all";
  const architecture = architectureProjectionFixture();
  const validFolder = {
    path: "apps/web/src/valid-structure",
    files: { direct: 18, recursive: 22 },
    concentration: { directFileShare: "80%" },
    functionalGroups: ["domain", "ui"],
    signalFamilies: ["DIRECT_CONCENTRATION", "FUNCTIONAL_GROUPS"],
    imports: { outgoing: 3, incoming: 2 },
    review: { recommendation: "REVIEW_STRUCTURE" },
  };
  const valid = structureReport("all", {
    foldersRequiringReview: [validFolder],
    summary: { foldersMeasured: 1, foldersRequiringReview: 1, descriptiveSignals: 2 },
  });

  const suppliedIndex = buildQualityFileIndex({ run, architecture: { ...architecture, structure: valid } });
  assert.deepEqual(suppliedIndex.architecture.structure, valid);
  assert.equal(suppliedIndex.globalCounts.structureFoldersRequiringReview, 1);
  assert.match(buildQualityFileIndexMarkdown(suppliedIndex), /valid-structure/);

  const archived = structureReport("all", {
    foldersRequiringReview: [{ ...validFolder, path: "apps/web/src/archived-structure" }],
    summary: { foldersMeasured: 1, foldersRequiringReview: 1, descriptiveSignals: 2 },
  });
  run.reports.structure = archived;
  const archivedIndex = buildQualityFileIndex({ run, architecture });
  assert.deepEqual(archivedIndex.architecture.structure, archived);
  assert.match(buildQualityFileIndexMarkdown(archivedIndex), /archived-structure/);

  delete run.reports.structure;
  const absentIndex = buildQualityFileIndex({ run, architecture });
  assert.equal(absentIndex.architecture.structure, undefined);
  assert.equal(absentIndex.globalCounts.structureFoldersRequiringReview, 0);
  assert.equal(absentIndex.globalCounts.structureDescriptiveSignals, 0);
  assert.doesNotMatch(buildQualityFileIndexMarkdown(absentIndex), /archived-structure|valid-structure/);
});

test("projette une comparaison historique exacte dans l'index et le triage sans changer le verdict", () => {
  const current = buildRun();
  current.reports.complexity.metrics = [
    { metric: "complexity", path: fileA, functionIdentity: "named:fixture#1", value: 12, line: 5, functionStartLine: 5, functionEndLine: 20 },
    { metric: "functionLength", path: fileA, functionIdentity: "named:fixture#1", value: 50, line: 5, functionStartLine: 5, functionEndLine: 20 },
  ];
  current.reports.maintainability = {
    schemaVersion: 1,
    kind: "quality-maintainability",
    status: "PASS",
    measurementStatus: "MEASURED_NOT_RATCHETED",
    readProvenance: "COMMITTED_SNAPSHOT",
    engine: { name: "eslint-plugin-sonarjs", version: "3.0.0", eslint: "9.0.0" },
    sourceRoots: ["scripts"],
    rules: { "sonarjs/cognitive-complexity": { thresholdTarget: 15 } },
    policy: { controlFlowStructure: "descriptive" },
    metrics: [{ metric: "cognitiveComplexity", path: fileA, functionIdentity: "named:fixture#1", function: "fixture", value: 18, line: 5, functionStartLine: 5, functionEndLine: 20 }],
    findings: [{ category: "local-maintainability", ruleId: "sonarjs/no-collapsible-if", file: fileA, functionIdentity: "named:fixture#1", line: 9 }],
    controlFlowProfiles: [{ status: "PRESENT", path: fileA, functionIdentity: "named:fixture#1", functionStartLine: 5, functionEndLine: 20, decisionPoints: 5, maxDecisionNestingDepth: 2, nestedDecisionCount: 1, busiestSubtree: { decisionPoints: 3 }, decisionSubtrees: [{ index: 0, kind: "IfStatement", decisionPoints: 3 }] }],
    maintainabilityStatuses: [{ path: fileA, status: "PRESENT", reason: null }],
    summary: { findingsByRule: {} },
  };
  const previous = structuredClone(current);
  previous.auditedSha = "d".repeat(40);
  previous.runId = "previous-projection-run";
  previous.reports.complexity.metrics[0].value = 8;
  previous.reports.complexity.metrics[1].value = 44;
  previous.reports.maintainability.metrics[0].value = 12;
  previous.reports.maintainability.findings = [];
  previous.manifests.maintainability = { readProvenance: "COMMITTED_SNAPSHOT", status: "PASS" };
  current.manifests.maintainability = { readProvenance: "COMMITTED_SNAPSHOT", status: "PASS" };

  const index = buildQualityFileIndex({ run: current, previousRun: previous, comparisonRequested: true, mode: "OFFLINE" });
  assert.equal(index.source.initialStatus, "FAIL");
  assert.equal(index.comparison.state, "PRESENT");
  assert.equal(index.comparison.summary.functionsChanged, 1);
  assert.equal(index.triage.decision.historicalComparison.candidates.length, 1);
  assert.equal(index.triage.decision.historicalComparison.candidates[0].priority, "REVIEW_REQUIRED");
  assert.match(buildQualityFileIndexMarkdown(index), /Comparaison historique non bloquante/);
  assert.match(buildQualityFileIndexMarkdown(index), /named:fixture#1/);
});

test("projette la couverture MJS et conserve NOT_MEASURED pour un parseur invalide", () => {
  const run = buildRun();
  const mjsFile = "scripts/reports/fixture.mjs";
  const invalidFile = "scripts/reports/invalid.mjs";
  run.reports.complexity.metrics.push(
    { metric: "complexity", path: mjsFile, functionIdentity: "named:fixture#1", value: 12, line: 2, functionStartLine: 2, functionEndLine: 5 },
    { metric: "functionLength", path: mjsFile, functionIdentity: "named:fixture#1", value: 8, line: 2, functionStartLine: 2, functionEndLine: 5 },
  );
  run.reports.maintainability = {
    status: "FAIL",
    measurementStatus: "MEASUREMENT_FAILED",
    summary: { findingsByRule: {}, filesMeasured: 1, filesNotMeasured: 1 },
    metrics: [{
      category: "cognitive-complexity",
      metric: "cognitiveComplexity",
      path: mjsFile,
      functionIdentity: "named:fixture#1",
      function: "named:fixture",
      line: 2,
      functionStartLine: 2,
      functionEndLine: 5,
      value: 18,
      thresholdTarget: 15,
    }],
    controlFlowProfiles: [{
      status: "PRESENT",
      path: mjsFile,
      functionIdentity: "named:fixture#1",
      line: 2,
      functionStartLine: 2,
      functionEndLine: 5,
      decisionPoints: 1,
      nestedDecisionCount: 0,
      decisionKinds: { if: 1 },
      decisionSubtrees: [],
      busiestSubtree: null,
    }],
    controlFlowStatuses: [
      { path: mjsFile, status: "PRESENT", reason: null },
      { path: invalidFile, status: "NOT_MEASURED", reason: "PARSER_FAILED" },
    ],
    maintainabilityStatuses: [
      { path: mjsFile, status: "PRESENT", reason: null },
      { path: invalidFile, status: "NOT_MEASURED", reason: "PARSER_FAILED" },
    ],
    findings: [],
    diagnostics: [{ file: invalidFile, message: "Parsing error: Unexpected token", severity: "error" }],
  };

  const index = buildQualityFileIndex({ run, mode: "ALL" });
  const measured = index.files.find((file) => file.path === mjsFile);
  const invalid = index.files.find((file) => file.path === invalidFile);
  assert.equal(measured.metrics.cognitiveComplexity.state, "PRESENT");
  assert.equal(measured.metrics.controlFlowStructure.state, "PRESENT");
  assert.equal(invalid.metrics.cognitiveComplexity.state, "NOT_MEASURED");
  assert.equal(invalid.metrics.controlFlowStructure.state, "NOT_MEASURED");
  assert.equal(index.audits.maintainability.filesNotMeasured, 1);
  assert.equal(index.triage.functions.candidates.some((candidate) => candidate.path === mjsFile), true);
});

test("projette séparément TYPE_SAFETY et ASYNC_SAFETY par fichier", () => {
  const run = buildRun();
  run.reports["type-safety"] = {
    status: "FAIL",
    kind: "quality-type-safety",
    measurementStatus: "MEASURED_NOT_RATCHETED",
    coverage: [{ workspace: "mobile", effectiveCoverage: "TYPED", filesMeasured: 2, scopedFilePaths: [fileA, fileB], measuredFilePaths: [fileA, fileB] }],
    diagnostics: [],
    findings: [
      { family: "TYPE_SAFETY", ruleId: "@typescript-eslint/no-unsafe-call", file: fileA, line: 7, column: 3, message: "unsafe call", status: "HISTORICAL" },
      { family: "ASYNC_SAFETY", ruleId: "@typescript-eslint/no-misused-promises", file: fileB, line: 8, column: 5, message: "misused promise", status: "HISTORICAL" },
    ],
    summary: { filesInScope: 2, filesMeasured: 2, filesWithTypedCoverage: 2, findingsByFamily: { TYPE_SAFETY: 1, ASYNC_SAFETY: 1 }, findingsByRule: { "@typescript-eslint/no-unsafe-call": 1, "@typescript-eslint/no-misused-promises": 1 } },
  };
  const index = buildQualityFileIndex({ run, mode: "ALL" });
  const indexedA = index.files.find((file) => file.path === fileA);
  const indexedB = index.files.find((file) => file.path === fileB);
  assert.equal(index.globalCounts.typeSafetyFindings, 1);
  assert.equal(index.globalCounts.asyncSafetyFindings, 1);
  assert.equal(indexedA.findings.typeSafety.state, "PRESENT");
  assert.equal(indexedA.findings.asyncSafety.state, "NONE");
  assert.equal(indexedB.findings.asyncSafety.state, "PRESENT");
  assert.ok(index.auditCategories.some((category) => category.id === "type-safety"));
  assert.ok(index.auditCategories.some((category) => category.id === "async-safety"));
  assert.match(buildQualityFileIndexMarkdown(index), /TYPE_SAFETY/);
  assert.match(buildQualityFileIndexMarkdown(index), /ASYNC_SAFETY/);
});

test("distingue les fichiers Mobile mesurés des fichiers Web incompatibles", () => {
  const run = buildRun();
  const mobileFile = "apps/mobile/src/clean.ts";
  const webFile = "apps/web/src/unmeasured.ts";
  run.reports["type-safety"] = {
    status: "FAIL",
    kind: "quality-type-safety",
    measurementStatus: "MEASUREMENT_FAILED",
    coverage: [
      { workspace: "web", effectiveCoverage: "UNSUPPORTED_CONFIGURATION", scopedFilePaths: [webFile], measuredFilePaths: [] },
      { workspace: "mobile", effectiveCoverage: "TYPED", scopedFilePaths: [mobileFile], measuredFilePaths: [mobileFile] },
    ],
    diagnostics: [{ code: "UNSUPPORTED_TYPESCRIPT_VERSION" }],
    findings: [],
    summary: { filesInScope: 2, filesMeasured: 1, filesWithTypedCoverage: 1, measuredFilePaths: [mobileFile], findingsByFamily: { TYPE_SAFETY: 0, ASYNC_SAFETY: 0 }, findingsByRule: {} },
  };
  const index = buildQualityFileIndex({ run, mode: "ALL" });
  const indexedMobile = index.files.find((file) => file.path === mobileFile);
  const indexedWeb = index.files.find((file) => file.path === webFile);
  assert.equal(indexedMobile.metrics.typeSafety.state, "NONE");
  assert.equal(indexedMobile.metrics.asyncSafety.state, "NONE");
  assert.equal(indexedMobile.findings.typeSafety.state, "NONE");
  assert.equal(indexedMobile.findings.asyncSafety.state, "NONE");
  assert.equal(indexedWeb.metrics.typeSafety.state, "NOT_MEASURED");
  assert.equal(indexedWeb.findings.typeSafety.state, "NOT_MEASURED");
  assert.match(indexedWeb.findings.typeSafety.detail, /UNSUPPORTED_CONFIGURATION/);
  assert.equal(index.audits.typeSafety.coverage[0].scopedFilePaths.length, 1);
});

test("conserve PARSER_FAILED par fichier sans déduire NONE", () => {
  const run = buildRun();
  const failedFile = "apps/mobile/src/parser-failed.ts";
  run.reports["type-safety"] = {
    status: "FAIL",
    kind: "quality-type-safety",
    measurementStatus: "MEASUREMENT_FAILED",
    coverage: [{
      workspace: "mobile",
      effectiveCoverage: "TYPED",
      scopedFilePaths: [failedFile],
      measuredFilePaths: [],
      failedFilePaths: [failedFile],
      notMeasuredFileReasons: { [failedFile]: "PARSER_FAILED" },
    }],
    diagnostics: [{ code: "PARSER_FAILED", file: failedFile }],
    findings: [],
    summary: { filesInScope: 1, filesMeasured: 0, filesWithTypedCoverage: 0, filesFailed: 1, findingsByFamily: { TYPE_SAFETY: 0, ASYNC_SAFETY: 0 }, findingsByRule: {} },
  };
  const index = buildQualityFileIndex({ run, mode: "ALL" });
  const indexed = index.files.find((file) => file.path === failedFile);
  assert.equal(indexed.metrics.typeSafety.state, "NOT_MEASURED");
  assert.equal(indexed.metrics.asyncSafety.state, "NOT_MEASURED");
  assert.equal(indexed.findings.typeSafety.state, "NOT_MEASURED");
  assert.match(indexed.findings.typeSafety.detail, /PARSER_FAILED/);
});

test("ne déduit aucune couverture par fichier pour un ancien rapport sans inventaire", () => {
  const run = buildRun();
  run.reports["type-safety"] = {
    status: "PASS",
    kind: "quality-type-safety",
    measurementStatus: "MEASURED_NOT_RATCHETED",
    coverage: [{ workspace: "mobile", effectiveCoverage: "TYPED", filesMeasured: 1 }],
    diagnostics: [],
    findings: [{ family: "TYPE_SAFETY", ruleId: "@typescript-eslint/no-unsafe-call", file: fileA, line: 4, column: 2, message: "historical" }],
    summary: { filesInScope: 1, filesMeasured: 1, filesWithTypedCoverage: 1, findingsByFamily: { TYPE_SAFETY: 1, ASYNC_SAFETY: 0 }, findingsByRule: { "@typescript-eslint/no-unsafe-call": 1 } },
  };
  const index = buildQualityFileIndex({ run, mode: "ALL" });
  const indexed = index.files.find((file) => file.path === fileA);
  assert.equal(indexed.metrics.typeSafety.state, "NOT_MEASURED");
  assert.equal(indexed.findings.typeSafety.state, "NOT_MEASURED");
  assert.match(indexed.findings.typeSafety.detail, /inventaire/);
});

test("projette les hotspots par fichier et la testabilité par domaine sans inventer de correspondance", () => {
  const run = buildRun();
  run.reports.hotspots = {
    status: "PASS",
    kind: "quality-hotspots",
    measurementStatus: "MEASURED",
    methodology: { historyWindowDays: 180, substantiveChangeMinimumLines: 20, highActivityDescriptiveMinimumCommits: 5 },
    summary: { trackedFilesExamined: 3, filesReported: 1, filesMeasured: 1, highActivityFiles: 1, hotspotCandidates: 1, structuralDebtFiles: 1, regressionRecurrence: "NOT_MEASURED" },
    structuralDebtAvailability: { state: "COMPLETE", availableReports: ["complexity"], missingReports: [], invalidReports: [] },
    files: [{
      file: fileA,
      activity: { commits: 6, substantiveChanges: 2, addedLines: 100, deletedLines: 40, highActivity: true },
      structuralDebt: { state: "PRESENT", signals: ["complexity"], signalCount: 1 },
      hotspotCandidate: true,
      severity: "informational",
      regressionRecurrence: { state: "NOT_MEASURED" },
      provenance: { history: "COMMITTED_SNAPSHOT", debt: "QUALITY_AUDIT_RESULTS" },
    }],
    diagnostics: [],
  };
  run.reports.testability = {
    status: "PASS",
    kind: "quality-testability",
    measurementStatus: "MEASURED",
    summary: { domainsMeasured: 1, criticalDomainsWithoutSufficientEvidence: 1 },
    domains: [{
      domain: "api",
      module: "api",
      runtimeFiles: 2,
      testFiles: 1,
      testPresence: { state: "PRESENT", runtimeFilesWithoutDirectAssociation: 1 },
      coverage: { state: "NOT_MEASURED", reason: "COVERAGE_NOT_MEASURED" },
      mutation: { state: "NOT_MEASURED", reason: "MUTATION_REPORT_MISSING" },
      criticalEvidence: "NOT_MEASURED",
    }],
    diagnostics: [{ code: "MUTATION_REPORT_MISSING" }],
  };
  const architecture = {
    state: "PRESENT",
    files: [{ path: fileA, metrics: { fanIn: { runtime: 2 }, fanOut: { runtime: 3 } } }],
    domains: [],
    boundary: { state: "PRESENT", blocking: [], current: [] },
  };
  const index = buildQualityFileIndex({ run, architecture, mode: "ALL" });
  const indexedA = index.files.find((file) => file.path === fileA);

  assert.equal(indexedA.metrics.hotspots.state, "PRESENT");
  assert.equal(indexedA.metrics.hotspots.items[0].currentMetrics.state, "REFERENCED");
  assert.equal(indexedA.metrics.hotspots.items[0].currentMetrics.counts.cyclomaticComplexity, 1);
  assert.equal(indexedA.metrics.complexity.items.filter((metric) => metric.metric === "complexity").length, 1);
  assert.ok(indexedA.metrics.hotspots.items[0].debtAccumulation.categories.includes("complexity"));
  assert.equal(indexedA.findings.hotspots.state, "PRESENT");
  assert.equal(index.audits.testability.measuredDomains, 1);
  assert.equal(index.audits.testability.criticalDomainsWithoutSufficientEvidence, 1);
  assert.equal(index.audits.hotspots.trackedFilesExamined, 3);
  assert.equal(index.audits.hotspots.filesReported, 1);
  assert.equal(index.audits.hotspots.findingCounts.structuralDebtFiles, 1);
  assert.equal(index.audits.hotspots.structuralDebtAvailability.state, "COMPLETE");
  assert.ok(index.auditCategories.some((category) => category.id === "hotspots"));
  assert.ok(index.auditCategories.some((category) => category.id === "testability:api"));
  const markdown = buildQualityFileIndexMarkdown(index);
  assert.match(markdown, /## HOTSPOTS/);
  assert.match(markdown, /## TESTABILITY/);
  assert.match(markdown, /\| Hotspots \| Testabilité \|/);
  assert.match(markdown, /Fichiers suivis examinés/);
});

test("projette la maintenabilité documentaire dans les fichiers et le domain index", () => {
  const run = buildRun();
  run.documentation = documentationReport();
  const index = buildQualityFileIndex({ run, mode: "ALL" });
  const document = index.files.find((file) => file.path === "README.md");

  assert.equal(index.audits.documentation.state, "PRESENT");
  assert.equal(index.globalCounts.documentationFiles, 1);
  assert.equal(document.metrics.documentation.items[0].largestSection.lines, 1_200);
  assert.equal(document.findings.documentation.state, "PRESENT");
  assert.equal(index.documentationDomains.items[0].id, "root");
  assert.equal(index.documentationDomains.items[0].levels.REVIEW_REQUIRED, 1);
  assert.match(buildQualityFileIndexMarkdown(index), /DOCUMENTATION MAINTAINABILITY/);
  assert.match(buildQualityFileIndexMarkdown(index), /DOCUMENTATION DOMAIN INDEX/);
});

test("projette les revues de contrats critiques sans créer de gate", () => {
  const run = buildRun();
  run.documentation = documentationReport();
  run.documentation.contractReviews = [
    {
      path: "apps/web/supabase/migrations/001_rpc.sql",
      kind: "PRIVILEGED_RPC",
      symbol: "secure_rpc",
      symbols: ["secure_rpc"],
      responsibility: "RPC privilégiée et frontière serveur/PostgreSQL",
      status: "REVIEW_REQUIRED",
      reasons: ["MISSING_TESTS"],
      documentsExamined: [{ path: "documentation/rpc.md", lifecycle: { statuses: ["CURRENT"], source: "EXPLICIT_MARKER" }, attributions: [{ matchKind: "SOURCE_PATH", value: "apps/web/supabase/migrations/001_rpc.sql", line: 4 }], invalidReferences: [] }],
      evidence: { codePath: "apps/web/supabase/migrations/001_rpc.sql", codeSymbol: "secure_rpc", responsibility: "RPC privilégiée et frontière serveur/PostgreSQL", privilege: { status: "PRIVILEGED", evidence: [{ path: "apps/web/supabase/migrations/001_rpc.sql", line: 5, type: "SECURITY_DEFINER" }] }, dimensions: { permissions: true, tests: false }, dimensionProofs: { permissions: [{ documentPath: "documentation/rpc.md", line: 6, section: "RPC", excerpt: "Permissions : service_role." }] } },
    },
    {
      path: "apps/web/src/lib/rpc-client.ts",
      kind: "RPC_CONSUMER",
      symbols: ["loadLookup"],
      rpcNames: ["public_lookup"],
      responsibility: "consommation RPC sans preuve du privilège effectif",
      status: "NOT_MEASURED",
      reasons: ["RPC_CALLER_DOES_NOT_ESTABLISH_PRIVILEGE"],
      documentsExamined: [],
      evidence: { codePath: "apps/web/src/lib/rpc-client.ts", privilege: { status: "UNESTABLISHED", evidence: [] }, dimensions: {}, dimensionProofs: {} },
    },
    {
      path: "apps/web/supabase/migrations/002_public_rpc.sql",
      kind: "RPC_PUBLIC",
      symbol: "public_lookup",
      symbols: ["public_lookup"],
      responsibility: "RPC explicitement accessible au rôle public ou anon",
      status: "DOCUMENTED",
      reasons: [],
      documentsExamined: [{ path: "documentation/rpc/public.md", lifecycle: { statuses: ["CURRENT"], source: "EXPLICIT_MARKER" }, attributions: [{ matchKind: "SOURCE_SYMBOL", value: "public_lookup", line: 7 }], invalidReferences: [] }],
      evidence: { codePath: "apps/web/supabase/migrations/002_public_rpc.sql", codeSymbol: "public_lookup", privilege: { status: "PUBLIC", evidence: [] }, dimensions: {}, dimensionProofs: {} },
    },
  ];
  run.documentation.contractInventory = {
    sqlMigrations: { status: "VERSIONED_SOURCE_HISTORY_MEASURED", runtimePresence: "NOT_MEASURED", runtimeReason: "NO_POSTGRES_CATALOG_EVIDENCE_MATCHING_AUDITED_SHA" },
    excludedCandidateSources: { status: "MEASURED_EXCLUDED_FROM_RUNTIME_DISCOVERY", items: [{ path: "documentation/specs/empreinte-ia/CANDIDATS_LOT_21/apps/web/src/lib/test.ts", reason: "CANDIDATE_TREE_IS_NOT_RUNTIME_SOURCE" }] },
  };
  const index = buildQualityFileIndex({ run, mode: "ALL" });
  const codeFile = index.files.find((file) => file.path === "apps/web/supabase/migrations/001_rpc.sql");
  const markdown = buildQualityFileIndexMarkdown(index);

  assert.equal(index.audits.documentation.contractReviews[0].status, "REVIEW_REQUIRED");
  assert.equal(index.audits.documentation.contractReviews[0].evidence.privilege.status, "PRIVILEGED");
  assert.equal(index.audits.documentation.contractReviews[0].documentsExamined[0].attributions[0].line, 4);
  assert.equal(index.globalCounts.documentationCriticalContracts, 3);
  assert.equal(index.globalCounts.documentationDocumentedContracts, 1);
  assert.equal(index.globalCounts.documentationReviewRequiredContracts, 1);
  assert.equal(index.globalCounts.documentationNotMeasuredContracts, 1);
  assert.equal(codeFile.findings.documentation.state, "PRESENT");
  assert.equal(codeFile.findings.documentation.items[0].type, "documentation-contract-review");
  assert.match(markdown, /Contrats critiques et traçabilité documentaire/);
  assert.match(markdown, /apps\/web\/supabase\/migrations\/001_rpc\.sql/);
  assert.match(markdown, /documentation\/rpc\.md:L4 \(SOURCE_PATH\)/);
  assert.match(markdown, /documentation\/rpc\.md:L6 \(RPC\)/);
  assert.match(markdown, /MISSING_TESTS/);
  assert.equal(index.audits.documentation.contractInventory.sqlMigrations.runtimePresence, "NOT_MEASURED");
  assert.equal(index.audits.documentation.contractInventory.excludedCandidateSources.items.length, 1);
  assert.match(markdown, /Présence PostgreSQL : NOT_MEASURED/);
  assert.match(markdown, /Candidats non intégrés exclus du runtime : 1/);
  assert.match(markdown, /Tests code \/ documentation/);
});

test("projette le couplage architectural par fichier et domaine sans confondre les types ni les tests", () => {
  const architecture = architectureProjectionFixture();
  assert.deepEqual(architecture, architectureProjectionFixture());
  const entry = architecture.files.find((file) => file.path.endsWith("components/entry.tsx"));
  const testFile = architecture.files.find((file) => file.path.endsWith("components/entry.test.tsx"));
  const domain = architecture.domains.find((item) => item.id === "architecture:domain");

  assert.deepEqual(entry.metrics.fanOut, { runtime: 2, typeOnly: 0, tests: 0 });
  assert.deepEqual(entry.metrics.fanIn, { runtime: 0, typeOnly: 0, tests: 0 });
  assert.deepEqual(testFile.metrics.fanOut, { runtime: 0, typeOnly: 0, tests: 1 });
  assert.equal(entry.relations.dependencies.map((id) => resolveArchitectureEdge(architecture, id)).find((relation) => relation.to.endsWith("supabase/adapter.ts"))?.specifier, "./adapter");
  assert.equal(entry.findings.boundaryViolations.state, "PRESENT");
  assert.equal(entry.findings.unresolvedInternal.state, "PRESENT");
  assert.equal(architecture.boundary.blockingStatus, "FAIL");
  assert.deepEqual(domain.metrics, {
    layers: ["domain"], files: 1, runtimeFanIn: 1, runtimeFanOut: 0,
    typeOnlyFanIn: 0, typeOnlyFanOut: 0, testFanIn: 1, testFanOut: 0,
  });
});
