import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  COVERAGE_ENFORCEMENT_POLICY,
  COVERAGE_ENFORCEMENT_POLICY_FINGERPRINT,
  COVERAGE_SCOPE_FINGERPRINT,
  MOBILE_COVERAGE_SCOPE_FINGERPRINT,
  COVERAGE_METRICS,
  evaluateCandidateFileCoverage,
} from "../checks/coverage-policy.mjs";
import {
  computeConfigurationFingerprint,
  computeCoverageFileHash,
  computeCoverageEnvironmentFingerprint,
  computeCoverageSummaryHash,
} from "../checks/coverage-evidence.mjs";
import {
  getCoveragePublicationRequirements,
  getCandidateDiffFiles,
  getCandidateInstrumentableWebFiles,
  buildTargetedWebScope,
  findReusableWebCoverageProof,
  hasSameCoverageCandidateSnapshot,
  resolveCoverageCandidate,
  runCoveragePublicationGate as runCoveragePublicationGateImpl,
  validateCoveragePublicationProof,
} from "./coverage-publication.mjs";
import { assertCoverageCandidateIdentity, getCandidateTreeSha } from "./validation-evidence.mjs";
import { runCoverageCheck } from "../checks/check-coverage.mjs";
import { gitExecutable } from "./git-executable.mjs";

const repositoryRoot = path.resolve(import.meta.dirname, "../..");

