import * as support from "./run-quality-audit.test-support.mjs";
const { assert, fs, os, path, test, execFileSync, exportAuditArchive, verifyAuditArchive, registerQualityAuditExport, AUDIT_MODES, attentionRequired, buildHumanDecisionsByFile, enrichTopHeavyEvaluation, createAuditPaths, executeAudit, formatQualityAuditCliResult, parseAuditMode, parseAuditScope, parseCoverageDuplicationOptions, runQualityAudit, runQualityProfile, serialize, buildQualityFileIndex, readOfflineQualityRun, readQualityIndexZipEntries, DUPLICATION_SCOPES, attachDuplicationBaselines, captureDuplicationBaselines, qualifyQualityFinding, parseQualitySelectors, acquireRetentionLock, beginActiveAudit, createQualityProjectionPaths, endActiveAudit, listFlatQualityProjectionArtifacts, releaseRetentionLock, retainQualityAuditArtifacts, writeNewFileWithWriter, sha, stableSnapshot, removedAuditMetadata, assertNoRemovedAuditMetadata, temporaryQualityRoot, tempRoot, readProjectionIndex, readQualityArtifacts, emptyComparison, fixtureResult, duplicationScopedFixture, fixtureDocumentation, complexityEngineResult, cycleEngineResult, qualityAudits, qualityFixtureManifest, writeFlatQualityRun, writeRecentQualityRuns, seedQualityRetention, retainAfterRecentRuns, writeCompleteAllQualityRun, writeLegacyQualityRun, snapshotShaFiles, runDocumentationQualityFixture } = support;

test("duplication scoped aligne CLI, manifest et agrégat sur les deux verdicts", async (t) => {
  const root = temporaryQualityRoot(t);

    const result = await runQualityAudit("all", {
      root,
      scope: "mobile",
      runId: "run-duplication-coherence",
      snapshot: () => stableSnapshot,
      engine: async (audit) => audit === "duplication"
        ? duplicationScopedFixture({ scope: "mobile", applicationStatus: "PASS", transverseStatus: "FAIL" })
        : fixtureResult(audit),
      documentationRunner: async () => fixtureDocumentation(),
      architectureBuilder: () => ({ state: "PRESENT", files: [], domains: [] }),
    });
    const duplication = result.results.find((entry) => entry.audit === "duplication");
    const aggregate = JSON.parse(fs.readFileSync(result.allPaths.report, "utf8"));
    const aggregateDuplication = aggregate.audits.find((entry) => entry.audit === "duplication");
    const cli = formatQualityAuditCliResult(result);
    assert.equal(duplication.status, "PASS");
    assert.equal(duplication.attentionRequired, false);
    assert.equal(aggregateDuplication.status, "PASS");
    assert.equal(aggregateDuplication.applicationStatus, "PASS");
    assert.equal(aggregateDuplication.transverseStatus, "FAIL");
    assert.deepEqual(aggregateDuplication.transverseDiagnostics, ["monorepo duplication ratchet exceeded"]);
    assert.ok(cli.includes("duplication: PASS; attention=false"));
    assert.ok(cli.includes("duplication.application: PASS; attention=false; measurement=PASS"));
    assert.ok(cli.includes("duplication.transverse: FAIL; attention=true"));

});

test("top-heavy distingue les décisions acquises, REVIEW_REQUIRED et les deltas", () => {
  const acquired = {
    "src/decided.ts": {
      file: "src/decided.ts",
      architectureDecision: "PROACTIVE_SPLIT",
      priority: "LATER",
      dependencyOrBlocker: "aucun",
      nextTrigger: "prochain changement",
      decisionAcquired: true,
    },
  };
  const baseEvaluation = {
    blockingFindings: [],
    reviewWarnings: [{ file: "src/decided.ts", lines: 501, bytes: 100, kind: "runtime" }],
    reviewImprovements: [],
    staleReviewBaselineEntries: [],
    staleBaselineEntries: [],
  };
  const decided = enrichTopHeavyEvaluation(baseEvaluation, acquired);
  assert.equal(decided.reviewWarningsWithDecision.length, 1);
  assert.equal(decided.reviewWarningsRequiringDecision.length, 0);
  assert.equal(attentionRequired("top-heavy", { evaluation: decided }), false);

  const undecided = enrichTopHeavyEvaluation({ ...baseEvaluation, reviewWarnings: [{ ...baseEvaluation.reviewWarnings[0], file: "src/unknown.ts" }] }, acquired);
  assert.equal(undecided.reviewWarningsWithDecision.length, 0);
  assert.equal(undecided.reviewWarningsRequiringDecision.length, 1);
  assert.equal(attentionRequired("top-heavy", { evaluation: undecided }), true);

  const reviewRequired = enrichTopHeavyEvaluation(baseEvaluation, {
    "src/decided.ts": { ...acquired["src/decided.ts"], architectureDecision: "REVIEW_REQUIRED", decisionAcquired: false },
  });
  assert.equal(reviewRequired.reviewWarningsWithDecision[0].architectureDecision, "REVIEW_REQUIRED");
  assert.equal(reviewRequired.reviewWarningsRequiringDecision.length, 1);
  assert.equal(attentionRequired("top-heavy", { evaluation: reviewRequired }), true);

  const improvement = enrichTopHeavyEvaluation({ ...baseEvaluation, reviewImprovements: [{ file: "src/decided.ts" }] }, acquired);
  assert.equal(attentionRequired("top-heavy", { evaluation: improvement }), true);
});

