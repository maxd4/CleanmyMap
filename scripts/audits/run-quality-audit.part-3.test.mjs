import * as support from "./run-quality-audit.test-support.mjs";
const { assert, fs, os, path, test, execFileSync, exportAuditArchive, verifyAuditArchive, registerQualityAuditExport, AUDIT_MODES, attentionRequired, buildHumanDecisionsByFile, enrichTopHeavyEvaluation, createAuditPaths, executeAudit, formatQualityAuditCliResult, parseAuditMode, parseAuditScope, parseCoverageDuplicationOptions, runQualityAudit, runQualityProfile, serialize, buildQualityFileIndex, readOfflineQualityRun, readQualityIndexZipEntries, DUPLICATION_SCOPES, attachDuplicationBaselines, captureDuplicationBaselines, qualifyQualityFinding, parseQualitySelectors, acquireRetentionLock, beginActiveAudit, createQualityProjectionPaths, endActiveAudit, listFlatQualityProjectionArtifacts, releaseRetentionLock, retainQualityAuditArtifacts, writeNewFileWithWriter, sha, stableSnapshot, removedAuditMetadata, assertNoRemovedAuditMetadata, temporaryQualityRoot, tempRoot, readProjectionIndex, readQualityArtifacts, emptyComparison, fixtureResult, duplicationScopedFixture, fixtureDocumentation, complexityEngineResult, cycleEngineResult, qualityAudits, qualityFixtureManifest, writeFlatQualityRun, writeRecentQualityRuns, seedQualityRetention, retainAfterRecentRuns, writeCompleteAllQualityRun, writeLegacyQualityRun, snapshotShaFiles, runDocumentationQualityFixture } = support;

