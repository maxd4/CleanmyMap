import * as support from "./run-quality-audit.test-support.mjs";
const { assert, fs, os, path, test, execFileSync, exportAuditArchive, verifyAuditArchive, registerQualityAuditExport, AUDIT_MODES, attentionRequired, buildHumanDecisionsByFile, enrichTopHeavyEvaluation, createAuditPaths, executeAudit, formatQualityAuditCliResult, parseAuditMode, parseAuditScope, parseCoverageDuplicationOptions, runQualityAudit, runQualityProfile, serialize, buildQualityFileIndex, readOfflineQualityRun, readQualityIndexZipEntries, DUPLICATION_SCOPES, attachDuplicationBaselines, captureDuplicationBaselines, qualifyQualityFinding, parseQualitySelectors, acquireRetentionLock, beginActiveAudit, createQualityProjectionPaths, endActiveAudit, listFlatQualityProjectionArtifacts, releaseRetentionLock, retainQualityAuditArtifacts, writeNewFileWithWriter, sha, stableSnapshot, removedAuditMetadata, assertNoRemovedAuditMetadata, temporaryQualityRoot, tempRoot, readProjectionIndex, readQualityArtifacts, emptyComparison, fixtureResult, duplicationScopedFixture, fixtureDocumentation, complexityEngineResult, cycleEngineResult, qualityAudits, qualityFixtureManifest, writeFlatQualityRun, writeRecentQualityRuns, seedQualityRetention, retainAfterRecentRuns, writeCompleteAllQualityRun, writeLegacyQualityRun, snapshotShaFiles, runDocumentationQualityFixture } = support;

test("scope-integrity travels from the real runner to the offline index and rejects a mismatched report", async (t) => {
  const root = temporaryQualityRoot(t);
  const runId = "scope-roundtrip";

    const result = await runQualityAudit("all", {
      root, runId, snapshot: () => stableSnapshot,
      scopeIntegrityOptions: {
        view: { listFiles: () => ["scripts/example.mjs"], readText: () => "export const example = 1;" },
        policies: { knipWorkspaces: null },
      },
      engine: (audit, engineRoot, context) => audit === "scope-integrity"
        ? executeAudit(audit, engineRoot, context) : fixtureResult(audit),
    });
    const run = readOfflineQualityRun({ root, auditedSha: sha, runId });
    assert.equal(run.reports["scope-integrity"].files[0].path, "scripts/example.mjs");
    const index = buildQualityFileIndex({ run });
    assert.equal(index.scopeIntegrity.totalFilesEvaluated, 1);
    assert.ok(index.source.sourceReports.some((entry) => entry.audit === "scope-integrity"));
    const reportPath = createAuditPaths({ root, auditedHead: sha, audit: "scope-integrity", runId }).report;
    const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
    report.auditedSha = "b".repeat(40);
    fs.writeFileSync(reportPath, JSON.stringify(report));
    assert.throws(() => readOfflineQualityRun({ root, auditedSha: sha, runId }), /scope-integrity incohérent/);
    assert.ok(result.projectionPaths);

});