test("la projection humaine associe le registre canonique aux chemins", () => {
  const markdown = fs.readFileSync(path.join(process.cwd(), "documentation", "architecture", "modularity-decisions.md"), "utf8");
  const decisions = buildHumanDecisionsByFile(markdown);
  assert.equal(decisions["apps/web/src/components/chat/chat-shell.tsx"].architectureDecision, "ALREADY_MODULARIZED");
  assert.equal(decisions["apps/web/src/components/chat/chat-shell.tsx"].decisionAcquired, true);
  assert.equal(decisions["apps/web/src/components/chat/chat-shell.tsx"].priority, "NONE");
});

test("executeAudit attend la promesse de complexité et conserve ses métriques", async (t) => {
  const root = temporaryQualityRoot(t);

    const result = await executeAudit("complexity", root, {
      complexityRunner: async () => complexityEngineResult(),
    });
    assert.equal(result.status, "FAIL");
    assert.equal(result.readProvenance, "WORKTREE_LIVE");
    assert.equal(result.metrics[0].value, 23);
    assert.deepEqual(result.result.failures, [{ key: "fixture-complexity" }]);

});

test("executeAudit attend aussi la promesse de maintenabilité", async (t) => {
  const root = temporaryQualityRoot(t);

    const result = await executeAudit("maintainability", root, {
      maintainabilityRunner: async () => fixtureResult("maintainability"),
    });
    assert.equal(result.status, "PASS");
    assert.equal(result.readProvenance, "WORKTREE_LIVE");
    assert.equal(result.kind, "quality-maintainability");

});

test("executeAudit attend la promesse de cycles et conserve le gate et la comparaison", async (t) => {
  const root = temporaryQualityRoot(t);

    const result = await executeAudit("cycles", root, {
      cycleRunner: async () => cycleEngineResult(),
    });
    assert.equal(result.gateStatus, "PASS");
    assert.deepEqual(result.cycles, ["fixture-cycle"]);
    assert.deepEqual(result.comparison, { added: [], stale: [] });
    assert.equal(result.readProvenance, "WORKTREE_LIVE");

});

test("executeAudit rejette un statut cycles undefined au lieu de le classer NOT_RUN", async (t) => {
  const root = temporaryQualityRoot(t);

    const result = await executeAudit("cycles", root, {
      cycleRunner: async () => ({}),
    });
    assert.equal(result.status, "FAIL");
    assert.equal(result.error?.code, "MALFORMED_RESULT");
    assert.equal(result.readProvenance, "WORKTREE_LIVE");

});

test("executeAudit transmet expectedSha et requireVerifiedProvenance au moteur de cycles", async (t) => {
  const root = temporaryQualityRoot(t);
  const auditedHead = "e".repeat(40);

    let receivedOptions = null;
    const result = await executeAudit("cycles", root, {
      auditedHead,
      cycleRunner: async (options) => {
        receivedOptions = options;
        return {
          status: "clean",
          gateStatus: "PASS",
          baseline: { cycles: [] },
          report: {
            status: "clean",
            enumeration: "complete",
            completeness: "COMPLETE",
            provenance: { gitRef: auditedHead, measuredSource: "git", verified: true },
          },
          cycles: [],
          cycleObjects: [],
          comparison: { added: [], stale: [] },
        };
      },
    });
    assert.deepEqual(receivedOptions, {
      scope: "all",
      expectedSha: auditedHead,
      requireVerifiedProvenance: true,
    });
    assert.equal(result.gateStatus, "PASS");
    assert.equal(result.readProvenance, "COMMITTED_SNAPSHOT");

});

