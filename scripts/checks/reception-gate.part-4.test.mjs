import * as support from "./reception-gate.test-support.mjs";
const { assert, createHash, execFileSync, initializeTemporaryRepository, writeTemporaryRepositoryFile, fs, os, path, test, runWithExecutionEvidence, prepareCommitAttributionIntent, finalizeCommitAttribution, fileURLToPath, COVERAGE_ENFORCEMENT_POLICY, COVERAGE_ENFORCEMENT_SUSPENDED, NODE_PYTHON_RISK_FAMILIES, classifyCoverageFile, evaluateCandidateFileCoverage, getApplicableCoverageMetrics, DUPLICATION_IMPROVEMENT_TARGETS, detectIdenticalNewTests, evaluateReception, extractNormalizedTestBodies, inferRuntimeScope, isInstrumentableRuntimeFile, validateReceptionException, provenEmptyMetrics, readSummaryMetricsByFile, readVerifiedScopedRunOccurrences, runReceptionCheck, DUPLICATION_TOOL_VERSION, repositoryRoot, SHA_A, SHA_B, initializeReceptionRepository, installReceptionCliFixture, metric, fullMetrics, PASS_SCENARIO, evaluateTrustedReception } = support;

test("AST test-body detection preserves string literals, execution context, historical duplicates, and Git candidate isolation", () => {
  const pythonBodies = extractNormalizedTestBodies(
    "def test_python_ast_works():\n    assert 2 + 2 == 4\n",
    "test_python_ast.py",
  );
  assert.equal(pythonBodies.length, 1);
  assert.equal(pythonBodies[0].title, "test_python_ast_works");
  const pythonUnicodeBodies = extractNormalizedTestBodies(
    'def test_unicode_source_round_trips():\n    assert "📍♻️⚠️"\n',
    "test_unicode_source.py",
  );
  assert.equal(pythonUnicodeBodies.length, 1);
  assert.match(pythonUnicodeBodies[0].body, /📍♻️⚠️/u);

  // 1. "a  b" vs "a b" must NOT collide
  const diffLiterals = extractNormalizedTestBodies(
    'it("t1", () => { expect(fn("a  b")).toBe("a  b"); });\nit("t2", () => { expect(fn("a b")).toBe("a b"); });',
    "sample.test.ts",
  );
  assert.equal(diffLiterals.length, 2);
  assert.notEqual(diffLiterals[0].hash, diffLiterals[1].hash);

  // Identically named functions from separate domain modules own separate
  // scenarios, while equivalent imports still produce an identical-test hit.
  const moduleOwnedTests = {
    "geo/greater-paris.test.ts": 'import { it, expect } from "vitest"; import { isGreaterParisZone } from "./greater-paris"; it("covers Paris", () => { expect(isGreaterParisZone("15e arrondissement")).toBe(true); });',
    "geo/paris-neighborhood.test.ts": 'import { it, expect } from "vitest"; import { isGreaterParisZone } from "./paris-neighborhood"; it("covers Paris", () => { expect(isGreaterParisZone("15e arrondissement")).toBe(true); });',
    "geo/greater-paris-copy.test.ts": 'import { it, expect } from "vitest"; import { isGreaterParisZone } from "./greater-paris.ts"; it("covers Paris", () => { expect(isGreaterParisZone("15e arrondissement")).toBe(true); });',
  };
  assert.equal(detectIdenticalNewTests({
    testFiles: ["geo/greater-paris.test.ts", "geo/paris-neighborhood.test.ts"],
    readFile: (file) => moduleOwnedTests[file],
  }).length, 0);
  assert.equal(detectIdenticalNewTests({
    testFiles: ["geo/greater-paris.test.ts", "geo/greater-paris-copy.test.ts"],
    readFile: (file) => moduleOwnedTests[file],
  }).length, 1);

  // 2. Execution context (describe) & async/parameters preserved
  const diffContext = extractNormalizedTestBodies(
    'describe("A", () => { it("t1", () => { expect(1).toBe(1); }); });\ndescribe("B", () => { it("t2", () => { expect(1).toBe(1); }); });',
    "ctx.test.ts",
  );
  assert.notEqual(diffContext[0].hash, diffContext[1].hash);

  // 3. Historical duplicate detection vs pre-existing duplicate exclusion
  const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-hist-tests-"));
  try {
    const git = initializeReceptionRepository(tmpRepo);
    fs.mkdirSync(path.join(tmpRepo, "scripts/checks"), { recursive: true });
    fs.writeFileSync(path.join(tmpRepo, "scripts/checks/hist.test.mjs"), 'test("hist", () => { expect(42).toBe(42); });\n');
    fs.writeFileSync(path.join(tmpRepo, "scripts/checks/preexisting.test.mjs"), 'test("p1", () => { expect(99).toBe(99); });\ntest("p2", () => { expect(99).toBe(99); });\n');
    git(["add", "."]);
    git(["commit", "-m", "base"]);
    const baseSha = git(["rev-parse", "HEAD"]);

    // Add a new test in preexisting.test.mjs that duplicates hist.test.mjs, while keeping p1/p2 pre-existing
    fs.writeFileSync(
      path.join(tmpRepo, "scripts/checks/preexisting.test.mjs"),
      'test("p1", () => { expect(99).toBe(99); });\ntest("p2", () => { expect(99).toBe(99); });\ntest("dup_hist", () => { expect(42).toBe(42); });\n',
    );
    git(["add", "."]);
    git(["commit", "-m", "add dup of historical"]);
    const headSha = git(["rev-parse", "HEAD"]);

    // Dirty worktree change by another writer must be ignored when reading Git candidate
    fs.writeFileSync(
      path.join(tmpRepo, "scripts/checks/preexisting.test.mjs"),
      'test("dirty_worktree", () => { expect(777).toBe(777); });\n',
    );

    const dups = detectIdenticalNewTests({
      repositoryRoot: tmpRepo,
      candidateRef: headSha,
      baseRef: baseSha,
      testFiles: ["scripts/checks/preexisting.test.mjs"],
    });
    assert.equal(dups.length, 1);
    assert.equal(dups[0].fileA, "scripts/checks/hist.test.mjs");
    assert.equal(dups[0].titleB, "dup_hist");
  } finally {
    fs.rmSync(tmpRepo, { recursive: true, force: true });
  }
});

