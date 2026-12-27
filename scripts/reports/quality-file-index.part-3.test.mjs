import * as support from "./quality-file-index.test-support.mjs";
const { assert, crypto, fs, os, path, test, buildArchitectureCouplingProjection, buildQualityFileIndex, buildQualityFileIndexMarkdown, filterCoverageZoneCatalog, generateCoverageZoneCatalog, generateQualityFileIndex, readOfflineQualityRun, createAuditPaths, listFlatQualityProjectionArtifacts, resolveArchitectureEdge, stableId, sha, runId, fileA, fileB, testFile, dataFile, architectureProjectionFixture, tempRoot, reports, manifests, aggregateManifest, structureReport, buildRun, documentationReport, writeRun, decisionTriageFixtureRun, criticalTriageCandidate } = support;

test("rattache les findings des fichiers aux domaines fonctionnels sans confondre les vues architecturales", () => {
  const run = buildRun();
  const architecture = architectureProjectionFixture();
  const ui = architecture.files.find((file) => file.path.endsWith("components/entry.tsx"));
  const testFile = architecture.files.find((file) => file.path.endsWith("components/entry.test.tsx"));
  const emptyArchitectureFindings = {
    crossDomainImports: { state: "NONE", detail: "", items: [] },
    layerCrossings: { state: "NONE", detail: "", items: [] },
    boundaryViolations: { state: "NONE", detail: "", items: [] },
    unresolvedInternal: { state: "NONE", detail: "", items: [] },
  };
  const extraFile = (source, filePath, domain) => ({
    ...source,
    path: filePath,
    domain,
    findings: emptyArchitectureFindings,
    relations: { dependencies: [], dependents: [], crossDomainImports: [], layerCrossings: [] },
  });
  architecture.files.push(extraFile(ui, fileA, "components"), extraFile(ui, fileB, "domain"));
  architecture.domains.find((domain) => domain.id === "architecture:components").files.push(fileA);
  architecture.domains.find((domain) => domain.id === "architecture:domain").files.push(fileB);

  const deadCode = run.reports["dead-code"];
  const uiFinding = { file: ui.path, type: "export", name: "uiUnused" };
  const testFinding = { file: testFile.path, type: "export", name: "testUnused" };
  deadCode.currentFindings.push(uiFinding, testFinding);
  deadCode.comparison.newFindings.push(uiFinding, testFinding);
  run.reports["top-heavy"].evaluation.reviewWarnings = [{ file: fileA, kind: "runtime", lines: 610, bytes: 46_000 }];

  const index = buildQualityFileIndex({ run, architecture, mode: "ALL" });
  const components = index.functionalDomains.items.find((domain) => domain.id === "architecture:components");
  const domain = index.functionalDomains.items.find((item) => item.id === "architecture:domain");
  const indexedA = index.files.find((file) => file.path === fileA);
  const indexedUi = index.files.find((file) => file.path === ui.path);
  const indexedTest = index.files.find((file) => file.path === testFile.path);
  const uiFindingId = indexedUi.findings.deadCode.items.find((finding) => finding.name === "uiUnused")?.id;
  const testFindingId = indexedTest.findings.deadCode.items.find((finding) => finding.name === "testUnused")?.id;
  const duplicationFindingId = indexedA.findings.duplication.items[0].id;
  const complexityFindingId = indexedA.findings.complexity.items[0].id;
  const functionLengthFindingId = indexedA.findings.functionLength.items[0].id;
  const initialTopHeavyId = indexedA.findings.topHeavy.items.find((finding) => finding.provenance === "INITIAL")?.id;
  const derivedTopHeavyId = indexedA.findings.topHeavy.items.find((finding) => finding.provenance === "DERIVED")?.id;

  assert.ok(components);
  assert.ok(domain);
  assert.ok(uiFindingId);
  assert.ok(testFindingId);
  assert.notEqual(uiFindingId, testFindingId);
  assert.ok(components.qualityFindingIds.includes(uiFindingId));
  assert.ok(components.qualityFindingIds.includes(testFindingId));
  assert.ok(components.qualityFindingIds.includes(complexityFindingId));
  assert.ok(components.qualityFindingIds.includes(functionLengthFindingId));
  assert.ok(components.findingIds.includes("boundary-1"));
  assert.deepEqual(components.boundaryViolationIds, ["boundary-1"]);
  assert.ok(components.blockingBoundaryViolationIds.includes("boundary-1"));
  assert.ok(components.informativeRelationIds.length > 0);
  assert.ok(components.informativeRelationIds.every((id) => !components.findingIds.includes(id)));
  assert.ok(initialTopHeavyId);
  assert.ok(derivedTopHeavyId);
  assert.notEqual(initialTopHeavyId, derivedTopHeavyId);
  assert.ok(components.findingReferences.some((reference) => reference.id === uiFindingId && reference.file === ui.path));
  assert.ok(components.findingReferences.some((reference) => reference.id === testFindingId && reference.file === testFile.path));
  assert.deepEqual(
    components.findingReferences.find((reference) => reference.id === complexityFindingId && reference.file === fileA),
    { id: complexityFindingId, file: fileA, category: "complexity" },
  );
  assert.deepEqual(
    components.findingReferences.find((reference) => reference.id === functionLengthFindingId && reference.file === fileA),
    { id: functionLengthFindingId, file: fileA, category: "functionLength" },
  );
  for (const reference of components.findingReferences) {
    const indexedFile = index.files.find((file) => file.path === reference.file);
    const indexedFindings = reference.category === "boundaryViolations"
      ? indexedFile?.architecture?.findings?.boundaryViolations?.items ?? []
      : indexedFile?.findings?.[reference.category]?.items ?? [];
    assert.ok(indexedFindings.some((finding) => finding.id === reference.id), `${reference.category}/${reference.id} must resolve in FILE INDEX`);
  }
  assert.ok(components.findingIds.includes(duplicationFindingId));
  assert.ok(domain.findingIds.includes(duplicationFindingId));
  assert.equal(components.findingIds.filter((id) => id === duplicationFindingId).length, 1);
  assert.equal(domain.findingIds.filter((id) => id === duplicationFindingId).length, 1);
  assert.equal(new Set(components.findingIds).size, components.findingIds.length);
  assert.equal(new Set(components.qualityFindingIds).size, components.qualityFindingIds.length);
  const supabase = index.functionalDomains.items.find((item) => item.id === "architecture:supabase");
  assert.deepEqual(supabase.findingIds, []);
  assert.deepEqual(supabase.qualityFindingIds, []);
  assert.deepEqual(supabase.findingReferences, []);

  const markdown = buildQualityFileIndexMarkdown(index);
  assert.match(markdown, /Findings qualité :/);
  assert.match(markdown, /Violations de frontières : 1/);
  assert.match(markdown, /Relations architecturales informatives :/);
  assert.match(markdown, new RegExp(`Références FILE INDEX : .*${uiFindingId}`));
});