test("executeAudit transmet le SHA audité aux projections hotspots et testability", async (t) => {
  const root = temporaryQualityRoot(t);
  const auditedHead = "d".repeat(40);

    let hotspotSha = null;
    let testabilitySha = null;
    const hotspots = await executeAudit("hotspots", root, {
      auditedHead,
      hotspotsRunner: ({ auditedSha }) => {
        hotspotSha = auditedSha;
        return { kind: "quality-hotspots", status: "PASS", methodology: {}, summary: {}, files: [], diagnostics: [] };
      },
    });
    const testability = await executeAudit("testability", root, {
      auditedHead,
      testabilityRunner: ({ auditedSha }) => {
        testabilitySha = auditedSha;
        return { kind: "quality-testability", status: "PASS", summary: {}, domains: [], diagnostics: [] };
      },
    });
    assert.equal(hotspots.status, "PASS");
    assert.equal(testability.status, "PASS");
    assert.equal(hotspotSha, auditedHead);
    assert.equal(testabilitySha, auditedHead);

});

test("une promesse asynchrone rejetée produit un FAIL diagnostiqué et laisse les engines suivants s'exécuter", async (t) => {
  const root = temporaryQualityRoot(t);
  let snapshotCount = 0;
  const startSnapshot = { ...stableSnapshot, worktree: " M foreign.ts", worktreeClean: false, baselineStable: false };
  const endSnapshot = { ...startSnapshot, worktree: " M foreign.ts\n?? another-foreign.ts" };
  const calls = [];

    const result = await runQualityAudit("all", {
      root,
      snapshot: () => (++snapshotCount === 1 ? startSnapshot : endSnapshot),
      engine: async (audit, engineRoot, context) => {
        if (audit === "complexity") {
          return executeAudit(audit, engineRoot, {
            ...context,
            complexityRunner: async () => {
              calls.push("complexity");
              const error = new Error("fixture complexity failure");
              error.code = "FIXTURE_COMPLEXITY_FAILED";
              throw error;
            },
          });
        }
        if (audit === "cycles") {
          return executeAudit(audit, engineRoot, {
            ...context,
            cycleRunner: async () => {
              calls.push("cycles");
              return cycleEngineResult();
            },
          });
        }
        calls.push(audit);
        return fixtureResult(audit);
      },
    });

    const complexity = result.results.find((entry) => entry.audit === "complexity");
    const cycles = result.results.find((entry) => entry.audit === "cycles");
    const complexityReport = JSON.parse(fs.readFileSync(complexity.paths.report, "utf8"));
    const cyclesReport = JSON.parse(fs.readFileSync(cycles.paths.report, "utf8"));
    const manifest = JSON.parse(fs.readFileSync(result.allPaths.manifest, "utf8"));

    assert.deepEqual(calls, ["dead-code", "duplication", "top-heavy", "complexity", "cycles", "maintainability", "type-safety", "hotspots", "testability", "structure", "coverage", "ui-density", "scope-integrity"]);
    assert.equal(complexity.status, "FAIL");
    assert.equal(complexityReport.status, "FAIL");
    assert.equal(complexityReport.error.code, "FIXTURE_COMPLEXITY_FAILED");
    assert.equal(complexityReport.error.message, "fixture complexity failure");
    assert.equal(cycles.status, "PASS");
    assert.equal(cyclesReport.gateStatus, "PASS");
    assert.equal(manifest.resultClass, "FAILURE");
    assertNoRemovedAuditMetadata(manifest);

});

test("un résultat asynchrone malformé produit un FAIL diagnostiqué pour les deux branches réelles", async (t) => {
  const root = temporaryQualityRoot(t);

    const result = await runQualityAudit("all", {
      root,
      snapshot: () => stableSnapshot,
      engine: async (audit, engineRoot, context) => {
        if (audit === "complexity") {
          return executeAudit(audit, engineRoot, {
            ...context,
            complexityRunner: async () => ({ status: "PASS" }),
          });
        }
        if (audit === "cycles") {
          return executeAudit(audit, engineRoot, {
            ...context,
            cycleRunner: async () => ({ gateStatus: "PASS" }),
          });
        }
        return fixtureResult(audit);
      },
    });

    for (const audit of ["complexity", "cycles"]) {
      const entry = result.results.find((candidate) => candidate.audit === audit);
      const report = JSON.parse(fs.readFileSync(entry.paths.report, "utf8"));
      assert.equal(entry.status, "FAIL");
      assert.equal(report.status, "FAIL");
      assert.equal(report.error.code, "MALFORMED_RESULT");
    }
    assert.equal(result.status, "FAIL");

});

