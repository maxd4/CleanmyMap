import * as support from "./reception-gate.test-support.mjs";
const { assert, createHash, execFileSync, initializeTemporaryRepository, writeTemporaryRepositoryFile, fs, os, path, test, runWithExecutionEvidence, prepareCommitAttributionIntent, finalizeCommitAttribution, fileURLToPath, COVERAGE_ENFORCEMENT_POLICY, COVERAGE_ENFORCEMENT_SUSPENDED, NODE_PYTHON_RISK_FAMILIES, classifyCoverageFile, evaluateCandidateFileCoverage, getApplicableCoverageMetrics, DUPLICATION_IMPROVEMENT_TARGETS, detectIdenticalNewTests, evaluateReception, extractNormalizedTestBodies, inferRuntimeScope, isInstrumentableRuntimeFile, validateReceptionException, provenEmptyMetrics, readSummaryMetricsByFile, readVerifiedScopedRunOccurrences, runReceptionCheck, DUPLICATION_TOOL_VERSION, repositoryRoot, SHA_A, SHA_B, initializeReceptionRepository, installReceptionCliFixture, metric, fullMetrics, PASS_SCENARIO, evaluateTrustedReception } = support;

test("CLI runReceptionCheck enforces Git diff, rejects fabricated/incomplete/unattested reports, and accepts authentic complete reports", () => {
  const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-check-reception-cli-"));
  try {
    const git = initializeReceptionRepository(tmpRepo);

    fs.mkdirSync(path.join(tmpRepo, "apps/web/src/lib/actions"), { recursive: true });
    fs.mkdirSync(path.join(tmpRepo, "scripts/checks"), { recursive: true });
    fs.writeFileSync(path.join(tmpRepo, "apps/web/src/lib/actions/a.ts"), "export const a = 1;\n");
    fs.writeFileSync(path.join(tmpRepo, "scripts/checks/duplication-justifications.json"), JSON.stringify({
      schemaVersion: 1,
      justifications: [{ scope: "runtime", fingerprint: "aaaaaaaaaaaaaaaa", classification: "KEEP_INTENTIONAL", reason: "ok", evidence: "x", reviewedRef: SHA_A }],
    }));
    fs.writeFileSync(path.join(tmpRepo, "scripts/checks/duplication-runtime-baseline.json"), JSON.stringify({
      version: 1,
      fingerprints: { "bbbbbbbbbbbbbbbb": 1 },
    }));
    git(["add", "."]);
    git(["commit", "-m", "base"]);
    const baseSha = git(["rev-parse", "HEAD"]);

    // Second commit modifies a.ts and b.ts, plus adds identical tests
    fs.writeFileSync(path.join(tmpRepo, "apps/web/src/lib/actions/a.ts"), "export const a = 2;\n");
    fs.writeFileSync(path.join(tmpRepo, "apps/web/src/lib/actions/b.ts"), "export const b = 2;\n");
    fs.writeFileSync(path.join(tmpRepo, "apps/web/src/lib/actions/a.test.ts"), 'it("t1", () => { expect(1).toBe(1); });\nit("t2", () => { expect(1).toBe(1); });\n');
    git(["add", "."]);
    git(["commit", "-m", "feat"]);
    const headSha = git(["rev-parse", "HEAD"]);

    // 1. Artificially reduced expectedFiles + omitted b.ts -> PARTIEL
    const reducedReportPath = path.join(tmpRepo, "reduced.json");
    fs.writeFileSync(reducedReportPath, JSON.stringify({
      expectedFiles: ["apps/web/src/lib/actions/a.ts"],
      scenarios: ["s1"],
    }));
    const reduced = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${baseSha}`, `--report=${reducedReportPath}`],
    });
    assert.equal(reduced.result.verdict, "PARTIEL");
    assert.ok(reduced.result.blockingReasons.includes("ARTIFICIALLY_REDUCED_PERIMETER"));
    assert.ok(reduced.result.blockingReasons.includes("GIT_ATTRIBUTION_UNVERIFIED"));

    // 2. Unattested covDup report (PUBLICATION_PROOF fails validation) + identical tests -> PARTIEL
    const covDupPath = path.join(tmpRepo, "covdup.json");
    fs.writeFileSync(covDupPath, JSON.stringify({
      auditedSha: headSha,
      status: "PASS",
      measurementStatus: "MEASURED",
      provenance: { duplication: { source: "PUBLICATION_PROOF" } },
      files: [
        {
          path: "apps/web/src/lib/actions/a.ts",
          runtime: "web",
          instrumentable: true,
          coverage: { state: "MEASURED", ...fullMetrics(90, 100), functions: metric(9, 10), branches: metric(18, 20) },
          duplication: { fingerprints: ["bbbbbbbbbbbbbbbb"] }, // historical baseline fp
        },
        {
          path: "apps/web/src/lib/actions/b.ts",
          runtime: "web",
          instrumentable: true,
          coverage: { state: "NOT_MEASURED" },
          duplication: { fingerprints: [] },
        },
      ],
    }));
    const reportScenariosPath = path.join(tmpRepo, "scenarios.json");
    fs.writeFileSync(reportScenariosPath, JSON.stringify({
      scenarios: [{ name: "s1", status: "PASS", command: "node --test apps/web/src/lib/actions/a.test.ts", exitCode: 0, proofSha: headSha }],
    }));
    const unattested = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${baseSha}`, `--report=${reportScenariosPath}`, `--coverage-duplication-report=${covDupPath}`],
      validateDupProof: () => { throw new Error("invalid proof"); },
    });
    assert.equal(unattested.result.verdict, "PARTIEL");
    assert.ok(unattested.result.blockingReasons.includes("DUPLICATION_NOT_MEASURED"));
    assert.ok(unattested.result.blockingReasons.includes("GIT_ATTRIBUTION_UNVERIFIED"));
    assert.ok(unattested.result.blockingReasons.includes("IDENTICAL_NEW_TESTS"));

    // 3. Fix identical test, mark b.ts MEASURED, pass valid PUBLICATION_PROOF, historical clone bbbbbbbbbbbbbbbb allowed -> TERMINÉ
    fs.writeFileSync(path.join(tmpRepo, "apps/web/src/lib/actions/a.test.ts"), 'it("t1", () => { expect(1).toBe(1); });\nit("t2", () => { expect(2).toBe(2); });\n');
    git(["add", "apps/web/src/lib/actions/a.test.ts"]);
    git(["commit", "-m", "fix test"]);
    const finalSha = git(["rev-parse", "HEAD"]);
    const measuredActionCoverage = { state: "MEASURED", statements: { covered: 90, total: 100 }, lines: { covered: 90, total: 100 }, functions: { covered: 9, total: 10 }, branches: { covered: 18, total: 20 } };
    fs.writeFileSync(covDupPath, JSON.stringify({
      auditedSha: finalSha,
      status: "PASS",
      measurementStatus: "MEASURED",
      provenance: { duplication: { source: "PUBLICATION_PROOF" } },
      files: [
        {
          path: "apps/web/src/lib/actions/a.ts",
          runtime: "web",
          instrumentable: true,
          coverage: structuredClone(measuredActionCoverage),
          duplication: { fingerprints: ["bbbbbbbbbbbbbbbb"] },
        },
        {
          path: "apps/web/src/lib/actions/b.ts",
          runtime: "web",
          instrumentable: true,
          coverage: structuredClone(measuredActionCoverage),
          duplication: { fingerprints: [] },
        },
      ],
    }));
    fs.appendFileSync(path.join(tmpRepo, ".git/info/exclude"), "\n*\n");
    const scenarioArgv = [process.execPath, "-e", "process.stdout.write('fixture')"];
    const scenarioProof = runWithExecutionEvidence({ repositoryRoot: tmpRepo, artifactPath: "scenario-pass.json", argv: scenarioArgv });
    fs.writeFileSync(reportScenariosPath, JSON.stringify({
      scenarios: [{
        name: "s1",
        status: "PASS",
        argv: scenarioArgv, command: scenarioArgv.join(" "),
        exitCode: 0,
        proofSha: finalSha,
        artifactPath: "scenario-pass.json",
        artifactSha256: scenarioProof.artifactSha256,
      }],
    }));
    const valid = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${baseSha}`, `--report=${reportScenariosPath}`, `--coverage-duplication-report=${covDupPath}`, "--strict"],
      validateCovProof: () => ({
        status: "PASS",
        root: tmpRepo,
        metricsByFile: new Map([
          ["apps/web/src/lib/actions/a.ts", { statements: { covered: 90, total: 100 }, lines: { covered: 90, total: 100 }, functions: { covered: 9, total: 10 }, branches: { covered: 18, total: 20 } }],
          ["apps/web/src/lib/actions/b.ts", { statements: { covered: 90, total: 100 }, lines: { covered: 90, total: 100 }, functions: { covered: 9, total: 10 }, branches: { covered: 18, total: 20 } }],
        ]),
      }),
      validateDupProof: () => {
        const proofDir = path.join(tmpRepo, "artifacts/duplication-publication", finalSha, "run-valid");
        fs.mkdirSync(path.join(proofDir, "runtime"), { recursive: true });
        fs.mkdirSync(path.join(proofDir, "tests"), { recursive: true });
        fs.mkdirSync(path.join(proofDir, "fixtures/data"), { recursive: true });
        fs.mkdirSync(path.join(proofDir, "sql-tests"), { recursive: true });
        const emptyJson = (clones = 0) => JSON.stringify({
          statistics: { total: { sources: 1, lines: 10, tokens: 10, clones, duplicatedLines: 0, duplicatedTokens: 0, percentage: 0, percentageTokens: 0, newClones: 0 } },
          duplicates: clones ? [{ firstFile: { name: "apps/web/src/lib/actions/a.ts", start: 1, end: 5 }, secondFile: { name: "apps/web/src/lib/actions/b.ts", start: 1, end: 5 } }] : [],
        });
        const emptySarif = (fp = null) => JSON.stringify({
          runs: [{
            results: fp ? [{
              partialFingerprints: { "jscpdCloneHash/v1": fp },
              locations: [{ physicalLocation: { artifactLocation: { uri: "apps/web/src/lib/actions/a.ts" }, region: { startLine: 1, endLine: 5 } } }],
              relatedLocations: [{ physicalLocation: { artifactLocation: { uri: "apps/web/src/lib/actions/b.ts" }, region: { startLine: 1, endLine: 5 } } }],
            }] : [],
          }],
        });
        fs.writeFileSync(path.join(proofDir, "runtime/jscpd-report.json"), emptyJson(1));
        fs.writeFileSync(path.join(proofDir, "runtime/jscpd-report.sarif"), emptySarif("bbbbbbbbbbbbbbbb"));
        for (const s of ["tests", "fixtures/data", "sql-tests"]) {
          fs.writeFileSync(path.join(proofDir, s, "jscpd-report.json"), emptyJson(0));
          fs.writeFileSync(path.join(proofDir, s, "jscpd-report.sarif"), emptySarif(null));
        }
        const proofFile = path.join(proofDir, "duplication-publication-proof.json");
        const proof = {
          scopes: ["runtime", "tests", "fixtures/data", "sql-tests"].map((name) => ({
            name,
            report: { jsonPath: `${name}/jscpd-report.json`, sarifPath: `${name}/jscpd-report.sarif` },
          })),
        };
        fs.writeFileSync(proofFile, JSON.stringify(proof));
        return { status: "PASS", proof, proofFile };
      },
    });
    assert.equal(valid.result.verdict, "PARTIEL");
    assert.ok(valid.result.blockingReasons.includes("GIT_ATTRIBUTION_UNVERIFIED"));

    // 4. Unattested JSCPD_SCOPED_RUN (no reportArtifacts) -> DUPLICATION_NOT_MEASURED; with verified reportArtifacts & new fp -> NEW_CLONE_FINGERPRINTS
    fs.writeFileSync(covDupPath, JSON.stringify({
      auditedSha: finalSha,
      status: "PASS",
      measurementStatus: "MEASURED",
      provenance: { duplication: { source: "JSCPD_SCOPED_RUN" } },
      files: [
        {
          path: "apps/web/src/lib/actions/a.ts",
          runtime: "web",
          instrumentable: true,
          coverage: structuredClone(measuredActionCoverage),
          duplication: { fingerprints: [] },
        },
        {
          path: "apps/web/src/lib/actions/b.ts",
          runtime: "web",
          instrumentable: true,
          coverage: structuredClone(measuredActionCoverage),
          duplication: { fingerprints: [] },
        },
      ],
    }));
    const unattestedScoped = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${baseSha}`, `--report=${reportScenariosPath}`, `--coverage-duplication-report=${covDupPath}`, "--json"],
      validateCovProof: () => ({ status: "PASS" }),
    });
    assert.equal(unattestedScoped.result.verdict, "PARTIEL");
    assert.ok(unattestedScoped.result.blockingReasons.includes("DUPLICATION_NOT_MEASURED"));

    // 4a. Verified JSCPD_SCOPED_RUN with reportArtifacts containing a new non-baseline fingerprint -> NEW_CLONE_FINGERPRINTS
    const scopedJsonRel = "scoped-runtime.json";
    const scopedSarifRel = "scoped-runtime.sarif";
    const scopedJsonBuf = JSON.stringify({
      statistics: { total: { sources: 1, lines: 10, tokens: 10, clones: 1, duplicatedLines: 5, duplicatedTokens: 50, percentage: 50, percentageTokens: 50, newClones: 1 } },
      duplicates: [{ firstFile: { name: "apps/web/src/lib/actions/a.ts", start: 1, end: 5 }, secondFile: { name: "apps/web/src/lib/actions/b.ts", start: 1, end: 5 } }],
    });
    const scopedSarifBuf = JSON.stringify({
      runs: [{
        results: [{
          partialFingerprints: { "jscpdCloneHash/v1": "cccccccccccccccc" },
          locations: [{ physicalLocation: { artifactLocation: { uri: "apps/web/src/lib/actions/a.ts" }, region: { startLine: 1, endLine: 5 } } }],
          relatedLocations: [{ physicalLocation: { artifactLocation: { uri: "apps/web/src/lib/actions/b.ts" }, region: { startLine: 1, endLine: 5 } } }],
        }],
      }],
    });
    fs.writeFileSync(path.join(tmpRepo, scopedJsonRel), scopedJsonBuf);
    fs.writeFileSync(path.join(tmpRepo, scopedSarifRel), scopedSarifBuf);
    const scopedTestsJsonRel = "scoped-tests.json";
    const scopedTestsSarifRel = "scoped-tests.sarif";
    fs.writeFileSync(path.join(tmpRepo, scopedTestsJsonRel), JSON.stringify({
      statistics: { total: { sources: 1, lines: 10, tokens: 10, clones: 0, duplicatedLines: 0, duplicatedTokens: 0, percentage: 0, percentageTokens: 0, newClones: 0 } },
      duplicates: [],
    }));
    fs.writeFileSync(path.join(tmpRepo, scopedTestsSarifRel), JSON.stringify({ runs: [{ results: [] }] }));
    const sha256 = (p) => createHash("sha256").update(fs.readFileSync(p)).digest("hex");
    fs.writeFileSync(covDupPath, JSON.stringify({
      auditedSha: finalSha,
      status: "PASS",
      measurementStatus: "MEASURED",
      provenance: {
        duplication: {
          source: "JSCPD_SCOPED_RUN",
          candidateSha: finalSha,
          candidateTreeSha: git(["rev-parse", `${finalSha}^{tree}`]),
          candidateTreeVerified: true,
          toolVersion: { actual: "5.4.3" },
          reportArtifacts: [
            {
              scope: "runtime",
              jsonPath: scopedJsonRel,
              sarifPath: scopedSarifRel,
              jsonSha256: sha256(path.join(tmpRepo, scopedJsonRel)),
              sarifSha256: sha256(path.join(tmpRepo, scopedSarifRel)),
              execution: { status: "PASS", exitCode: 0, signal: null },
            },
            {
              scope: "tests",
              jsonPath: scopedTestsJsonRel,
              sarifPath: scopedTestsSarifRel,
              jsonSha256: sha256(path.join(tmpRepo, scopedTestsJsonRel)),
              sarifSha256: sha256(path.join(tmpRepo, scopedTestsSarifRel)),
              execution: { status: "PASS", exitCode: 0, signal: null },
            },
          ],
        },
      },
      files: JSON.parse(fs.readFileSync(covDupPath, "utf8")).files,
    }));
    const newFpRes = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${baseSha}`, `--report=${reportScenariosPath}`, `--coverage-duplication-report=${covDupPath}`, "--json"],
      validateCovProof: () => ({
        status: "PASS",
        root: tmpRepo,
        metricsByFile: new Map([
          ["apps/web/src/lib/actions/a.ts", { statements: { covered: 90, total: 100 }, lines: { covered: 90, total: 100 }, functions: { covered: 9, total: 10 }, branches: { covered: 18, total: 20 } }],
          ["apps/web/src/lib/actions/b.ts", { statements: { covered: 90, total: 100 }, lines: { covered: 90, total: 100 }, functions: { covered: 9, total: 10 }, branches: { covered: 18, total: 20 } }],
        ]),
      }),
    });
    assert.equal(newFpRes.result.verdict, "PARTIEL");
    assert.ok(newFpRes.result.blockingReasons.includes("DUPLICATION_NOT_MEASURED"));

    // 4b. --report with duplication object (without --coverage-duplication-report) still checks identical new tests from Git
    const reportOnlyDupPath = path.join(tmpRepo, "report-only-dup.json");
    fs.writeFileSync(reportOnlyDupPath, JSON.stringify({
      coverage: {},
      duplication: {
        proofSha: headSha,
        proofStatus: "PASS",
        newCloneFingerprints: [],
        identicalNewTests: [],
        unjustifiedModifiedFileClones: [],
      },
    }));
    const reportOnlyDupRes = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${baseSha}`, `--report=${reportOnlyDupPath}`],
    });
    assert.equal(reportOnlyDupRes.result.verdict, "PARTIEL");

    // 5. Subprocess CLI invocation of check-reception.mjs (--strict exits non-zero when PARTIEL, --json prints valid JSON)
    const cli = installReceptionCliFixture(tmpRepo);
    const cliOut = execFileSync(process.execPath, [
      cli,
      `--base-ref=${baseSha}`,
      "--json",
    ], { cwd: tmpRepo, encoding: "utf8" });
    const parsedCli = JSON.parse(cliOut);
    assert.ok(["PARTIEL", "TERMINE"].includes(parsedCli.verdict));

    const cliText = execFileSync(process.execPath, [
      cli,
      `--base-ref=${baseSha}`,
    ], { cwd: tmpRepo, encoding: "utf8" });
    assert.match(cliText, /RECEPTION_VERDICT:/);
    assert.match(cliText, /DUPLICATION_STATUS:/);

    assert.throws(
      () => execFileSync(process.execPath, [
        cli,
        `--base-ref=${baseSha}`,
        `--report=${reportOnlyDupPath}`,
        "--strict",
      ], { cwd: tmpRepo, encoding: "utf8" }),
      (error) => error.status === 1 && /RECEPTION_VERDICT: PARTIEL/.test(error.stdout)
    );

    // 6. Invalid --report path exits 1 via main() catch; JSCPD_SCOPED_RUN source + missing baseline/justification files fail safely
    assert.throws(
      () => execFileSync(process.execPath, [
        cli,
        `--base-ref=${baseSha}`,
        `--report=${path.join(tmpRepo, "missing-report.json")}`,
      ], { cwd: tmpRepo, encoding: "utf8" }),
      (error) => error.status === 1
    );

    fs.writeFileSync(path.join(tmpRepo, "scripts/checks/duplication-justifications.json"), "{invalid");
    fs.rmSync(path.join(tmpRepo, "scripts/checks/duplication-runtime-baseline.json"), { force: true });
    const scopedCovDupPath = path.join(tmpRepo, "cov-dup-scoped.json");
    const scopedCovDup = JSON.parse(fs.readFileSync(covDupPath, "utf8"));
    scopedCovDup.provenance = { duplication: { source: "JSCPD_SCOPED_RUN", status: "PASS", measurementStatus: "MEASURED" } };
    scopedCovDup.files[0].duplication.fingerprints = [];
    fs.writeFileSync(scopedCovDupPath, JSON.stringify(scopedCovDup));
    const scopedRes = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${baseSha}`, "--current-ref=HEAD", `--report=${reportScenariosPath}`, `--coverage-duplication-report=${scopedCovDupPath}`],
      validateCovProof: () => ({ status: "PASS" }),
    });
    assert.equal(scopedRes.result.duplication.status, "FAIL");
    assert.ok(scopedRes.result.blockingReasons.includes("DUPLICATION_NOT_MEASURED"));
  } finally {
    fs.rmSync(tmpRepo, { recursive: true, force: true });
  }
});

test("adversarial CLI bypasses fail closed (missing/equal baseRef, declarative report, invented approvals, unverified coverage)", () => {
  const tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-reception-adversarial-"));
  try {
    const git = initializeReceptionRepository(tmpRepo);
    fs.mkdirSync(path.join(tmpRepo, "apps/web/src/lib"), { recursive: true });
    fs.writeFileSync(path.join(tmpRepo, "apps/web/src/lib/x.ts"), "export const x = 1;\n");
    git(["add", "."]);
    git(["commit", "-m", "init"]);
    const baseSha = git(["rev-parse", "HEAD"]);
    fs.writeFileSync(path.join(tmpRepo, "apps/web/src/lib/x.ts"), "export const x = 2;\n");
    git(["add", "."]);
    git(["commit", "-m", "update"]);
    const headSha = git(["rev-parse", "HEAD"]);

    // 1. Declarative-only bypass without baseRef -> PARTIEL (never TERMINÉ)
    const declarativePath = path.join(tmpRepo, "declarative-bypass.json");
    fs.writeFileSync(declarativePath, JSON.stringify({
      duplication: {
        proofSha: headSha,
        proofStatus: "MEASURED",
        newCloneFingerprints: 0,
        identicalNewTests: 0,
        unjustifiedModifiedFileClones: 0,
      },
      approvedRegistry: [{ file: "apps/web/src/lib/x.ts", ownerApprovedBy: "Max", approvalRef: "https://example.com/fake" }],
      exceptions: [{ file: "apps/web/src/lib/x.ts", reason: "bypass", ownerApprovedBy: "Max", approvalRef: "https://example.com/fake" }],
    }));
    const noBase = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--report=${declarativePath}`, "--strict"],
    });
    assert.equal(noBase.result.verdict, "PARTIEL");
    assert.ok(noBase.result.blockingReasons.includes("BASE_REF_REQUIRED"));
    assert.ok(noBase.result.blockingReasons.includes("UNATTESTED_DECLARATIVE_REPORT"));
    assert.ok(noBase.result.blockingReasons.includes("UNAUTHORIZED_EXCEPTIONS"));

    // 2. baseRef === HEAD -> INVALID_BASE_REF -> PARTIEL
    const equalBase = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${headSha}`, `--report=${declarativePath}`],
    });
    assert.equal(equalBase.result.verdict, "PARTIEL");
    assert.ok(equalBase.result.blockingReasons.includes("INVALID_BASE_REF"));

    // 3. Unresolvable baseRef -> INVALID_BASE_REF -> PARTIEL
    const badBase = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: ["--base-ref=nonexistent-ref", `--report=${declarativePath}`],
    });
    assert.equal(badBase.result.verdict, "PARTIEL");
    assert.ok(badBase.result.blockingReasons.includes("INVALID_BASE_REF"));

    // 4. Real subprocess CLI with declarative-only report & --strict exits 1
    const cli = installReceptionCliFixture(tmpRepo);
    assert.throws(() => execFileSync(process.execPath, [
      cli,
      `--report=${declarativePath}`,
      "--strict",
    ], { cwd: tmpRepo, encoding: "utf8" }), (error) => error.status === 1 && /RECEPTION_VERDICT: PARTIEL/.test(error.stdout));

    // 5. covDup without real canonical coverage evidence -> COVERAGE_EVIDENCE_UNVERIFIED
    const covDupPath = path.join(tmpRepo, "covdup-unverified.json");
    fs.writeFileSync(covDupPath, JSON.stringify({
      auditedSha: headSha,
      measurementStatus: "MEASURED",
      provenance: { duplication: { source: "PUBLICATION_PROOF" } },
      files: [{
        path: "apps/web/src/lib/x.ts",
        runtime: "web",
        instrumentable: true,
        coverage: { state: "MEASURED", statements: { covered: 95, total: 100 }, lines: { covered: 95, total: 100 }, functions: { covered: 10, total: 10 }, branches: { covered: 20, total: 20 } },
      }],
    }));
    const unverifiedCov = runReceptionCheck({
      repositoryRoot: tmpRepo,
      argv: [`--base-ref=${baseSha}`, `--coverage-duplication-report=${covDupPath}`],
    });
    assert.equal(unverifiedCov.result.verdict, "PARTIEL");
    assert.ok(unverifiedCov.result.blockingReasons.includes("COVERAGE_EVIDENCE_UNVERIFIED"));
  } finally {
    fs.rmSync(tmpRepo, { recursive: true, force: true });
  }
});