test("le mode offline lit un run exact, crée le bundle sans réécrire les originaux et refuse les collisions", async () => {
  const root = tempRoot();
  try {
    writeRun(root);
    const shaRoot = path.join(root, "artifacts", "quality-audits", sha);
    const originalNames = fs.readdirSync(shaRoot).sort();
    const before = new Map(originalNames.map((name) => [name, crypto.createHash("sha256").update(fs.readFileSync(path.join(shaRoot, name))).digest("hex")]));
    const generated = await generateQualityFileIndex({ root, auditedSha: sha, runId, mode: "OFFLINE", generatedAt: "2026-10-21T20:01:00.000Z", includeBundle: true });

    assert.equal(generated.index.mode, "OFFLINE");
    assert.equal(generated.run.provenance, "MIXED");
    assert.equal(generated.index.audits.documentation.state, "NOT_MEASURED");
    assert.equal(generated.bundle.entries.length, 20);
    assert.deepEqual(listFlatQualityProjectionArtifacts({ root, auditedSha: sha }).map((entry) => entry.kind).sort(), ["bundle", "index", "summary"]);
    for (const [name, digest] of before) {
      assert.equal(crypto.createHash("sha256").update(fs.readFileSync(path.join(shaRoot, name))).digest("hex"), digest);
    }
    await assert.rejects(() => generateQualityFileIndex({ root, auditedSha: sha, runId }), /refus d'écrasement/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("le lecteur offline rattache le rapport consolidé profile-all au SHA et au run exacts", () => {
  const root = tempRoot();
  try {
    writeRun(root);
    const paths = createAuditPaths({ root, auditedHead: sha, audit: "profile-all", runId });
    fs.mkdirSync(paths.shaRoot, { recursive: true });
    fs.writeFileSync(paths.report, JSON.stringify({ schemaVersion: 1, profile: "all", auditedSha: sha, runId, completeness: "COMPLETE", executionStatus: "PASS", producers: [], findings: [] }));
    fs.writeFileSync(paths.manifest, JSON.stringify({ schemaVersion: 1, audit: "profile-all", auditedHead: sha, runId, status: "PASS", generatedAt: "2026-10-21T20:00:00.000Z" }));
    fs.writeFileSync(paths.summary, "# Consolidated profile fixture\n");
    const run = readOfflineQualityRun({ root, auditedSha: sha, runId });
    assert.equal(run.reports["profile-all"].auditedSha, sha);
    assert.equal(run.reports["profile-all"].runId, runId);
    assert.ok(run.sourceFiles.includes(paths.report));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("la projection offline conserve le run courant quand le run historique demandé est absent", async () => {
  const root = tempRoot();
  try {
    writeRun(root);
    const generated = await generateQualityFileIndex({
      root,
      auditedSha: sha,
      runId,
      previousSha: "d".repeat(40),
      previousRunId: "missing-history",
    });
    assert.equal(generated.index.auditedHead, sha);
    assert.equal(generated.index.runId, runId);
    assert.equal(generated.index.source.initialStatus, "FAIL");
    assert.equal(generated.index.comparison.state, "NOT_MEASURED");
    assert.equal(generated.index.comparison.reason, "PREVIOUS_RUN_UNAVAILABLE");
    assert.equal(generated.index.triage.decision.historicalComparison.reason, "PREVIOUS_RUN_UNAVAILABLE");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("offline lit les auxiliaires hotspots et testability du même SHA/run et les conserve dans le ZIP", async () => {
  const root = tempRoot();
  try {
    writeRun(root);
    const optional = {
      hotspots: {
        status: "PASS",
        kind: "quality-hotspots",
        measurementStatus: "MEASURED",
        methodology: { historyWindowDays: 180 },
        summary: { filesMeasured: 0, highActivityFiles: 0, hotspotCandidates: 0, regressionRecurrence: "NOT_MEASURED" },
        files: [],
        diagnostics: [],
      },
      testability: {
        status: "PASS",
        kind: "quality-testability",
        measurementStatus: "NOT_MEASURED",
        summary: { domainsMeasured: 0, criticalDomainsWithoutSufficientEvidence: 0 },
        domains: [],
        diagnostics: [{ code: "MODULE_TEST_METRICS_STALE_OR_UNATTRIBUTABLE" }],
      },
    };
    const shaRoot = path.join(root, "artifacts", "quality-audits", sha);
    const aggregatePath = createAuditPaths({ root, auditedHead: sha, audit: "all", runId });
    const aggregate = JSON.parse(fs.readFileSync(aggregatePath.report, "utf8"));
    for (const [audit, report] of Object.entries(optional)) {
      const paths = createAuditPaths({ root, auditedHead: sha, audit, runId });
      const manifest = { schemaVersion: 1, audit, runId, auditedHead: sha, originMain: sha, baselineStable: true, worktreeClean: true, readProvenance: "MIXED", reproducible: false, resultClass: "INFORMATIVE", status: "PASS", attentionRequired: false, generatedAt: "2026-10-21T20:00:00.000Z" };
      fs.writeFileSync(paths.manifest, `${JSON.stringify(manifest)}\n`);
      fs.writeFileSync(paths.report, `${JSON.stringify(report)}\n`);
      fs.writeFileSync(paths.summary, `# ${audit}\n`);
      aggregate.audits.push({ audit, status: "PASS", attentionRequired: false, readProvenance: "MIXED", reproducible: false, resultClass: "INFORMATIVE" });
    }
    fs.writeFileSync(aggregatePath.report, `${JSON.stringify(aggregate)}\n`);
    const generated = await generateQualityFileIndex({ root, auditedSha: sha, runId, mode: "OFFLINE", includeBundle: true, generatedAt: "2026-10-21T20:01:00.000Z" });
    assert.equal(generated.run.reports.hotspots.kind, "quality-hotspots");
    assert.equal(generated.run.reports.testability.kind, "quality-testability");
    assert.ok(generated.bundle.entries.includes("hotspots--projection-run--report.json"));
    assert.ok(generated.bundle.entries.includes("testability--projection-run--report.json"));
    assert.equal(generated.bundle.entries.length, 26);
    assert.equal(fs.existsSync(path.join(shaRoot, "hotspots--projection-run--report.json")), true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("offline refuse un run incomplet ou un rapport cycles en erreur est conservé NOT_MEASURED", () => {
  const root = tempRoot();
  try {
    assert.throws(() => readOfflineQualityRun({ root, auditedSha: sha, runId }), /Rapport quality illisible/);
    const run = buildRun();
    run.reports.cycles = { error: { code: "CYCLES_FAILED", message: "fixture" } };
    const index = buildQualityFileIndex({ run, mode: "OFFLINE" });
    assert.equal(index.audits.cycles.state, "NOT_MEASURED");
    assert.equal(index.correlation.state, "NOT_MEASURED");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("projection conserve la suspension des cycles comme SKIPPED_BY_POLICY", () => {
  const run = buildRun();
  run.reports.cycles = { status: "SKIPPED_BY_POLICY", reason: "fixture policy", cycleObjects: [], comparison: { added: [], stale: [] } };
  const index = buildQualityFileIndex({ run, mode: "OFFLINE" });
  assert.equal(index.audits.cycles.state, "SKIPPED_BY_POLICY");
  assert.equal(index.files.find((file) => file.path === fileA)?.findings.cycles.state, "SKIPPED_BY_POLICY");
});

test("projection conserve un rapport dead-code absent en NOT_MEASURED sans planter", () => {
  const run = buildRun();
  run.reports["dead-code"] = null;
  const index = buildQualityFileIndex({ run, mode: "OFFLINE" });
  assert.equal(index.audits.deadCode.state, "NOT_MEASURED");
  assert.equal(index.audits.deadCode.error.code, "DEAD_CODE_REPORT_ABSENT");
});

test("offline accepte une ancienne archive sans confondre reproductibilité et identité SHA/run", async () => {
  const root = tempRoot();
  try {
    writeRun(root);
    const shaRoot = path.join(root, "artifacts", "quality-audits", sha);
    for (const audit of [...Object.keys(reports()), "all"]) {
      const manifestPath = path.join(shaRoot, `${audit}--${runId}--manifest.json`);
      const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
      if (audit === "all") delete manifest.originMain;
      else manifest.originMain = null;
      manifest.baselineStable = false;
      manifest.worktreeClean = false;
      manifest.reproducible = false;
      manifest.resultClass = "INFORMATIVE";
      fs.writeFileSync(manifestPath, `${JSON.stringify(manifest)}\n`);
    }
    const run = readOfflineQualityRun({ root, auditedSha: sha, runId });
    assert.equal(run.provenance, "MIXED");
    const generated = await generateQualityFileIndex({ root, auditedSha: sha, runId, includeBundle: true });
    assert.equal(generated.index.source.reproducible, undefined);
    assert.equal(generated.index.source.aggregateManifest.reproducible, undefined);
    for (const manifest of Object.values(generated.index.source.auditManifests)) {
      assert.equal(manifest.reproducible, undefined);
      assert.equal(manifest.baselineStable, undefined);
      assert.equal(manifest.worktreeChanged, undefined);
      assert.equal(manifest.worktreeClean, undefined);
      assert.equal(manifest.initialWorktreeClean, undefined);
    }
    assert.equal(generated.bundle.entries.length, 20);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("offline accepte un nouveau bundle sans les métadonnées de checkout supprimées", async () => {
  const root = tempRoot();
  try {
    writeRun(root);
    const shaRoot = path.join(root, "artifacts", "quality-audits", sha);
    const removed = ["reproducible", "baselineStable", "worktreeChanged", "worktreeClean", "initialWorktreeClean"];
    for (const audit of [...Object.keys(reports()), "all"]) {
      const manifestPath = path.join(shaRoot, `${audit}--${runId}--manifest.json`);
      const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
      for (const field of removed) delete manifest[field];
      fs.writeFileSync(manifestPath, `${JSON.stringify(manifest)}\n`);
    }
    const generated = await generateQualityFileIndex({ root, auditedSha: sha, runId, includeBundle: true });
    assert.equal(generated.index.auditedHead, sha);
    assert.equal(generated.index.runId, runId);
    assert.equal(generated.index.source.reproducible, undefined);
    assert.equal(generated.bundle.entries.length, 20);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("offline refuse un mélange de manifestes appartenant à un autre run", () => {
  const root = tempRoot();
  try {
    writeRun(root);
    const manifestPath = path.join(root, "artifacts", "quality-audits", sha, `complexity--${runId}--manifest.json`);
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    manifest.runId = "other-run";
    fs.writeFileSync(manifestPath, `${JSON.stringify(manifest)}\n`);
    assert.throws(() => readOfflineQualityRun({ root, auditedSha: sha, runId }), /Manifest complexity incohérent: runId/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("offline refuse un verdict agrégé contradictoire avec les manifestes individuels", () => {
  const root = tempRoot();
  try {
    writeRun(root);
    const reportPath = path.join(root, "artifacts", "quality-audits", sha, `all--${runId}--report.json`);
    const aggregate = JSON.parse(fs.readFileSync(reportPath, "utf8"));
    aggregate.audits.find((entry) => entry.audit === "complexity").status = "PASS";
    fs.writeFileSync(reportPath, `${JSON.stringify(aggregate)}\n`);
    assert.throws(() => readOfflineQualityRun({ root, auditedSha: sha, runId }), /Rapport all incohérent: verdict complexity/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("triage.testQuality sépare défaut démontré, signal heuristique et mesure indisponible", async () => {
  const { buildQualityFileIndexTriage } = await import("./quality-index-triage.mjs");
  const triage = buildQualityFileIndexTriage({
    files: [
      {
        path: "apps/web/src/lib/auth/session.ts",
        metrics: { topHeavy: { state: "NOT_MEASURED", items: [] }, coverage: { state: "PRESENT", items: [{ uncoveredBranches: 25, metrics: { branches: { pct: 50 } } }] } },
        findings: {},
        provenance: { coverage: "coverage-summary.json" },
      },
      {
        path: "apps/web/src/lib/foo.test.ts",
        metrics: { topHeavy: { state: "PRESENT", items: [{ kind: "test", lines: 50, bytes: 1000, aboveHard: false, aboveReview: false }] }, coverage: { state: "NOT_MEASURED", items: [] } },
        findings: { duplication: { state: "PRESENT", items: [{}] } },
        provenance: { duplication: "jscpd" },
      },
    ],
    audits: { documentation: { state: "NOT_MEASURED" }, complexity: { state: "NOT_MEASURED" }, coverage: { state: "PRESENT" }, testability: { state: "NOT_MEASURED" } },
  });
  assert.equal(triage.testQuality.state, "PRESENT");
  assert.equal(triage.testQuality.candidates[0].classification, "DEMONSTRATED_DEFECT");
  assert.equal(triage.testQuality.candidates[1].classification, "HEURISTIC_SIGNAL");
  assert.deepEqual(triage.testQuality.unavailableMeasurements, ["testability"]);
});

test("sérialise le JSON par morceaux à l'identique même si JSON.stringify dépasse la limite V8", async () => {
  const { writeJsonInChunks } = await import("./quality-index-output.mjs");
  const { createQualityIndexZip, qualityIndexZipEntryNames } = await import("./quality-index-zip.mjs");
  const payload = {
    scalar: "ok",
    omitted: undefined,
    omittedToJson: { toJSON: () => undefined },
    date: new Date("2026-10-21T20:00:00.000Z"),
    nan: Number.NaN,
    items: [1, undefined, { toJSON: () => undefined }, { nested: [10, 20, 30] }],
    largeMap: { a: { x: 1 }, b: { y: 2 } },
  };
  const boundedStringify = (value) => {
    const serialized = JSON.stringify(value);
    if (serialized && serialized.length > 25 && value !== null && typeof value === "object") {
      throw new RangeError("Invalid string length");
    }
    return serialized;
  };
  const chunks = [];
  writeJsonInChunks(payload, (chunk) => chunks.push(chunk), {
    stringify: boundedStringify,
    eagerArraySplitLength: 1000,
    flushThreshold: 12,
  });
  const streamed = Buffer.concat(chunks).toString("utf8");
  assert.equal(streamed, `${JSON.stringify(payload)}\n`);

  const circular = {};
  circular.self = circular;
  assert.throws(() => writeJsonInChunks(circular, () => {}), TypeError);
  assert.throws(() => writeJsonInChunks("primitive", () => {}, {
    stringify: () => { throw new RangeError("Invalid string length"); },
  }), RangeError);

  const zip = createQualityIndexZip([
    { name: "b.txt", data: Buffer.from("bravo") },
    { name: "a.json", readData: () => Buffer.from(streamed) },
  ]);
  assert.deepEqual(qualityIndexZipEntryNames(zip), ["b.txt", "a.json"]);
});

test("buildQualityFileIndexMarkdown lit les compteurs canoniques findingCounts et distingue NOT_MEASURED dans la synthèse exécutive", () => {
  const run = buildRun();
  run.reports["dead-code"] = {
    status: "FAIL",
    currentFindings: [],
    baseline: { findings: [] },
    justifications: { justifications: [] },
    comparison: {
      currentCount: 3,
      newFindings: [
        { file: fileA, line: 12, type: "unlisted", name: "unusedPkgA" },
        { file: fileB, line: 14, type: "unlisted", name: "unusedPkgB" },
      ],
      historicalActionableFindings: [{ file: fileA, line: 20, type: "exports", name: "oldUnused" }],
      keepJustifiedFindings: [{ file: fileB, line: 4, type: "exports", name: "legacyExport", baselineId: "b1", justification: "keep" }],
      resolvedFindings: [],
      staleKeepJustifications: [{ file: fileB, line: 5, type: "exports", name: "staleKeep" }],
    },
  };
  run.reports.complexity = {
    status: "FAIL",
    metrics: [{ metric: "complexity", path: fileA, value: 22, line: 20, endLine: 20 }],
    result: {
      failures: [
        { metric: "complexity", path: fileA, value: 22, line: 20 },
        { metric: "complexity", path: fileB, value: 19, line: 8 },
      ],
      reviews: [],
      improvements: [{ metric: "complexity", path: fileA, value: 10, line: 3 }],
      stale: [{ metric: "complexity", path: fileB, value: 16, line: 1 }],
    },
  };
  run.reports.duplication = {
    status: "FAIL",
    results: [
      { scopeName: "runtime", metrics: { clones: 21, duplicatedLines: 40, duplicatedTokens: 200, newClones: 4 }, fingerprints: ["fp-r"], occurrences: [] },
      { scopeName: "tests", metrics: { clones: 30, duplicatedLines: 50, duplicatedTokens: 250, newClones: 6 }, fingerprints: ["fp-t"], occurrences: [] },
    ],
    justificationReport: { classifications: {}, classificationCounts: { KEEP_INTENTIONAL: 7, NO_ACTION_NOISE: 3 } },
  };
  run.reports["top-heavy"] = {
    ...run.reports["top-heavy"],
    status: "FAIL",
    evaluation: {
      hardOffenders: [{ file: fileA }, { file: fileB }],
      newHardOffenders: [{ file: fileA }],
      ratchetViolations: [],
      reviewWarnings: [{ file: fileA }],
      newReviewOffenders: [{ file: fileA }, { file: fileB }],
      reviewRatchetViolations: [{ file: fileA }],
    },
  };
  run.reports.coverage = {
    status: "NOT_MEASURED",
    state: "NOT_MEASURED",
    scopes: [{ scope: "web", state: "NOT_MEASURED" }, { scope: "mobile", state: "NOT_MEASURED" }],
  };
  run.reports.testability = {
    status: "PASS",
    measurementStatus: "PARTIAL",
    domains: [{ domain: "actions", state: "MEASURED", score: 78, coveragePct: 80 }],
  };
  run.reports.cycles = {
    status: "PASS",
    state: "NONE",
    cycleObjects: [],
    classificationCounts: { runtime: 0, typeOnly: 4, tests: 1 },
  };
  const index = buildQualityFileIndex({ run, mode: "ALL" });

  const md = buildQualityFileIndexMarkdown(index);
  assert.match(md, /`dead-code` nouveaux : \*\*2\*\* ; actionnables historiques : \*\*1\*\*/);
  assert.match(md, /`duplication` runtime nouveaux clones : \*\*4\*\* \(total 21\) ; tests nouveaux clones : \*\*6\*\* \(total 30\)/);
  assert.match(md, /`top-heavy` HARD nouveaux : \*\*1\*\* \(total HARD 2\) ; REVIEW nouveaux : \*\*2\*\* \(ratchet : \*\*1\*\*\)/);
  assert.match(md, /`complexity` violations : \*\*2\*\* ; périmés : \*\*1\*\*/);
  assert.match(md, /`dead-code` KEEP_JUSTIFIED : \*\*1\*\*/);
  assert.match(md, /`duplication` classés : \*\*KEEP_INTENTIONAL 7 ; NO_ACTION_NOISE 3\*\*/);
  assert.match(md, /\| coverage \| .* \| 0\/2 scopes mesurés \|/);
  assert.match(md, /\| testability \| .* \| 1 domaines \(PARTIAL\) \|/);
});
