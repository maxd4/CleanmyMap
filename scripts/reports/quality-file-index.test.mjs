import * as support from "./quality-file-index.test-support.mjs";
const { assert, crypto, fs, os, path, test, buildArchitectureCouplingProjection, buildQualityFileIndex, buildQualityFileIndexMarkdown, filterCoverageZoneCatalog, generateCoverageZoneCatalog, generateQualityFileIndex, readOfflineQualityRun, createAuditPaths, listFlatQualityProjectionArtifacts, resolveArchitectureEdge, stableId, sha, runId, fileA, fileB, testFile, dataFile, architectureProjectionFixture, tempRoot, reports, manifests, aggregateManifest, structureReport, buildRun, documentationReport, writeRun, decisionTriageFixtureRun, criticalTriageCandidate } = support;

test("le catalogue ciblé réutilise inventaire, graphe et couverture sans lire un run quality complet", () => {
  const file = "apps/web/src/components/actions/action.ts";
  const catalog = generateCoverageZoneCatalog({
    candidateSha: sha,
    scope: "web",
    inventoryBuilder: () => [file],
    architectureBuilder: () => ({
      state: "PRESENT", gitSha: sha,
      provenance: { gitRef: sha, verified: true },
      graphSummary: { unresolvedInternalImports: 0 },
      files: [{ path: file, relations: { dependencies: [{ from: file, to: "apps/web/src/components/actions/action.test.ts", kind: "static", sourceKind: "test" }], dependents: [] } }],
      domains: [{ domain: "components/actions", files: [file] }],
    }),
    coverageBuilder: () => ({
      auditedSha: sha,
      measurementStatus: "MEASURED",
      scopes: [{ scope: "web", state: "MEASURED", provenance: { auditedSha: sha, evidenceState: "VERIFIED" }, files: [{
        path: file, state: "MEASURED", metrics: { statements: { covered: 1, total: 2, pct: 50 }, branches: { covered: 0, total: 0, pct: null }, functions: { covered: 1, total: 1, pct: 100 }, lines: { covered: 1, total: 2, pct: 50 } },
        provenance: { auditedSha: sha, evidenceState: "VERIFIED" },
      }] }],
    }),
  });
  assert.equal(catalog.candidateSha, sha);
  assert.equal(catalog.provenance.architecture.gitSha, sha);
  assert.equal(catalog.provenance.inventory.files, 1);
  assert.equal(catalog.zones.length, 1);
  assert.equal(catalog.zones[0].id, "web:components:actions");
  assert.equal(catalog.zones[0].files[0].state, "PARTIAL");
  assert.equal(catalog.zones[0].files[0].tests[0].path, "apps/web/src/components/actions/action.test.ts");
});

test("le catalogue indique chaque métrique indisponible sans fabriquer de mesure", () => {
  const file = "apps/web/src/components/actions/unmeasured.ts";
  const catalog = generateCoverageZoneCatalog({
    candidateSha: sha,
    inventoryBuilder: () => [file],
    architectureBuilder: () => ({ state: "PRESENT", gitSha: sha, provenance: { gitRef: sha, verified: true }, graphSummary: { unresolvedInternalImports: 0 }, files: [{ path: file, relations: { dependencies: [], dependents: [] } }], domains: [{ domain: "components/actions", files: [file] }] }),
    coverageBuilder: () => ({ auditedSha: sha, measurementStatus: "NOT_MEASURED", scopes: [] }),
  });
  const metrics = catalog.zones[0].files[0].deficits;
  assert.ok(Object.values(metrics).every((metric) => metric.pct === null && metric.deficitPct === null));
  assert.equal(catalog.zones[0].files[0].state, "UNMEASURED");
  assert.equal(catalog.zones[0].files[0].provenance.evidenceState, "NO_FRESH_COVERAGE_REPORT");
});