test("all runs each engine once, aggregates statuses and retains other results after failure", async (t) => {
  const root = temporaryQualityRoot(t);
  const calls = [];

    const result = await runQualityAudit("all", {
      root,
      snapshot: () => stableSnapshot,
      engine: async (audit) => {
        calls.push(audit);
        if (audit === "duplication") throw new Error("fixture engine failure");
        return fixtureResult(audit);
      },
    });
    assert.deepEqual(calls, ["dead-code", "duplication", "top-heavy", "complexity", "cycles", "maintainability", "type-safety", "hotspots", "testability", "structure", "coverage", "ui-density", "scope-integrity"]);
    assert.equal(result.results.length, 13);
    assert.equal(result.status, "FAIL");
    assert.equal(result.results.find((entry) => entry.audit === "duplication").status, "FAIL");
    assert.equal(result.results.find((entry) => entry.audit === "cycles").status, "PASS");
    assert.ok(fs.existsSync(result.allPaths.manifest));

});

test("all correlates the five current gate results after execution without rerunning an engine", async (t) => {
  const root = temporaryQualityRoot(t);

    const candidate = { file: "apps/web/src/example.ts", lines: 601, bytes: 20_000, kind: "runtime" };
    const result = await runQualityAudit("all", {
      root,
      snapshot: () => stableSnapshot,
      engine: async (audit) => {
        if (audit === "top-heavy") return { ...fixtureResult(audit), rows: [candidate] };
        if (audit === "complexity") return { ...fixtureResult(audit), metrics: [{ metric: "complexity", path: candidate.file, category: "React/JSX", value: 23 }] };
        return fixtureResult(audit);
      },
    });
    assert.deepEqual(
      result.results.map((entry) => entry.audit),
      ["dead-code", "duplication", "top-heavy", "complexity", "cycles", "maintainability", "type-safety", "hotspots", "testability", "structure", "coverage", "ui-density", "scope-integrity"],
    );
    const topHeavy = result.results.find((entry) => entry.audit === "top-heavy").result;
    assert.equal(topHeavy.radarProjection.rows[0].signals.size.state, "PRESENT");
    assert.equal(topHeavy.radarProjection.rows[0].signals.complexity.state, "PRESENT");

});

test("non-conflicting concurrent execution does not stop an audit or alter its findings", async (t) => {
  const root = temporaryQualityRoot(t);

    let snapshotCount = 0;
    let engineCalls = 0;
    const changed = {
      ...stableSnapshot,
    };
    const result = await runQualityAudit("dead-code", {
      root,
      runId: "run-changed",
      snapshot: () => (++snapshotCount === 1 ? { ...stableSnapshot } : changed),
      engine: async () => {
        engineCalls += 1;
        return fixtureResult("dead-code");
      },
    });
    const manifest = JSON.parse(fs.readFileSync(result.results[0].paths.manifest, "utf8"));
    assert.equal(result.status, "PASS");
    assert.equal(engineCalls, 1);
    assert.equal(manifest.auditedHead, sha);
    assert.equal(manifest.resultClass, "MEASURED");
    assertNoRemovedAuditMetadata(manifest);

});

test("an audit on an old SHA is accepted without a reproducibility classification", async (t) => {
  const root = temporaryQualityRoot(t);

    const localSnapshot = { ...stableSnapshot };
    const result = await runQualityAudit("dead-code", { root, runId: "run-local-commit", snapshot: () => localSnapshot, engine: async () => fixtureResult("dead-code") });
    const manifest = JSON.parse(fs.readFileSync(result.results[0].paths.manifest, "utf8"));
    assert.equal(result.status, "PASS");
    assert.equal(manifest.resultClass, "MEASURED");
    assertNoRemovedAuditMetadata(manifest);

});

