import * as support from "./reception-gate.test-support.mjs";
const { assert, createHash, execFileSync, initializeTemporaryRepository, writeTemporaryRepositoryFile, fs, os, path, test, runWithExecutionEvidence, prepareCommitAttributionIntent, finalizeCommitAttribution, fileURLToPath, COVERAGE_ENFORCEMENT_POLICY, COVERAGE_ENFORCEMENT_SUSPENDED, NODE_PYTHON_RISK_FAMILIES, classifyCoverageFile, evaluateCandidateFileCoverage, getApplicableCoverageMetrics, DUPLICATION_IMPROVEMENT_TARGETS, detectIdenticalNewTests, evaluateReception, extractNormalizedTestBodies, inferRuntimeScope, isInstrumentableRuntimeFile, validateReceptionException, provenEmptyMetrics, readSummaryMetricsByFile, readVerifiedScopedRunOccurrences, runReceptionCheck, DUPLICATION_TOOL_VERSION, repositoryRoot, SHA_A, SHA_B, initializeReceptionRepository, installReceptionCliFixture, metric, fullMetrics, PASS_SCENARIO, evaluateTrustedReception } = support;

test("check-reception rejects tampered coverage metrics, incomplete JSCPD_SCOPED_RUN, worktree exceptions, metric-scope escalation, declarative scenarios, and Python AST failures", () => {
  const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-reception-residual-"));
  try {
    const git = initializeReceptionRepository(tmpRepo);
    fs.mkdirSync(path.join(tmpRepo, "scripts/checks"), { recursive: true });
    fs.mkdirSync(path.join(tmpRepo, "maintenance/python/tests"), { recursive: true });
    fs.writeFileSync(path.join(tmpRepo, "scripts/checks/target.mjs"), "export const t = 1;\n");
    fs.writeFileSync(path.join(tmpRepo, "scripts/checks/reception-exceptions.json"), JSON.stringify({
      exceptions: [{ file: "scripts/checks/target.mjs", metric: "branches", ownerApprovedBy: "Maxence", approvalRef: "PR-500" }],
    }));
    git(["add", "."]);
    git(["commit", "-m", "base"]);
    const baseSha = git(["rev-parse", "HEAD"]);

    fs.writeFileSync(path.join(tmpRepo, "scripts/checks/target.mjs"), "export const t = 2;\n");
    git(["add", "."]);
    git(["commit", "-m", "candidate"]);
    const headSha = git(["rev-parse", "HEAD"]);

    const sha256 = (p) => createHash("sha256").update(fs.readFileSync(p)).digest("hex");
    const artifactRel = "exec-proof.json";
    fs.writeFileSync(path.join(tmpRepo, artifactRel), JSON.stringify({ candidateSha: headSha, status: "PASS" }));
    const validScenario = {
      name: "verified-artifact",
      status: "PASS",
      proofSha: headSha,
      artifactPath: artifactRel,
      artifactSha256: sha256(path.join(tmpRepo, artifactRel)),
    };

    // 1. Declarative test counts / unverified artifactPath / wrong proofSha rejected
    const badScenarios = evaluateReception({
      candidateSha: headSha,
      expectedCandidateSha: headSha,
      expectedFiles: ["scripts/checks/target.mjs"],
      files: [{ path: "scripts/checks/target.mjs", after: fullMetrics(95, 100) }],
      scenarios: [
        { name: "counts-only", status: "PASS", passed: 5, failed: 0, proofSha: headSha },
        { name: "unverified-artifact", status: "PASS", artifactPath: "missing.json", proofSha: headSha },
        { name: "wrong-sha", status: "PASS", command: "node --test", exitCode: 0, proofSha: baseSha },
      ],
      duplication: { proofSha: headSha, proofStatus: "MEASURED", newCloneFingerprints: 0, identicalNewTests: 0, unjustifiedModifiedFileClones: 0 },
    });
    assert.equal(badScenarios.verdict, "PARTIEL");
    assert.ok(badScenarios.blockingReasons.includes("UNVALIDATED_CRITICAL_SCENARIOS"));

    // 2. Metric-scoped exception cannot be escalated to lines or null
    const escalated = evaluateReception({
      candidateSha: headSha,
      expectedCandidateSha: headSha,
      expectedFiles: ["scripts/checks/target.mjs"],
      files: [{ path: "scripts/checks/target.mjs", after: { statements: metric(95, 100), lines: metric(50, 100), functions: metric(95, 100), branches: metric(50, 100) } }],
      scenarios: [validScenario],
      verifyExecutionArtifact: (rec) => rec.artifactPath === artifactRel,
      exceptions: [{ file: "scripts/checks/target.mjs", metric: null, reason: "escalate", ownerApprovedBy: "Maxence", approvalRef: "PR-500" }],
      approvedRegistry: [{ file: "scripts/checks/target.mjs", metric: "branches", ownerApprovedBy: "Maxence", approvalRef: "PR-500" }],
      duplication: { proofSha: headSha, proofStatus: "MEASURED", newCloneFingerprints: 0, identicalNewTests: 0, unjustifiedModifiedFileClones: 0 },
    });
    assert.equal(escalated.verdict, "PARTIEL");
    assert.ok(escalated.blockingReasons.includes("UNAUTHORIZED_EXCEPTIONS"));

    // 3. Worktree-only reception-exceptions.json is ignored by check-reception
    fs.writeFileSync(path.join(tmpRepo, "scripts/checks/reception-exceptions.json"), JSON.stringify({
      exceptions: [{ file: "scripts/checks/target.mjs", metric: "lines", ownerApprovedBy: "Maxence", approvalRef: "PR-999" }],
    }));
    const reportPath = path.join(tmpRepo, "rep.json");
    fs.writeFileSync(reportPath, JSON.stringify({
      scenarios: [validScenario],
      exceptions: [{ file: "scripts/checks/target.mjs", metric: "lines", reason: "dirty worktree", ownerApprovedBy: "Maxence", approvalRef: "PR-999" }],
    }));
    const worktreeExc = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${baseSha}`, `--report=${reportPath}`],
    });
    assert.ok(worktreeExc.result.blockingReasons.includes("UNAUTHORIZED_EXCEPTIONS"));

    // 4. Tampered covDup.files metrics vs verified coverage summary -> COVERAGE_METRICS_TAMPERED
    const covDupPath = path.join(tmpRepo, "covdup.json");
    fs.writeFileSync(covDupPath, JSON.stringify({
      auditedSha: headSha,
      status: "PASS",
      measurementStatus: "MEASURED",
      provenance: { duplication: { source: "PUBLICATION_PROOF" } },
      files: [{
        path: "scripts/checks/target.mjs",
        runtime: "node",
        instrumentable: true,
        coverage: { state: "MEASURED", statements: { covered: 99, total: 100 }, lines: { covered: 99, total: 100 }, functions: { covered: 10, total: 10 }, branches: { covered: 20, total: 20 } },
      }],
    }));
    const covTampered = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${baseSha}`, `--report=${reportPath}`, `--coverage-duplication-report=${covDupPath}`],
      validateCovProof: () => ({
        status: "PASS",
        root: tmpRepo,
        metricsByFile: new Map([
          ["scripts/checks/target.mjs", { statements: { covered: 40, total: 100 }, lines: { covered: 40, total: 100 }, functions: { covered: 4, total: 10 }, branches: { covered: 8, total: 20 } }],
        ]),
      }),
    });
    assert.equal(covTampered.result.verdict, "PARTIEL");
    assert.ok(covTampered.result.blockingReasons.includes("COVERAGE_METRICS_TAMPERED"));

    // 5. JSCPD_SCOPED_RUN rejects duplicate/unknown/omitted scopes and failed execution
    const jscpdJsonPath = path.join(tmpRepo, "jscpd.json");
    const jscpdSarifPath = path.join(tmpRepo, "jscpd.sarif");
    fs.writeFileSync(jscpdJsonPath, JSON.stringify({ statistics: { total: { sources: 1, lines: 10, tokens: 10, clones: 0, duplicatedLines: 0, duplicatedTokens: 0, percentage: 0, percentageTokens: 0, newClones: 0 } }, duplicates: [] }));
    fs.writeFileSync(jscpdSarifPath, JSON.stringify({ runs: [{ results: [] }] }));
    const artBase = {
      scope: "runtime",
      jsonPath: "jscpd.json",
      sarifPath: "jscpd.sarif",
      jsonSha256: sha256(jscpdJsonPath),
      sarifSha256: sha256(jscpdSarifPath),
      execution: { status: "PASS", exitCode: 0, signal: null },
    };
    for (const badArtifacts of [
      [artBase, artBase], // duplicate scope
      [{ ...artBase, scope: "unknown-scope" }], // unknown scope
      [{ ...artBase, scope: "tests" }], // missing required runtime scope
      [{ ...artBase, execution: { status: "FAIL", exitCode: 1, signal: null } }], // failed execution
    ]) {
      fs.writeFileSync(covDupPath, JSON.stringify({
        auditedSha: headSha,
        status: "PASS",
        measurementStatus: "MEASURED",
        provenance: {
          duplication: {
            source: "JSCPD_SCOPED_RUN",
            candidateSha: headSha,
            toolVersion: { actual: "5.4.3" },
            reportArtifacts: badArtifacts,
          },
        },
        files: [],
      }));
      const badDup = runReceptionCheck({
        repositoryRoot: tmpRepo,
        argv: [`--base-ref=${baseSha}`, `--report=${reportPath}`, `--coverage-duplication-report=${covDupPath}`],
        validateCovProof: () => ({
          status: "PASS",
          root: tmpRepo,
          metricsByFile: new Map([
            ["scripts/checks/target.mjs", { statements: { covered: 95, total: 100 }, lines: { covered: 95, total: 100 }, functions: { covered: 10, total: 10 }, branches: { covered: 20, total: 20 } }],
          ]),
        }),
      });
      assert.equal(badDup.result.verdict, "PARTIEL");
      assert.ok(badDup.result.blockingReasons.includes("DUPLICATION_NOT_MEASURED"));
    }

    // 6. Python AST parse failure in modified test file -> IDENTICAL_TESTS_NOT_MEASURED (never empty list)
    fs.writeFileSync(path.join(tmpRepo, "maintenance/python/tests/test_broken.py"), "def test_bad(:\n  pass\n");
    git(["add", "maintenance/python/tests/test_broken.py"]);
    git(["commit", "-m", "broken python test"]);
    const brokenPyRes = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${headSha}`, `--report=${reportPath}`],
    });
    assert.equal(brokenPyRes.result.verdict, "PARTIEL");
    assert.ok(brokenPyRes.result.blockingReasons.includes("IDENTICAL_TESTS_NOT_MEASURED"));

    // 7. Real coverage-summary.json + coverage.xml derivation & createArtifactVerifier mismatch checks
    fs.mkdirSync(path.join(tmpRepo, "scripts/coverage"), { recursive: true });
    fs.writeFileSync(path.join(tmpRepo, "scripts/coverage/coverage-summary.json"), JSON.stringify({
      total: { lines: { covered: 95, total: 100 } },
      "scripts/checks/target.mjs": {
        statements: { covered: 95, total: 100 },
        lines: { covered: 95, total: 100 },
        functions: { covered: 10, total: 10 },
        branches: { covered: 20, total: 20 },
      },
    }));
    fs.writeFileSync(path.join(tmpRepo, "maintenance/python/coverage.xml"), [
      "<coverage><packages><package><classes>",
      '<class filename="src/app.py"><lines><line number="1" hits="1" condition-coverage="100% (2/2)"/><line number="2" hits="0"/></lines></class>',
      "</classes></package></packages></coverage>",
    ].join("\n"));
    fs.writeFileSync(path.join(tmpRepo, "maintenance/python/tests/test_broken.py"), "def test_ok():\n  assert 1 == 1\n");
    git(["add", "maintenance/python/tests/test_broken.py"]);
    git(["commit", "-m", "fix python test"]);
    const fixedSha = git(["rev-parse", "HEAD"]);
    fs.appendFileSync(path.join(tmpRepo, ".git/info/exclude"), "\n*\n");
    fs.writeFileSync(path.join(tmpRepo, "scripts/checks/reception-exceptions.json"), git(["show", "HEAD:scripts/checks/reception-exceptions.json"]));
    fs.unlinkSync(path.join(tmpRepo, artifactRel));
    const fixtureArgv = [process.execPath, "-e", "process.stdout.write('fixture')"];
    runWithExecutionEvidence({ repositoryRoot: tmpRepo, artifactPath: artifactRel, argv: fixtureArgv });
    fs.writeFileSync(reportPath, JSON.stringify({
      scenarios: [{
        name: "verified-artifact",
        status: "PASS",
        proofSha: fixedSha,
        argv: fixtureArgv, command: fixtureArgv.join(" "),
        exitCode: 0,
        artifactPath: artifactRel,
        artifactSha256: sha256(path.join(tmpRepo, artifactRel)),
      }],
    }));
    fs.writeFileSync(covDupPath, JSON.stringify({
      auditedSha: fixedSha,
      status: "PASS",
      measurementStatus: "MEASURED",
      provenance: {
        duplication: {
          source: "JSCPD_SCOPED_RUN",
          candidateSha: fixedSha,
          candidateTreeSha: git(["rev-parse", `${fixedSha}^{tree}`]),
          candidateTreeVerified: true,
          toolVersion: { actual: "5.4.3" },
          reportArtifacts: [{
            scope: "tests",
            jsonPath: "jscpd.json",
            sarifPath: "jscpd.sarif",
            jsonSha256: sha256(jscpdJsonPath),
            sarifSha256: sha256(jscpdSarifPath),
            execution: { status: "PASS", exitCode: 0, signal: null },
          }],
        },
      },
      files: [],
    }));
    const realArtifactRes = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${headSha}`, `--report=${reportPath}`, `--coverage-duplication-report=${covDupPath}`],
      validateCovProof: ({ scope }) => ({ status: "PASS", root: tmpRepo, scope }),
    });
    assert.equal(realArtifactRes.result.verdict, "PARTIEL");
    assert.ok(realArtifactRes.result.blockingReasons.includes("GIT_ATTRIBUTION_UNVERIFIED"));

    // 8. Exercise Python Cobertura derivation + JSCPD_SCOPED_RUN candidateSha/toolVersion mismatch
    fs.writeFileSync(path.join(tmpRepo, "maintenance/python/app_mod.py"), "def f():\n  return 1\n");
    git(["add", "-f", "maintenance/python/app_mod.py"]);
    git(["commit", "-m", "py mod"]);
    const pySha = git(["rev-parse", "HEAD"]);
    fs.writeFileSync(path.join(tmpRepo, "maintenance/python/coverage.xml"), [
      "<coverage><packages><package><classes>",
      '<class filename="app_mod.py"><lines><line number="1" hits="1" condition-coverage="100% (2/2)"/><line number="2" hits="1"/></lines></class>',
      "</classes></package></packages></coverage>",
    ].join("\n"));
    fs.writeFileSync(covDupPath, JSON.stringify({
      auditedSha: pySha,
      status: "PASS",
      measurementStatus: "MEASURED",
      provenance: {
        duplication: {
          source: "JSCPD_SCOPED_RUN",
          candidateSha: fixedSha, // mismatch!
          toolVersion: { actual: "0.0.0" },
          reportArtifacts: [],
        },
      },
      files: [],
    }));
    const pyRes = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${fixedSha}`, `--report=${reportPath}`, `--coverage-duplication-report=${covDupPath}`],
      validateCovProof: ({ scope }) => ({ status: "PASS", root: tmpRepo, scope }),
    });
    assert.equal(pyRes.result.verdict, "PARTIEL");
    assert.ok(pyRes.result.blockingReasons.includes("DUPLICATION_NOT_MEASURED"));

    // 9. QUAL-RECEPTION-003 adversarial checks:
    // 9a. Bare command declaration without artifactPath is rejected
    fs.writeFileSync(reportPath, JSON.stringify({
      scenarios: [{ name: "bare-cmd", status: "PASS", command: "node --test", exitCode: 0, proofSha: pySha }],
    }));
    const bareCmdRes = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${fixedSha}`, `--report=${reportPath}`, `--coverage-duplication-report=${covDupPath}`],
      validateCovProof: () => ({ status: "PASS", root: tmpRepo }),
    });
    assert.equal(bareCmdRes.result.verdict, "PARTIEL");
    assert.ok(bareCmdRes.result.blockingReasons.includes("UNVALIDATED_CRITICAL_SCENARIOS"));

    // 9b. Artifact JSON with status: FAIL and exitCode: 1 is rejected even with matching candidateSha and sha256
    const failArtPath = path.join(tmpRepo, "fail-artifact.json");
    fs.writeFileSync(failArtPath, JSON.stringify({ candidateSha: pySha, status: "FAIL", exitCode: 1 }));
    fs.writeFileSync(reportPath, JSON.stringify({
      scenarios: [{ name: "fail-art", status: "PASS", proofSha: pySha, artifactPath: "fail-artifact.json", artifactSha256: sha256(failArtPath) }],
    }));
    const failArtRes = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${fixedSha}`, `--report=${reportPath}`, `--coverage-duplication-report=${covDupPath}`],
      validateCovProof: () => ({ status: "PASS", root: tmpRepo }),
    });
    assert.equal(failArtRes.result.verdict, "PARTIEL");
    assert.ok(failArtRes.result.blockingReasons.includes("UNVALIDATED_CRITICAL_SCENARIOS"));

    // 9c. Artifact JSON with missing candidateSha is rejected even with status: PASS
    const noShaArtPath = path.join(tmpRepo, "nosha-artifact.json");
    fs.writeFileSync(noShaArtPath, JSON.stringify({ status: "PASS", exitCode: 0 }));
    fs.writeFileSync(reportPath, JSON.stringify({
      scenarios: [{ name: "nosha-art", status: "PASS", proofSha: pySha, artifactPath: "nosha-artifact.json", artifactSha256: sha256(noShaArtPath) }],
    }));
    const noShaArtRes = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${fixedSha}`, `--report=${reportPath}`, `--coverage-duplication-report=${covDupPath}`],
      validateCovProof: () => ({ status: "PASS", root: tmpRepo }),
    });
    assert.equal(noShaArtRes.result.verdict, "PARTIEL");
    assert.ok(noShaArtRes.result.blockingReasons.includes("UNVALIDATED_CRITICAL_SCENARIOS"));

    // 9d. JSCPD_SCOPED_RUN with candidateTreeVerified: false (dirty worktree) is rejected
    fs.writeFileSync(covDupPath, JSON.stringify({
      auditedSha: pySha,
      status: "PASS",
      measurementStatus: "MEASURED",
      provenance: {
        duplication: {
          source: "JSCPD_SCOPED_RUN",
          candidateSha: pySha,
          candidateTreeSha: git(["rev-parse", `${pySha}^{tree}`]),
          candidateTreeVerified: false,
          toolVersion: { actual: "5.4.3" },
          reportArtifacts: [{
            scope: "runtime",
            jsonPath: "jscpd.json",
            sarifPath: "jscpd.sarif",
            jsonSha256: sha256(jscpdJsonPath),
            sarifSha256: sha256(jscpdSarifPath),
            execution: { status: "PASS", exitCode: 0, signal: null },
          }],
        },
      },
      files: [],
    }));
    const dirtyTreeDupRes = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${fixedSha}`, `--report=${reportPath}`, `--coverage-duplication-report=${covDupPath}`],
      validateCovProof: () => ({ status: "PASS", root: tmpRepo }),
    });
    assert.equal(dirtyTreeDupRes.result.verdict, "PARTIEL");
    assert.ok(dirtyTreeDupRes.result.blockingReasons.includes("DUPLICATION_NOT_MEASURED"));
  } finally {
    fs.rmSync(tmpRepo, { recursive: true, force: true });
  }
});