test("CLI parser accepts historical gates and auxiliary audit modes and rejects unknown input", () => {
  for (const mode of AUDIT_MODES) assert.equal(parseAuditMode([mode]), mode);
  assert.throws(() => parseAuditMode(["knip"]), /Mode d'audit inconnu/);
  assert.throws(() => parseAuditMode([]), /Usage:/);
});

test("quality audit parser keeps the shared mode and product scope separate", () => {
  assert.equal(parseAuditMode(["all", "--scope=mobile"]), "all");
  assert.equal(parseAuditScope(["all", "--scope=mobile"]), "mobile");
  assert.equal(parseAuditScope(["all"]), "all");
  assert.throws(() => parseAuditScope(["all", "--scope=desktop"]), /web\|mobile\|all/);
});

test("artifact paths are deterministic and SHA-scoped", () => {
  const paths = createAuditPaths({ root: "C:/repo", auditedHead: sha, audit: "dead-code", runId: "run-path" });
  assert.equal(paths.auditRoot, path.join("C:/repo", "artifacts/quality-audits", sha));
  assert.match(paths.report, new RegExp(`${sha}.*dead-code--run-path--report\\.json`));
});

test("ui-density standalone mode writes a non-blocking snapshot report and preserves its scope", async (t) => {
  const root = temporaryQualityRoot(t);

    const calls = [];
    const result = await runQualityAudit("ui-density", {
      root,
      runId: "run-ui-density",
      scope: "mobile",
      snapshot: () => stableSnapshot,
      engine: (audit, engineRoot, context) => executeAudit(audit, engineRoot, {
        ...context,
        uiDensityRunner: (options) => {
          calls.push(options);
          return { ...fixtureResult(audit), scope: options.scope };
        },
      }),
      now: () => "2026-11-23T00:00:00.000Z",
    });
    const entry = result.results[0];
    const report = JSON.parse(fs.readFileSync(entry.paths.report, "utf8"));
    const summary = fs.readFileSync(entry.paths.summary, "utf8");
    const manifest = JSON.parse(fs.readFileSync(entry.paths.manifest, "utf8"));
    assert.equal(result.status, "PASS");
    assert.equal(entry.attentionRequired, true);
    assert.equal(report.blocking, false);
    assert.equal(report.scope, "mobile");
    assert.equal(report.readProvenance, "COMMITTED_SNAPSHOT");
    assert.equal(manifest.readProvenance, "COMMITTED_SNAPSHOT");
    assert.match(summary, /Static text heuristics are non-blocking/);
    assert.match(summary, /Screen-reader-only text characters \(excluded from visible total\): 0/);
    assert.match(summary, /Measurement failures: 0/);
    assert.deepEqual(calls, [{ root, auditedSha: sha, scope: "mobile" }]);

});

test("a single audit writes manifest, raw report and generated summary only below the artifact root", async (t) => {
  const root = temporaryQualityRoot(t);

    const result = await runQualityAudit("dead-code", { root, runId: "run-single", snapshot: () => stableSnapshot, engine: async () => fixtureResult("dead-code"), now: () => "2026-10-04T00:00:00.000Z" });
    const auditRoot = result.results[0].paths.auditRoot;
    assert.equal(result.status, "PASS");
    assert.deepEqual(fs.readdirSync(auditRoot).sort(), ["dead-code--run-single--manifest.json", "dead-code--run-single--report.json", "dead-code--run-single--summary.md"]);
    const manifest = JSON.parse(fs.readFileSync(path.join(auditRoot, "dead-code--run-single--manifest.json"), "utf8"));
    const { contract, ...legacyManifest } = manifest;
    assert.equal(contract.candidate.sha, sha);
    assert.equal(contract.policyStatus, "PASS");
    assert.equal(contract.completeness, "PARTIAL");
    assert.ok(contract.limits.includes("MEASUREMENT_NOT_ATTESTED"));
    assert.deepEqual(legacyManifest, {
      schemaVersion: 1,
      audit: "dead-code",
      runId: "run-single",
      auditedHead: sha,
      scope: "all",
      readProvenance: "WORKTREE_LIVE",
      resultClass: "MEASURED",
      status: "PASS",
      attentionRequired: false,
      generatedAt: "2026-10-04T00:00:00.000Z",
    });
    assertNoRemovedAuditMetadata(manifest);
    assertNoRemovedAuditMetadata(JSON.parse(fs.readFileSync(path.join(auditRoot, "dead-code--run-single--report.json"), "utf8")));
    assert.doesNotMatch(fs.readFileSync(path.join(auditRoot, "dead-code--run-single--summary.md"), "utf8"), /reproducible|baselineStable|worktreeChanged|worktreeClean|initialWorktreeClean/i);
    const files = fs.readdirSync(root, { recursive: true }).map((entry) => String(entry).replaceAll("\\", "/"));
    const artifactRoot = path.resolve(root, "artifacts", "quality-audits");
    const generatedRoot = path.resolve(root, "artifacts");
    assert.ok(files.every((file) => path.resolve(root, file) === generatedRoot || path.resolve(root, file).startsWith(artifactRoot)));

});

test("all writes every gate and the aggregate as flat files for one run", async (t) => {
  const root = temporaryQualityRoot(t);

    const result = await runQualityAudit("all", {
      root,
      runId: "run-all",
      snapshot: () => stableSnapshot,
      engine: async (audit) => fixtureResult(audit),
    });
    assert.match(fs.readFileSync(result.allPaths.summary, "utf8"), /Couverture effective par scope & producteurs non mesurés/);
    const names = fs.readdirSync(path.join(root, "artifacts", "quality-audits", sha)).sort();
    assert.equal(names.length, 45);
    for (const audit of [...qualityAudits, "all"]) {
      assert.ok(names.includes(`${audit}--run-all--manifest.json`));
      assert.ok(names.includes(`${audit}--run-all--report.json`));
      assert.ok(names.includes(`${audit}--run-all--summary.md`));
    }
    assert.ok(names.includes("quality-index--run-all--index.json"));
    assert.ok(names.includes("quality-index--run-all--summary.md"));
    assert.ok(names.includes("quality-index--run-all--bundle.zip"));
    assert.deepEqual(result.projectionPaths, {
      index: path.join(root, "artifacts", "quality-audits", sha, "quality-index--run-all--index.json"),
      summary: path.join(root, "artifacts", "quality-audits", sha, "quality-index--run-all--summary.md"),
      bundle: path.join(root, "artifacts", "quality-audits", sha, "quality-index--run-all--bundle.zip"),
      shaRoot: path.join(root, "artifacts", "quality-audits", sha),
      runId: "run-all",
    });
    assert.equal(fs.statSync(result.projectionPaths.bundle).isFile(), true);
    assert.equal(result.allPaths.runRoot, result.allPaths.shaRoot);

});

test("all keeps ui-density measurement failure non-blocking for historical gates", async (t) => {
  const root = temporaryQualityRoot(t);

    const result = await runQualityAudit("all", {
      root,
      runId: "run-all-ui-density-failed",
      snapshot: () => stableSnapshot,
      engine: async (audit) => {
        if (audit === "ui-density") throw new Error("fixture parse infrastructure failure");
        return fixtureResult(audit);
      },
    });
    const uiDensity = result.results.find((entry) => entry.audit === "ui-density");
    const uiDensityReport = JSON.parse(fs.readFileSync(uiDensity.paths.report, "utf8"));
    assert.equal(result.status, "PASS");
    assert.equal(uiDensity.status, "PASS");
    assert.equal(result.attentionRequired, true);
    assert.equal(uiDensityReport.measurementStatus, "MEASUREMENT_FAILED");
    assert.equal(uiDensityReport.summary.filesInScope, 0);
    assert.equal(uiDensityReport.summary.filesNotMeasured, 0);
    assert.equal(uiDensityReport.measurementFailures, 1);
    assert.equal(attentionRequired("ui-density", uiDensityReport), true);
    assert.equal(result.projectionStatus, "PASS");
    assert.ok(fs.existsSync(uiDensity.paths.report));

});

test("all ignores unconfigured raw policy skips and preserves FAIL/PASS_WITH_GRACE priority", async () => {
  const withDuplicationGrace = async (audit) => {
    const result = fixtureResult(audit);
    if (audit !== "duplication") return result;
    return { ...result, results: [{ ...result.results[0], comparison: { status: "PASS_WITH_GRACE", failures: [] } }] };
  };
  const scenarios = [
    {
      runId: "run-status-skipped",
      expected: "NOT_MEASURED",
      engine: async (audit) => audit === "cycles" ? { ...fixtureResult("cycles"), status: "SKIPPED_BY_POLICY", gateStatus: "SKIPPED_BY_POLICY" } : fixtureResult(audit),
    },
    {
      runId: "run-status-grace",
      expected: "PASS_WITH_GRACE",
      engine: withDuplicationGrace,
    },
    {
      runId: "run-status-fail",
      expected: "FAIL",
      engine: async (audit) => audit === "cycles"
        ? { ...fixtureResult("cycles"), status: "SKIPPED_BY_POLICY", gateStatus: "SKIPPED_BY_POLICY" }
        : audit === "complexity"
          ? { ...fixtureResult("complexity"), status: "FAIL", result: { failures: [{ key: "fixture" }], reviews: [], improvements: [], stale: [] } }
          : fixtureResult(audit),
    },
  ];

  for (const scenario of scenarios) {
    const root = tempRoot();
    try {
      const result = await runQualityAudit("all", {
        root,
        runId: scenario.runId,
        snapshot: () => stableSnapshot,
        engine: scenario.engine,
      });
      const aggregateManifest = JSON.parse(fs.readFileSync(result.allPaths.manifest, "utf8"));
      const aggregateReport = JSON.parse(fs.readFileSync(result.allPaths.report, "utf8"));
      assert.equal(result.status, scenario.expected, scenario.runId);
      assert.equal(aggregateManifest.status, scenario.expected, scenario.runId);
      assert.equal(aggregateReport.status, scenario.expected, scenario.runId);
      assertNoRemovedAuditMetadata(aggregateManifest);
      assertNoRemovedAuditMetadata(aggregateReport);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
});

test("offline expose NOT_MEASURED pour un skip brut non configuré", async (t) => {
  const root = temporaryQualityRoot(t);

    const result = await runQualityAudit("all", {
      root,
      runId: "run-offline-unmeasured",
      snapshot: () => stableSnapshot,
      engine: async (audit) => audit === "cycles"
        ? { ...fixtureResult("cycles"), status: "SKIPPED_BY_POLICY", gateStatus: "SKIPPED_BY_POLICY" }
        : audit === "duplication"
          ? { status: "NOT_MEASURED", measurementStatus: "NOT_MEASURED", reason: "ATTESTED_DUPLICATION_PROOF_MISSING", results: [] }
          : fixtureResult(audit),
    });
    const offline = readOfflineQualityRun({ root, auditedSha: sha, runId: "run-offline-unmeasured" });
    assert.equal(result.status, "NOT_MEASURED");
    assert.equal(offline.reports.cycles.status, "NOT_MEASURED");
    assert.equal(offline.reports.duplication.status, "NOT_MEASURED");

});

test("all intègre la dimension documentaire dans l'agrégat, l'index et le ZIP", async (t) => {
  const root = temporaryQualityRoot(t);

    const result = await runDocumentationQualityFixture(root, "run-documentation", () => fixtureDocumentation(sha, "run-documentation"));
    const aggregate = JSON.parse(fs.readFileSync(result.allPaths.report, "utf8"));
    const index = readProjectionIndex(result);

    assert.equal(result.status, "PASS");
    assert.equal(result.results.length, 13);
    assert.equal(aggregate.documentation.kind, "documentation-maintainability");
    assert.equal(index.audits.documentation.state, "PRESENT");
    assert.equal(index.audits.uiDensity.state, "PRESENT");
    assert.equal(index.globalCounts.uiDensityReviewSignals, 2);
    assert.equal(index.source.sourceReports.some((entry) => entry.audit === "ui-density"), true);
    assert.equal(index.globalCounts.documentationFiles, 1);
    assert.equal(index.architecture.structure.auditedHead, sha);
    assert.equal(index.architecture.structure.runId, "run-documentation");
    assert.equal(index.architecture.structure.scope, "all");
    const offlineRun = readOfflineQualityRun({ root, auditedSha: sha, runId: "run-documentation" });
    const offlineIndex = buildQualityFileIndex({ run: offlineRun, mode: "OFFLINE" });
    assert.deepEqual(offlineIndex.architecture.structure, index.architecture.structure);
    assert.equal(offlineIndex.audits.uiDensity.state, "PRESENT");
    assert.equal(offlineIndex.architecture.state, "NOT_MEASURED");
    assert.equal(fs.statSync(result.projectionPaths.bundle).isFile(), true);

});

test("un échec documentaire reste NOT_MEASURED sans modifier le verdict des cinq moteurs", async (t) => {
  const root = temporaryQualityRoot(t);

    const result = await runDocumentationQualityFixture(root, "run-documentation-failure", () => { throw new Error("documentation fixture failure"); });
    const index = readProjectionIndex(result);

    assert.equal(result.status, "PASS");
    assert.equal(result.results.length, 13);
    assert.equal(result.documentation.status, "NOT_MEASURED");
    assert.equal(result.documentation.reason, "MEASUREMENT_FAILED");
    assert.equal(result.documentation.error.message, "documentation fixture failure");
    assert.equal(result.projectionStatus, "PASS");
    assert.equal(index.audits.documentation.state, "NOT_MEASURED");
    assert.equal(index.audits.documentation.reason, "MEASUREMENT_FAILED");
    assert.equal(index.source.documentation.reason, "MEASUREMENT_FAILED");
    assert.match(fs.readFileSync(result.projectionPaths.summary, "utf8"), /documentation-maintainability/);

});

test("all enrichit l'index avec la projection architecturale du même SHA/run", async (t) => {
  const root = temporaryQualityRoot(t);

    const architecture = {
      state: "PRESENT",
      gitSha: sha,
      graphSummary: { imports: 2, unresolvedInternalImports: 0 },
      files: [{
        path: "apps/web/src/fixture.ts",
        domain: "fixture",
        metrics: { fanIn: { runtime: 0, typeOnly: 0, tests: 0 }, fanOut: { runtime: 1, typeOnly: 0, tests: 0 }, totalFanIn: 0, totalFanOut: 1 },
        findings: { crossDomainImports: { state: "NONE" }, layerCrossings: { state: "NONE" }, boundaryViolations: { state: "NONE" }, unresolvedInternal: { state: "NONE" } },
        relations: { dependencies: [], dependents: [], crossDomainImports: [], layerCrossings: [] },
      }],
      domains: [{ id: "architecture:fixture", domain: "fixture", responsibility: "fixture", files: ["apps/web/src/fixture.ts"], metrics: { runtimeFanIn: 0, runtimeFanOut: 1, typeOnlyFanIn: 0, typeOnlyFanOut: 0, testFanIn: 0, testFanOut: 0 } }],
      boundary: { state: "PRESENT", blocking: [], current: [], blockingStatus: "PASS" },
    };
    const result = await runQualityAudit("all", {
      root,
      runId: "run-architecture",
      snapshot: () => stableSnapshot,
      engine: async (audit) => fixtureResult(audit),
      architectureBuilder: () => architecture,
    });
    const index = readProjectionIndex(result);
    assert.equal(index.auditedHead, sha);
    assert.equal(index.runId, "run-architecture");
    assert.equal(index.architecture.state, "PRESENT");
    assert.equal(index.globalCounts.architectureFiles, 1);
    assert.equal(index.files.find((file) => file.path.endsWith("fixture.ts")).metrics.architecture.state, "PRESENT");
    assert.deepEqual(index.functionalDomains.items.find((domain) => domain.id === "architecture:fixture"), {
      id: "architecture:fixture",
      responsibility: "fixture",
      files: ["apps/web/src/fixture.ts"],
      findingIds: [],
      qualityFindingIds: [],
      boundaryViolationIds: [],
      blockingBoundaryViolationIds: [],
      informativeRelationIds: [],
      findingReferences: [],
      informativeRelationReferences: [],
      candidateGroups: [],
      coupling: { runtimeFanIn: 0, runtimeFanOut: 1, typeOnlyFanIn: 0, typeOnlyFanOut: 0, testFanIn: 0, testFanOut: 0 },
    });
    assert.match(fs.readFileSync(result.projectionPaths.summary, "utf8"), /FUNCTIONAL DOMAIN INDEX/);
    assert.equal(fs.statSync(result.projectionPaths.bundle).isFile(), true);

});

test("all produit la projection pour un checkout dirty et ancien sans métadonnée de propreté", async (t) => {
  const root = temporaryQualityRoot(t);

    const result = await runQualityAudit("all", {
      root,
      runId: "run-informative",
      snapshot: () => ({ ...stableSnapshot, originMain: "b".repeat(40), worktree: " M foreign.ts", worktreeClean: false, baselineStable: false }),
      engine: async (audit) => fixtureResult(audit),
    });
    assert.equal(result.status, "PASS");
    assert.equal(result.projectionStatus, "PASS");
    assert.ok(result.projectionPaths.index);
    const index = readProjectionIndex(result);
    assert.equal(index.source.reproducible, undefined);
    assertNoRemovedAuditMetadata(index.source);

});

test("un échec de projection est exposé sans transformer le verdict des engines en faux résultat", async (t) => {
  const root = temporaryQualityRoot(t);

    const result = await runQualityAudit("all", {
      root,
      runId: "run-projection-failure",
      snapshot: () => stableSnapshot,
      engine: async (audit) => fixtureResult(audit),
      architectureBuilder: () => ({ state: "PRESENT", files: null, domains: [] }),
    });
    assert.equal(result.status, "PASS");
    assert.equal(result.projectionStatus, "FAIL");
    assert.match(result.projectionPaths.error, /is not iterable/);
    assert.ok(formatQualityAuditCliResult(result).some((line) => line.startsWith("QUALITY_AUDIT_PROJECTION_ERROR:")));

});

test("all produit index et ZIP même lorsqu'un contrôle échoue avec un diagnostic exploitable", async (t) => {
  const root = temporaryQualityRoot(t);

    const result = await runQualityAudit("all", {
      root,
      runId: "run-failing-control",
      snapshot: () => stableSnapshot,
      engine: async (audit) => audit === "complexity"
        ? { status: "FAIL", error: { code: "FIXTURE_FAILED", message: "complexity indisponible" } }
        : fixtureResult(audit),
    });
    assert.equal(result.status, "FAIL");
    assert.equal(result.results.find((entry) => entry.audit === "complexity").status, "FAIL");
    assert.ok(result.projectionPaths.index);
    assert.ok(result.projectionPaths.summary);
    assert.ok(result.projectionPaths.bundle);
    assert.equal(fs.statSync(result.projectionPaths.bundle).isFile(), true);
    const index = readProjectionIndex(result);
    assert.equal(index.audits.complexity.state, "NOT_MEASURED");
    assert.equal(index.source.initialStatus, "FAIL");

});

test("attention rules cover dead-code, duplication, top-heavy, complexity and cycles", () => {
  const dead = fixtureResult("dead-code");
  dead.comparison.newFindings.push({ file: "src/new.ts" });
  assert.equal(attentionRequired("dead-code", dead), true);

  const duplication = fixtureResult("duplication");
  duplication.results[0].metrics.newClones = 1;
  assert.equal(attentionRequired("duplication", duplication), true);

  const topHeavy = fixtureResult("top-heavy");
  topHeavy.evaluation.reviewWarnings.push({ file: "src/large.ts" });
  topHeavy.evaluation.reviewWarningsRequiringDecision = [{ file: "src/large.ts" }];
  assert.equal(attentionRequired("top-heavy", topHeavy), true);

  const complexity = fixtureResult("complexity");
  complexity.result.improvements.push({ key: "improvement" });
  assert.equal(attentionRequired("complexity", complexity), true);

  const cycles = fixtureResult("cycles");
  cycles.comparison.added.push("cycle");
  assert.equal(attentionRequired("cycles", cycles), true);
});

test("duplication scoped refuse les résultats absents ou les comparaisons applicatives malformées", async () => {
  const scenarios = [
    {
      runId: "run-duplication-missing-results",
      result: { scope: "web", justificationReport: { stale: [] } },
      diagnostic: /results are absent or empty/,
    },
    {
      runId: "run-duplication-invalid-comparison",
      result: {
        scope: "mobile",
        results: [{ scopeName: "runtime", comparison: { status: "PASS", failures: [] }, applicationComparison: { status: "PASS", failures: [], newFingerprints: [], measurementStatus: "FAIL", measurementValid: false, diagnostics: ["jscpd report is not exploitable"] } }],
        justificationReport: { stale: [] },
      },
      diagnostic: /jscpd report is not exploitable/,
    },
  ];

  for (const scenario of scenarios) {
    const root = tempRoot();
    try {
      const result = await runQualityAudit("duplication", {
        root,
        scope: scenario.result.scope,
        runId: scenario.runId,
        snapshot: () => stableSnapshot,
        engine: async () => scenario.result,
      });
      const { entry, manifest, report } = readQualityArtifacts(result);
      const cli = formatQualityAuditCliResult(result);
      assert.equal(result.status, "FAIL", scenario.runId);
      assert.equal(entry.attentionRequired, true, scenario.runId);
      assert.equal(manifest.applicationStatus, "FAIL", scenario.runId);
      assert.equal(manifest.applicationMeasurementStatus, "FAIL", scenario.runId);
      assert.match(manifest.applicationDiagnostics.join("\n"), scenario.diagnostic, scenario.runId);
      assert.equal(report.status, "FAIL", scenario.runId);
      assert.ok(cli.includes("duplication: FAIL; attention=true"), scenario.runId);
      assert.ok(cli.some((line) => line.includes("duplication.application-diagnostic:") && scenario.diagnostic.test(line)), scenario.runId);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
});

test("duplication scope=all conserve le verdict historique et n'ajoute pas de projection applicative", async (t) => {
  const root = temporaryQualityRoot(t);

    const result = await runQualityAudit("duplication", {
      root,
      runId: "run-duplication-all-historical",
      snapshot: () => stableSnapshot,
      engine: async () => ({
        ...fixtureResult("duplication"),
        results: [{ ...fixtureResult("duplication").results[0], comparison: { status: "PASS_WITH_GRACE", failures: [] } }],
        justificationReport: { stale: ["runtime:stale"], staleKeepIntentional: ["runtime:stale"], staleNoActionNoise: [] },
      }),
    });
    const entry = result.results[0];
    const manifest = JSON.parse(fs.readFileSync(entry.paths.manifest, "utf8"));
    assert.equal(result.status, "FAIL");
    assert.equal(entry.status, "FAIL");
    assert.equal(entry.attentionRequired, true);
    assert.equal(Object.hasOwn(manifest, "applicationStatus"), false);
    assert.equal(Object.hasOwn(manifest, "transverseStatus"), false);

});


for (const scenario of [
  { scope: "web", runId: "run-duplication-app-fail", applicationStatus: "FAIL", transverseStatus: "PASS", expected: "FAIL" },
  { scope: "mobile", runId: "run-duplication-transverse-fail", applicationStatus: "PASS", transverseStatus: "FAIL", expected: "PASS" },
]) test(`duplication scoped distingue application et transverse : ${scenario.scope}`, async () => {
  const root = tempRoot();
  try {
    const { scope, runId, applicationStatus, transverseStatus, expected } = scenario;
    const result = await runQualityAudit("duplication", {
      root,
      scope,
      runId,
      snapshot: () => stableSnapshot,
      engine: async () => duplicationScopedFixture({ scope, applicationStatus, transverseStatus }),
    });
    const { entry, manifest, report } = readQualityArtifacts(result);
    assert.equal(result.status, expected);
    assert.equal(entry.status, expected);
    assert.equal(entry.attentionRequired, applicationStatus === "FAIL");
    for (const artifact of [manifest, report]) {
      assert.equal(artifact.applicationStatus, applicationStatus);
      assert.equal(artifact.transverseStatus, transverseStatus);
    }
    if (scope === "mobile") {
      assert.equal(manifest.applicationAttentionRequired, false);
      assert.equal(manifest.transverseAttentionRequired, true);
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

for (const audit of ["duplication", "all"]) test(`${audit} accepts a dirty worktree without recording checkout metadata`, async () => {
  const root = tempRoot();
  const dirtySnapshot = { ...stableSnapshot, worktree: " M src/dirty.ts", worktreeClean: false, baselineStable: false };
  try {
    const result = await runQualityAudit(audit, {
      root,
      snapshot: () => dirtySnapshot,
      engine: async (producer) => fixtureResult(producer),
    });
    const manifest = JSON.parse(fs.readFileSync((audit === "all" ? result.allPaths : result.results[0].paths).manifest, "utf8"));
    assert.equal(result.status, "PASS");
    assert.equal(manifest.resultClass, "MEASURED");
    assertNoRemovedAuditMetadata(manifest);
    if (audit === "all") assert.equal(manifest.audit, "all");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

for (const [name, content] of [
  ["truncated", '{"schemaVersion":1'],
  ["invalid", "not-json"],
]) test(`un marqueur actif ${name} protège le SHA identifiable sans suppression partielle`, async () => {
  const root = tempRoot();
  try {
    const { oldest, projection } = seedQualityRetention(root, { all: true });
    fs.writeFileSync(projection.index, "{\"runId\":\"run-old\"}");
    fs.writeFileSync(projection.summary, "# old\n");
    fs.writeFileSync(projection.bundle, Buffer.from("PK\\x03\\x04old"));
    const before = snapshotShaFiles(root, oldest);
    const markerPath = path.join(root, "artifacts", "quality-audits", `.active-${oldest}--${name}.json`);
    fs.writeFileSync(markerPath, content);
    writeRecentQualityRuns(root);

    const retention = await retainQualityAuditArtifacts({ root });

    assert.equal(retention.removedSha.includes(oldest), false);
    assert.ok(retention.retainedSha.includes(oldest));
    assert.ok(fs.existsSync(path.join(root, "artifacts", "quality-audits", oldest)));
    assert.ok(fs.existsSync(markerPath));
    assert.ok(retention.diagnostics.some((entry) => entry.includes(`${oldest}--${name}.json:ACTIVE_MARKER_AMBIGUOUS_PRESERVED`)));
    assert.deepEqual(snapshotShaFiles(root, oldest), before);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