function gitAt(root, args) {
  return execFileSync(gitExecutable(), args, {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function createCoverageIdentityFixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-coverage-identity-"));
  fs.mkdirSync(path.join(root, "scripts", "ci"), { recursive: true });
  fs.mkdirSync(path.join(root, "maintenance", "python", "src"), { recursive: true });
  fs.mkdirSync(path.join(root, "maintenance", "python", "tests"), { recursive: true });
  fs.mkdirSync(path.join(root, "apps", "mobile", "src"), { recursive: true });
  fs.writeFileSync(path.join(root, "package.json"), "{}\n", "utf8");
  fs.writeFileSync(path.join(root, "package-lock.json"), "{}\n", "utf8");
  fs.writeFileSync(path.join(root, "apps", "mobile", "package.json"), "{}\n", "utf8");
  fs.writeFileSync(path.join(root, "apps", "mobile", "src", "feature.ts"), "export const feature = true;\n", "utf8");
  fs.writeFileSync(path.join(root, "scripts", "ci", "producer.mjs"), "export const producer = true;\n", "utf8");
  fs.writeFileSync(path.join(root, "maintenance", "python", "src", "module.py"), "VALUE = 1\n", "utf8");
  fs.writeFileSync(path.join(root, "maintenance", "python", "tests", "test_module.py"), "def test_module():\n    assert True\n", "utf8");
  gitAt(root, ["init", "--quiet"]);
  gitAt(root, ["config", "user.email", "coverage-user"]);
  gitAt(root, ["config", "user.name", "Coverage Identity"]);
  gitAt(root, ["add", "."]);
  gitAt(root, ["commit", "--quiet", "-m", "candidate"]);
  return { root, sha: gitAt(root, ["rev-parse", "HEAD"]) };
}

function candidateSha() {
  return execFileSync(gitExecutable(), ["rev-parse", "HEAD"], { cwd: repositoryRoot, encoding: "utf8" }).trim();
}

function runCoveragePublicationGate(options) {
  return runCoveragePublicationGateImpl({
    ...options,
    candidateDiffResolver: options.candidateDiffResolver ?? (() => options.changedFiles ?? []),
  });
}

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

function enforcedWebPolicy() {
  const policy = structuredClone(COVERAGE_ENFORCEMENT_POLICY);
  policy.suspension.active = false;
  policy.scopes.web.domains.business.state = "ENFORCE";
  policy.scopes.web.domains.business.activation = { version: 1, sourceCommit: candidateSha() };
  policy.scopes.web.candidateFiles.state = "ENFORCE";
  policy.scopes.web.candidateFiles.activation = { version: 1, sourceCommit: candidateSha() };
  return policy;
}

function changedLinesEnforcedWebPolicy() {
  const policy = structuredClone(COVERAGE_ENFORCEMENT_POLICY);
  policy.suspension.active = false;
  policy.scopes.web.changedLines.state = "ENFORCE";
  policy.scopes.web.changedLines.activation = { version: 1, sourceCommit: candidateSha() };
  return policy;
}

function enforcedMobilePolicy() {
  const policy = structuredClone(COVERAGE_ENFORCEMENT_POLICY);
  policy.suspension.active = false;
  policy.scopes.mobile.state = "ENFORCE";
  policy.scopes.mobile.minimum = { lines: 80 };
  policy.scopes.mobile.activation = { version: 1, sourceCommit: candidateSha() };
  return policy;
}

function writeWebProof(root, sha, { candidate = sha, candidateBranchPct = 100, omitActionRow = false } = {}) {
  const scopeRoot = path.join(root, sha, "web");
  const reports = [
    "apps/web/coverage/coverage-summary.json",
    "apps/web/coverage/lcov.info",
    "apps/web/coverage/coverage-evidence.json",
    "apps/web/coverage/coverage-targeted-tests.json",
  ];
  const completeMetrics = (branches = 100) => ({
    statements: { total: 100, covered: 100, pct: 100 },
    branches: { total: 100, covered: branches, pct: branches },
    functions: { total: 100, covered: 100, pct: 100 },
    lines: { total: 100, covered: 100, pct: 100 },
  });
  const summary = {
    total: {
      statements: { total: 1, covered: 1, pct: 100 },
      branches: { total: 1, covered: 1, pct: 100 },
      functions: { total: 1, covered: 1, pct: 100 },
      lines: { total: 1, covered: 1, pct: 100 },
    },
    ...(!omitActionRow ? { "apps/web/src/lib/authz.ts": completeMetrics(candidateBranchPct) } : {}),
    "apps/web/src/app/api/actions/[actionId]/formalities/route.ts": completeMetrics(),
    "apps/web/src/app/api/actions/route.ts": completeMetrics(),
    "apps/web/src/lib/route/route.ts": completeMetrics(),
    "apps/web/src/lib/supabase/client.ts": completeMetrics(),
  };
  for (const report of reports) {
    const absolute = path.join(scopeRoot, report);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    if (report.endsWith("coverage-summary.json")) fs.writeFileSync(absolute, JSON.stringify(summary), "utf8");
    else if (report.endsWith("coverage-targeted-tests.json")) {
      const testPath = "apps/web/src/lib/authz.test.ts";
      const testSha = createHash("sha256").update(execFileSync(gitExecutable(), ["show", `${sha}:${testPath}`], { cwd: repositoryRoot, encoding: "buffer" })).digest("hex");
      fs.writeFileSync(absolute, JSON.stringify({ schemaVersion: 1, method: "vitest-related", candidateSha: candidate, baseSha: sha, success: true, testCount: 1, testFileCount: 1, testFiles: [{ path: testPath, sha256: testSha }] }), "utf8");
    } else fs.writeFileSync(absolute, report.endsWith(".json") ? "{}\n" : "TN:\n", "utf8");
  }
  fs.writeFileSync(
    path.join(scopeRoot, "apps/web/coverage/coverage-evidence.json"),
    JSON.stringify({
      schemaVersion: 3,
      kind: "cleanmymap-web-coverage",
      sourcePathContract: "repository-relative-v1",
      gitHead: candidate,
      scope: "web",
      scopeFingerprint: COVERAGE_SCOPE_FINGERPRINT,
      configurationFingerprint: computeConfigurationFingerprint({ repositoryRoot, candidateRef: sha }),
      environmentFingerprint: computeCoverageEnvironmentFingerprint(),
      summarySha256: computeCoverageSummaryHash(summary, scopeRoot),
      summaryRawSha256: computeCoverageFileHash(path.join(scopeRoot, "apps/web/coverage/coverage-summary.json")),
      summaryPath: "apps/web/coverage/coverage-summary.json",
      lcovSha256: computeCoverageFileHash(path.join(scopeRoot, "apps/web/coverage/lcov.info")),
      lcovPath: "apps/web/coverage/lcov.info",
    }),
    "utf8",
  );
  const proofReports = reports.map((source) => ({
    source,
    path: source,
    sha256: createHash("sha256").update(fs.readFileSync(path.join(scopeRoot, source))).digest("hex"),
  }));
  fs.writeFileSync(path.join(scopeRoot, "coverage-publication-proof.json"), JSON.stringify({
    schemaVersion: 1,
    kind: "cleanmymap-coverage-publication-proof",
    candidateSha: candidate,
    candidateScope: "CI_CANDIDATE",
    scope: "web",
    scopeFingerprint: COVERAGE_SCOPE_FINGERPRINT,
    policyFingerprint: COVERAGE_ENFORCEMENT_POLICY_FINGERPRINT,
    targetedScope: (() => {
      const sourcePath = "apps/web/src/lib/authz.ts";
      const sourceSha256 = createHash("sha256").update(execFileSync(gitExecutable(), ["show", `${sha}:${sourcePath}`], { cwd: repositoryRoot, encoding: "buffer" })).digest("hex");
      const testManifestPath = path.join(scopeRoot, "apps/web/coverage/coverage-targeted-tests.json");
      const targeted = {
        version: 1,
        method: "vitest-related",
        baseSha: sha,
        candidateSha: candidate,
        scopeFingerprint: COVERAGE_SCOPE_FINGERPRINT,
        policyFingerprint: COVERAGE_ENFORCEMENT_POLICY_FINGERPRINT,
        configurationFingerprint: computeConfigurationFingerprint({ repositoryRoot, candidateRef: sha, scope: "web" }),
        instrumentedFiles: [{ path: sourcePath, sourceSha256, metrics: {
          statements: { covered: 100, total: 100 }, branches: { covered: candidateBranchPct, total: 100 },
          functions: { covered: 100, total: 100 }, lines: { covered: 100, total: 100 },
        } }],
        testCount: 1,
        testFiles: [{ path: "apps/web/src/lib/authz.test.ts", sha256: createHash("sha256").update(execFileSync(gitExecutable(), ["show", `${sha}:apps/web/src/lib/authz.test.ts`], { cwd: repositoryRoot, encoding: "buffer" })).digest("hex") }],
        testManifestSha256: createHash("sha256").update(fs.readFileSync(testManifestPath)).digest("hex"),
      };
      targeted.fingerprint = createHash("sha256").update(JSON.stringify(targeted)).digest("hex");
      return targeted;
    })(),
    reports: proofReports,
  }), "utf8");
}

function writeMobileProof(root, sha, { candidate = sha, proofCandidate = sha, covered = 1, total = 1 } = {}) {
  const scopeRoot = path.join(root, sha, "mobile");
  const reports = [
    "apps/mobile/coverage/coverage-summary.json",
    "apps/mobile/coverage/lcov.info",
    "apps/mobile/coverage/coverage-evidence.json",
  ];
  const summary = {
    total: {
      statements: { total, covered, pct: (covered / total) * 100 },
      branches: { total, covered, pct: (covered / total) * 100 },
      functions: { total, covered, pct: (covered / total) * 100 },
      lines: { total, covered, pct: (covered / total) * 100 },
    },
  };
  for (const report of reports) {
    const absolute = path.join(scopeRoot, report);
    fs.mkdirSync(path.dirname(absolute), { recursive: true });
    fs.writeFileSync(absolute, report.endsWith("coverage-summary.json") ? JSON.stringify(summary) : report.endsWith(".json") ? "{}\n" : "TN:\n", "utf8");
  }
  fs.writeFileSync(
    path.join(scopeRoot, "apps/mobile/coverage/coverage-evidence.json"),
    JSON.stringify({
      schemaVersion: 3,
      kind: "cleanmymap-mobile-coverage",
      sourcePathContract: "repository-relative-v1",
      gitHead: candidate,
      scope: "mobile",
      scopeFingerprint: MOBILE_COVERAGE_SCOPE_FINGERPRINT,
      configurationFingerprint: computeConfigurationFingerprint({ repositoryRoot, candidateRef: sha, scope: "mobile" }),
      environmentFingerprint: computeCoverageEnvironmentFingerprint(),
      summarySha256: computeCoverageSummaryHash(summary, scopeRoot, "mobile"),
      summaryRawSha256: computeCoverageFileHash(path.join(scopeRoot, "apps/mobile/coverage/coverage-summary.json")),
      summaryPath: "apps/mobile/coverage/coverage-summary.json",
      lcovSha256: computeCoverageFileHash(path.join(scopeRoot, "apps/mobile/coverage/lcov.info")),
      lcovPath: "apps/mobile/coverage/lcov.info",
    }),
    "utf8",
  );
  const proofReports = reports.map((source) => ({
    source,
    path: source,
    sha256: createHash("sha256").update(fs.readFileSync(path.join(scopeRoot, source))).digest("hex"),
  }));
  fs.writeFileSync(path.join(scopeRoot, "coverage-publication-proof.json"), JSON.stringify({
    schemaVersion: 1,
    kind: "cleanmymap-coverage-publication-proof",
    candidateSha: proofCandidate,
    candidateScope: "DYNAMIC_CANDIDATE",
    scope: "mobile",
    candidateIdentity: {
      version: 1,
      method: "git-tree-v1",
      candidateSha: proofCandidate,
      candidateScope: "DYNAMIC_CANDIDATE",
      scope: "mobile",
      sourceTreeSha: getCandidateTreeSha(repositoryRoot, proofCandidate),
      relevantDirtyFiles: [],
      verified: true,
    },
    scopeFingerprint: MOBILE_COVERAGE_SCOPE_FINGERPRINT,
    policyFingerprint: COVERAGE_ENFORCEMENT_POLICY_FINGERPRINT,
    reports: proofReports,
  }), "utf8");
}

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

test("an unknown Web domain cannot bypass an active Web gate", () => {
  const result = getCoveragePublicationRequirements({
    changedFiles: ["apps/web/src/lib/notifications/server.ts"],
    policy: enforcedWebPolicy(),
  });
  assert.deepEqual(result.requirements.map(({ scope }) => scope), ["web"]);
});

test("an ENFORCE candidate requires an exact proof and accepts a conforming report", () => {
  const sha = candidateSha();
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-coverage-proof-"));
  const previousRoot = process.env.CMM_COVERAGE_PUBLICATION_ROOT;
  process.env.CMM_COVERAGE_PUBLICATION_ROOT = temporaryRoot;
  try {
    writeWebProof(temporaryRoot, sha);
    const result = runCoveragePublicationGate({
      repositoryRoot,
      candidateSha: sha,
      baseRef: sha,
      changedFiles: ["apps/web/src/lib/authz.ts"],
      policy: enforcedWebPolicy(),
      coverageCheck: () => ({ policyStatus: "PASS" }),
    });
    assert.equal(result.status, "PASS");
    assert.equal(validateCoveragePublicationProof({ repositoryRoot, candidateSha: sha, scope: "web" }).proof.candidateSha, sha);
  } finally {
    if (previousRoot === undefined) delete process.env.CMM_COVERAGE_PUBLICATION_ROOT;
    else process.env.CMM_COVERAGE_PUBLICATION_ROOT = previousRoot;
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  }
});

test("the real publication gate rejects an under-threshold file despite 100% aggregate metrics", () => {
  const sha = candidateSha();
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-candidate-file-gate-"));
  const previousRoot = process.env.CMM_COVERAGE_PUBLICATION_ROOT;
  process.env.CMM_COVERAGE_PUBLICATION_ROOT = temporaryRoot;
  try {
    writeWebProof(temporaryRoot, sha, { candidateBranchPct: 69 });
    const observedCoverageResults = [];
    assert.throws(() => runCoveragePublicationGate({
      repositoryRoot,
      candidateSha: sha,
      baseRef: sha,
      changedFiles: ["apps/web/src/lib/authz.ts"],
      candidateDiffResolver: () => ["apps/web/src/lib/authz.ts"],
      policy: enforcedWebPolicy(),
      onCoverageResult: ({ scope, result }) => observedCoverageResults.push({ scope, result }),
    }), /Coverage ENFORCE failed for web/);
    assert.equal(observedCoverageResults.length, 1);
    assert.equal(observedCoverageResults[0].scope, "web");
    assert.equal(observedCoverageResults[0].result.enforcementStatus, "FAIL");
    assert.equal(observedCoverageResults[0].result.candidateFileCoverage.failures[0].failures[0].metric, "branches");
  } finally {
    if (previousRoot === undefined) delete process.env.CMM_COVERAGE_PUBLICATION_ROOT;
    else process.env.CMM_COVERAGE_PUBLICATION_ROOT = previousRoot;
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  }
});

test("the real publication gate rejects a candidate file omitted from the report", () => {
  const sha = candidateSha();
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-candidate-file-omitted-"));
  const previousRoot = process.env.CMM_COVERAGE_PUBLICATION_ROOT;
  process.env.CMM_COVERAGE_PUBLICATION_ROOT = temporaryRoot;
  try {
    writeWebProof(temporaryRoot, sha, { omitActionRow: true });
    assert.throws(() => runCoveragePublicationGate({
      repositoryRoot,
      candidateSha: sha,
      baseRef: sha,
      candidateDiffResolver: () => ["apps/web/src/lib/authz.ts"],
      policy: enforcedWebPolicy(),
    }), /Targeted V8 report omits a changed instrumentable file/);
  } finally {
    if (previousRoot === undefined) delete process.env.CMM_COVERAGE_PUBLICATION_ROOT;
    else process.env.CMM_COVERAGE_PUBLICATION_ROOT = previousRoot;
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  }
});

test("an ENFORCE candidate with missing proof is rejected", () => {
  assert.throws(
    () => runCoveragePublicationGate({
      repositoryRoot,
      candidateSha: candidateSha(),
      baseRef: candidateSha(),
      changedFiles: ["apps/web/src/lib/authz.ts"],
      policy: enforcedWebPolicy(),
    }),
    /Coverage proof is missing or unreadable|Web coverage proof has incomplete targeted provenance|Targeted Web coverage test manifest is stale/,
  );
});

test("a valid proof with an under-threshold verdict is rejected", () => {
  const sha = candidateSha();
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-coverage-under-threshold-"));
  const previousRoot = process.env.CMM_COVERAGE_PUBLICATION_ROOT;
  process.env.CMM_COVERAGE_PUBLICATION_ROOT = temporaryRoot;
  try {
    writeWebProof(temporaryRoot, sha);
    assert.throws(
      () => runCoveragePublicationGate({
        repositoryRoot,
        candidateSha: sha,
        baseRef: sha,
        changedFiles: ["apps/web/src/lib/authz.ts"],
        policy: enforcedWebPolicy(),
        coverageCheck: () => ({ enforcementStatus: "FAIL", policyStatus: "FAIL" }),
      }),
      /Coverage ENFORCE failed for web/,
    );
  } finally {
    if (previousRoot === undefined) delete process.env.CMM_COVERAGE_PUBLICATION_ROOT;
    else process.env.CMM_COVERAGE_PUBLICATION_ROOT = previousRoot;
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  }
});

test("a node ENFORCE activation is rejected before a proof can become PASS", () => {
  const policy = structuredClone(COVERAGE_ENFORCEMENT_POLICY);
  policy.suspension.active = false;
  policy.scopes.node.state = "ENFORCE";
  policy.scopes.node.activation = { version: 1, sourceCommit: candidateSha() };
  assert.throws(
    () => runCoveragePublicationGate({
      repositoryRoot,
      candidateSha: candidateSha(),
      changedFiles: ["scripts/checks/example.mjs"],
      policy,
    }),
    /node ENFORCE is not implemented/,
  );
});

test("an absent or differently fingerprinted proof fails closed", () => {
  const policy = enforcedWebPolicy();
  const sha = candidateSha();
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-coverage-stale-proof-"));
  const previousRoot = process.env.CMM_COVERAGE_PUBLICATION_ROOT;
  process.env.CMM_COVERAGE_PUBLICATION_ROOT = temporaryRoot;
  try {
    writeWebProof(temporaryRoot, sha, { candidate: "f".repeat(40) });
    assert.throws(
      () => validateCoveragePublicationProof({ repositoryRoot, candidateSha: sha, scope: "web" }),
      /Coverage proof candidate mismatch|Web coverage evidence is not bound/,
    );
  } finally {
    if (previousRoot === undefined) delete process.env.CMM_COVERAGE_PUBLICATION_ROOT;
    else process.env.CMM_COVERAGE_PUBLICATION_ROOT = previousRoot;
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  }
  assert.throws(
    () => runCoveragePublicationGate({
      repositoryRoot,
      candidateSha: sha,
      baseRef: sha,
      changedFiles: ["apps/web/src/lib/authz.ts"],
      policy,
      coverageCheck: () => ({ policyStatus: "PASS" }),
    }),
    /Coverage proof is missing|Coverage proof policy fingerprint|Targeted Web coverage test manifest is stale|incomplete targeted provenance/,
  );
  assert.equal(MOBILE_COVERAGE_SCOPE_FINGERPRINT.length, 64);
});

test("a report changed after publication proof is rejected", () => {
  const sha = candidateSha();
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-coverage-falsified-proof-"));
  const previousRoot = process.env.CMM_COVERAGE_PUBLICATION_ROOT;
  process.env.CMM_COVERAGE_PUBLICATION_ROOT = temporaryRoot;
  try {
    writeWebProof(temporaryRoot, sha);
    fs.appendFileSync(path.join(temporaryRoot, sha, "web/apps/web/coverage/lcov.info"), "TN:changed\n", "utf8");
    assert.throws(
      () => validateCoveragePublicationProof({ repositoryRoot, candidateSha: sha, scope: "web" }),
      /missing, changed, or falsified/,
    );
  } finally {
    if (previousRoot === undefined) delete process.env.CMM_COVERAGE_PUBLICATION_ROOT;
    else process.env.CMM_COVERAGE_PUBLICATION_ROOT = previousRoot;
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  }
});

test("a targeted test manifest changed after proof is rejected", () => {
  const sha = candidateSha();
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-targeted-manifest-tamper-"));
  const previousRoot = process.env.CMM_COVERAGE_PUBLICATION_ROOT;
  process.env.CMM_COVERAGE_PUBLICATION_ROOT = temporaryRoot;
  try {
    writeWebProof(temporaryRoot, sha);
    const manifestPath = path.join(temporaryRoot, sha, "web", "apps/web/coverage/coverage-targeted-tests.json");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    manifest.testCount += 1;
    fs.writeFileSync(manifestPath, JSON.stringify(manifest), "utf8");
    assert.throws(
      () => validateCoveragePublicationProof({ repositoryRoot, candidateSha: sha, scope: "web" }),
      /report|manifest/i,
    );
  } finally {
    if (previousRoot === undefined) delete process.env.CMM_COVERAGE_PUBLICATION_ROOT;
    else process.env.CMM_COVERAGE_PUBLICATION_ROOT = previousRoot;
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  }
});

test("targeted Web proof from another base cannot authorize publication", () => {
  const sha = candidateSha();
  const baseSha = gitAt(repositoryRoot, ["rev-parse", `${sha}^`]);
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-targeted-wrong-base-"));
  const previousRoot = process.env.CMM_COVERAGE_PUBLICATION_ROOT;
  process.env.CMM_COVERAGE_PUBLICATION_ROOT = temporaryRoot;
  try {
    writeWebProof(temporaryRoot, sha);
    assert.throws(() => runCoveragePublicationGate({
      repositoryRoot,
      candidateSha: sha,
      baseRef: baseSha,
      candidateDiffResolver: () => ["apps/web/src/lib/authz.ts"],
      policy: enforcedWebPolicy(),
      coverageCheck: () => ({ policyStatus: "PASS" }),
    }), /stale|another candidate\/base/i);
  } finally {
    if (previousRoot === undefined) delete process.env.CMM_COVERAGE_PUBLICATION_ROOT;
    else process.env.CMM_COVERAGE_PUBLICATION_ROOT = previousRoot;
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  }
});

test("publication proof requires the complete canonical report manifest", () => {
  const sha = candidateSha();
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-coverage-incomplete-manifest-"));
  const previousRoot = process.env.CMM_COVERAGE_PUBLICATION_ROOT;
  process.env.CMM_COVERAGE_PUBLICATION_ROOT = temporaryRoot;
  try {
    writeWebProof(temporaryRoot, sha);
    const proofPath = path.join(temporaryRoot, sha, "web", "coverage-publication-proof.json");
    const proof = JSON.parse(fs.readFileSync(proofPath, "utf8"));
    proof.reports = proof.reports.filter((report) => !report.source.endsWith("lcov.info"));
    fs.writeFileSync(proofPath, JSON.stringify(proof), "utf8");
    assert.throws(
      () => validateCoveragePublicationProof({ repositoryRoot, candidateSha: sha, scope: "web" }),
      /report manifest is incomplete|required report/,
    );
  } finally {
    if (previousRoot === undefined) delete process.env.CMM_COVERAGE_PUBLICATION_ROOT;
    else process.env.CMM_COVERAGE_PUBLICATION_ROOT = previousRoot;
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  }
});

test("coverage proof provenance distinguishes CI, dynamic and local candidates", () => {
  const sha = candidateSha();
  assert.deepEqual(resolveCoverageCandidate({ repositoryRoot, environment: { CANDIDATE_SHA: sha } }), {
    candidateSha: sha,
    candidateScope: "CI_CANDIDATE",
  });
  assert.deepEqual(resolveCoverageCandidate({ repositoryRoot, environment: { CMM_DYNAMIC_CANDIDATE_SHA: sha } }), {
    candidateSha: sha,
    candidateScope: "DYNAMIC_CANDIDATE",
  });
  assert.deepEqual(resolveCoverageCandidate({ repositoryRoot, environment: {} }), {
    candidateSha: sha,
    candidateScope: "WORKTREE",
  });
  assert.throws(
    () => resolveCoverageCandidate({ repositoryRoot, environment: { CANDIDATE_SHA: "f".repeat(40) } }),
    /does not match checked-out HEAD/,
  );
});

test("rejects traversal-like candidate input and redirected publication roots", (t) => {
  const sha = candidateSha();
  assert.throws(
    () => resolveCoverageCandidate({ repositoryRoot, environment: { CMM_DYNAMIC_CANDIDATE_SHA: "../HEAD" } }),
    /full candidate SHA/,
  );
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-coverage-publication-link-"));
  const linkedRoot = `${temporaryRoot}-linked`;
  try {
    writeWebProof(temporaryRoot, sha);
    try {
      fs.symlinkSync(temporaryRoot, linkedRoot, "junction");
    } catch (error) {
      t.skip(`symlink fixtures unavailable on this platform: ${error.message}`);
      return;
    }
    assert.throws(
      () => validateCoveragePublicationProof({ repositoryRoot, candidateSha: sha, scope: "web", publicationRoot: linkedRoot }),
      /symbolic-link|traversal|redirected/,
    );
  } finally {
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
    fs.rmSync(linkedRoot, { recursive: true, force: true });
  }
});

test("rejects an option-like coverage Git ref before invoking Git", () => {
  const result = spawnSync(
    process.execPath,
    [path.resolve(repositoryRoot, "scripts/ci/coverage-publication.mjs"), "--candidate-ref=--upload-pack=attacker"],
    { cwd: repositoryRoot, encoding: "utf8" },
  );

  assert.notEqual(result.status, 0);
  assert.match(`${result.stdout}\n${result.stderr}`, /Unsafe coverage Git ref/);
});

test("rejects a symbolic coverage Git ref before invoking Git", () => {
  const result = spawnSync(
    process.execPath,
    [path.resolve(repositoryRoot, "scripts/ci/coverage-publication.mjs"), "--candidate-ref=refs/heads/main"],
    { cwd: repositoryRoot, encoding: "utf8" },
  );

  assert.notEqual(result.status, 0);
  assert.match(`${result.stdout}\n${result.stderr}`, /only HEAD or a full commit SHA is accepted/);
});

test("Web evidence rejects summary, configuration, or environment fingerprint mismatch", () => {
  const sha = candidateSha();
  for (const mismatch of ["summarySha256", "configurationFingerprint", "environmentFingerprint"]) {
    const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-coverage-evidence-mismatch-"));
    const previousRoot = process.env.CMM_COVERAGE_PUBLICATION_ROOT;
    process.env.CMM_COVERAGE_PUBLICATION_ROOT = temporaryRoot;
    try {
      writeWebProof(temporaryRoot, sha);
      const evidencePath = path.join(temporaryRoot, sha, "web", "apps/web/coverage/coverage-evidence.json");
      const evidence = JSON.parse(fs.readFileSync(evidencePath, "utf8"));
      evidence[mismatch] = "f".repeat(64);
      fs.writeFileSync(evidencePath, JSON.stringify(evidence), "utf8");
      const proofPath = path.join(temporaryRoot, sha, "web", "coverage-publication-proof.json");
      const proof = JSON.parse(fs.readFileSync(proofPath, "utf8"));
      const evidenceReport = proof.reports.find((report) => report.source.endsWith("coverage-evidence.json"));
      evidenceReport.sha256 = createHash("sha256").update(fs.readFileSync(evidencePath)).digest("hex");
      fs.writeFileSync(proofPath, JSON.stringify(proof), "utf8");
      assert.throws(
        () => validateCoveragePublicationProof({ repositoryRoot, candidateSha: sha, scope: "web" }),
        new RegExp(`${mismatch}`),
      );
    } finally {
      if (previousRoot === undefined) delete process.env.CMM_COVERAGE_PUBLICATION_ROOT;
      else process.env.CMM_COVERAGE_PUBLICATION_ROOT = previousRoot;
      fs.rmSync(temporaryRoot, { recursive: true, force: true });
    }
  }
});

test("mobile ENFORCE reuses a valid exact-candidate proof without rerunning Vitest", () => {
  const sha = candidateSha();
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-mobile-coverage-proof-"));
  const previousRoot = process.env.CMM_COVERAGE_PUBLICATION_ROOT;
  process.env.CMM_COVERAGE_PUBLICATION_ROOT = temporaryRoot;
  try {
    writeMobileProof(temporaryRoot, sha);
    let coverageCheckCalls = 0;
    const coverageCheck = (options) => {
      coverageCheckCalls += 1;
      assert.equal(options.paths.summary, path.join(temporaryRoot, sha, "mobile", "apps/mobile/coverage/coverage-summary.json"));
      return { enforcementStatus: "PASS" };
    };
    const first = runCoveragePublicationGate({
      repositoryRoot,
      candidateSha: sha,
      changedFiles: ["apps/mobile/src/screens/home.tsx"],
      policy: enforcedMobilePolicy(),
      coverageCheck,
    });
    const second = runCoveragePublicationGate({
      repositoryRoot,
      candidateSha: sha,
      changedFiles: ["apps/mobile/src/screens/home.tsx"],
      policy: enforcedMobilePolicy(),
      coverageCheck,
    });
    assert.equal(first.status, "PASS");
    assert.equal(second.status, "PASS");
    assert.equal(coverageCheckCalls, 2);
  } finally {
    if (previousRoot === undefined) delete process.env.CMM_COVERAGE_PUBLICATION_ROOT;
    else process.env.CMM_COVERAGE_PUBLICATION_ROOT = previousRoot;
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  }
});

test("mobile ENFORCE passe par le checker réel au seuil exact", () => {
  const sha = candidateSha();
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-mobile-exact-threshold-"));
  const previousRoot = process.env.CMM_COVERAGE_PUBLICATION_ROOT;
  process.env.CMM_COVERAGE_PUBLICATION_ROOT = temporaryRoot;
  try {
    writeMobileProof(temporaryRoot, sha, { covered: 4, total: 5 });
    const result = runCoveragePublicationGate({
      repositoryRoot,
      candidateSha: sha,
      changedFiles: ["apps/mobile/src/screens/home.tsx"],
      policy: enforcedMobilePolicy(),
      coverageCheck: runCoverageCheck,
    });
    assert.equal(result.status, "PASS");
  } finally {
    if (previousRoot === undefined) delete process.env.CMM_COVERAGE_PUBLICATION_ROOT;
    else process.env.CMM_COVERAGE_PUBLICATION_ROOT = previousRoot;
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  }
});

test("mobile publication rejects a proof presented for another candidate", () => {
  const sha = candidateSha();
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-mobile-stale-proof-"));
  const previousRoot = process.env.CMM_COVERAGE_PUBLICATION_ROOT;
  process.env.CMM_COVERAGE_PUBLICATION_ROOT = temporaryRoot;
  try {
    writeMobileProof(temporaryRoot, sha, { candidate: "f".repeat(40) });
    assert.throws(
      () => validateCoveragePublicationProof({ repositoryRoot, candidateSha: sha, scope: "mobile" }),
      /candidate mismatch|gitHead/,
    );
  } finally {
    if (previousRoot === undefined) delete process.env.CMM_COVERAGE_PUBLICATION_ROOT;
    else process.env.CMM_COVERAGE_PUBLICATION_ROOT = previousRoot;
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  }
});

test("mobile publication requires a verified candidate identity", () => {
  const sha = candidateSha();
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-mobile-missing-identity-"));
  const previousRoot = process.env.CMM_COVERAGE_PUBLICATION_ROOT;
  process.env.CMM_COVERAGE_PUBLICATION_ROOT = temporaryRoot;
  try {
    writeMobileProof(temporaryRoot, sha);
    const proofPath = path.join(temporaryRoot, sha, "mobile", "coverage-publication-proof.json");
    const proof = JSON.parse(fs.readFileSync(proofPath, "utf8"));
    delete proof.candidateIdentity;
    fs.writeFileSync(proofPath, JSON.stringify(proof), "utf8");
    assert.throws(
      () => validateCoveragePublicationProof({ repositoryRoot, candidateSha: sha, scope: "mobile" }),
      /Coverage mobile proof has no verified candidate identity/,
    );
  } finally {
    if (previousRoot === undefined) delete process.env.CMM_COVERAGE_PUBLICATION_ROOT;
    else process.env.CMM_COVERAGE_PUBLICATION_ROOT = previousRoot;
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  }
});

test("mobile ENFORCE refuse une preuve absente ou incomplète", () => {
  const sha = candidateSha();
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-mobile-missing-proof-"));
  const previousRoot = process.env.CMM_COVERAGE_PUBLICATION_ROOT;
  process.env.CMM_COVERAGE_PUBLICATION_ROOT = temporaryRoot;
  try {
    assert.throws(
      () => runCoveragePublicationGate({
        repositoryRoot,
        candidateSha: sha,
        changedFiles: ["apps/mobile/src/screens/home.tsx"],
        policy: enforcedMobilePolicy(),
      }),
      /Coverage proof is missing/,
    );
  } finally {
    if (previousRoot === undefined) delete process.env.CMM_COVERAGE_PUBLICATION_ROOT;
    else process.env.CMM_COVERAGE_PUBLICATION_ROOT = previousRoot;
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  }
});

test("mobile publication rejects an old report when its manifest is recreated for a new candidate", () => {
  const measuredSha = candidateSha();
  const presentedSha = execFileSync(gitExecutable(), ["rev-parse", "HEAD^"], { cwd: repositoryRoot, encoding: "utf8" }).trim();
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-mobile-recreated-proof-"));
  const previousRoot = process.env.CMM_COVERAGE_PUBLICATION_ROOT;
  process.env.CMM_COVERAGE_PUBLICATION_ROOT = temporaryRoot;
  try {
    writeMobileProof(temporaryRoot, presentedSha, { candidate: measuredSha, proofCandidate: presentedSha });
    assert.throws(
      () => validateCoveragePublicationProof({ repositoryRoot, candidateSha: presentedSha, scope: "mobile" }),
      /Coverage evidence mismatch: gitHead|candidate mismatch|not attached to the declared Git SHA/,
    );
  } finally {
    if (previousRoot === undefined) delete process.env.CMM_COVERAGE_PUBLICATION_ROOT;
    else process.env.CMM_COVERAGE_PUBLICATION_ROOT = previousRoot;
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  }
});

test("mobile publication rejects altered LCOV, summary evidence, and configuration evidence", () => {
  const sha = candidateSha();
  for (const mutation of ["lcov", "evidence", "configuration"]) {
    const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-mobile-falsified-proof-"));
    const previousRoot = process.env.CMM_COVERAGE_PUBLICATION_ROOT;
    process.env.CMM_COVERAGE_PUBLICATION_ROOT = temporaryRoot;
    try {
      writeMobileProof(temporaryRoot, sha);
      const scopeRoot = path.join(temporaryRoot, sha, "mobile");
      if (mutation === "lcov") {
        fs.appendFileSync(path.join(scopeRoot, "apps/mobile/coverage/lcov.info"), "TN:changed\n", "utf8");
      } else {
        const evidencePath = path.join(scopeRoot, "apps/mobile/coverage/coverage-evidence.json");
        const evidence = JSON.parse(fs.readFileSync(evidencePath, "utf8"));
        evidence[mutation === "configuration" ? "configurationFingerprint" : "summarySha256"] = "f".repeat(64);
        fs.writeFileSync(evidencePath, JSON.stringify(evidence), "utf8");
        const proofPath = path.join(scopeRoot, "coverage-publication-proof.json");
        const proof = JSON.parse(fs.readFileSync(proofPath, "utf8"));
        const evidenceReport = proof.reports.find((report) => report.source.endsWith("coverage-evidence.json"));
        evidenceReport.sha256 = createHash("sha256").update(fs.readFileSync(evidencePath)).digest("hex");
        fs.writeFileSync(proofPath, JSON.stringify(proof), "utf8");
      }
      assert.throws(
        () => validateCoveragePublicationProof({ repositoryRoot, candidateSha: sha, scope: "mobile" }),
        mutation === "lcov" ? /missing, changed, or falsified/ : new RegExp(mutation === "configuration" ? "configurationFingerprint" : "summarySha256"),
      );
    } finally {
      if (previousRoot === undefined) delete process.env.CMM_COVERAGE_PUBLICATION_ROOT;
      else process.env.CMM_COVERAGE_PUBLICATION_ROOT = previousRoot;
      fs.rmSync(temporaryRoot, { recursive: true, force: true });
    }
  }
});

test("mobile ENFORCE bloque un verdict sous le seuil même avec une preuve valide", () => {
  const sha = candidateSha();
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-mobile-under-threshold-"));
  const previousRoot = process.env.CMM_COVERAGE_PUBLICATION_ROOT;
  process.env.CMM_COVERAGE_PUBLICATION_ROOT = temporaryRoot;
  try {
    writeMobileProof(temporaryRoot, sha, { covered: 3, total: 5 });
    assert.throws(
      () => runCoveragePublicationGate({
        repositoryRoot,
        candidateSha: sha,
        changedFiles: ["apps/mobile/src/screens/home.tsx"],
        policy: enforcedMobilePolicy(),
        coverageCheck: runCoverageCheck,
      }),
      /Coverage ENFORCE failed for mobile/,
    );
  } finally {
    if (previousRoot === undefined) delete process.env.CMM_COVERAGE_PUBLICATION_ROOT;
    else process.env.CMM_COVERAGE_PUBLICATION_ROOT = previousRoot;
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  }
});

test("web coverage publication proof includes and validates coverage-final.json when evidenceVersion >= 4", () => {
  const sha = candidateSha();
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-web-coverage-final-"));
  const previousRoot = process.env.CMM_COVERAGE_PUBLICATION_ROOT;
  process.env.CMM_COVERAGE_PUBLICATION_ROOT = temporaryRoot;
  try {
    writeWebProof(temporaryRoot, sha);
    const scopeRoot = path.join(temporaryRoot, sha, "web");
    const coverageFinalRel = "apps/web/coverage/coverage-final.json";
    const coverageFinalPath = path.join(scopeRoot, coverageFinalRel);
    fs.writeFileSync(coverageFinalPath, JSON.stringify({ "apps/web/src/lib/authz.ts": { path: "apps/web/src/lib/authz.ts" } }), "utf8");
    const evidencePath = path.join(scopeRoot, "apps/web/coverage/coverage-evidence.json");
    const evidence = JSON.parse(fs.readFileSync(evidencePath, "utf8"));
    evidence.schemaVersion = 4;
    evidence.evidenceVersion = 4;
    evidence.coverageFinalPath = coverageFinalRel;
    evidence.coverageFinalSha256 = computeCoverageFileHash(coverageFinalPath);
    fs.writeFileSync(evidencePath, JSON.stringify(evidence), "utf8");

    const proofPath = path.join(scopeRoot, "coverage-publication-proof.json");
    const proof = JSON.parse(fs.readFileSync(proofPath, "utf8"));
    const evidenceReport = proof.reports.find((report) => report.source.endsWith("coverage-evidence.json"));
    evidenceReport.sha256 = createHash("sha256").update(fs.readFileSync(evidencePath)).digest("hex");
    proof.reports.push({
      source: coverageFinalRel,
      path: coverageFinalRel,
      sha256: createHash("sha256").update(fs.readFileSync(coverageFinalPath)).digest("hex"),
    });
    fs.writeFileSync(proofPath, JSON.stringify(proof), "utf8");

    const validated = validateCoveragePublicationProof({ repositoryRoot, candidateSha: sha, scope: "web" });
    assert.equal(validated.proof.reports.some((report) => report.source === coverageFinalRel), true);
  } finally {
    if (previousRoot === undefined) delete process.env.CMM_COVERAGE_PUBLICATION_ROOT;
    else process.env.CMM_COVERAGE_PUBLICATION_ROOT = previousRoot;
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  }
});

test("mobile coverage publication proof includes and validates coverage-final.json when evidenceVersion >= 4", () => {
  const sha = candidateSha();
  const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-mobile-coverage-final-"));
  const previousRoot = process.env.CMM_COVERAGE_PUBLICATION_ROOT;
  process.env.CMM_COVERAGE_PUBLICATION_ROOT = temporaryRoot;
  try {
    writeMobileProof(temporaryRoot, sha);
    const scopeRoot = path.join(temporaryRoot, sha, "mobile");
    const coverageFinalRel = "apps/mobile/coverage/coverage-final.json";
    const coverageFinalPath = path.join(scopeRoot, coverageFinalRel);
    fs.writeFileSync(coverageFinalPath, JSON.stringify({ "apps/mobile/src/screens/home.tsx": { path: "apps/mobile/src/screens/home.tsx" } }), "utf8");
    const evidencePath = path.join(scopeRoot, "apps/mobile/coverage/coverage-evidence.json");
    const evidence = JSON.parse(fs.readFileSync(evidencePath, "utf8"));
    evidence.schemaVersion = 4;
    evidence.evidenceVersion = 4;
    evidence.coverageFinalPath = coverageFinalRel;
    evidence.coverageFinalSha256 = computeCoverageFileHash(coverageFinalPath);
    fs.writeFileSync(evidencePath, JSON.stringify(evidence), "utf8");

    const proofPath = path.join(scopeRoot, "coverage-publication-proof.json");
    const proof = JSON.parse(fs.readFileSync(proofPath, "utf8"));
    const evidenceReport = proof.reports.find((report) => report.source.endsWith("coverage-evidence.json"));
    evidenceReport.sha256 = createHash("sha256").update(fs.readFileSync(evidencePath)).digest("hex");
    proof.reports.push({
      source: coverageFinalRel,
      path: coverageFinalRel,
      sha256: createHash("sha256").update(fs.readFileSync(coverageFinalPath)).digest("hex"),
    });
    fs.writeFileSync(proofPath, JSON.stringify(proof), "utf8");

    const validated = validateCoveragePublicationProof({ repositoryRoot, candidateSha: sha, scope: "mobile" });
    assert.equal(validated.proof.reports.some((report) => report.source === coverageFinalRel), true);
  } finally {
    if (previousRoot === undefined) delete process.env.CMM_COVERAGE_PUBLICATION_ROOT;
    else process.env.CMM_COVERAGE_PUBLICATION_ROOT = previousRoot;
    fs.rmSync(temporaryRoot, { recursive: true, force: true });
  }
});