test("les projections orphelines préservent le SHA entier et exposent leur diagnostic", async () => {
  for (const kind of ["index", "summary", "bundle"]) {
    const root = tempRoot();
    try {
      const { oldest } = seedQualityRetention(root, { all: true });
      const projection = createQualityProjectionPaths({ root, auditedHead: oldest, runId: "run-orphan" });
      fs.writeFileSync(projection[kind], kind === "bundle" ? Buffer.from("PK\x03\x04orphan") : kind === "index" ? "{}" : "# orphan\n");
      const { before, retention } = await retainAfterRecentRuns(root, oldest);

      assert.equal(retention.removedSha.includes(oldest), false);
      assert.ok(retention.diagnostics.some((entry) => entry.includes(`${oldest}:orphan-projection:`)));
      assert.deepEqual(snapshotShaFiles(root, oldest), before);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  }
});

test("un rapport classique sans manifeste empêche toute suppression partielle du SHA", async (t) => {
  const root = temporaryQualityRoot(t);
  const { oldest } = seedQualityRetention(root);
  const shaRoot = path.join(root, "artifacts", "quality-audits", oldest);
  fs.writeFileSync(path.join(shaRoot, "dead-code--run-orphan--report.json"), "orphan report");
  const { before, retention } = await retainAfterRecentRuns(root, oldest);

  assert.equal(retention.removedSha.includes(oldest), false);
  assert.ok(retention.diagnostics.some((entry) => entry.includes(`${oldest}:unattributed-artifact:dead-code--run-orphan--report.json`)));
  assert.deepEqual(snapshotShaFiles(root, oldest), before);
});

test("les projections de plusieurs runs valides restent rattachées à leurs manifestes", async (t) => {
  const root = temporaryQualityRoot(t);
  const multi = "1".repeat(40);
    writeFlatQualityRun(root, "0".repeat(40), "run-old", "2026-10-01T00:00:00.000Z", [...qualityAudits, "all"]);
  for (const [runId, day] of [["run-a", "02"], ["run-b", "03"]]) {
    writeFlatQualityRun(root, multi, runId, `2026-10-${day}T00:00:00.000Z`, [...qualityAudits, "all"]);
    const projection = createQualityProjectionPaths({ root, auditedHead: multi, runId });
    fs.writeFileSync(projection.index, JSON.stringify({ runId }));
    fs.writeFileSync(projection.summary, `# ${runId}\n`);
    fs.writeFileSync(projection.bundle, Buffer.from(`PK\x03\x04${runId}`));
  }
  for (const index of [2, 3]) writeFlatQualityRun(root, String(index).repeat(40), `run-${index}`, `2026-10-0${index + 2}T00:00:00.000Z`, [...qualityAudits, "all"]);

  const retention = await retainQualityAuditArtifacts({ root });

  assert.ok(retention.removedSha.includes("0".repeat(40)));
  assert.equal(fs.existsSync(createQualityProjectionPaths({ root, auditedHead: multi, runId: "run-a" }).index), true);
  assert.equal(fs.existsSync(createQualityProjectionPaths({ root, auditedHead: multi, runId: "run-b" }).bundle), true);
  assert.equal(retention.diagnostics.some((entry) => entry.includes(`${multi}:UNKNOWN_CONTENT_PRESERVED`)), false);
});

test("une contradiction d'identité protège les SHA du nom et du contenu", async (t) => {
  const root = temporaryQualityRoot(t);
  const namedSha = "1".repeat(40);
  const declaredSha = "0".repeat(40);
    for (let index = 0; index < 5; index += 1) writeFlatQualityRun(root, String(index).repeat(40), `run-${index}`, `2026-10-0${index + 1}T00:00:00.000Z`);
  const beforeNamed = snapshotShaFiles(root, namedSha);
  const beforeDeclared = snapshotShaFiles(root, declaredSha);
  const markerPath = path.join(root, "artifacts", "quality-audits", `.active-${namedSha}--contradiction.json`);
  fs.writeFileSync(markerPath, `${JSON.stringify({ schemaVersion: 1, kind: "quality-audit-active", auditedHead: declaredSha, runId: "contradiction", startedAt: "2020-01-01T00:00:00.000Z", owner: { pid: process.pid, hostname: os.hostname(), instanceId: "contradiction" } })}\n`);

  const retention = await retainQualityAuditArtifacts({ root });

  assert.equal(retention.removedSha.includes(namedSha), false);
  assert.equal(retention.removedSha.includes(declaredSha), false);
  assert.ok(retention.retainedSha.includes(namedSha));
  assert.ok(retention.retainedSha.includes(declaredSha));
  assert.ok(retention.diagnostics.some((entry) => entry.includes("ACTIVE_MARKER_IDENTITY_CONTRADICTION_PRESERVED")));
  assert.equal(fs.existsSync(markerPath), true);
  assert.deepEqual(snapshotShaFiles(root, namedSha), beforeNamed);
  assert.deepEqual(snapshotShaFiles(root, declaredSha), beforeDeclared);
});

test("un marqueur sans SHA identifiable conserve son diagnostic sans rattachement inventé", async (t) => {
  const root = temporaryQualityRoot(t);
  const oldest = "0".repeat(40);
    writeFlatQualityRun(root, oldest, "run-old", "2026-10-01T00:00:00.000Z");
  const markerPath = path.join(root, "artifacts", "quality-audits", ".active-corrupt.json");
  fs.writeFileSync(markerPath, "{}");
  writeRecentQualityRuns(root);

  const retention = await retainQualityAuditArtifacts({ root });

  assert.ok(retention.removedSha.includes(oldest));
  assert.ok(fs.existsSync(markerPath));
  assert.ok(retention.diagnostics.some((entry) => entry.includes(".active-corrupt.json:ACTIVE_MARKER_IDENTITY_UNRESOLVED_PRESERVED")));
});

test("un owner absent récupère le marqueur et la rétention supprime normalement le SHA expiré", async (t) => {
  const root = temporaryQualityRoot(t);
  const oldest = "0".repeat(40);
    writeFlatQualityRun(root, oldest, "run-old", "2026-10-01T00:00:00.000Z");
  const markerPath = path.join(root, "artifacts", "quality-audits", `.active-${oldest}--abandoned.json`);
  fs.writeFileSync(markerPath, `${JSON.stringify({ schemaVersion: 1, kind: "quality-audit-active", auditedHead: oldest, runId: "abandoned", startedAt: "2020-01-01T00:00:00.000Z", owner: { pid: 2147483647, hostname: os.hostname(), instanceId: "abandoned" } })}\n`);
  writeRecentQualityRuns(root);

  const retention = await retainQualityAuditArtifacts({ root });

  assert.ok(retention.removedSha.includes(oldest));
  assert.equal(fs.existsSync(path.join(root, "artifacts", "quality-audits", oldest)), false);
  assert.equal(fs.existsSync(markerPath), false);
  assert.ok(retention.diagnostics.some((entry) => entry.includes("ABANDONED_MARKER_RECOVERED")));
});

test("a failed audit is retained and active executions are never removed", async (t) => {
  const root = temporaryQualityRoot(t);
  const oldest = "0".repeat(40);
    writeFlatQualityRun(root, oldest, "run-old", "2026-10-01T00:00:00.000Z");
  writeRecentQualityRuns(root);
  const marker = await beginActiveAudit({ root, auditedHead: oldest, runId: "active-run" });
  const retention = await retainQualityAuditArtifacts({ root });
  assert.equal(retention.status, "PASS");
  assert.ok(fs.existsSync(path.join(root, "artifacts", "quality-audits", oldest)));
  endActiveAudit(marker);
  const afterRelease = await retainQualityAuditArtifacts({ root });
  assert.ok(afterRelease.removedSha.includes(oldest));

  const failed = await runQualityAudit("dead-code", {
    root,
    runId: "failed-run",
    snapshot: () => stableSnapshot,
    engine: async () => ({ status: "FAIL", error: { message: "fixture failure" } }),
  });
  assert.equal(failed.status, "FAIL");
  assert.ok(fs.existsSync(failed.results[0].paths.report));
});

test("l'enregistrement actif attend le même verrou que la rétention", async (t) => {
  const root = temporaryQualityRoot(t);
    const lock = await acquireRetentionLock(root, { waitMs: 100 });
  assert.equal(lock.status, "ACQUIRED");
  const pending = beginActiveAudit({ root, auditedHead: sha, runId: "concurrent-run", lockWaitMs: 250 });
  await new Promise((resolve) => setTimeout(resolve, 50));
  const markerPath = path.join(root, "artifacts", "quality-audits", ".active-" + sha + "--concurrent-run.json");
  assert.equal(fs.existsSync(markerPath), false);
  releaseRetentionLock(lock);
  const released = await pending;
  assert.equal(released, markerPath);
  assert.equal(JSON.parse(fs.readFileSync(markerPath, "utf8")).owner.hostname, os.hostname());
  endActiveAudit(markerPath);
});

test("un marqueur actif ancien reste protégé tant que son owner est vivant", async (t) => {
  const root = temporaryQualityRoot(t);
    const marker = await beginActiveAudit({ root, auditedHead: "0".repeat(40), runId: "old-active", now: () => "2020-01-01T00:00:00.000Z" });
  const retention = await retainQualityAuditArtifacts({ root });
  assert.equal(retention.status, "PASS");
  assert.ok(fs.existsSync(marker));
  assert.ok(retention.retainedSha.includes("0".repeat(40)));
  endActiveAudit(marker);
});

test("un owner absent est récupéré, mais un owner ambigu reste préservé", async (t) => {
  const root = temporaryQualityRoot(t);
  const qualityRoot = path.join(root, "artifacts", "quality-audits");
  const abandonedSha = "0".repeat(40);
  const ambiguousSha = "1".repeat(40);
    fs.mkdirSync(qualityRoot, { recursive: true });
  const abandonedPath = path.join(qualityRoot, `.active-${abandonedSha}--crashed.json`);
  const ambiguousPath = path.join(qualityRoot, `.active-${ambiguousSha}--unknown.json`);
  fs.writeFileSync(abandonedPath, `${JSON.stringify({ schemaVersion: 1, kind: "quality-audit-active", auditedHead: abandonedSha, runId: "crashed", startedAt: "2020-01-01T00:00:00.000Z", owner: { pid: 2147483647, hostname: os.hostname(), instanceId: "crashed-process" } })}\n`);
  fs.writeFileSync(ambiguousPath, `${JSON.stringify({ schemaVersion: 1, kind: "quality-audit-active", auditedHead: ambiguousSha, runId: "unknown", startedAt: "2020-01-01T00:00:00.000Z", owner: { pid: process.pid, hostname: "unknown-host" } })}\n`);
  const retention = await retainQualityAuditArtifacts({ root });
  assert.ok(retention.diagnostics.some((entry) => entry.includes("ABANDONED_MARKER_RECOVERED")));
  assert.ok(retention.diagnostics.some((entry) => entry.includes("ACTIVE_MARKER_AMBIGUOUS_PRESERVED")));
  assert.equal(fs.existsSync(abandonedPath), false);
  assert.equal(fs.existsSync(ambiguousPath), true);
});

test("un verrou de rétention indisponible reporte sans supprimer", async (t) => {
  const root = temporaryQualityRoot(t);
  const qualityRoot = path.join(root, "artifacts", "quality-audits");
  const oldest = "0".repeat(40);
    writeFlatQualityRun(root, oldest, "run-old", "2020-01-01T00:00:00.000Z");
  writeRecentQualityRuns(root);
  fs.mkdirSync(path.join(qualityRoot, ".retention.lock"));
  const retention = await retainQualityAuditArtifacts({ root, lockWaitMs: 25 });
  assert.equal(retention.status, "DEFERRED");
  assert.deepEqual(retention.diagnostics, ["LOCK_ACTIVE"]);
  assert.ok(fs.existsSync(path.join(qualityRoot, oldest)));
});

test("unknown files and ZIP archives are preserved by retention", async (t) => {
  const root = temporaryQualityRoot(t);
  const shaToPreserve = "0".repeat(40);
    writeFlatQualityRun(root, shaToPreserve, "run-old", "2026-10-01T00:00:00.000Z");
  const shaRoot = path.join(root, "artifacts", "quality-audits", shaToPreserve);
  fs.writeFileSync(path.join(shaRoot, "user-note.txt"), "keep");
  fs.symlinkSync("user-note.txt", path.join(shaRoot, "user-note-link"), "file");
  fs.writeFileSync(path.join(root, "artifacts", "quality-audits", "archive.zip"), "zip");
  writeRecentQualityRuns(root);
  const retention = await retainQualityAuditArtifacts({ root });
  assert.ok(retention.diagnostics.some((entry) => entry.includes("UNKNOWN_CONTENT_PRESERVED")));
  assert.ok(fs.existsSync(path.join(root, "artifacts", "quality-audits", shaToPreserve, "user-note.txt")));
  assert.equal(fs.lstatSync(path.join(shaRoot, "user-note-link")).isSymbolicLink(), true);
  assert.ok(fs.existsSync(path.join(root, "artifacts", "quality-audits", "archive.zip")));
});

test("legacy runs migrate atomically and collisions preserve both source and destination", async (t) => {
  const root = temporaryQualityRoot(t);
  const sha = "a".repeat(40);
    writeLegacyQualityRun(root, sha, "legacy-run", "2026-10-04T00:00:00.000Z");
  const before = fs.readFileSync(path.join(root, "artifacts", "quality-audits", sha, "legacy-run", "dead-code", "report.json"), "utf8");
  const retention = await retainQualityAuditArtifacts({ root });
  assert.equal(retention.status, "PASS");
  const migrated = path.join(root, "artifacts", "quality-audits", sha, "dead-code--legacy-run--report.json");
  assert.equal(fs.readFileSync(migrated, "utf8"), before);
  assert.ok(!fs.existsSync(path.join(root, "artifacts", "quality-audits", sha, "legacy-run")));

  writeLegacyQualityRun(root, "b".repeat(40), "legacy-collision", "2026-10-03T00:00:00.000Z");
  const collision = path.join(root, "artifacts", "quality-audits", "b".repeat(40), "dead-code--legacy-collision--report.json");
  fs.mkdirSync(path.dirname(collision), { recursive: true });
  fs.writeFileSync(collision, "different");
  const second = await retainQualityAuditArtifacts({ root });
  assert.ok(second.diagnostics.some((entry) => entry.includes("UNKNOWN_CONTENT_PRESERVED")));
  assert.ok(fs.existsSync(path.join(root, "artifacts", "quality-audits", "b".repeat(40), "legacy-collision", "dead-code", "report.json")));
  assert.equal(fs.readFileSync(collision, "utf8"), "different");
});

test("serializes shared findings in each branch instead of marking them circular", () => {
  const staleEntry = {
    path: "src/example.ts",
    metric: "complexity",
    identity: "function:example",
    value: 23,
  };
  const report = {
    baseline: { entries: [staleEntry] },
    result: { stale: [staleEntry] },
  };

  const serialized = serialize(report);

  assert.deepEqual(serialized.baseline.entries[0], serialized.result.stale[0]);
  assert.notEqual(serialized.result.stale[0], "[Circular]");
  assert.equal(serialized.result.stale[0].path, "src/example.ts");
  assert.equal(serialized.result.stale[0].metric, "complexity");
  assert.equal(serialized.result.stale[0].identity, "function:example");
  assert.equal(serialized.result.stale[0].value, 23);
});

test("protects true circular references", () => {
  const value = { name: "cycle" };
  value.self = value;

  assert.deepEqual(serialize(value), { name: "cycle", self: "[Circular]" });
});

test("serializes metrics and diagnostic error fields", () => {
  const error = new Error("engine failed");
  error.code = "ENGINE_FAILED";

  assert.deepEqual(serialize({
    metrics: {
      complexity: 23,
      duplicatedLines: 7,
      nonFinite: Number.POSITIVE_INFINITY,
    },
    error,
  }), {
    metrics: {
      complexity: 23,
      duplicatedLines: 7,
      nonFinite: null,
    },
    error: {
      name: "Error",
      message: "engine failed",
      code: "ENGINE_FAILED",
    },
  });
});

test("executeAudit propagates malformed current registry errors", async (t) => { const root = temporaryQualityRoot(t);  const malformed = "<!-- RADAR:HUMAN_DECISIONS:BEGIN -->\n| PATH | ARCHITECTURE_DECISION | PRIORITY | DEPENDENCY_OR_BLOCKER | NEXT_TRIGGER |\n| --- | --- | --- | --- | --- |\n<!-- RADAR:HUMAN_DECISIONS:END -->"; const view = { isFile: (file) => file === "documentation/architecture/modularity-decisions.md", readText: () => malformed }; await assert.rejects(() => executeAudit("top-heavy", root, { auditedHead: sha, topHeavyRunner: () => fixtureResult("top-heavy"), repositoryViewFactory: () => view }), /Registre canonique des décisions illisible/);  });

test("l'instrumentation mémoire opt-in marque le moteur et l'écriture par phase", async () => {
  const root = tempRoot();
  const previous = process.env.CMM_QUALITY_AUDIT_MEMORY;
  const lines = [];
  const originalLog = console.log;
  process.env.CMM_QUALITY_AUDIT_MEMORY = "1";
  console.log = (line) => lines.push(line);
  try {
    await runQualityAudit("dead-code", { root, runId: "memory-phase-test", snapshot: () => stableSnapshot, engine: async () => fixtureResult("dead-code") });
  } finally {
    console.log = originalLog;
    if (previous === undefined) delete process.env.CMM_QUALITY_AUDIT_MEMORY;
    else process.env.CMM_QUALITY_AUDIT_MEMORY = previous;
    fs.rmSync(root, { recursive: true, force: true });
  }
  assert.ok(lines.some((line) => line.startsWith("QUALITY_AUDIT_PHASE_START phase=audit:dead-code ")));
  assert.ok(lines.some((line) => line.startsWith("QUALITY_AUDIT_PHASE_END phase=audit:dead-code ")));
  assert.ok(lines.some((line) => line.startsWith("QUALITY_AUDIT_PHASE_START phase=write:dead-code ")));
  assert.ok(lines.some((line) => line.startsWith("QUALITY_AUDIT_PHASE_END phase=write:dead-code ")));
});

test("writeNewFileWithWriter écrit atomiquement par morceaux, nettoie en échec et refuse l'écrasement", (t) => {
  const root = temporaryQualityRoot(t);

    const streamedPath = path.join(root, "streamed.json");
    writeNewFileWithWriter(streamedPath, (writeChunk) => {
      writeChunk("{\"a\":");
      writeChunk(Buffer.from("1}\n", "utf8"));
    });
    assert.equal(fs.readFileSync(streamedPath, "utf8"), "{\"a\":1}\n");
    assert.throws(() => writeNewFileWithWriter(streamedPath, (writeChunk) => writeChunk("{}")), /refus d'écrasement/);

    const fallbackPath = path.join(root, "fallback.json");
    const fallbackFs = {
      existsSync: (target) => fs.existsSync(target),
      writeFileSync: (target, content, options) => fs.writeFileSync(target, content, options),
      renameSync: (from, to) => fs.renameSync(from, to),
      unlinkSync: (target) => fs.unlinkSync(target),
    };
    writeNewFileWithWriter(fallbackPath, (writeChunk) => writeChunk("{\"ok\":true}\n"), fallbackFs);
    assert.equal(fs.readFileSync(fallbackPath, "utf8"), "{\"ok\":true}\n");

    const failedPath = path.join(root, "failed.json");
    assert.throws(() => writeNewFileWithWriter(failedPath, (writeChunk) => {
      writeChunk("partial");
      throw new Error("boom");
    }), /boom/);
    assert.deepEqual(fs.readdirSync(root).sort(), ["fallback.json", "streamed.json"]);

});

test("les sélecteurs couverture et duplication distinguent fichiers absents et explicites", () => {
  assert.deepEqual(parseCoverageDuplicationOptions([]), { files: [], hasExplicitFiles: false, baseRef: null, changed: false, measure: false });
  assert.deepEqual(parseCoverageDuplicationOptions(["--files=a.ts, b.ts,", "--file= c.ts ", "--file= ", "--base-ref=main", "--changed", "--measure"]),
    { files: ["a.ts", "b.ts", "c.ts"], hasExplicitFiles: true, baseRef: "main", changed: true, measure: true });
});

test("les rapports asynchrones valident les contrats de type, structure et couverture", async () => {
  const cases = [
    ["type-safety", "typeSafetyRunner"],
    ["structure", "structureRunner"],
    ["coverage", "coverageRunner"],
  ];
  for (const [audit, runner] of cases) {
    const valid = await executeAudit(audit, ".", { auditedHead: sha, [runner]: () => fixtureResult(audit) });
    assert.equal(valid.status, "PASS", audit);
    const invalid = await executeAudit(audit, ".", { auditedHead: sha, [runner]: () => ({ status: "PASS" }) });
    assert.equal(invalid.status, "FAIL", audit);
    assert.ok(invalid.error, audit);
  }
});

test("all exports the consolidated findings alongside its legacy artifacts", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-all-export-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));
  const git = (...args) => execFileSync("git", args, { cwd: root, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init");
  fs.writeFileSync(path.join(root, "README.md"), "fixture");
  git("add", "README.md");
  git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "fixture");
  const auditedHead = git("rev-parse", "HEAD");
  const result = await runQualityProfile("all", { root, snapshot: () => ({ auditedHead }), runId: "fixture",
    engine: async () => ({ status: "PASS", measurementStatus: "MEASURED", findings: [{ file: "README.md", rule: "FIXTURE" }] }) });
  assert.ok(result.allPaths.report);
  assert.ok(result.orchestration.findings.length > 0);
  assert.ok(result.orchestration.specializedControls.length > 0);
  assert.ok(result.orchestration.specializedControls.every((control) => control.qualityFullStatus === "NOT_RUN"
    || control.qualityFullStatus === "SUSPENDED / NOT_RUN"));
  assert.equal(result.orchestration.specializedControls.find((control) => control.id === "playwright")?.resultStatus, "NOT_MEASURED");
  const index = path.join(root, "inputs.jsonl");
  const previous = process.env.CMM_AUDIT_EXPORT_INDEX;
  try {
    process.env.CMM_AUDIT_EXPORT_INDEX = index;
    registerQualityAuditExport(result);
  } finally {
    if (previous === undefined) delete process.env.CMM_AUDIT_EXPORT_INDEX;
    else process.env.CMM_AUDIT_EXPORT_INDEX = previous;
  }
  const record = JSON.parse(fs.readFileSync(index, "utf8"));
  assert.ok(record.files.includes(result.exportPaths.report));
  const archive = exportAuditArchive({ root, identity: "quality-all", command: "audit:quality",
    args: ["all"], candidate: { sha: auditedHead }, files: record.files, metadata: record.metadata });
  const manifest = verifyAuditArchive(fs.readFileSync(archive.path));
  assert.equal(manifest.projection.findingsAvailable, true);
  assert.equal(manifest.projection.findingCount, result.orchestration.findings.length);
  const entries = readQualityIndexZipEntries(fs.readFileSync(archive.path));
  const controls = JSON.parse(entries.get("audit-export/specialized-controls.json").toString("utf8"));
  assert.deepEqual(controls, result.orchestration.specializedControls);
  assert.equal(controls.length, result.orchestration.specializedControls.length, "references do not add findings");
  assert.match(entries.get("audit-export/summary.md").toString("utf8"), /Contrôles spécialisés référencés/);
});

