import assert from "node:assert/strict";
import {
  createHash,
} from "node:crypto";
import {
  execFileSync,
  spawnSync,
} from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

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
import {
  assertCoverageCandidateIdentity,
  getCandidateTreeSha,
} from "./validation-evidence.mjs";
import {
  runCoverageCheck,
} from "../checks/check-coverage.mjs";
import {
  gitExecutable,
} from "./git-executable.mjs";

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

function createPublicationRoot(t, prefix) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  const previousRoot = process.env.CMM_COVERAGE_PUBLICATION_ROOT;
  process.env.CMM_COVERAGE_PUBLICATION_ROOT = root;
  t.after(() => {
    if (previousRoot === undefined) delete process.env.CMM_COVERAGE_PUBLICATION_ROOT;
    else process.env.CMM_COVERAGE_PUBLICATION_ROOT = previousRoot;
    fs.rmSync(root, { recursive: true, force: true });
  });
  return root;
}

function candidateSha() {
  return execFileSync(gitExecutable(), ["rev-parse", "HEAD"], { cwd: repositoryRoot, encoding: "utf8" }).trim();
}

function runCoveragePublicationGate(options) {
  if (options.candidateDiffResolver) {
    return runCoveragePublicationGateImpl({ ...options });
  }
  const changedFiles = options.changedFiles ?? [];
  return runCoveragePublicationGateImpl({
    ...options,
    candidateDiffResolver: () => changedFiles,
  });
}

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

function webTargetedScope(scopeRoot, sha, candidate, candidateBranchPct) {
  const sourcePath = "apps/web/src/lib/authz.ts";
  const sourceSha256 = createHash("sha256")
    .update(execFileSync(gitExecutable(), ["show", `${sha}:${sourcePath}`], {
      cwd: repositoryRoot,
      encoding: "buffer",
    }))
    .digest("hex");
  const testManifestPath = path.join(scopeRoot, "apps/web/coverage/coverage-targeted-tests.json");
  const targeted = {
    version: 1,
    method: "vitest-related",
    baseSha: sha,
    candidateSha: candidate,
    scopeFingerprint: COVERAGE_SCOPE_FINGERPRINT,
    policyFingerprint: COVERAGE_ENFORCEMENT_POLICY_FINGERPRINT,
    configurationFingerprint: computeConfigurationFingerprint({ repositoryRoot, candidateRef: sha, scope: "web" }),
    instrumentedFiles: [{
      path: sourcePath,
      sourceSha256,
      metrics: {
        statements: { covered: 100, total: 100 },
        branches: { covered: candidateBranchPct, total: 100 },
        functions: { covered: 100, total: 100 },
        lines: { covered: 100, total: 100 },
      },
    }],
    testCount: 1,
    testFiles: [{
      path: "apps/web/src/lib/authz.test.ts",
      sha256: createHash("sha256")
        .update(execFileSync(gitExecutable(), ["show", `${sha}:apps/web/src/lib/authz.test.ts`], {
          cwd: repositoryRoot,
          encoding: "buffer",
        }))
        .digest("hex"),
    }],
    testManifestSha256: createHash("sha256").update(fs.readFileSync(testManifestPath)).digest("hex"),
  };
  targeted.fingerprint = createHash("sha256").update(JSON.stringify(targeted)).digest("hex");
  return targeted;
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
      const manifest = {
        schemaVersion: 1,
        method: "vitest-related",
        candidateSha: candidate,
        baseSha: sha,
        success: true,
        testCount: 1,
        testFileCount: 1,
        testFiles: [{ path: testPath, sha256: testSha }],
      };
      fs.writeFileSync(absolute, JSON.stringify(manifest), "utf8");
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
    targetedScope: webTargetedScope(scopeRoot, sha, candidate, candidateBranchPct),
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

export {
  COVERAGE_ENFORCEMENT_POLICY,
  COVERAGE_ENFORCEMENT_POLICY_FINGERPRINT,
  COVERAGE_METRICS,
  MOBILE_COVERAGE_SCOPE_FINGERPRINT,
  assert,
  assertCoverageCandidateIdentity,
  buildTargetedWebScope,
  candidateSha,
  changedLinesEnforcedWebPolicy,
  computeConfigurationFingerprint,
  computeCoverageFileHash,
  createCoverageIdentityFixture,
  createHash,
  createPublicationRoot,
  enforcedMobilePolicy,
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
  resolveCoverageCandidate,
  runCoverageCheck,
  runCoveragePublicationGate,
  runCoveragePublicationGateImpl,
  spawnSync,
  validateCoveragePublicationProof,
  writeMobileProof,
  writeWebProof,
};