test("reception refuses textual scenarios and bare discriminatingProof.verified=true", () => {
  const res = evaluateReception({
    candidateSha: SHA_A,
    expectedCandidateSha: SHA_A,
    expectedFiles: ["apps/web/src/lib/auth/session.ts"],
    files: [{ path: "apps/web/src/lib/auth/session.ts", after: fullMetrics(95, 100) }],
    scenarios: ["textual_scenario_only"],
    isCriticalFix: true,
    discriminatingProof: { verified: true },
    duplication: {
      proofSha: SHA_A,
      proofStatus: "MEASURED",
      newCloneFingerprints: 0,
      identicalNewTests: 0,
      unjustifiedModifiedFileClones: 0,
    },
  });
  assert.equal(res.verdict, "PARTIEL");
  assert.ok(res.blockingReasons.includes("UNVALIDATED_CRITICAL_SCENARIOS"));
  assert.ok(res.unvalidatedCriticalScenarios.includes("NO_BEHAVIORAL_SCENARIOS_EXECUTED"));
  assert.ok(res.unvalidatedCriticalScenarios.includes("MISSING_DISCRIMINATING_PROOF"));
});

test("check-reception verifies external reception-exceptions.json, tampered PUBLICATION_PROOF vs covDup, and JSCPD_SCOPED_RUN integrity failures", () => {
  const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-reception-integrity-"));
  try {
    const git = initializeReceptionRepository(tmpRepo);
    fs.mkdirSync(path.join(tmpRepo, "scripts/checks"), { recursive: true });
    fs.writeFileSync(path.join(tmpRepo, "scripts/checks/mod.mjs"), "export const v = 1;\n");
    fs.writeFileSync(path.join(tmpRepo, "scripts/checks/other.mjs"), "export const o = 1;\n");
    fs.writeFileSync(path.join(tmpRepo, "scripts/checks/duplication-runtime-baseline.json"), "{malformed");
    fs.writeFileSync(path.join(tmpRepo, "scripts/checks/reception-exceptions.json"), JSON.stringify({
      exceptions: [{ file: "scripts/checks/mod.mjs", ownerApprovedBy: "Maxence", approvalRef: "PR-404" }],
    }));
    git(["add", "."]);
    git(["commit", "-m", "base"]);
    const baseSha = git(["rev-parse", "HEAD"]);

    fs.writeFileSync(path.join(tmpRepo, "scripts/checks/mod.mjs"), "export const v = 2;\n");
    git(["add", "."]);
    git(["commit", "-m", "change"]);
    const headSha = git(["rev-parse", "HEAD"]);

    // 1. Tampered covDup (empty fingerprints) vs real PUBLICATION_PROOF containing a new clone -> NEW_CLONE_FINGERPRINTS
    const proofDir = path.join(tmpRepo, "artifacts/duplication-publication", headSha, "run-1");
    for (const s of ["runtime", "tests", "fixtures/data", "sql-tests"]) {
      fs.mkdirSync(path.join(proofDir, s), { recursive: true });
      const hasClone = s === "runtime";
      fs.writeFileSync(path.join(proofDir, s, "jscpd-report.json"), JSON.stringify({
        statistics: { total: { sources: 1, lines: 10, tokens: 10, clones: hasClone ? 1 : 0, duplicatedLines: 0, duplicatedTokens: 0, percentage: 0, percentageTokens: 0, newClones: 0 } },
        duplicates: hasClone ? [{ firstFile: { name: "scripts/checks/mod.mjs", start: 1, end: 5 }, secondFile: { name: "scripts/checks/other.mjs", start: 1, end: 5 } }] : [],
      }));
      fs.writeFileSync(path.join(proofDir, s, "jscpd-report.sarif"), JSON.stringify({
        runs: [{
          results: hasClone ? [{
            partialFingerprints: { "jscpdCloneHash/v1": "dddddddddddddddd" },
            locations: [{ physicalLocation: { artifactLocation: { uri: "scripts/checks/mod.mjs" }, region: { startLine: 1, endLine: 5 } } }],
            relatedLocations: [{ physicalLocation: { artifactLocation: { uri: "scripts/checks/other.mjs" }, region: { startLine: 1, endLine: 5 } } }],
          }] : [],
        }],
      }));
    }
    const proofFile = path.join(proofDir, "duplication-publication-proof.json");
    const proof = {
      scopes: ["runtime", "tests", "fixtures/data", "sql-tests"].map((name) => ({
        name,
        report: { jsonPath: `${name}/jscpd-report.json`, sarifPath: `${name}/jscpd-report.sarif` },
      })),
    };
    fs.writeFileSync(proofFile, JSON.stringify(proof));

    const reportPath = path.join(tmpRepo, "report.json");
    fs.writeFileSync(reportPath, JSON.stringify({
      scenarios: [{ name: "s1", status: "PASS", command: "node --test", exitCode: 0 }],
    }));
    const covDupPath = path.join(tmpRepo, "covdup.json");
    const baseCovDup = {
      auditedSha: headSha,
      status: "PASS",
      measurementStatus: "MEASURED",
      provenance: { duplication: { source: "PUBLICATION_PROOF" } },
      files: [{
        path: "scripts/checks/mod.mjs",
        runtime: "node",
        instrumentable: true,
        coverage: { state: "MEASURED", statements: { covered: 95, total: 100 }, lines: { covered: 95, total: 100 }, functions: { covered: 10, total: 10 }, branches: { covered: 20, total: 20 } },
        duplication: { fingerprints: [] }, // tampered!
      }],
    };
    fs.writeFileSync(covDupPath, JSON.stringify(baseCovDup));

    const tamperedRes = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${baseSha}`, `--report=${reportPath}`, `--coverage-duplication-report=${covDupPath}`],
      validateDupProof: () => ({ status: "PASS", proof, proofFile }),
      validateCovProof: () => ({
        status: "PASS",
        root: tmpRepo,
        metricsByFile: new Map([
          ["scripts/checks/mod.mjs", { statements: { covered: 95, total: 100 }, lines: { covered: 95, total: 100 }, functions: { covered: 10, total: 10 }, branches: { covered: 20, total: 20 } }],
        ]),
      }),
    });
    assert.equal(tamperedRes.result.verdict, "PARTIEL");
    assert.ok(tamperedRes.result.blockingReasons.includes("NEW_CLONE_FINGERPRINTS"));

    // 2. JSCPD_SCOPED_RUN integrity failures (bad auditedSha, FAIL status, incomplete artifact, hash mismatch)
    for (const mutated of [
      { ...baseCovDup, auditedSha: baseSha, provenance: { duplication: { source: "JSCPD_SCOPED_RUN" } } },
      { ...baseCovDup, status: "FAIL", provenance: { duplication: { source: "JSCPD_SCOPED_RUN" } } },
      { ...baseCovDup, provenance: { duplication: { source: "JSCPD_SCOPED_RUN", reportArtifacts: [{ scope: "runtime" }] } } },
      {
        ...baseCovDup,
        provenance: {
          duplication: {
            source: "JSCPD_SCOPED_RUN",
            reportArtifacts: [{
              scope: "runtime",
              jsonPath: `artifacts/duplication-publication/${headSha}/run-1/runtime/jscpd-report.json`,
              sarifPath: `artifacts/duplication-publication/${headSha}/run-1/runtime/jscpd-report.sarif`,
              jsonSha256: "0".repeat(64),
              sarifSha256: "0".repeat(64),
            }],
          },
        },
      },
    ]) {
      fs.writeFileSync(covDupPath, JSON.stringify(mutated));
      const res = runReceptionCheck({
        repositoryRoot: tmpRepo,
        argv: [`--base-ref=${baseSha}`, `--report=${reportPath}`, `--coverage-duplication-report=${covDupPath}`],
        validateCovProof: () => ({ status: "PASS" }),
      });
      assert.equal(res.result.verdict, "PARTIEL");
      assert.ok(res.result.blockingReasons.includes("DUPLICATION_NOT_MEASURED") || res.result.blockingReasons.includes("STALE_PROOF"));
    }

    // 3. Real defaultValidateCoverageProof path for node scope fails closed when proof is absent
    fs.writeFileSync(covDupPath, JSON.stringify(baseCovDup));
    const realCovFail = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${baseSha}`, `--report=${reportPath}`, `--coverage-duplication-report=${covDupPath}`],
    });
    assert.ok(realCovFail.result.blockingReasons.includes("COVERAGE_EVIDENCE_UNVERIFIED"));
  } finally {
    fs.rmSync(tmpRepo, { recursive: true, force: true });
  }
});