test("targeted duplication findings keep native baseline qualification for files and directories", async (t) => {
  const root = temporaryQualityRoot(t);
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));
  const git = (...args) => execFileSync("git", args, { cwd: root, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init");
  const selectedFile = "apps/web/src/selected.ts";
  fs.mkdirSync(path.dirname(path.join(root, selectedFile)), { recursive: true });
  fs.writeFileSync(path.join(root, selectedFile), "export const selected = true;\n");
  fs.mkdirSync(path.join(root, "apps/mobile/src"), { recursive: true });
  fs.writeFileSync(path.join(root, "apps/mobile/src/peer.ts"), "export const peer = true;\n");
  fs.mkdirSync(path.join(root, "scripts"), { recursive: true });
  fs.writeFileSync(path.join(root, "scripts/outside-a.mjs"), "export const outsideA = true;\n");
  fs.writeFileSync(path.join(root, "scripts/outside-b.mjs"), "export const outsideB = true;\n");
  const baselineDirectory = path.join(root, "scripts/checks");
  fs.mkdirSync(baselineDirectory, { recursive: true });
  for (const scope of Object.keys(DUPLICATION_SCOPES)) {
    const name = scope === "fixtures/data" ? "data" : scope;
    fs.writeFileSync(path.join(baselineDirectory, `duplication-${name}-baseline.json`),
      JSON.stringify({ version: 1, fingerprints: { historical: 1 } }));
  }
  git("add", ".");
  git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "fixture");
  const auditedHead = git("rev-parse", "HEAD");
  const native = { status: "FAIL", results: [{ scopeName: "runtime",
    occurrences: [...["historical", "new", "justified"].map((fingerprint) => ({ fingerprint,
      occurrenceA: { path: selectedFile }, occurrenceB: { path: "apps/mobile/src/peer.ts" } })),
    { fingerprint: "outside", occurrenceA: { path: "scripts/outside-a.mjs" }, occurrenceB: { path: "scripts/outside-b.mjs" } }],
    fingerprints: new Set(["historical", "new", "justified", "outside"]), execution: { status: "PASS" },
    comparison: { status: "FAIL", failures: ["new clone fingerprints detected (2)"] },
    qualifiedNewFingerprints: ["justified"] }],
    justificationReport: { status: "VALIDATED", classifications: { KEEP_INTENTIONAL: ["runtime:justified"], NO_ACTION_NOISE: [] }, stale: [] } };
  const runnerCalls = [];
  const duplicationRunner = (settings) => { runnerCalls.push(settings); return native; };
  const nativeQualified = attachDuplicationBaselines(native, captureDuplicationBaselines(root), captureDuplicationBaselines(root));

  for (const selector of [`--files=${selectedFile}`, "--dir=apps/web/src"]) {
    const result = await runQualityProfile("duplication", { root, persist: false,
      options: parseQualitySelectors([selector, "--measure"], "duplication"),
      snapshot: () => ({ auditedHead }), duplicationRunner });
    const historical = result.findings.find((finding) => finding.finding.fingerprint === "historical");
    const added = result.findings.find((finding) => finding.finding.fingerprint === "new");
    const justified = result.findings.find((finding) => finding.finding.fingerprint === "justified");
    assert.equal(historical.baselineStatus, "HISTORICAL");
    assert.equal(added.baselineStatus, "NEW");
    assert.equal(added.policyImpact, "BLOCKING");
    assert.equal(added.ratchetViolation, true);
    assert.equal(justified.baselineStatus, "NEW");
    assert.equal(justified.disposition, "JUSTIFIED");
    assert.equal(justified.policyImpact, "INFORMATIONAL");
    assert.equal(justified.ratchetViolation, false);
    assert.equal(justified.justificationRef, "scripts/checks/duplication-justifications.json#runtime:justified");
    assert.deepEqual(result.findings.map((finding) => finding.finding.fingerprint), ["historical", "new", "justified"]);
    assert.equal(added.finding.occurrenceB.path, "apps/mobile/src/peer.ts", "the unselected partner remains traceable");
    for (const finding of result.findings) {
      const expected = qualifyQualityFinding(finding.finding, "duplication", nativeQualified);
      for (const key of ["baselineStatus", "policyImpact", "disposition", "ratchetViolation", "justificationRef"]) {
        assert.equal(finding[key], expected[key], `${finding.finding.fingerprint} ${key} matches native qualification`);
      }
    }
    assert.equal(result.policyStatus, "FAIL");
    assert.equal(result.producers.find((entry) => entry.id === "duplication").justificationValidation, "VALIDATED");
    assert.deepEqual(runnerCalls.at(-1).justificationScopes, ["runtime"]);
    if (selector.startsWith("--dir=")) {
      const reportPath = path.join(root, "artifacts", "profile-duplication--report.json");
      fs.mkdirSync(path.dirname(reportPath), { recursive: true });
      fs.writeFileSync(reportPath, JSON.stringify(result));
      const archive = exportAuditArchive({ root, identity: "quality-duplication-targeted", command: "audit:quality",
        args: ["duplication", selector], candidate: { sha: auditedHead }, files: [reportPath] });
      const entries = readQualityIndexZipEntries(fs.readFileSync(archive.path));
      const exported = JSON.parse(entries.get("audit-export/findings.json"));
      assert.deepEqual(exported.map((finding) => finding.baselineStatus), ["HISTORICAL", "NEW", "NEW"]);
      assert.equal(exported.find((finding) => finding.finding.fingerprint === "justified").disposition, "JUSTIFIED");
      assert.match(entries.get("audit-export/findings.csv").toString("utf8"), /HISTORICAL/);
      assert.match(entries.get("audit-export/findings.csv").toString("utf8"), /NEW/);
    }
  }
});
