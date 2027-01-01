import * as support from "./reception-gate.test-support.mjs";
const { assert, createHash, execFileSync, initializeTemporaryRepository, writeTemporaryRepositoryFile, fs, os, path, test, runWithExecutionEvidence, prepareCommitAttributionIntent, finalizeCommitAttribution, COVERAGE_ENFORCEMENT_POLICY, COVERAGE_ENFORCEMENT_SUSPENDED, NODE_PYTHON_RISK_FAMILIES, classifyCoverageFile, evaluateCandidateFileCoverage, getApplicableCoverageMetrics, evaluateReception, inferRuntimeScope, isInstrumentableRuntimeFile, validateReceptionException, provenEmptyMetrics, readSummaryMetricsByFile, readVerifiedScopedRunOccurrences, runReceptionCheck, DUPLICATION_TOOL_VERSION, repositoryRoot, SHA_A, SHA_B, metric, fullMetrics, PASS_SCENARIO, evaluateTrustedReception, installReceptionCliFixture } = support;

test("owner exception validation checks scope, identity and external registry", () => {
  const approval = { file: "scripts/checks/a.mjs", reason: "documented limitation",
    ownerApprovedBy: "Owner", approvalRef: "PR-42", metric: "branches" };
  const registry = [approval];
  assert.equal(validateReceptionException(approval, { approvedRegistry: registry }).valid, true);
  for (const invalid of [null, {}, { ...approval, reason: "" }, { ...approval, ownerApprovedBy: "agent" },
    { ...approval, approvalRef: "invented" }, { ...approval, metric: "unknown" },
    { ...approval, metric: "lines" }, { ...approval, file: "scripts/checks/b.mjs" }]) {
    assert.equal(validateReceptionException(invalid, { approvedRegistry: registry }).valid, false);
  }
  assert.equal(validateReceptionException(approval).valid, false);
});

test("a proven empty metric is reported as not applicable and critical targets remain nominal", () => {
  const file = "scripts/misc/utility.mjs";
  const metrics = { ...fullMetrics(100), functions: metric(0, 0), branches: metric(0, 0) };
  const options = {
    candidateSha: SHA_A, expectedCandidateSha: SHA_A, baseRef: SHA_B, expectedFiles: [file],
    files: [{ path: file, proofSha: SHA_A, proofStatus: "MEASURED", after: metrics }],
    scenarios: [{ status: "PASS", exitCode: 0, proofSha: SHA_A, command: "node --test",
      artifactPath: "artifacts/test.json", artifactSha256: "a".repeat(64) }],
    duplication: { proofSha: SHA_A, proofStatus: "MEASURED", newCloneFingerprints: [],
      identicalNewTests: [], unjustifiedModifiedFileClones: [] },
    verifyPerimeter: () => ({ verified: true, baseSha: SHA_B, candidateSha: SHA_A, changedFiles: [file], expectedFiles: [file] }),
    verifyCoverageArtifact: () => ({ metrics, notApplicableMetrics: ["functions", "branches"] }),
    verifyExecutionArtifact: () => true, verifyBehavioralScope: () => true, verifyDuplicationArtifact: () => true,
  };
  const result = evaluateReception(options);
  assert.equal(result.verdict, "TERMINÉ");
  assert.equal(result.files[0].metrics.branches.status, "NOT_APPLICABLE");
  assert.equal(result.files[0].metrics.branches.after.pct, null);
  assert.equal(evaluateReception({ ...options, verifyCoverageArtifact: () => ({ metrics }) }).verdict, "PARTIEL");
  const critical = "scripts/checks/utility.mjs";
  const under = fullMetrics(89);
  const criticalResult = evaluateReception({ ...options, expectedFiles: [critical],
    files: [{ path: critical, proofSha: SHA_A, proofStatus: "MEASURED", after: under }],
    verifyPerimeter: () => ({ verified: true, baseSha: SHA_B, candidateSha: SHA_A, changedFiles: [critical], expectedFiles: [critical] }),
    verifyCoverageArtifact: () => ({ metrics: under }),
  });
  assert.ok(criticalResult.filesUnderTarget.some((item) => item.metric === "statements"));
});

test("development profile accepts missing global V8 and duplication proof but preserves applicable gates", () => {
  const file = "scripts/design/action-form.mjs";
  const scenario = PASS_SCENARIO("action-form", SHA_A);
  const perimeter = { verified: true, baseSha: SHA_B, candidateSha: SHA_A, changedFiles: [file], expectedFiles: [file] };
  const input = {
    profile: "development", candidateSha: SHA_A, expectedCandidateSha: SHA_A, baseRef: SHA_B,
    expectedFiles: [file], files: [], scenarios: [scenario], integrationProofs: [scenario],
    discriminatingProof: { ...scenario, verified: true, baseline: { status: "FAIL" } },
    verifyPerimeter: () => perimeter, verifyExecutionArtifact: () => true,
    verifyBehavioralScope: () => true, verifyIntegrationArtifact: () => true,
    verifyDiscriminatingArtifact: () => true,
  };
  const result = evaluateReception(input);
  assert.equal(result.verdict, "TERMINÉ");
  assert.equal(result.receptionProfile, "development");
  assert.equal(result.coverageStatus, "NOT_REQUIRED_IN_DEV");
  assert.equal(result.duplication.status, "NOT_REQUIRED_IN_DEV");
  assert.equal(result.blockingReasons.includes("OMITTED_FILES"), false);

  const omitted = evaluateReception({ ...input, expectedFiles: [] });
  assert.equal(omitted.verdict, "PARTIEL");
  assert.ok(omitted.blockingReasons.includes("ATTRIBUTED_PERIMETER_MISMATCH"));
  const missingBehavior = evaluateReception({ ...input, scenarios: [] });
  assert.equal(missingBehavior.verdict, "PARTIEL");
  assert.ok(missingBehavior.blockingReasons.includes("UNVALIDATED_CRITICAL_SCENARIOS"));
  const unauthorized = evaluateReception({ ...input, exceptions: [{ file, reason: "inconnue" }] });
  assert.equal(unauthorized.verdict, "PARTIEL");
  assert.ok(unauthorized.blockingReasons.includes("UNAUTHORIZED_EXCEPTIONS"));

  const full = evaluateReception({ ...input, profile: "full" });
  assert.equal(full.verdict, "PARTIEL");
  assert.ok(full.blockingReasons.includes("OMITTED_FILES"));
  assert.equal(full.coverageStatus, "NOT_MEASURED");
  assert.equal(full.duplication.status, "NOT_MEASURED");
});