test("un catalogue autonome est filtrable pour la sélection d'une seule zone", () => {
  const first = { id: "web:lib:backpressure", runtime: "web", domain: "lib", subdomain: "backpressure", files: [{ path: "apps/web/src/lib/backpressure/index.ts", instrumentable: true, state: "UNMEASURED" }] };
  const second = { id: "web:lib:formatters", runtime: "web", domain: "lib", subdomain: "formatters", files: [{ path: "apps/web/src/lib/formatters/score.ts", instrumentable: true, state: "UNMEASURED" }] };
  const result = filterCoverageZoneCatalog({ kind: "cleanmymap-coverage-zone-catalog", candidateSha: sha, zones: [first, second], contractGroups: [] }, { zone: first.id });
  assert.deepEqual(result.zones, [first]);
  assert.deepEqual(result.summary, { zones: 1, files: 1, measuredFiles: 0, unmeasuredFiles: 1, outOfInstrumentationFiles: 0 });
});

test("construit un index exhaustif sans confondre complexity et functionLength", () => {
  const index = buildQualityFileIndex({ run: buildRun(), mode: "OFFLINE" });
  const indexedA = index.files.find((file) => file.path === fileA);
  const indexedB = index.files.find((file) => file.path === fileB);

  assert.equal(index.source.provenance, "MIXED");
  assert.equal(index.correlation.state, "PRESENT");
  assert.equal(indexedA.findings.complexity.state, "PRESENT");
  assert.equal(indexedA.findings.functionLength.state, "PRESENT");
  assert.equal(indexedB.findings.functionLength.state, "NOT_MEASURED");
  assert.equal(index.audits.topHeavy.initialVerdict.evaluation.counts.reviewRatchetViolations, 0);
  assert.equal(index.audits.topHeavy.derivedReevaluation.counts.reviewRatchetViolations, 1);
  const topHeavyFindings = indexedA.findings.topHeavy.items;
  assert.equal(topHeavyFindings.filter((finding) => finding.provenance === "INITIAL").length, 0);
  assert.equal(topHeavyFindings.filter((finding) => finding.provenance === "DERIVED" && finding.type === "reviewRatchetViolations").length, 1);
  assert.equal(topHeavyFindings.find((finding) => finding.provenance === "DERIVED").limits.ratified.maxLines, 600);
  assert.deepEqual(index.audits.topHeavy.findingViews, { initial: { count: 0 }, derived: { count: 2 } });
  assert.equal(index.audits.duplication.fingerprints.length, 1);
  assert.deepEqual(index.audits.duplication.fingerprints[0].occurrences[0], {
    occurrenceA: { path: fileA, startLine: 12, endLine: 15 },
    occurrenceB: { path: fileB, startLine: 22, endLine: 25 },
  });
  assert.equal(index.audits.cycles.cycles.length, 1);
  assert.equal(index.candidateGroups.length, 2);
  assert.ok(index.auditCategories.some((category) => category.id === "top-heavy"));
  assert.equal(index.functionalDomains.state, "NOT_MEASURED");
  assert.deepEqual(index.files.find((file) => file.path === fileA).functionalDomains, []);
  assert.equal(index.domains, undefined);
  assert.match(buildQualityFileIndexMarkdown(index), /verdict initial et réévaluation dérivée/);
  assert.equal(index.audits.documentation.state, "NOT_MEASURED");
  assert.equal(index.audits.documentation.reason, "HISTORICAL_ABSENCE");
  assert.equal(index.documentationDomains.state, "NOT_MEASURED");
  assert.equal(index.documentationDomains.reason, "HISTORICAL_ABSENCE");
});

