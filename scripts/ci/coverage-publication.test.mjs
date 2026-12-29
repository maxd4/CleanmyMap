import test from "node:test";
import {
  COVERAGE_ENFORCEMENT_POLICY,
  COVERAGE_ENFORCEMENT_POLICY_FINGERPRINT,
  COVERAGE_METRICS,
  assert,
  assertCoverageCandidateIdentity,
  buildTargetedWebScope,
  candidateSha,
  changedLinesEnforcedWebPolicy,
  computeConfigurationFingerprint,
  createCoverageIdentityFixture,
  createHash,
  enforcedWebPolicy,
  evaluateCandidateFileCoverage,
  execFileSync,
  findReusableWebCoverageProof,
  fs,
  getCandidateDiffFiles,
  getCandidateInstrumentableWebFiles,
  getCoveragePublicationRequirements,
  gitAt,
  gitExecutable,
  hasSameCoverageCandidateSnapshot,
  os,
  path,
  repositoryRoot,
  runCoveragePublicationGateImpl,
} from './coverage-publication.test-support.mjs';

test("targeted Web scope rejects summary identities that collide after canonical normalization", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-targeted-summary-collision-"));
  const metrics = { total: 1, covered: 1 };
  try {
    assert.throws(() => buildTargetedWebScope({
      repositoryRoot: root,
      exactChangedFiles: [],
      summary: {
        "src/feature.ts": { lines: metrics },
        "apps/web/src/feature.ts": { lines: metrics },
      },
    }), /Coverage summary paths collide after normalization/);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("incremental composite scope binds per-file source, metrics, LCOV, tests and policy", () => {
  const sha = candidateSha();
  const baseSha = gitAt(repositoryRoot, ["rev-parse", `${sha}^`]);
  const reportRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-incremental-proof-scope-"));
  const source = "apps/web/src/lib/authz.ts";
  const testFile = "apps/web/src/lib/authz.test.ts";
  const sourceSha256 = createHash("sha256").update(execFileSync(gitExecutable(), ["show", `${sha}:${source}`], { cwd: repositoryRoot, encoding: "buffer" })).digest("hex");
  const testSha256 = createHash("sha256").update(execFileSync(gitExecutable(), ["show", `${sha}:${testFile}`], { cwd: repositoryRoot, encoding: "buffer" })).digest("hex");
  const metric = { covered: 2, total: 2 };
  const row = Object.fromEntries(["statements", "branches", "functions", "lines"].map((name) => [name, { ...metric, skipped: 0, pct: 100 }]));
  const record = `SF:${source}\nDA:1,1\nLF:1\nLH:1\nend_of_record`;
  const rowSha256 = createHash("sha256").update(JSON.stringify(row)).digest("hex");
  const lcovRecordSha256 = createHash("sha256").update(record).digest("hex");
  const fileMeasurement = { path: source, sourceSha256, metrics: Object.fromEntries(Object.keys(row).map((name) => [name, metric])), rowSha256, lcovRecordSha256 };
  const iterationFile = { path: source, rowSha256, lcovRecordSha256 };
  const measurements = [{
    candidateSha: sha, baseSha, files: [iterationFile], testFiles: [{ path: testFile, sha256: testSha256 }],
    summarySha256: createHash("sha256").update(JSON.stringify([{ path: source, sha256: rowSha256 }])).digest("hex"),
    lcovSha256: createHash("sha256").update(JSON.stringify([{ path: source, sha256: lcovRecordSha256 }])).digest("hex"),
    configurationFingerprint: computeConfigurationFingerprint({ repositoryRoot, candidateRef: sha, scope: "web" }),
    policyFingerprint: COVERAGE_ENFORCEMENT_POLICY_FINGERPRINT,
  }];
  const manifestPath = path.join(reportRoot, "apps/web/coverage/coverage-targeted-tests.json");
  fs.mkdirSync(path.dirname(manifestPath), { recursive: true });
  const manifest = { schemaVersion: 1, method: "vitest-related", candidateSha: sha, baseSha, success: true, testCount: 1, testFileCount: 1,
    testFiles: [{ path: testFile, sha256: testSha256 }], fileMeasurements: [fileMeasurement], measurements };
  fs.writeFileSync(manifestPath, JSON.stringify(manifest));
  fs.writeFileSync(path.join(path.dirname(manifestPath), "lcov.info"), `TN:\n${record}\n`);
  try {
    const scope = buildTargetedWebScope({
      repositoryRoot, reportRoot, candidateSha: sha, baseSha, exactChangedFiles: [source],
      summary: { [source]: row, total: row },
    });
    assert.equal(scope.version, 2);
    assert.equal(scope.instrumentedFiles[0].measurement.sourceSha256, sourceSha256);
    assert.equal(scope.measurements[0].files[0].lcovRecordSha256, lcovRecordSha256);
    assert.equal(scope.policyFingerprint, COVERAGE_ENFORCEMENT_POLICY_FINGERPRINT);
  } finally { fs.rmSync(reportRoot, { recursive: true, force: true }); }
});

test("le diff réel de publication est calculé depuis deux commits Git, sans allowlist manuelle", () => {
  const fixture = createCoverageIdentityFixture();
  try {
    const baseRef = fixture.sha;
    fs.mkdirSync(path.join(fixture.root, "apps", "web", "src", "lib", "actions"), { recursive: true });
    fs.writeFileSync(path.join(fixture.root, "apps", "web", "src", "lib", "actions", "action.ts"), "export const value = 1;\n", "utf8");
    gitAt(fixture.root, ["add", "."]);
    gitAt(fixture.root, ["commit", "--quiet", "-m", "runtime change"]);
    fs.writeFileSync(path.join(fixture.root, "README.md"), "independent commit\n", "utf8");
    gitAt(fixture.root, ["add", "README.md"]);
    gitAt(fixture.root, ["commit", "--quiet", "-m", "independent documentation"]);
    fs.rmSync(path.join(fixture.root, "apps", "web", "src", "lib", "actions", "action.ts"));
    gitAt(fixture.root, ["add", "-u", "--", "apps/web/src/lib/actions/action.ts"]);
    gitAt(fixture.root, ["commit", "--quiet", "-m", "revert runtime change"]);
    const candidateShaValue = gitAt(fixture.root, ["rev-parse", "HEAD"]);
    assert.deepEqual(getCandidateDiffFiles({ repositoryRoot: fixture.root, baseRef, candidateSha: candidateShaValue }), ["apps/web/src/lib/actions/action.ts", "README.md"]);
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("a corrective commit publishes the final candidate while retaining cumulative coverage paths", () => {
  const fixture = createCoverageIdentityFixture();
  try {
    const sourcePath = "apps/web/src/lib/actions/recovered-action.ts";
    const testPath = "apps/web/src/lib/actions/recovered-action.test.ts";
    const sourceFile = path.join(fixture.root, ...sourcePath.split("/"));
    fs.mkdirSync(path.dirname(sourceFile), { recursive: true });
    fs.writeFileSync(sourceFile, "export function allows(value) { return value ? true : false; }\n", "utf8");
    gitAt(fixture.root, ["add", "--", sourcePath]);
    gitAt(fixture.root, ["commit", "--quiet", "-m", "intermediate runtime candidate"]);
    const intermediateSha = gitAt(fixture.root, ["rev-parse", "HEAD"]);

    const makeSummary = (branchPct) => {
      const metrics = Object.fromEntries(COVERAGE_METRICS.map((metric) => [metric, {
        total: 100,
        covered: metric === "branches" ? branchPct : 100,
        pct: metric === "branches" ? branchPct : 100,
      }]));
      return { total: metrics, [sourcePath]: metrics };
    };
    assert.equal(evaluateCandidateFileCoverage(makeSummary(60), [sourcePath]).status, "FAIL");

    fs.writeFileSync(sourceFile, "export function allows(value) { return value === true; }\n", "utf8");
    const testFile = path.join(fixture.root, ...testPath.split("/"));
    fs.writeFileSync(testFile, `import assert from "node:assert/strict";\nimport { allows } from "./recovered-action.js";\nassert.equal(allows(true), true);\nassert.equal(allows(false), false);\n`, "utf8");
    gitAt(fixture.root, ["add", "--", sourcePath, testPath]);
    gitAt(fixture.root, ["commit", "--quiet", "-m", "correct final candidate"]);
    const finalSha = gitAt(fixture.root, ["rev-parse", "HEAD"]);

    const cumulativePaths = getCandidateDiffFiles({
      repositoryRoot: fixture.root,
      baseRef: fixture.sha,
      candidateSha: finalSha,
    });
    assert.notEqual(finalSha, intermediateSha);
    assert.deepEqual(cumulativePaths, [testPath, sourcePath]);
    assert.deepEqual(getCandidateInstrumentableWebFiles({
      repositoryRoot: fixture.root,
      baseRef: fixture.sha,
      candidateSha: finalSha,
      changedFiles: cumulativePaths,
    }), ["src/lib/actions/recovered-action.ts"]);
    assert.equal(evaluateCandidateFileCoverage(makeSummary(100), cumulativePaths).status, "PASS");
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("reuses per-lot coverage only for the same parent and exact Git tree", () => {
  const fixture = createCoverageIdentityFixture();
  const publicationRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-coverage-lot-proof-"));
  try {
    fs.mkdirSync(path.join(fixture.root, "apps", "web", "src", "lib"), { recursive: true });
    fs.writeFileSync(path.join(fixture.root, "apps", "web", "src", "lib", "action.ts"), "export const action = 1;\n", "utf8");
    gitAt(fixture.root, ["add", "."]);
    const tree = gitAt(fixture.root, ["write-tree"]);
    const commonEnv = {
      ...process.env,
      GIT_AUTHOR_NAME: "Coverage fixture",
      GIT_AUTHOR_EMAIL: "coverage@example.test",
      GIT_COMMITTER_NAME: "Coverage fixture",
      GIT_COMMITTER_EMAIL: "coverage@example.test",
    };
    const proofSha = execFileSync(gitExecutable(), ["commit-tree", tree, "-p", fixture.sha], {
      cwd: fixture.root, encoding: "utf8", input: "staged candidate\n", env: { ...commonEnv, GIT_AUTHOR_DATE: "2000-01-01T00:00:00Z", GIT_COMMITTER_DATE: "2000-01-01T00:00:00Z" },
    }).trim();
    const actualSha = execFileSync(gitExecutable(), ["commit-tree", tree, "-p", fixture.sha], {
      cwd: fixture.root, encoding: "utf8", input: "actual commit\n", env: { ...commonEnv, GIT_AUTHOR_DATE: "2001-01-01T00:00:00Z", GIT_COMMITTER_DATE: "2001-01-01T00:00:00Z" },
    }).trim();
    assert.notEqual(proofSha, actualSha);
    assert.equal(hasSameCoverageCandidateSnapshot(fixture.root, proofSha, actualSha), true);
    const proofPath = path.join(publicationRoot, proofSha, "web", "coverage-publication-proof.json");
    fs.mkdirSync(path.dirname(proofPath), { recursive: true });
    fs.writeFileSync(proofPath, JSON.stringify({ scope: "web", candidateSha: proofSha }), "utf8");
    assert.equal(findReusableWebCoverageProof(fixture.root, actualSha, publicationRoot)?.attestedCandidateSha, proofSha);

    const changedParentSha = execFileSync(gitExecutable(), ["commit-tree", tree, "-p", actualSha], {
      cwd: fixture.root, encoding: "utf8", input: "new lot based on prior commit\n", env: commonEnv,
    }).trim();
    assert.equal(hasSameCoverageCandidateSnapshot(fixture.root, proofSha, changedParentSha), false);
    assert.equal(findReusableWebCoverageProof(fixture.root, changedParentSha, publicationRoot), null);
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
    fs.rmSync(publicationRoot, { recursive: true, force: true });
  }
});

test("exact Node and Python candidates expose a verified Git-tree identity", () => {
  const fixture = createCoverageIdentityFixture();
  try {
    for (const scope of ["node", "python", "mobile"]) {
      const identity = assertCoverageCandidateIdentity({
        repositoryRoot: fixture.root,
        candidateSha: fixture.sha,
        candidateScope: "CI_CANDIDATE",
        scope,
      });
      assert.equal(identity.verified, true);
      assert.equal(identity.candidateSha, fixture.sha);
      assert.match(identity.sourceTreeSha, /^[0-9a-f]{40}$/);
    }
    const dynamicIdentity = assertCoverageCandidateIdentity({
      repositoryRoot: fixture.root,
      candidateSha: fixture.sha,
      candidateScope: "DYNAMIC_CANDIDATE",
      scope: "node",
    });
    assert.equal(dynamicIdentity.verified, true);
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("a tracked source modified without commit cannot be attested as CI_CANDIDATE", () => {
  const fixture = createCoverageIdentityFixture();
  try {
    fs.appendFileSync(path.join(fixture.root, "maintenance", "python", "src", "module.py"), "VALUE = 2\n", "utf8");
    assert.throws(
      () => assertCoverageCandidateIdentity({
        repositoryRoot: fixture.root,
        candidateSha: fixture.sha,
        candidateScope: "CI_CANDIDATE",
        scope: "python",
      }),
      /dirty relevant files: maintenance\/python\/src\/module\.py/,
    );
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("a relevant untracked source cannot be attested as CI_CANDIDATE", () => {
  const fixture = createCoverageIdentityFixture();
  try {
    fs.writeFileSync(path.join(fixture.root, "scripts", "ci", "untracked.mjs"), "export const untracked = true;\n", "utf8");
    assert.throws(
      () => assertCoverageCandidateIdentity({
        repositoryRoot: fixture.root,
        candidateSha: fixture.sha,
        candidateScope: "CI_CANDIDATE",
        scope: "node",
      }),
      /dirty relevant files: scripts\/ci\/untracked\.mjs/,
    );
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("a staged source modification is refused by the same CI identity check", () => {
  const fixture = createCoverageIdentityFixture();
  try {
    const source = path.join(fixture.root, "scripts", "ci", "producer.mjs");
    fs.appendFileSync(source, "export const changed = true;\n", "utf8");
    gitAt(fixture.root, ["add", source]);
    assert.throws(
      () => assertCoverageCandidateIdentity({
        repositoryRoot: fixture.root,
        candidateSha: fixture.sha,
        candidateScope: "CI_CANDIDATE",
        scope: "node",
      }),
      /dirty relevant files: scripts\/ci\/producer\.mjs/,
    );
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("a dirty checkout remains available for diagnostics but is not verified exact", () => {
  const fixture = createCoverageIdentityFixture();
  try {
    fs.appendFileSync(path.join(fixture.root, "maintenance", "python", "src", "module.py"), "VALUE = 2\n", "utf8");
    const identity = assertCoverageCandidateIdentity({
      repositoryRoot: fixture.root,
      candidateSha: fixture.sha,
      candidateScope: "WORKTREE",
      scope: "python",
    });
    assert.equal(identity.verified, false);
    assert.deepEqual(identity.relevantDirtyFiles, ["maintenance/python/src/module.py"]);
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("candidate evolution after the preflight identity is refused before publication", () => {
  const fixture = createCoverageIdentityFixture();
  try {
    const before = assertCoverageCandidateIdentity({
      repositoryRoot: fixture.root,
      candidateSha: fixture.sha,
      candidateScope: "CI_CANDIDATE",
      scope: "python",
    });
    fs.appendFileSync(path.join(fixture.root, "maintenance", "python", "src", "module.py"), "VALUE = 2\n", "utf8");
    assert.throws(
      () => assertCoverageCandidateIdentity({
        repositoryRoot: fixture.root,
        candidateSha: fixture.sha,
        candidateScope: "CI_CANDIDATE",
        scope: "python",
        expectedIdentity: before,
      }),
      /dirty relevant files/,
    );
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("publication refuses a CI proof when a relevant Node file is dirty", async () => {
  const fixture = createCoverageIdentityFixture();
  const publicationRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-coverage-identity-publication-"));
  const previousCandidate = process.env.CANDIDATE_SHA;
  const previousRoot = process.env.CMM_COVERAGE_PUBLICATION_ROOT;
  try {
    fs.appendFileSync(path.join(fixture.root, "scripts", "ci", "producer.mjs"), "export const changed = true;\n", "utf8");
    fs.mkdirSync(path.join(fixture.root, "scripts", "coverage"), { recursive: true });
    fs.writeFileSync(path.join(fixture.root, "scripts", "coverage", "coverage-summary.json"), "{}\n", "utf8");
    fs.writeFileSync(path.join(fixture.root, "scripts", "coverage", "lcov.info"), "TN:\n", "utf8");
    process.env.CANDIDATE_SHA = fixture.sha;
    process.env.CMM_COVERAGE_PUBLICATION_ROOT = publicationRoot;
    const { writeCoveragePublicationProof } = await import("./coverage-publication.mjs");
    assert.throws(
      () => writeCoveragePublicationProof({ repositoryRoot: fixture.root, scope: "node" }),
      /dirty relevant files: scripts\/ci\/producer\.mjs/,
    );
  } finally {
    if (previousCandidate === undefined) delete process.env.CANDIDATE_SHA;
    else process.env.CANDIDATE_SHA = previousCandidate;
    if (previousRoot === undefined) delete process.env.CMM_COVERAGE_PUBLICATION_ROOT;
    else process.env.CMM_COVERAGE_PUBLICATION_ROOT = previousRoot;
    fs.rmSync(fixture.root, { recursive: true, force: true });
    fs.rmSync(publicationRoot, { recursive: true, force: true });
  }
});

test("exact Python publication records the verified candidate identity", async () => {
  const fixture = createCoverageIdentityFixture();
  const publicationRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-coverage-identity-exact-"));
  const previousCandidate = process.env.CANDIDATE_SHA;
  const previousRoot = process.env.CMM_COVERAGE_PUBLICATION_ROOT;
  const previousIdentity = process.env.CMM_COVERAGE_CANDIDATE_IDENTITY;
  try {
    fs.writeFileSync(path.join(fixture.root, "maintenance", "python", "coverage.xml"), "<coverage line-rate=\"1\" branch-rate=\"1\" />\n", "utf8");
    process.env.CANDIDATE_SHA = fixture.sha;
    process.env.CMM_COVERAGE_PUBLICATION_ROOT = publicationRoot;
    delete process.env.CMM_COVERAGE_CANDIDATE_IDENTITY;
    const { writeCoveragePublicationProof } = await import("./coverage-publication.mjs");
    const proof = writeCoveragePublicationProof({ repositoryRoot: fixture.root, scope: "python" });
    assert.equal(proof.candidateScope, "CI_CANDIDATE");
    assert.equal(proof.candidateIdentity.verified, true);
    assert.equal(proof.candidateIdentity.candidateSha, fixture.sha);
    assert.equal(proof.candidateIdentity.scope, "python");
  } finally {
    if (previousCandidate === undefined) delete process.env.CANDIDATE_SHA;
    else process.env.CANDIDATE_SHA = previousCandidate;
    if (previousRoot === undefined) delete process.env.CMM_COVERAGE_PUBLICATION_ROOT;
    else process.env.CMM_COVERAGE_PUBLICATION_ROOT = previousRoot;
    if (previousIdentity === undefined) delete process.env.CMM_COVERAGE_CANDIDATE_IDENTITY;
    else process.env.CMM_COVERAGE_CANDIDATE_IDENTITY = previousIdentity;
    fs.rmSync(fixture.root, { recursive: true, force: true });
    fs.rmSync(publicationRoot, { recursive: true, force: true });
  }
});

test("documentation-only candidates do not request a coverage suite", () => {
  const result = getCoveragePublicationRequirements({ changedFiles: ["documentation/development/testing-execution.md"] });
  assert.deepEqual(result.requirements, []);
  assert.equal(result.reason, "DOCUMENTATION_ONLY_OR_EMPTY");
});

test("la suspension rend informative la preuve V8 de publication pour un candidat Web runtime", () => {
  const fixture = createCoverageIdentityFixture();
  try {
    const baseSha = fixture.sha;
    const source = path.join(fixture.root, "apps/web/src/lib/authz.ts");
    fs.mkdirSync(path.dirname(source), { recursive: true });
    fs.writeFileSync(source, "export const allowed = true;\n", "utf8");
    gitAt(fixture.root, ["add", "."]);
    gitAt(fixture.root, ["commit", "--quiet", "-m", "candidate source"]);
    const sha = gitAt(fixture.root, ["rev-parse", "HEAD"]);
    const result = runCoveragePublicationGateImpl({ repositoryRoot: fixture.root, candidateSha: sha, baseRef: baseSha });
    assert.equal(result.status, "OBSERVE");
    assert.equal(result.selection.reason, "ENFORCEMENT_SUSPENDED");
    assert.deepEqual(result.selection.files, ["apps/web/src/lib/authz.ts"]);
    assert.deepEqual(result.selection.requirements, []);
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("la suspension conserve le diff Git exact et les obligations PostgreSQL", () => {
  const fixture = createCoverageIdentityFixture();
  try {
    const baseSha = fixture.sha;
    const migration = path.join(fixture.root, "apps/web/supabase/migrations/20261130120000_candidate.sql");
    fs.mkdirSync(path.dirname(migration), { recursive: true });
    fs.writeFileSync(migration, "select 1;\n", "utf8");
    gitAt(fixture.root, ["add", "."]);
    gitAt(fixture.root, ["commit", "--quiet", "-m", "candidate migration"]);
    const sha = gitAt(fixture.root, ["rev-parse", "HEAD"]);
    const result = runCoveragePublicationGateImpl({
      repositoryRoot: fixture.root,
      candidateSha: sha,
      baseRef: baseSha,
    });
    assert.equal(result.status, "OBSERVE");
    assert.deepEqual(result.selection.files, ["apps/web/supabase/migrations/20261130120000_candidate.sql"]);
    assert.equal(result.selection.sqlRequiresPostgresProof, true);
  } finally {
    fs.rmSync(fixture.root, { recursive: true, force: true });
  }
});

test("la suspension rejette une identité de candidat qui ne correspond pas au SHA résolu", () => {
  assert.throws(() => runCoveragePublicationGateImpl({
    repositoryRoot,
    candidateSha: "0".repeat(40),
  }), /Command failed|Coverage candidate identity mismatch/);
});

test("la suspension V8 ne retire pas le marqueur séparé de preuve PostgreSQL", () => {
  const result = getCoveragePublicationRequirements({
    changedFiles: ["apps/web/supabase/migrations/20261129180000_example.sql"],
  });
  assert.deepEqual(result.requirements, []);
  assert.equal(result.sqlRequiresPostgresProof, true);
});

test("changedLines ENFORCE alone requires Web proof for a relevant file", () => {
  const result = getCoveragePublicationRequirements({
    changedFiles: ["apps/web/src/lib/authz.ts"],
    policy: changedLinesEnforcedWebPolicy(),
  });
  assert.deepEqual(result.requirements.map(({ scope }) => scope), ["web"]);
});

test("coverage governance changes do not force a global V8 run without runtime files", () => {
  const result = getCoveragePublicationRequirements({
    changedFiles: ["scripts/checks/coverage-policy.mjs"],
    policy: enforcedWebPolicy(),
  });
  assert.deepEqual(result.requirements, []);
});

test("publication-attribution controls do not require runtime coverage evidence", () => {
  const result = getCoveragePublicationRequirements({
    changedFiles: ["scripts/ci/publish-commit-attribution.mjs"],
    policy: enforcedWebPolicy(),
  });
  assert.deepEqual(result.requirements, []);
});

test("active coverage does not exempt a small lot containing a generated or lockfile change", () => {
  const result = getCoveragePublicationRequirements({
    changedFiles: ["apps/web/src/lib/formatters/value.ts"],
    policy: enforcedWebPolicy(),
    diffStats: { added: 50, deleted: 49, total: 99, binaryFiles: 0, generatedOrLockfiles: 1 },
  });
  assert.equal(result.reason, "ENFORCED_SCOPE");
  assert.deepEqual(result.requirements.map(({ scope }) => scope), ["web"]);
  assert.equal(result.coverageExemptionReason, "GENERATED_OR_LOCKFILE_CHANGE_NOT_EXEMPT");
});

test("active coverage requires V8 at 100 lines and for critical paths regardless of size", () => {
  const policy = enforcedWebPolicy();
  const atHundred = getCoveragePublicationRequirements({
    changedFiles: ["apps/web/src/lib/formatters/value.ts"],
    policy,
    diffStats: { added: 100, deleted: 0, total: 100, binaryFiles: 0, generatedOrLockfiles: 0 },
  });
  assert.deepEqual(atHundred.requirements.map(({ scope }) => scope), ["web"]);
  assert.equal(atHundred.coverageExemptionReason, "DIFF_AT_OR_ABOVE_100_LINES");

  const critical = getCoveragePublicationRequirements({
    changedFiles: ["apps/web/src/lib/auth/session.ts"],
    policy,
    diffStats: { added: 4, deleted: 1, total: 5, binaryFiles: 0, generatedOrLockfiles: 0 },
  });
  assert.deepEqual(critical.requirements.map(({ scope }) => scope), ["web"]);
  assert.equal(critical.coverageExemptionReason, "CRITICAL_CHANGE_REQUIRES_COVERAGE");
});

test("FULL forces global Web enforcement despite an empty or small runtime diff", () => {
  const policy = enforcedWebPolicy();
  for (const changedFiles of [[], ["apps/web/src/lib/formatters/value.ts"]]) {
    const result = getCoveragePublicationRequirements({
      changedFiles,
      policy,
      forceFullWeb: true,
      diffStats: { added: 50, deleted: 49, total: 99, binaryFiles: 0, generatedOrLockfiles: 0 },
    });
    assert.equal(result.reason, "ENFORCED_SCOPE");
    assert.deepEqual(result.requirements.map(({ scope }) => scope), ["web"]);
    assert.notEqual(result.reason, "EXEMPT_SMALL_DIFF");
  }
  const suspended = getCoveragePublicationRequirements({
    changedFiles: [],
    policy: COVERAGE_ENFORCEMENT_POLICY,
    forceFullWeb: true,
  });
  assert.deepEqual(suspended.requirements, []);
});

test("an active deficit and binary diff cannot be cleared by small-lot exemption", () => {
  const policy = enforcedWebPolicy();
  for (const [diffStats, existingDeficit] of [
    [{ added: 1, deleted: 1, total: 2, binaryFiles: 0, generatedOrLockfiles: 0 }, true],
    [{ added: 1, deleted: 1, total: 2, binaryFiles: 1, generatedOrLockfiles: 0 }, false],
  ]) {
    const result = getCoveragePublicationRequirements({
      changedFiles: ["apps/web/src/lib/formatters/value.ts"], policy, diffStats, existingDeficit,
    });
    assert.deepEqual(result.requirements.map(({ scope }) => scope), ["web"]);
  }
});

test("a Vitest configuration change receives behavioral validation without a fabricated runtime scope", () => {
  const result = getCoveragePublicationRequirements({
    changedFiles: ["apps/web/vitest.config.mts"],
    policy: enforcedWebPolicy(),
  });

  assert.deepEqual(result.requirements, []);
});