test("each engine retains provenance and concurrent runs use distinct artifact roots", async (t) => {
  const root = temporaryQualityRoot(t);

    const engine = async (audit) => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return { ...fixtureResult(audit), readProvenance: audit === "top-heavy" ? "COMMITTED_SNAPSHOT" : "WORKTREE_LIVE" };
    };
    const [first, second] = await Promise.all([
      runQualityAudit("all", { root, runId: "run-a", snapshot: () => stableSnapshot, engine }),
      runQualityAudit("all", { root, runId: "run-b", snapshot: () => stableSnapshot, engine }),
    ]);
    assert.notEqual(first.results[0].paths.report, second.results[0].paths.report);
    assert.ok(fs.existsSync(first.allPaths.manifest));
    assert.ok(fs.existsSync(second.allPaths.manifest));
    const topHeavy = first.results.find((entry) => entry.audit === "top-heavy");
    assert.equal(topHeavy.readProvenance, "COMMITTED_SNAPSHOT");
    assert.equal(topHeavy.resultClass, "MEASURED");
    assertNoRemovedAuditMetadata(topHeavy);
    assert.equal(first.results.find((entry) => entry.audit === "dead-code").readProvenance, "WORKTREE_LIVE");

});

test("retention keeps the three most recently executed SHA directories", async (t) => {
  const root = temporaryQualityRoot(t);

    for (let index = 0; index < 4; index += 1) {
      writeFlatQualityRun(root, String(index).repeat(40), `run-${index}`, `2026-10-0${index + 1}T00:00:00.000Z`);
    }
    const retention = await retainQualityAuditArtifacts({ root });
    const directories = fs.readdirSync(path.join(root, "artifacts", "quality-audits"), { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
    assert.equal(retention.status, "PASS");
    assert.deepEqual(directories, ["1".repeat(40), "2".repeat(40), "3".repeat(40)]);

});

test("retention protects an older complete all run in addition to the three recent SHA", async (t) => {
  const root = temporaryQualityRoot(t);
  const completeAllSha = "0".repeat(40);
    writeCompleteAllQualityRun(root, completeAllSha, "run-all", "2026-10-01T00:00:00.000Z", { withProjection: true });
  writeRecentQualityRuns(root);

  const retention = await retainQualityAuditArtifacts({ root });

  assert.deepEqual(retention.protectedAll, { auditedHead: completeAllSha, runId: "run-all", generatedAt: "2026-10-01T00:00:00.000Z" });
  assert.ok(retention.retainedSha.includes(completeAllSha));
  assert.equal(retention.removedSha.includes(completeAllSha), false);
  assert.equal(fs.existsSync(createQualityProjectionPaths({ root, auditedHead: completeAllSha, runId: "run-all" }).index), true);
  assert.equal(fs.existsSync(createQualityProjectionPaths({ root, auditedHead: completeAllSha, runId: "run-all" }).bundle), true);
});

test("a newer complete all run replaces an older protected all outside the recent window", async (t) => {
  const root = temporaryQualityRoot(t);
  const oldAllSha = "0".repeat(40);
  const newAllSha = "3".repeat(40);
    writeCompleteAllQualityRun(root, oldAllSha, "run-old-all", "2026-10-01T00:00:00.000Z");
  writeFlatQualityRun(root, "1".repeat(40), "run-1", "2026-10-02T00:00:00.000Z");
  writeFlatQualityRun(root, "2".repeat(40), "run-2", "2026-10-03T00:00:00.000Z");
  writeCompleteAllQualityRun(root, newAllSha, "run-new-all", "2026-10-04T00:00:00.000Z");

  const retention = await retainQualityAuditArtifacts({ root });

  assert.deepEqual(retention.protectedAll, { auditedHead: newAllSha, runId: "run-new-all", generatedAt: "2026-10-04T00:00:00.000Z" });
  assert.ok(retention.removedSha.includes(oldAllSha));
  assert.equal(fs.existsSync(path.join(root, "artifacts", "quality-audits", oldAllSha)), false);
  assert.equal(fs.existsSync(path.join(root, "artifacts", "quality-audits", newAllSha)), true);
});

test("a complete all run with FAIL status remains eligible for protection", async (t) => {
  const root = temporaryQualityRoot(t);
  const failedAllSha = "0".repeat(40);
    writeCompleteAllQualityRun(root, failedAllSha, "run-failed-all", "2026-10-01T00:00:00.000Z", { status: "FAIL", failedAudit: "complexity" });
  writeRecentQualityRuns(root);

  const retention = await retainQualityAuditArtifacts({ root });

  assert.equal(JSON.parse(fs.readFileSync(path.join(root, "artifacts", "quality-audits", failedAllSha, "all--run-failed-all--manifest.json"), "utf8")).status, "FAIL");
  assert.deepEqual(retention.protectedAll, { auditedHead: failedAllSha, runId: "run-failed-all", generatedAt: "2026-10-01T00:00:00.000Z" });
  assert.equal(retention.removedSha.includes(failedAllSha), false);
});

test("an incomplete all run cannot replace the latest complete all and remains ambiguous", async (t) => {
  const root = temporaryQualityRoot(t);
  const completeAllSha = "0".repeat(40);
  const incompleteAllSha = "1".repeat(40);
    writeCompleteAllQualityRun(root, completeAllSha, "run-complete", "2026-10-01T00:00:00.000Z");
  writeFlatQualityRun(root, incompleteAllSha, "run-incomplete", "2026-10-02T00:00:00.000Z", [...qualityAudits, "all"]);
  fs.unlinkSync(path.join(root, "artifacts", "quality-audits", incompleteAllSha, "all--run-incomplete--report.json"));
  for (let index = 2; index < 5; index += 1) writeFlatQualityRun(root, String(index).repeat(40), `run-${index}`, `2026-10-0${index + 1}T00:00:00.000Z`);

  const retention = await retainQualityAuditArtifacts({ root });

  assert.deepEqual(retention.protectedAll, { auditedHead: completeAllSha, runId: "run-complete", generatedAt: "2026-10-01T00:00:00.000Z" });
  assert.equal(retention.removedSha.includes(completeAllSha), false);
  assert.equal(fs.existsSync(path.join(root, "artifacts", "quality-audits", incompleteAllSha)), true);
  assert.ok(retention.diagnostics.some((entry) => entry.includes(`${incompleteAllSha}:missing:all:run-incomplete:report`)));
});

test("multiple complete all runs on one SHA protect the most recent run", async (t) => {
  const root = temporaryQualityRoot(t);
  const auditedHead = "0".repeat(40);
    writeCompleteAllQualityRun(root, auditedHead, "run-old", "2026-10-01T00:00:00.000Z");
  writeCompleteAllQualityRun(root, auditedHead, "run-new", "2026-10-02T00:00:00.000Z");
  writeRecentQualityRuns(root, { dayOffset: 2 });

  const retention = await retainQualityAuditArtifacts({ root });

  assert.deepEqual(retention.protectedAll, { auditedHead, runId: "run-new", generatedAt: "2026-10-02T00:00:00.000Z" });
  assert.equal(retention.removedSha.includes(auditedHead), false);
  assert.equal(fs.existsSync(path.join(root, "artifacts", "quality-audits", auditedHead, "all--run-old--manifest.json")), true);
  assert.equal(fs.existsSync(path.join(root, "artifacts", "quality-audits", auditedHead, "all--run-new--manifest.json")), true);
});

test("quatre SHA valides avec projections suivent la rétention du SHA", async (t) => {
  const root = temporaryQualityRoot(t);
  const oldest = "0".repeat(40);
    for (let index = 0; index < 4; index += 1) {
    const auditedHead = String(index).repeat(40);
    const runId = `run-${index}`;
    writeFlatQualityRun(root, auditedHead, runId, `2026-10-0${index + 1}T00:00:00.000Z`, [...qualityAudits, "all"]);
    const projection = createQualityProjectionPaths({ root, auditedHead, runId });
    fs.writeFileSync(projection.index, JSON.stringify({ schemaVersion: 1, kind: "quality-file-index", auditedHead, runId }));
    fs.writeFileSync(projection.summary, "# quality index\n");
    fs.writeFileSync(projection.bundle, Buffer.from("PK\x03\x04fixture"));
    assert.equal(listFlatQualityProjectionArtifacts({ root, auditedSha: auditedHead }).length, 3);
  }

  const retention = await retainQualityAuditArtifacts({ root });

  assert.equal(retention.status, "PASS");
  assert.ok(retention.removedSha.includes(oldest));
  assert.equal(fs.existsSync(path.join(root, "artifacts", "quality-audits", oldest)), false);
  assert.equal(retention.diagnostics.some((entry) => entry.includes("UNKNOWN_CONTENT_PRESERVED")), false);
});