test("development profile keeps stale coverage and duplication evidence blocking", () => {
  const file = "scripts/design/action-form.mjs";
  const stale = evaluateReception({
    profile: "development", candidateSha: SHA_A, expectedCandidateSha: SHA_A, baseRef: SHA_B,
    expectedFiles: [file], files: [{ path: file, scope: "node", proofSha: SHA_B, proofStatus: "STALE", after: fullMetrics(100) }],
    duplication: { proofSha: SHA_B, proofStatus: "STALE" },
    verifyPerimeter: () => ({ verified: true, baseSha: SHA_B, candidateSha: SHA_A, changedFiles: [file], expectedFiles: [file] }),
  });
  assert.equal(stale.verdict, "PARTIEL");
  assert.ok(stale.blockingReasons.includes("STALE_PROOF"));
  assert.equal(stale.coverageStatus, "STALE");
});

test("scoped duplication requires complete matching execution and report hashes", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "reception-duplication-"));
  const digest = (file) => createHash("sha256").update(fs.readFileSync(path.join(root, file))).digest("hex");
  try {
    const git = initializeTemporaryRepository(root);
    fs.writeFileSync(path.join(root, "README.md"), "fixture");
    git("add", ".");
    git("commit", "-qm", "base");
    const candidate = git("rev-parse", "HEAD");
    const tree = git("rev-parse", "HEAD^{tree}");
    fs.writeFileSync(path.join(root, "report.json"), JSON.stringify({ duplicates: [] }));
    fs.writeFileSync(path.join(root, "report.sarif"), JSON.stringify({ runs: [{ results: [] }] }));
    const artifact = { scope: "runtime", jsonPath: "report.json", sarifPath: "report.sarif",
      jsonSha256: digest("report.json"), sarifSha256: digest("report.sarif"),
      execution: { status: "PASS", exitCode: 0, signal: null } };
    const covDup = { auditedSha: candidate, measurementStatus: "MEASURED", provenance: { duplication: {
      candidateSha: candidate, candidateTreeSha: tree, candidateTreeVerified: true,
      toolVersion: DUPLICATION_TOOL_VERSION, reportArtifacts: [artifact],
    } } };
    const options = { repositoryRoot: root, covDup, expectedCandidateSha: candidate, requiredScopes: ["runtime"], candidateFiles: new Set() };
    assert.deepEqual(readVerifiedScopedRunOccurrences(options).occurrencesByScope.runtime, []);
    assert.throws(() => readVerifiedScopedRunOccurrences({ ...options, requiredScopes: ["tests"] }), /missing required scope/);
    for (const change of [{ scope: "unknown" }, { execution: { status: "FAIL" } }, { jsonSha256: "0".repeat(64) }]) {
      const altered = structuredClone(covDup);
      altered.provenance.duplication.reportArtifacts = [{ ...artifact, ...change }];
      assert.throws(() => readVerifiedScopedRunOccurrences({ ...options, covDup: altered }));
    }
    const duplicate = structuredClone(covDup);
    duplicate.provenance.duplication.reportArtifacts.push(artifact);
    assert.throws(() => readVerifiedScopedRunOccurrences({ ...options, covDup: duplicate }), /duplicate scope/);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("native coverage readers distinguish missing reports and proven empty metrics", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "reception-reports-"));
  const write = writeTemporaryRepositoryFile.bind(null, root);
  try {
    assert.equal(readSummaryMetricsByFile(root, "python").size, 0);
    assert.equal(readSummaryMetricsByFile(root, "node").size, 0);
    write("maintenance/python/coverage.xml", '<coverage branches-valid="2"><class filename="src/a.py"><lines><line number="1" hits="1" condition-coverage="50% (1/2)"/><line number="2" hits="0"/></lines></class><class filename="src/b.py"><lines><line number="1" hits="1"/></lines></class></coverage>');
    const python = readSummaryMetricsByFile(root, "python");
    assert.deepEqual(python.get("maintenance/python/src/a.py").branches, metric(1, 2));
    assert.deepEqual(provenEmptyMetrics(root, "python", "maintenance/python/src/b.py"), ["branches"]);
    assert.deepEqual(provenEmptyMetrics(root, "python", "maintenance/python/src/a.py"), []);
    const file = "scripts/checks/a.mjs";
    write("scripts/coverage/coverage-summary.json", JSON.stringify({ total: {}, [path.join(root, file)]: {
      statements: metric(2, 2), lines: metric(2, 2), functions: metric(0, 0), branches: metric(0, 0),
    } }));
    write("scripts/coverage/lcov.info", "SF:scripts/checks/a.mjs\nLF:2\nFNF:0\nBRF:0\nend_of_record\n");
    assert.equal(readSummaryMetricsByFile(root, "node").get(file).lines.total, 2);
    assert.deepEqual(provenEmptyMetrics(root, "node", file), ["functions", "branches"]);
    assert.deepEqual(provenEmptyMetrics(root, "node", "scripts/checks/missing.mjs"), []);
    write("apps/mobile/coverage/coverage-summary.json", JSON.stringify({ total: {}, [path.join(root, "apps/mobile/src/a.ts")]: {
      statements: metric(1, 1), lines: metric(1, 1), functions: metric(1, 1), branches: metric(1, 1),
    } }));
    assert.equal(readSummaryMetricsByFile(root, "mobile").size, 1);
    write("apps/web/coverage/coverage-summary.json", JSON.stringify({ total: {}, [path.join(root, "apps/web/src/a.ts")]: {
      statements: metric(1, 1), lines: metric(1, 1), functions: metric(1, 1), branches: metric(1, 1),
    } }));
    assert.equal(readSummaryMetricsByFile(root, "web").size, 1);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("empty, forged and failed evidence cannot produce a reception", () => {
  const file = "scripts/checks/reception-gate.mjs";
  const perimeter = { verified: true, baseSha: SHA_B, candidateSha: SHA_A, changedFiles: [file], expectedFiles: [file] };
  const entry = { path: file, scope: "python", proofSha: SHA_A, proofStatus: "MEASURED", after: fullMetrics(0, 0) };
  const input = {
    candidateSha: SHA_A, expectedCandidateSha: SHA_A, baseRef: SHA_B,
    expectedFiles: [file], files: [entry],
    scenarios: [{ id: "failed", status: "FAIL" }],
    integrationProofs: [{ id: "pending", status: "PENDING" }],
    exceptions: [{ file, reason: "invented", ownerApprovedBy: "agent", approvalRef: "invented" }],
    verifyPerimeter: () => perimeter, verifyExecutionArtifact: () => true,
    verifyCoverageArtifact: () => ({ metrics: entry.after }),
  };
  assert.equal(evaluateReception({}).verdict, "PARTIEL");
  assert.equal(evaluateReception({ ...input, expectedFiles: [], files: [] }).verdict, "PARTIEL");
  const result = evaluateReception(input);
  assert.equal(result.verdict, "PARTIEL");
  assert.ok(result.staleProofs.some((item) => item.code === "FILE_SCOPE_OR_PERIMETER_MISMATCH"));
  assert.ok(result.missingMetrics.some((item) => item.code === "INVALID_ZERO_DENOMINATOR"));
  assert.ok(result.unvalidatedCriticalScenarios.includes("INTEGRATION_PROOF_UNVERIFIED"));
  assert.equal(result.unauthorizedExceptions.length, 1);
  assert.equal(evaluateReception({ ...input, files: [{ ...entry, after: fullMetrics(100) }] }).verdict, "PARTIEL");
});

test("an attributed documentation-only commit is exempt while an empty Git range is not", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "reception-attributed-"));
  const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  try {
    git(["init", "-q"]);
    git(["config", "user.name", "Fixture"]);
    git(["config", "user.email", "fixture@localhost"]);
    fs.writeFileSync(path.join(root, "README.md"), "base\n");
    git(["add", "README.md"]);
    git(["commit", "-qm", "base"]);
    const base = git(["rev-parse", "HEAD"]);
    fs.writeFileSync(path.join(root, "README.md"), "changed\n");
    git(["add", "README.md"]);
    const tree = git(["write-tree"]);
    const intent = prepareCommitAttributionIntent({ repositoryRoot: root, parentSha: base, treeSha: tree, files: ["README.md"], scope: "documentation" });
    git(["commit", "-qm", "documentation", "-m", `CleanMyMap-Attribution-Intent: ${intent.intentId}`]);
    const candidate = git(["rev-parse", "HEAD"]);
    finalizeCommitAttribution({ repositoryRoot: root, commitSha: candidate, parentSha: base, treeSha: tree, files: ["README.md"], intentId: intent.intentId });
    assert.equal(runReceptionCheck({ repositoryRoot: root, argv: [`--base-ref=${base}`] }).result.verdict, "TERMINÉ");
    assert.equal(runReceptionCheck({ repositoryRoot: root, argv: [`--base-ref=${candidate}`] }).result.verdict, "PARTIEL");
    const report = path.join(root, "report.json");
    fs.writeFileSync(report, JSON.stringify({ baseRef: base, expectedFiles: [] }));
    assert.equal(runReceptionCheck({ repositoryRoot: root, argv: [`--report=${report}`] }).result.verdict, "PARTIEL");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("strict CLI receives an attributed fix only with related executed tests and a failing baseline", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "reception-executed-"));
  const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  try {
    git(["init", "-q"]);
    git(["config", "user.name", "Fixture"]);
    git(["config", "user.email", "fixture@localhost"]);
    fs.mkdirSync(path.join(root, "scripts/checks"), { recursive: true });
    fs.mkdirSync(path.join(root, "apps/web/scripts"), { recursive: true });
    fs.writeFileSync(path.join(root, ".gitignore"), "artifacts/\n");
    const file = "scripts/checks/target.mjs";
    const testFile = "scripts/checks/target with space.integration.test.mjs";
    fs.writeFileSync(path.join(root, file), "export const value = () => 0;\n");
    fs.writeFileSync(path.join(root, testFile), "import assert from 'node:assert/strict'; import { value } from './target.mjs'; assert.equal(value(), 1);\n");
    git(["add", "."]);
    git(["commit", "-qm", "base"]);
    const base = git(["rev-parse", "HEAD"]);
    const argv = [process.execPath, "--test", testFile];
    const execution = (artifactPath, sha) => {
      const proof = runWithExecutionEvidence({ repositoryRoot: root, artifactPath, argv });
      return { status: proof.status, exitCode: proof.exitCode, proofSha: sha, argv, command: argv.join(" "),
        artifactPath, artifactSha256: proof.artifactSha256 };
    };
    const baseline = execution("artifacts/base.json", base);
    assert.equal(baseline.status, "FAIL");
    fs.writeFileSync(path.join(root, file), "export const value = () => 1;\n");
    git(["add", file]);
    const tree = git(["write-tree"]);
    const intent = prepareCommitAttributionIntent({ repositoryRoot: root, parentSha: base, treeSha: tree, files: [file], scope: "fix" });
    git(["commit", "-qm", "fix", "-m", `CleanMyMap-Attribution-Intent: ${intent.intentId}`]);
    const candidate = git(["rev-parse", "HEAD"]);
    finalizeCommitAttribution({ repositoryRoot: root, commitSha: candidate, parentSha: base, treeSha: tree, files: [file], intentId: intent.intentId });
    const pass = execution("artifacts/pass.json", candidate);
    const report = path.join(root, "artifacts/report.json");
    const writeReport = (discriminatingProof) => fs.writeFileSync(report, JSON.stringify({
      scenarios: [pass], integrationProofs: [pass], discriminatingProof,
    }));
    writeReport({ ...pass, verified: true, baseline });
    const metrics = fullMetrics(100);
    const options = {
      repositoryRoot: root, argv: [`--base-ref=${base}`, `--report=${report}`, "--strict", "--json"],
      validateCovProof: () => ({ status: "PASS", root, source: "PUBLICATION_PROOF",
        attestedCandidateSha: base, metricsByFile: new Map([[file, metrics]]) }),
      validateDupProof: () => ({ status: "PASS", proof: { scopes: [] }, proofFile: path.join(root, "artifacts/dup.json") }),
    };
    assert.equal(runReceptionCheck(options).result.verdict, "TERMINÉ");
    assert.deepEqual(runReceptionCheck(options).result.coverageProvenance, [{
      file, verifiedCandidateSha: candidate, attestedCandidateSha: base, source: "PUBLICATION_PROOF",
    }]);
    const developmentOptions = {
      ...options,
      argv: [`--base-ref=${base}`, `--report=${report}`, "--json"],
      validateCovProof: () => { throw new Error("Coverage publication proof is missing for the targeted profile."); },
      validateDupProof: () => { throw new Error(`Duplication publication proof is missing for ${candidate}.`); },
    };
    const development = runReceptionCheck(developmentOptions);
    assert.equal(development.profile, "development");
    assert.equal(development.result.verdict, "TERMINÉ", JSON.stringify(development.result.blockingReasons));
    assert.equal(development.result.coverageStatus, "NOT_REQUIRED_IN_DEV");
    assert.equal(development.result.duplication.status, "NOT_REQUIRED_IN_DEV");
    const full = runReceptionCheck({ ...developmentOptions, argv: [...developmentOptions.argv, "--strict"] });
    assert.equal(full.profile, "full");
    assert.equal(full.result.verdict, "PARTIEL");
    assert.equal(runReceptionCheck({ ...developmentOptions, argv: [...developmentOptions.argv, "--full"] }).result.verdict, "PARTIEL");
    assert.equal(runReceptionCheck({ ...developmentOptions, argv: [...developmentOptions.argv, "--profile=full"] }).result.verdict, "PARTIEL");
    assert.throws(() => runReceptionCheck({ ...developmentOptions, argv: [...developmentOptions.argv, "--profile=invalid"] }), /Unsupported reception profile/);
    const coverageArtifactPath = path.join(root, "artifacts/coverage-publication", candidate, "node", "coverage-publication-proof.json");
    fs.mkdirSync(path.dirname(coverageArtifactPath), { recursive: true });
    fs.writeFileSync(coverageArtifactPath, JSON.stringify({ candidateSha: SHA_B }));
    const staleCoverage = runReceptionCheck({
      ...developmentOptions,
      validateCovProof: () => { throw new Error("Coverage proof candidate mismatch: stale candidate SHA."); },
    });
    assert.equal(staleCoverage.result.verdict, "PARTIEL");
    assert.equal(staleCoverage.result.coverageStatus, "STALE");
    assert.ok(staleCoverage.result.blockingReasons.includes("STALE_PROOF"));
    const staleDuplication = runReceptionCheck({
      ...developmentOptions,
      validateDupProof: () => { throw new Error("Duplication publication proof is stale or invalid for the candidate."); },
    });
    assert.equal(staleDuplication.result.verdict, "PARTIEL");
    assert.equal(staleDuplication.result.duplication.status, "STALE");
    assert.ok(staleDuplication.result.blockingReasons.includes("STALE_PROOF"));
    fs.rmSync(path.join(root, "artifacts/coverage-publication"), { recursive: true, force: true });

    const cliPath = installReceptionCliFixture(root);
    const cliArgs = [cliPath, `--base-ref=${base}`, `--report=${path.relative(root, report)}`, "--json"];
    const devCli = execFileSync(process.execPath, cliArgs, { cwd: root, encoding: "utf8" });
    assert.equal(JSON.parse(devCli).receptionProfile, "development");
    assert.equal(JSON.parse(devCli).coverageStatus, "NOT_REQUIRED_IN_DEV");
    assert.throws(() => execFileSync(process.execPath, [...cliArgs, "--strict"], { cwd: root, encoding: "utf8" }), (error) => error.status === 1);
    const ambiguousArgv = [process.execPath, "--test", ...testFile.split(" ")];
    assert.equal(ambiguousArgv.join(" "), argv.join(" "));
    writeReport({ ...pass, verified: true, baseline: { ...baseline, argv: ambiguousArgv } });
    assert.ok(runReceptionCheck(options).result.unvalidatedCriticalScenarios.includes("MISSING_DISCRIMINATING_PROOF"));
    writeReport({ ...pass, verified: true, baseline: { ...baseline, artifactSha256: "0".repeat(64) } });
    assert.ok(runReceptionCheck(options).result.unvalidatedCriticalScenarios.includes("MISSING_DISCRIMINATING_PROOF"));
    fs.writeFileSync(report, JSON.stringify({ scenarios: [{ ...pass, status: "NOT_RUN" }], integrationProofs: [pass] }));
    assert.equal(runReceptionCheck(options).result.verdict, "PARTIEL");
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("canonical behavioral proof bridges exact Web scope without attesting coverage or non-Web files", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "reception-canonical-web-proof-"));
  const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  const webFile = "apps/web/src/features/example.ts";
  const nodeFile = "scripts/checks/example.mjs";
  const testFile = "apps/web/src/features/example.test.ts";
  try {
    git(["init", "-q"]);
    git(["config", "user.name", "Fixture"]);
    git(["config", "user.email", "fixture@localhost"]);
    fs.mkdirSync(path.dirname(path.join(root, webFile)), { recursive: true });
    fs.mkdirSync(path.dirname(path.join(root, nodeFile)), { recursive: true });
    fs.writeFileSync(path.join(root, webFile), "export const value = 1;\n");
    fs.writeFileSync(path.join(root, nodeFile), "export const nodeValue = 1;\n");
    fs.writeFileSync(path.join(root, testFile), "export const testIdentity = true;\n");
    git(["add", "."]);
    git(["commit", "-qm", "base"]);
    const base = git(["rev-parse", "HEAD"]);
    fs.writeFileSync(path.join(root, webFile), "export const value = 2;\n");
    git(["add", webFile]);
    const tree = git(["write-tree"]);
    const intent = prepareCommitAttributionIntent({ repositoryRoot: root, parentSha: base, treeSha: tree, files: [webFile], scope: "reception canonical proof fixture" });
    git(["commit", "-qm", "candidate", "-m", `CleanMyMap-Attribution-Intent: ${intent.intentId}`]);
    const candidate = git(["rev-parse", "HEAD"]);
    finalizeCommitAttribution({ repositoryRoot: root, commitSha: candidate, parentSha: base, treeSha: tree, files: [webFile], intentId: intent.intentId });

    const canonicalProof = (overrides = {}) => ({
      verified: true,
      proof: {
        candidateSha: candidate,
        baseSha: base,
        successful: true,
        method: "vitest-related",
        testCount: 158,
        proofSha256: "c".repeat(64),
        testFiles: [{ path: testFile, sha256: "d".repeat(64) }],
        execution: { status: "PASS", exitCode: 0, selectedRuntimeFiles: [webFile] },
        ...overrides,
      },
    });
    let verificationRequest = null;
    const options = (proofResult) => ({
      repositoryRoot: root,
      argv: [`--base-ref=${base}`, "--profile=development", "--json"],
      validateCovProof: () => { throw new Error("Coverage publication proof is missing for the targeted profile."); },
      validateDupProof: () => { throw new Error(`Duplication publication proof is missing for ${candidate}.`); },
      verifyBehavioralProof: (request) => { verificationRequest = request; return proofResult; },
    });
    const verified = runReceptionCheck(options(canonicalProof())).result;
    assert.deepEqual(verificationRequest, { repositoryRoot: root, candidateSha: candidate, baseSha: base });
    assert.equal(verified.verdict, "TERMINÉ", JSON.stringify(verified.blockingReasons));
    assert.equal(verified.unvalidatedCriticalScenarios.includes("NO_BEHAVIORAL_SCENARIOS_EXECUTED"), false);
    assert.equal(verified.unvalidatedCriticalScenarios.includes("BEHAVIORAL_SCOPE_UNVERIFIED"), false);
    assert.equal(verified.coverageStatus, "NOT_REQUIRED_IN_DEV");
    assert.deepEqual(verified.files, []);

    const invalidProofs = [
      { name: "absent", value: { verified: false, reason: "PROOF_NOT_FOUND" } },
      { name: "wrong base", value: canonicalProof({ baseSha: "a".repeat(40) }) },
      { name: "wrong candidate", value: canonicalProof({ candidateSha: "b".repeat(40) }) },
      { name: "failed execution", value: canonicalProof({ successful: false, execution: { status: "FAIL", exitCode: 1, selectedRuntimeFiles: [webFile] } }) },
      { name: "empty test files", value: canonicalProof({ testFiles: [] }) },
    ];
    for (const invalid of invalidProofs) {
      const result = runReceptionCheck(options(invalid.value)).result;
      assert.equal(result.unvalidatedCriticalScenarios.includes("NO_BEHAVIORAL_SCENARIOS_EXECUTED"), true, invalid.name);
      assert.equal(result.unvalidatedCriticalScenarios.includes("BEHAVIORAL_SCOPE_UNVERIFIED"), true, invalid.name);
      assert.equal(result.coverageStatus, "NOT_REQUIRED_IN_DEV", invalid.name);
      assert.deepEqual(result.files, [], invalid.name);
    }

    fs.writeFileSync(path.join(root, nodeFile), "export const nodeValue = 2;\n");
    git(["add", nodeFile]);
    const mixedTree = git(["write-tree"]);
    const mixedIntent = prepareCommitAttributionIntent({ repositoryRoot: root, parentSha: candidate, treeSha: mixedTree, files: [nodeFile], scope: "mixed scope fixture" });
    git(["commit", "-qm", "mixed candidate", "-m", `CleanMyMap-Attribution-Intent: ${mixedIntent.intentId}`]);
    const mixedCandidate = git(["rev-parse", "HEAD"]);
    finalizeCommitAttribution({ repositoryRoot: root, commitSha: mixedCandidate, parentSha: candidate, treeSha: mixedTree, files: [nodeFile], intentId: mixedIntent.intentId });
    const mixedProof = canonicalProof({
      candidateSha: mixedCandidate,
      baseSha: base,
      execution: { status: "PASS", exitCode: 0, selectedRuntimeFiles: [webFile] },
    });
    const mixed = runReceptionCheck({
      ...options(mixedProof),
      argv: [`--base-ref=${base}`, "--profile=development", "--json"],
      verifyBehavioralProof: () => mixedProof,
    }).result;
    assert.equal(mixed.unvalidatedCriticalScenarios.includes("NO_BEHAVIORAL_SCENARIOS_EXECUTED"), false);
    assert.equal(mixed.unvalidatedCriticalScenarios.includes("BEHAVIORAL_SCOPE_UNVERIFIED"), true);
    assert.equal(mixed.coverageStatus, "NOT_REQUIRED_IN_DEV");
    assert.deepEqual(mixed.files, []);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("Node and Python risk classification assigns the expected families and thresholds", () => {
  assert.equal(classifyCoverageFile("scripts/checks/coverage-policy.mjs", { scope: "node" }).domain, "security-authz-integrity");
  assert.equal(classifyCoverageFile("scripts/ci/publish-main.mjs", { scope: "node" }).domain, "security-authz-integrity");
  assert.equal(classifyCoverageFile("scripts/ci/select-e2e-sql-plan.mjs", { scope: "node" }).domain, "ci-migrations-publication");
  assert.equal(classifyCoverageFile("scripts/reports/generate-coverage-reference.mjs", { scope: "node" }).domain, "business-api-persistence");
  assert.equal(classifyCoverageFile("scripts/design/generate-design-system-board.mjs", { scope: "node" }).domain, "ui-presentational");

  assert.equal(classifyCoverageFile("src/security_utils.py", { scope: "python" }).domain, "security-authz-integrity");
  assert.equal(classifyCoverageFile("scripts/run_cleanup.py", { scope: "python" }).domain, "ci-migrations-publication");
  assert.equal(classifyCoverageFile("src/database.py", { scope: "python" }).domain, "business-api-persistence");
  assert.equal(classifyCoverageFile("src/utils.py", { scope: "python" }).domain, "other-node-python");

  assert.deepEqual(NODE_PYTHON_RISK_FAMILIES["security-authz-integrity"].minimum, { statements: 90, lines: 90, branches: 80, functions: 90 });
  assert.deepEqual(NODE_PYTHON_RISK_FAMILIES["ci-migrations-publication"].minimum, { statements: 90, lines: 90, branches: 80, functions: 90 });
  assert.deepEqual(NODE_PYTHON_RISK_FAMILIES["business-api-persistence"].minimum, { statements: 80, lines: 80, branches: 70, functions: 80 });
  assert.deepEqual(NODE_PYTHON_RISK_FAMILIES["other-node-python"].minimum, { statements: 80, lines: 80, branches: 75, functions: 80 });
  assert.deepEqual(NODE_PYTHON_RISK_FAMILIES["ui-presentational"].minimum, { statements: 70, lines: 70, branches: 70, functions: 70 });

  assert.deepEqual(getApplicableCoverageMetrics("python"), ["lines", "branches"]);
  assert.deepEqual(getApplicableCoverageMetrics("node"), ["statements", "branches", "functions", "lines"]);
});

test("evaluateCandidateFileCoverage supports Python Cobertura metrics without failing on unpublished statements/functions", () => {
  const result = evaluateCandidateFileCoverage({
    "maintenance/python/src/utils.py": {
      lines: { covered: 80, total: 100, pct: 80 },
      branches: { covered: 75, total: 100, pct: 75 },
    },
  }, ["src/utils.py"], { scope: "python" });
  assert.equal(result.status, "PASS");
  assert.equal(result.assessments[0].metrics.statements.status, "NOT_MEASURED");
  assert.equal(result.assessments[0].metrics.functions.status, "NOT_MEASURED");
  assert.equal(result.assessments[0].metrics.lines.pct, 80);
  assert.equal(result.assessments[0].metrics.branches.pct, 75);
});

test("reception refuses insufficient coverage despite progression", () => {
  const result = evaluateReception({
    candidateSha: SHA_A,
    expectedCandidateSha: SHA_A,
    expectedFiles: ["apps/web/src/lib/auth/session.ts"],
    files: [{
      path: "apps/web/src/lib/auth/session.ts",
      before: fullMetrics(40, 100),
      after: fullMetrics(70, 100), // +30pp progression, still below 90% (floor 85%) / 80% (floor 75%)
    }],
    scenarios: [PASS_SCENARIO("auth_session_valid"), PASS_SCENARIO("auth_session_rejected")],
  });

  assert.equal(result.verdict, "PARTIEL");
  assert.equal(result.receptionStatus, "PARTIEL");
  assert.ok(result.blockingReasons.includes("FILES_UNDER_TARGET"));
  assert.equal(result.filesUnderTarget.length, 4);
  assert.equal(result.filesUnderTarget[0].progressed, true);
});

test("reception refuses omitted instrumentable files", () => {
  const result = evaluateReception({
    candidateSha: SHA_A,
    expectedCandidateSha: SHA_A,
    expectedFiles: [
      "scripts/ci/publish-main.mjs",
      "scripts/ci/coverage-publication.mjs",
    ],
    files: [{
      path: "scripts/ci/publish-main.mjs",
      before: fullMetrics(85, 100),
      after: fullMetrics(92, 100),
    }],
    scenarios: ["publish_main_happy_path"],
  });

  assert.equal(result.verdict, "PARTIEL");
  assert.ok(result.blockingReasons.includes("ATTRIBUTED_PERIMETER_UNVERIFIED"));
});

test("reception refuses stale proofs (candidate SHA mismatch or file proof mismatch)", () => {
  const result = evaluateReception({
    candidateSha: SHA_B,
    expectedCandidateSha: SHA_A,
    expectedFiles: ["scripts/reports/generate-coverage-reference.mjs"],
    files: [{
      path: "scripts/reports/generate-coverage-reference.mjs",
      proofSha: SHA_B,
      before: fullMetrics(75, 100),
      after: fullMetrics(85, 100),
    }],
    scenarios: ["coverage_reference_report"],
  });

  assert.equal(result.verdict, "PARTIEL");
  assert.ok(result.blockingReasons.includes("STALE_PROOF"));
  assert.ok(result.staleProofs.some((entry) => entry.code === "CANDIDATE_SHA_MISMATCH"));
  assert.ok(result.staleProofs.some((entry) => entry.code === "FILE_PROOF_STALE"));
});

test("reception refuses missing metrics (NOT_MEASURED is never PASS)", () => {
  const result = evaluateReception({
    candidateSha: SHA_A,
    expectedCandidateSha: SHA_A,
    expectedFiles: ["scripts/reports/generate-coverage-reference.mjs"],
    files: [{
      path: "scripts/reports/generate-coverage-reference.mjs",
      before: fullMetrics(70, 100),
      after: {
        statements: metric(85, 100),
        lines: metric(85, 100),
        functions: metric(85, 100),
        // branches missing
      },
    }],
    scenarios: ["coverage_reference_report"],
  });

  assert.equal(result.verdict, "PARTIEL");
  assert.ok(result.blockingReasons.includes("MISSING_METRICS"));
  assert.equal(result.missingMetrics.length, 1);
  assert.equal(result.missingMetrics[0].metric, "branches");
});

test("reception refuses exceptions without authoritative owner approval", () => {
  const unauthorized = evaluateReception({
    candidateSha: SHA_A,
    expectedCandidateSha: SHA_A,
    expectedFiles: ["scripts/reports/generate-coverage-reference.mjs"],
    files: [{
      path: "scripts/reports/generate-coverage-reference.mjs",
      before: fullMetrics(50, 100),
      after: fullMetrics(50, 100),
    }],
    scenarios: ["coverage_reference_report"],
    exceptions: [{
      file: "scripts/reports/generate-coverage-reference.mjs",
      reason: "Too hard to test",
      // missing ownerApprovedBy and approvalRef
    }],
  });

  assert.equal(unauthorized.verdict, "PARTIEL");
  assert.ok(unauthorized.blockingReasons.includes("UNAUTHORIZED_EXCEPTIONS"));
  assert.equal(unauthorized.unauthorizedExceptions.length, 1);

  const authorized = evaluateReception({
    candidateSha: SHA_A,
    expectedCandidateSha: SHA_A,
    expectedFiles: ["scripts/reports/generate-coverage-reference.mjs"],
    files: [{
      path: "scripts/reports/generate-coverage-reference.mjs",
      before: fullMetrics(50, 100),
      after: fullMetrics(50, 100),
    }],
    scenarios: [PASS_SCENARIO("coverage_reference_report")],
    verifyExecutionArtifact: () => true,
    exceptions: [{
      file: "scripts/reports/generate-coverage-reference.mjs",
      reason: "Legacy branch unreachable without hardware fixture",
      ownerApprovedBy: "Maxence",
      approvalRef: "PR-2026",
    }],
    approvedRegistry: [{
      file: "scripts/reports/generate-coverage-reference.mjs",
      ownerApprovedBy: "Maxence",
      approvalRef: "PR-2026",
    }],
    duplication: {
      proofSha: SHA_A,
      proofStatus: "MEASURED",
      newCloneFingerprints: 0,
      identicalNewTests: 0,
      unjustifiedModifiedFileClones: 0,
    },
  });

  assert.equal(authorized.verdict, "PARTIEL");
  assert.equal(authorized.authorizedExceptions.length, 0);
});

test("reception refuses global average compensation and unvalidated critical scenarios / discriminating proofs", () => {
  const result = evaluateReception({
    candidateSha: SHA_A,
    expectedCandidateSha: SHA_A,
    expectedFiles: [
      "apps/web/src/lib/actions/action-a.ts",
      "apps/web/src/lib/actions/action-b.ts",
    ],
    files: [
      { path: "apps/web/src/lib/actions/action-a.ts", before: fullMetrics(90, 100), after: fullMetrics(100, 100) },
      { path: "apps/web/src/lib/actions/action-b.ts", before: fullMetrics(40, 100), after: fullMetrics(60, 100) },
    ],
    scenarios: ["action_a_create"],
    criticalScenariosPending: ["action_b_authz_denial"],
    isCriticalFix: true,
    discriminatingProof: { verified: false },
  });

  assert.equal(result.verdict, "PARTIEL");
  assert.ok(result.blockingReasons.includes("FILES_UNDER_TARGET"));
  assert.ok(result.blockingReasons.includes("UNVALIDATED_CRITICAL_SCENARIOS"));
  assert.ok(result.unvalidatedCriticalScenarios.includes("action_b_authz_denial"));
  assert.ok(result.unvalidatedCriticalScenarios.includes("MISSING_DISCRIMINATING_PROOF"));
});

test("reception passes cleanly when all targets, scenarios, and proofs are satisfied", () => {
  const result = evaluateTrustedReception({
    candidateSha: SHA_A,
    expectedCandidateSha: SHA_A,
    expectedFiles: [
      "apps/web/src/lib/actions/action-a.ts",
      "maintenance/python/src/utils.py",
    ],
    files: [
      { path: "apps/web/src/lib/actions/action-a.ts", before: fullMetrics(60, 100), after: { statements: metric(82, 100), lines: metric(82, 100), functions: metric(80, 100), branches: metric(72, 100) } },
      { path: "maintenance/python/src/utils.py", before: { lines: metric(70, 100), branches: metric(60, 100) }, after: { lines: metric(82, 100), branches: metric(76, 100) } },
    ],
    scenarios: [
      PASS_SCENARIO("action_create_positive"),
      PASS_SCENARIO("action_create_authz_denied"),
      PASS_SCENARIO("python_utils_edge"),
    ],
    integrationProofs: [PASS_SCENARIO("integration")],
    isCriticalFix: true,
    discriminatingProof: {
      verified: true,
      status: "PASS",
      method: "before-after-characterization",
      command: "node --test apps/web/src/lib/actions/action-a.test.ts",
      exitCode: 0,
      proofSha: SHA_A,
      artifactPath: "artifacts/discriminating.json",
      artifactSha256: "a".repeat(64),
    },
    verifyExecutionArtifact: () => true,
    duplication: {
      proofSha: SHA_A,
      proofStatus: "MEASURED",
      newCloneFingerprints: 0,
      identicalNewTests: 0,
      unjustifiedModifiedFileClones: 0,
    },
  });

  assert.equal(result.verdict, "TERMINÉ");
  assert.equal(result.receptionStatus, "RECEPTIONNE");
  assert.deepEqual(result.blockingReasons, []);
  assert.equal(result.publicationPolicy.coverageEnforcementSuspended, true);
  assert.equal(result.publicationPolicy.gitPublicationBlockedByCoverage, false);
});

test("global coverage suspension and unblocked Git publication are preserved", () => {
  assert.equal(COVERAGE_ENFORCEMENT_SUSPENDED, true);
  assert.equal(COVERAGE_ENFORCEMENT_POLICY.suspension.active, true);
  assert.equal(COVERAGE_ENFORCEMENT_POLICY.scopes.web.candidateFiles.state, "OBSERVE");
  assert.equal(COVERAGE_ENFORCEMENT_POLICY.scopes.mobile.state, "OBSERVE");

  const prePushHook = fs.readFileSync(path.join(repositoryRoot, ".githooks", "pre-push"), "utf8");
  const prePushGuard = [
    "pre_push_guard.ps1",
    "pre_push_guard-inputs.ps1",
    "pre_push_guard-checks.ps1",
  ].map((file) => fs.readFileSync(path.join(repositoryRoot, "scripts", "ci", file), "utf8")).join("\n");
  assert.doesNotMatch(prePushHook, /check:reception|reception-gate|check-reception/);
  assert.doesNotMatch(prePushGuard, /check:reception|reception-gate|check-reception/);
});

test("inferRuntimeScope and isInstrumentableRuntimeFile distinguish runtime vs non-runtime files", () => {
  assert.equal(inferRuntimeScope("apps/web/src/lib/auth/session.ts"), "web");
  assert.equal(inferRuntimeScope("apps/mobile/features/account/account.tsx"), "mobile");
  assert.equal(inferRuntimeScope("scripts/checks/reception-gate.mjs"), "node");
  assert.equal(inferRuntimeScope("maintenance/python/src/utils.py"), "python");
  assert.equal(inferRuntimeScope("documentation/development/TESTING.md"), null);

  assert.equal(isInstrumentableRuntimeFile("scripts/checks/reception-gate.mjs"), true);
  assert.equal(isInstrumentableRuntimeFile("scripts/checks/reception-gate.test.mjs"), false);
  assert.equal(isInstrumentableRuntimeFile("documentation/development/TESTING.md"), false);
});