test("préserve l'identifiant historique d'un cycle indépendant de la casse et de la permutation", () => {
  const expectedId = "27ae585ac6925adce9b659b5";
  const buildCycleIndex = (cycleFiles) => {
    const run = buildRun();
    run.reports.cycles = {
      status: "PASS",
      cycleObjects: [{ files: cycleFiles, edges: [] }],
      comparison: { added: [], stale: [] },
    };
    return buildQualityFileIndex({ run, mode: "OFFLINE" });
  };

  const first = buildCycleIndex(["A.ts", "a.ts"]);
  const permuted = buildCycleIndex(["a.ts", "A.ts"]);
  assert.equal(stableId("cycle", ["A.ts", "a.ts"]), expectedId);
  assert.equal(first.audits.cycles.cycles[0].id, expectedId);
  assert.equal(permuted.audits.cycles.cycles[0].id, expectedId);
});

test("projette un triage borné sans inventer une décision architecturale", () => {
  const run = buildRun();
  run.reports["top-heavy"].rows.push(
    { file: testFile, kind: "test", lines: 1_100, bytes: 60_000, generated: false },
    { file: dataFile, kind: "data/config", lines: 1_600, bytes: 90_000, generated: false },
  );
  run.documentation = documentationReport();
  const current = { ...run.documentation.documents[0], path: "documentation/current.md", lifecycle: { statuses: ["CURRENT"], source: "EXPLICIT" }, lines: 1_600, level: "ARCHITECTURE_REVIEW" };
  const historical = { ...run.documentation.documents[0], path: "documentation/history.md", lifecycle: { statuses: ["HISTORY"], source: "EXPLICIT" }, lines: 1_400, level: "REVIEW_REQUIRED" };
  run.documentation.documents = [current, historical];
  run.documentation.ranking = [current, historical];
  run.documentation.summary = { trackedDocuments: 2, surveillance: 0, reviewRequired: 1, architectureReview: 1, invalidReferences: 0 };

  const index = buildQualityFileIndex({ run, mode: "ALL" });
  const markdown = buildQualityFileIndexMarkdown(index);

  assert.equal(index.triage.code.candidates.length, 2);
  assert.equal(index.triage.code.candidates[0].path, dataFile);
  assert.equal(index.triage.tests.candidates.length, 1);
  assert.equal(index.triage.tests.candidates[0].path, testFile);
  assert.equal(index.triage.functions.candidates.length, 1);
  assert.ok(index.triage.documentation.currentPlan.some((candidate) => candidate.path === "documentation/current.md"));
  assert.ok(index.triage.documentation.historyAudit.some((candidate) => candidate.path === "documentation/history.md"));
  assert.equal(new Set(index.triage.code.candidates.map((candidate) => candidate.path)).size, index.triage.code.candidates.length);
  assert.equal(new Set(index.triage.functions.candidates.map((candidate) => candidate.path)).size, index.triage.functions.candidates.length);
  assert.equal(new Set(index.triage.documentation.candidates.map((candidate) => candidate.path)).size, index.triage.documentation.candidates.length);
  assert.equal(index.triage.code.candidates[0].decision, "NOT_RECORDED_IN_QUALITY_INDEX");
  assert.ok(!JSON.stringify(index.triage).includes("MONOLITH"));
  const execStart = markdown.indexOf("## Synthèse exécutive");
  const execEnd = markdown.indexOf("<!-- END_EXECUTIVE_SUMMARY -->");
  assert.ok(execStart >= 0 && execEnd > execStart);
  assert.ok(execEnd - execStart < 20_000, "executive summary must remain under 5000 estimated tokens");
  assert.match(markdown, /## Synthèse de triage/);
  assert.ok(markdown.indexOf("### 1. Code") < markdown.indexOf("### 2. Tests"));
  assert.ok(markdown.indexOf("### 2. Tests") < markdown.indexOf("### 3. Documentation"));
  assert.ok(markdown.indexOf("### 3. Documentation") < markdown.indexOf("### 4. Fonctions"));
  assert.match(markdown, /#### CURRENT \/ PLAN/);
  assert.match(markdown, /#### HISTORY \/ AUDIT/);
  assert.match(markdown, /NOT_RECORDED_IN_QUALITY_INDEX/);
  assert.match(markdown, /FILE INDEX/);
});

test("conserve l'absence de mesure et la preuve périmée dans le triage des fonctions", () => {
  const run = buildRun();
  run.reports.complexity = { error: { code: "COMPLEXITY_UNAVAILABLE", message: "fixture" } };
  const index = buildQualityFileIndex({ run, mode: "OFFLINE" });
  assert.equal(index.triage.functions.state, "NOT_MEASURED");
  assert.equal(index.triage.functions.candidates.length, 0);

  const staleRun = buildRun();
  staleRun.reports.complexity.result.stale = [{ metric: "complexity", path: fileA, value: 22, type: "stale" }];
  const staleIndex = buildQualityFileIndex({ run: staleRun, mode: "OFFLINE" });
  assert.equal(staleIndex.triage.functions.state, "PRESENT");
  assert.equal(staleIndex.triage.functions.staleEvidenceCount, 1);
  assert.equal(staleIndex.files.find((file) => file.path === fileA).findings.complexity.state, "PRESENT");
});

test("classe les gains, la prudence et les groupes sans double comptage", () => {
  const { run, uiFile, authzFile } = decisionTriageFixtureRun();
  const index = buildQualityFileIndex({ run, mode: "ALL" });
  const decision = index.triage.decision;
  const duplication = decision.candidates.filter((candidate) => candidate.auditCategory === "duplication");
  const shared = duplication.find((candidate) => candidate.evidence.group?.fingerprint === "fp-shared");
  const second = duplication.find((candidate) => candidate.evidence.group?.fingerprint === "fp-second");
  const authz = duplication.find((candidate) => candidate.evidence.group?.fingerprint === "fp-authz");
  const quick = decision.views.quickWins.find((candidate) => candidate.files.includes(uiFile));

  assert.equal(duplication.length, 3);
  assert.equal(shared.evidence.group.occurrencePairs, 2);
  assert.deepEqual(shared.evidence.group.uniqueFiles, [fileA, fileB]);
  assert.equal(shared.evidence.group.distinctLinesAcrossFiles, 14);
  assert.equal(shared.benefitPotential.measures.occurrencePairs, 2);
  assert.equal(shared.benefitPotential.measures.distinctLinesAcrossFiles, 14);
  assert.equal(shared.benefitPotential.level, "HIGH");
  assert.notEqual(shared.id, second.id);
  assert.equal(second.humanDecision, "KEEP_INTENTIONAL");
  assert.equal(second.recommendation, "KEEP_JUSTIFIED");
  assert.equal(authz.prudence.level, "R4");
  assert.equal(authz.validationEffort, "REINFORCED");
  assert.ok(authz.prudence.participants.some((participant) => participant.file === uiFile && participant.level === "R2"));
  assert.ok(authz.prudence.participants.some((participant) => participant.file === authzFile && participant.level === "R4"));
  assert.ok(authz.prudence.level === "R4" && decision.views.reinforcedReview.some((candidate) => candidate.id === authz.id));
  assert.ok(quick);
  assert.equal(quick.proposedPriority, "P1");
  assert.equal(quick.effort.level, "APPARENTLY_LIMITED");
  assert.equal(quick.confidence, "HIGH");
  assert.match(buildQualityFileIndexMarkdown(index), /Gains rapides et maîtrisés/);
  assert.match(buildQualityFileIndexMarkdown(index), /Corrections importantes sous revue renforcée/);
});

test("sépare les preuves manquantes, la complexité sensible et les cycles suspendus", () => {
  const { run, authzFile } = decisionTriageFixtureRun();
  const index = buildQualityFileIndex({ run, mode: "OFFLINE" });
  const decision = index.triage.decision;
  const complexAuthz = decision.candidates.find((candidate) => candidate.auditCategory === "complexity" && candidate.files.includes(authzFile));
  const stale = decision.candidates.find((candidate) => candidate.auditCategory === "complexity" && candidate.evidence.finding?.type === "stale");
  const cycleCandidates = decision.candidates.filter((candidate) => candidate.auditCategory === "cycles");

  assert.equal(index.audits.cycles.state, "SKIPPED_BY_POLICY");
  assert.equal(index.audits.cycles.status, "SKIPPED_BY_POLICY");
  assert.equal(cycleCandidates.filter((candidate) => candidate.sourceKind === "group").length, 0);
  assert.ok(cycleCandidates.some((candidate) => candidate.sourceKind === "measurement-gap" && candidate.proposedPriority === "REVIEW_REQUIRED"));
  assert.equal(complexAuthz.prudence.level, "R4");
  assert.equal(complexAuthz.recommendation, "REVIEW_FIRST");
  assert.equal(complexAuthz.proposedPriority, "P2");
  assert.ok(complexAuthz.validations.some((validation) => /renforcée|sécurité/i.test(validation)));
  assert.equal(stale.evidence.state, "STALE_EVIDENCE");
  assert.equal(stale.proposedPriority, "REVIEW_REQUIRED");
  assert.equal(stale.effort.level, "NOT_ESTIMABLE");
  assert.equal(stale.validationEffort, "NOT_ESTIMABLE");
  assert.ok(stale.gaps.some((gap) => /périmée/i.test(gap)));

  const historicalIndex = buildQualityFileIndex({ run: buildRun(), mode: "OFFLINE" });
  assert.equal(historicalIndex.triage.decision.source.auditedHead, sha);
  assert.equal(historicalIndex.triage.decision.source.runId, runId);
  assert.ok(historicalIndex.triage.decision.candidates.some((candidate) => candidate.sourceKind === "measurement-gap"));
});

test("conserve l'identité du run et un ordre décisionnel reproductible", () => {
  const { run } = decisionTriageFixtureRun();
  const first = buildQualityFileIndex({ run, mode: "ALL" });
  const second = buildQualityFileIndex({ run, mode: "ALL" });

  assert.equal(first.schemaVersion, 10);
  assert.equal(first.triage.decision.source.auditedHead, sha);
  assert.equal(first.triage.decision.source.runId, runId);
  assert.deepEqual(first.triage.decision, second.triage.decision);
  assert.deepEqual(JSON.parse(JSON.stringify(first.triage.decision)), first.triage.decision);
  assert.equal(first.source.initialStatus, "FAIL");
  assert.equal(first.audits.complexity.status, "FAIL");
  assert.equal(first.audits.duplication.status, "FAIL");
  assert.equal(first.audits.cycles.status, "SKIPPED_BY_POLICY");
  assert.equal(first.triage.decision.candidates.every((candidate) => candidate.rank >= 1), true);
});

test("n'attribue jamais P0 à une présence textuelle ou à un champ non structuré", () => {
  const cases = [
    { confirmed: false, critical: false },
    { message: "not confirmed" },
    { message: "critical risk not established" },
    {},
    { confirmed: true, critical: false },
    { criticality: { defectConfirmed: true, criticalityConfirmed: true, attributedTo: "security-review" } },
  ];

  for (const finding of cases) {
    const candidate = criticalTriageCandidate(finding);
    assert.ok(candidate, `finding candidate missing for ${JSON.stringify(finding)}`);
    assert.equal(candidate.prudence.level, "R4");
    assert.notEqual(candidate.proposedPriority, "P0");
    assert.equal(candidate.proposedPriority, "P2");
  }
});

test("projette la couverture détaillée et ses branches sans la confondre avec les gates", () => {
  const run = buildRun();
  run.reports.coverage = {
    schemaVersion: 1,
    kind: "quality-coverage-insights",
    status: "PASS",
    blocking: false,
    measurementStatus: "MEASURED",
    thresholds: { coverageWarningPct: 80, duplicationWarningPct: 3 },
    scopes: [{
      scope: "web",
      state: "MEASURED",
      metrics: {
        statements: { covered: 8, total: 10, uncovered: 2, pct: 80, state: "MEASURED", source: "summary" },
        branches: { covered: 1, total: 2, uncovered: 1, pct: 50, state: "MEASURED", source: "summary" },
        functions: { covered: 2, total: 2, uncovered: 0, pct: 100, state: "MEASURED", source: "summary" },
        lines: { covered: 8, total: 10, uncovered: 2, pct: 80, state: "MEASURED", source: "summary" },
      },
      warnings: [{ code: "COVERAGE_BELOW_TARGET", metric: "branches", value: 50, threshold: 80, severity: "WARNING" }],
      files: [{ scope: "web", path: fileA, metrics: { branches: { pct: 50, state: "MEASURED" } }, uncoveredBranches: 1, uncoveredBranchLines: [12], priority: "HIGH", provenance: { state: "MEASURED" } }],
      diagnostics: [],
      decisionPoints: [],
    }],
    duplication: { state: "NOT_MEASURED", scopes: [], warnings: [], diagnostics: [] },
    warnings: [{ code: "COVERAGE_BELOW_TARGET", metric: "branches", value: 50, threshold: 80, severity: "WARNING" }],
    diagnostics: [],
    summary: { scopes: 1, scopesMeasured: 1, warnings: 1, diagnosticCount: 0, topUncoveredBranchFiles: [], elapsedMs: 1 },
    attentionRequired: true,
  };
  run.manifests.coverage = { schemaVersion: 1, audit: "coverage", runId, auditedHead: sha, originMain: sha, baselineStable: true, worktreeClean: true, readProvenance: "MIXED", reproducible: false, resultClass: "INFORMATIVE", status: "PASS", attentionRequired: true, generatedAt: "2026-10-21T20:00:00.000Z" };
  const index = buildQualityFileIndex({ run, mode: "OFFLINE" });
  const indexed = index.files.find((file) => file.path === fileA);
  assert.equal(index.audits.coverage.state, "PRESENT");
  assert.equal(indexed.findings.coverage.state, "PRESENT");
  assert.equal(indexed.findings.coverage.items[0].uncoveredBranches, 1);
  assert.equal(indexed.metrics.coverage.items[0].metrics.branches.pct, 50);
  assert.equal(index.source.sourceReports.some((entry) => entry.audit === "coverage"), true);
});

test("projette la complexité cognitive et les défauts locaux avec leurs relations", () => {
  const run = buildRun();
  run.reports.maintainability = {
    status: "PASS",
    measurementStatus: "MEASURED_NOT_RATCHETED",
    summary: { findingsByRule: { "sonarjs/no-redundant-boolean": 1 } },
    rules: { "sonarjs/cognitive-complexity": { thresholdTarget: 15 } },
    metrics: [{
      category: "cognitive-complexity",
      metric: "cognitiveComplexity",
      path: fileA,
      functionIdentity: "named:fixture#1",
      function: "named:fixture",
      line: 5,
      functionStartLine: 5,
      functionEndLine: 20,
      value: 18,
      thresholdTarget: 15,
      relation: {
        status: "PRESENT",
        cyclomaticComplexity: { value: 12, category: "runtime/services/orchestration", line: 5 },
        functionLength: { value: 44, category: "runtime/services/orchestration", line: 5 },
      },
    }],
    findings: [{
      category: "local-maintainability",
      ruleId: "sonarjs/no-redundant-boolean",
      file: fileA,
      functionIdentity: "named:fixture#1",
      line: 9,
      column: 7,
      endLine: 9,
      endColumn: 11,
      message: "fixture finding",
      severity: "warning",
      measure: { kind: "redundant boolean literal" },
      relation: { status: "PRESENT", cyclomaticComplexity: { value: 12 }, functionLength: { value: 44 } },
    }],
    diagnostics: [],
  };
  const index = buildQualityFileIndex({ run, mode: "ALL" });
  const indexedA = index.files.find((file) => file.path === fileA);

  assert.equal(indexedA.metrics.cognitiveComplexity.items[0].value, 18);
  assert.equal(indexedA.findings.cognitiveComplexity.state, "PRESENT");
  assert.equal(indexedA.findings.localMaintainability.state, "PRESENT");
  assert.deepEqual(indexedA.findings.cognitiveComplexity.items[0].relation.functionLength, { value: 44, category: "runtime/services/orchestration", line: 5 });
  assert.equal(index.auditCategories.some((category) => category.id === "cognitive-complexity"), true);
  assert.equal(index.auditCategories.some((category) => category.id === "local-maintainability"), true);
});

test("projette la structure AST, sa relation aux métriques existantes et les signaux cumulés sans créer de finding", () => {
  const run = buildRun();
  run.reports.complexity.metrics = [
    { metric: "complexity", path: fileA, functionIdentity: "named:fixture#1", value: 12, line: 5, functionStartLine: 5, functionEndLine: 20, category: "runtime/services/orchestration" },
    { metric: "functionLength", path: fileA, functionIdentity: "named:fixture#1", value: 44, line: 5, functionStartLine: 5, functionEndLine: 20, category: "runtime/services/orchestration" },
  ];
  run.reports.maintainability = {
    status: "PASS",
    measurementStatus: "MEASURED_NOT_RATCHETED",
    summary: { findingsByRule: {} },
    metrics: [{ category: "cognitive-complexity", metric: "cognitiveComplexity", path: fileA, functionIdentity: "named:fixture#1", function: "named:fixture", line: 5, functionStartLine: 5, functionEndLine: 20, value: 18, thresholdTarget: 15 }],
    controlFlowProfiles: [{
      status: "PRESENT",
      path: fileA,
      functionIdentity: "named:fixture#1",
      functionStartLine: 5,
      functionEndLine: 20,
      line: 5,
      decisionPoints: 5,
      maxDecisionNestingDepth: 3,
      nestedDecisionCount: 2,
      decisionKinds: { if: 3, "&&": 1, ternary: 1 },
      decisionSubtrees: [{ index: 0, kind: "IfStatement", line: 6, endLine: 15, decisionPoints: 5, maxDecisionNestingDepth: 3, nestedDecisionCount: 2, decisionKinds: { if: 3, "&&": 1, ternary: 1 }, locations: [] }],
      busiestSubtree: { index: 0, kind: "IfStatement", line: 6, endLine: 15, decisionPoints: 5 },
    }],
    findings: [],
    diagnostics: [],
  };
  const index = buildQualityFileIndex({ run, mode: "ALL" });
  const indexed = index.files.find((file) => file.path === fileA);
  const profile = indexed.metrics.controlFlowStructure.items[0];

  assert.equal(indexed.metrics.controlFlowStructure.state, "PRESENT");
  assert.equal(profile.decisionPoints, 5);
  assert.deepEqual(profile.relation.cyclomaticComplexity, { value: 12, category: "runtime/services/orchestration", line: 5 });
  assert.deepEqual(profile.relation.functionLength, { value: 44, category: "runtime/services/orchestration", line: 5 });
  assert.deepEqual(profile.relation.cognitiveComplexity, { value: 18, line: 5, thresholdTarget: 15 });
  assert.equal(indexed.findings.localMaintainability.state, "NONE");
  assert.equal(index.triage.functions.candidates.length, 1);
  assert.deepEqual(index.triage.functions.candidates[0].functionSignals[0].signals, ["complexity", "functionLength", "cognitiveComplexity", "controlFlowStructure"]);
  assert.match(buildQualityFileIndexMarkdown(index), /FUNCTION CONTROL-FLOW STRUCTURE/);
  assert.match(buildQualityFileIndexMarkdown(index), /named:fixture#1/);
});

test("refuse une projection structurelle dont le scope diverge du run agrégé", () => {
  const run = buildRun();
  run.aggregateManifest.scope = "all";
  run.aggregateReport.scope = "all";
  run.reports.structure = structureReport("all");
  run.manifests.structure = {
    schemaVersion: 1,
    audit: "structure",
    runId,
    auditedHead: sha,
    originMain: sha,
    readProvenance: "WORKTREE_LIVE",
    status: "PASS",
    attentionRequired: false,
    scope: "all",
  };
  run.aggregateReport.audits.push({ audit: "structure", status: "PASS" });

  const root = tempRoot();
  try {
    writeRun(root, run);
    const offline = readOfflineQualityRun({ root, auditedSha: sha, runId });
    assert.equal(offline.reports.structure.scope, "all");

    const mismatched = JSON.parse(fs.readFileSync(path.join(root, "artifacts", "quality-audits", sha, `structure--${runId}--report.json`), "utf8"));
    mismatched.scope = "web";
    const manifestPath = path.join(root, "artifacts", "quality-audits", sha, `structure--${runId}--manifest.json`);
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    manifest.scope = "web";
    fs.writeFileSync(path.join(root, "artifacts", "quality-audits", sha, `structure--${runId}--report.json`), `${JSON.stringify(mismatched)}\n`);
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest)}\n`);
    assert.throws(() => readOfflineQualityRun({ root, auditedSha: sha, runId }), /scope du run/);

    assert.throws(() => buildQualityFileIndex({ run, architecture: { structure: structureReport("web") } }), /scope architecture\.structure/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("le Quality Index affiche les preuves structurelles et les décisions comme annotations", () => {
  const run = buildRun();
  run.aggregateManifest.scope = "all";
  run.aggregateReport.scope = "all";
  const folder = {
    path: "apps/web/src/components/example",
    files: { direct: 12, recursive: 16 },
    subfolders: { direct: 2 },
    concentration: { directFileShare: 0.75 },
    functionalGroups: [],
    signalFamilies: ["shape", "coupling"],
    imports: { outgoing: 4, incoming: 1, externalOutgoing: 4, externalIncoming: 1 },
    review: {
      recommendation: "REVIEW_STRUCTURE",
      reason: "shape + graph concordent sur les mesures citées",
      proof: {
        measured: { directFiles: 12, recursiveFiles: 16, imports: { internalRecursive: 3, internalShare: 0.428571, targetAreas: ["web/lib/actions"], dependencyClusters: [{}, {}] } },
        unproven: ["Les mesures ne prouvent pas des responsabilités métier distinctes."],
      },
    },
    humanDecision: {
      classification: "KEEP_COHESIVE_OWNER",
      reviewedSha: "d".repeat(40),
      reviewedScope: "all",
      reviewedSameSha: false,
      justification: "owner partagé observable",
      reexaminationCondition: "réexaminer si les responsabilités changent",
      source: "documentation/development/quality-structure-decisions.md",
      sourceLine: 40,
      annotationOnly: true,
    },
  };
  run.reports.structure = structureReport("all", { folders: [folder], foldersRequiringReview: [folder], summary: { foldersMeasured: 1, foldersRequiringReview: 1, descriptiveSignals: 2, humanDecisionAnnotations: 1 } });
  run.manifests.structure = { schemaVersion: 1, audit: "structure", runId, auditedHead: sha, originMain: sha, readProvenance: "WORKTREE_LIVE", reproducible: true, resultClass: "REPRODUCIBLE", status: "PASS", attentionRequired: false };

  const index = buildQualityFileIndex({ run });
  const markdown = buildQualityFileIndexMarkdown(index);

  assert.equal(index.architecture.structure.folders[0].humanDecision.annotationOnly, true);
  assert.match(markdown, /preuve et éléments non prouvés/i);
  assert.match(markdown, /sous-dossiers directs avec source incluse/i);
  assert.match(markdown, /12 \/ 2 \/ 16/);
  assert.match(markdown, /shape \+ graph concordent/);
  assert.match(markdown, /KEEP_COHESIVE_OWNER/);
  assert.match(markdown, /annotation/);
  assert.match(markdown, /NOT_MEASURED/);
});
