import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";

const REPO_ROOT = resolve(import.meta.dirname, "../..");
const RUNNER_PATH = join(REPO_ROOT, "scripts", "ci", "run-static-candidate-check.mjs");

function git(fixtureRoot, args) {
  return execFileSync("git", args, { cwd: fixtureRoot, encoding: "utf8" }).trim();
}

function createFixture() {
  const fixtureRoot = mkdtempSync(join(tmpdir(), "cleanmymap-static-candidate-"));
  mkdirSync(join(fixtureRoot, "scripts", "checks"), { recursive: true });
  git(fixtureRoot, ["init", "--quiet"]);
  git(fixtureRoot, ["config", "user.email", ["test", "example.invalid"].join("@")]);
  git(fixtureRoot, ["config", "user.name", "Static Candidate Test"]);

  const dependencyPath = join(fixtureRoot, "scripts", "checks", "fixture-dependency.mjs");
  const checkerPath = join(fixtureRoot, "scripts", "checks", "fixture-check.mjs");
  const secondCheckerPath = join(fixtureRoot, "scripts", "checks", "fixture-second-check.mjs");
  const thirdCheckerPath = join(fixtureRoot, "scripts", "checks", "fixture-third-check.mjs");
  writeFileSync(dependencyPath, "export const verdict = 'PASS';\n");
  writeFileSync(
    checkerPath,
    "import { verdict } from './fixture-dependency.mjs';\nconsole.log(`candidate-check: ${verdict}`);\nprocess.exitCode = verdict === 'PASS' ? 0 : 1;\n",
  );
  writeFileSync(secondCheckerPath, "console.log('candidate-check: SECOND');\n");
  writeFileSync(thirdCheckerPath, "console.log('candidate-check: THIRD');\n");
  git(fixtureRoot, [
    "add",
    "scripts/checks/fixture-check.mjs",
    "scripts/checks/fixture-second-check.mjs",
    "scripts/checks/fixture-third-check.mjs",
    "scripts/checks/fixture-dependency.mjs",
  ]);
  git(fixtureRoot, ["commit", "--quiet", "-m", "candidate checker passes"]);

  return { fixtureRoot, checkerPath, secondCheckerPath, thirdCheckerPath };
}

function runRunner(fixtureRoot, candidateRef, script = "scripts/checks/fixture-check.mjs") {
  return spawnSync(
    process.execPath,
    [
      RUNNER_PATH,
      `--ref=${candidateRef}`,
      `--script=${script}`,
      "--",
      `--ref=${candidateRef}`,
    ],
    { cwd: fixtureRoot, encoding: "utf8", windowsHide: true },
  );
}

function runGroupedRunner(fixtureRoot, candidateRef, scripts) {
  return spawnSync(
    process.execPath,
    [
      RUNNER_PATH,
      `--ref=${candidateRef}`,
      ...scripts.map((script) => `--script=${script}`),
      "--",
      `--ref=${candidateRef}`,
    ],
    { cwd: fixtureRoot, encoding: "utf8", windowsHide: true },
  );
}

function createDocumentationFixture() {
  const fixtureRoot = mkdtempSync(join(tmpdir(), "cleanmymap-doc-candidate-"));
  const checkerRelativePath = "scripts/checks/check-documentation-governance.mjs";
  const viewRelativePath = "scripts/checks/repository-view.mjs";
  const qualityEvidenceRelativePath = "scripts/checks/quality-evidence.mjs";
  const qualityAuditPolicyRelativePath = "scripts/audits/quality-audit-policy.mjs";
  const gitExecutableRelativePath = "scripts/ci/git-executable.mjs";
  const safePathsRelativePath = "scripts/ci/safe-paths.mjs";
  const candidateLifecycleRelativePath = "scripts/ci/candidate-lifecycle.mjs";
  const artifactStoragePolicyRelativePath = "scripts/ci/artifact-storage-policy.mjs";
  const artifactReferencesRelativePath = "scripts/ci/artifact-references.mjs";
  const publicDocumentationRegistryRelativePath = "apps/web/src/lib/documentation/public-documentation-registry.ts";
  const checkerSource = readFileSync(join(REPO_ROOT, ...checkerRelativePath.split("/")), "utf8");
  const viewSource = readFileSync(join(REPO_ROOT, ...viewRelativePath.split("/")), "utf8").replace(
    '["ls-tree", "-r", "-z", ref, "--"]',
    '["ls-tree", "--full-tree", "-r", "-z", ref, "--"]',
  );
  const gitExecutableSource = readFileSync(join(REPO_ROOT, ...gitExecutableRelativePath.split("/")), "utf8");
  const safePathsSource = readFileSync(join(REPO_ROOT, ...safePathsRelativePath.split("/")), "utf8");
  const candidateLifecycleSource = readFileSync(join(REPO_ROOT, ...candidateLifecycleRelativePath.split("/")), "utf8");
  const artifactStoragePolicySource = readFileSync(join(REPO_ROOT, ...artifactStoragePolicyRelativePath.split("/")), "utf8");
  const artifactReferencesSource = readFileSync(join(REPO_ROOT, ...artifactReferencesRelativePath.split("/")), "utf8");
  const qualityEvidenceSource = readFileSync(join(REPO_ROOT, ...qualityEvidenceRelativePath.split("/")), "utf8");
  const qualityAuditPolicySource = readFileSync(join(REPO_ROOT, ...qualityAuditPolicyRelativePath.split("/")), "utf8");
  const publicDocumentationRegistrySource = readFileSync(join(REPO_ROOT, ...publicDocumentationRegistryRelativePath.split("/")), "utf8");

  mkdirSync(join(fixtureRoot, "scripts", "checks"), { recursive: true });
  mkdirSync(join(fixtureRoot, "scripts", "audits"), { recursive: true });
  mkdirSync(join(fixtureRoot, "scripts", "ci"), { recursive: true });
  mkdirSync(join(fixtureRoot, "apps", "web", "src", "lib", "documentation"), { recursive: true });
  mkdirSync(join(fixtureRoot, "documentation", "security"), { recursive: true });
  mkdirSync(join(fixtureRoot, "documentation", "ai-guides"), { recursive: true });
  git(fixtureRoot, ["init", "--quiet"]);
  git(fixtureRoot, ["config", "user.email", ["test", "example.invalid"].join("@")]);
  git(fixtureRoot, ["config", "user.name", "Static Candidate Test"]);

  writeFileSync(join(fixtureRoot, "scripts", "checks", "repository-view.mjs"), viewSource);
  writeFileSync(join(fixtureRoot, "scripts", "checks", "check-documentation-governance.mjs"), checkerSource);
  writeFileSync(join(fixtureRoot, ...qualityEvidenceRelativePath.split("/")), qualityEvidenceSource);
  writeFileSync(join(fixtureRoot, ...qualityAuditPolicyRelativePath.split("/")), qualityAuditPolicySource);
  writeFileSync(join(fixtureRoot, "scripts", "ci", "git-executable.mjs"), gitExecutableSource);
  writeFileSync(join(fixtureRoot, "scripts", "ci", "safe-paths.mjs"), safePathsSource);
  writeFileSync(join(fixtureRoot, "scripts", "ci", "candidate-lifecycle.mjs"), candidateLifecycleSource);
  writeFileSync(join(fixtureRoot, "scripts", "ci", "artifact-storage-policy.mjs"), artifactStoragePolicySource);
  writeFileSync(join(fixtureRoot, "scripts", "ci", "artifact-references.mjs"), artifactReferencesSource);
  writeFileSync(join(fixtureRoot, ...publicDocumentationRegistryRelativePath.split("/")), publicDocumentationRegistrySource);
  writeFileSync(
    join(fixtureRoot, "documentation", "security", "dependency-advisory-governance.md"),
    [
      "GHSA-w3rx-r6r6-pgpr",
      "CVE-2025-71330",
      "GHSA-5p2g-fcmc-qvqq",
      "CVE-2025-71329",
      "image-size@2.0.3",
      "apps/mobile/vendor/image-size",
      "n'est pas une release npm upstream",
      "GHSA-528h-pc64-c93x",
      "CVE-2026-71429",
      "stream-json ^1.9.1",
      "apps/mobile/vendor/stream-json",
      "jayson@4.3.0",
      "StreamValues",
      "Verifier",
      "Les modules de filtres",
      "release upstream compatible",
      "metro@0.84.5",
      "metro@0.87.0",
      "version contenant les deux correctifs",
      "apps/web",
      "Aucun asset non fiable ne doit entrer dans un build Metro.",
    ].join("\n"),
  );
  writeFileSync(
    join(fixtureRoot, "documentation", "ai-guides", "AI_MODULARIZATION_PLAN.md"),
    "Ce guide de travail ne contient aucune référence interne interdite.\n",
  );
  git(fixtureRoot, ["add", "."]);
  git(fixtureRoot, ["commit", "--quiet", "-m", "candidate documentation checker"]);

  return { fixtureRoot, checkerSource, checkerRelativePath, safePathsRelativePath };
}

test("candidate runner ignores a dirty checker and its dependency comes from the candidate", () => {
  const { fixtureRoot, checkerPath } = createFixture();
  try {
    const candidateRef = git(fixtureRoot, ["rev-parse", "HEAD"]);
    writeFileSync(
      checkerPath,
      "import { verdict } from './fixture-dependency.mjs';\nthrow new Error(`dirty checker must be invisible: ${verdict}`);\n",
    );

    const result = runRunner(fixtureRoot, candidateRef);

    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.match(result.stdout, /candidate-check: PASS/);
    assert.equal(existsSync(join(fixtureRoot, "artifacts", "validation", "prepush-candidate")), false);
  } finally {
    rmSync(fixtureRoot, { recursive: true, force: true });
  }
});

test("candidate runner fails when the candidate checker itself fails", () => {
  const { fixtureRoot, checkerPath } = createFixture();
  try {
    writeFileSync(
      checkerPath,
      "import { verdict } from './fixture-dependency.mjs';\nconsole.log(`candidate-check: ${verdict}`);\nprocess.exitCode = 1;\n",
    );
    git(fixtureRoot, ["add", "scripts/checks/fixture-check.mjs"]);
    git(fixtureRoot, ["commit", "--quiet", "-m", "candidate checker fails"]);
    const candidateRef = git(fixtureRoot, ["rev-parse", "HEAD"]);

    const result = runRunner(fixtureRoot, candidateRef);

    assert.equal(result.status, 1, `${result.stdout}\n${result.stderr}`);
    assert.match(result.stdout, /candidate-check: PASS/);
    assert.equal(existsSync(join(fixtureRoot, "artifacts", "validation", "prepush-candidate")), false);
  } finally {
    rmSync(fixtureRoot, { recursive: true, force: true });
  }
});

test("grouped candidate runner materializes once and preserves checker order", () => {
  const { fixtureRoot } = createFixture();
  try {
    const candidateRef = git(fixtureRoot, ["rev-parse", "HEAD"]);
    const result = runGroupedRunner(fixtureRoot, candidateRef, [
      "scripts/checks/fixture-check.mjs",
      "scripts/checks/fixture-second-check.mjs",
      "scripts/checks/fixture-third-check.mjs",
    ]);

    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    const output = result.stdout;
    assert.ok(output.indexOf("candidate-check: PASS") < output.indexOf("candidate-check: SECOND"));
    assert.ok(output.indexOf("candidate-check: SECOND") < output.indexOf("candidate-check: THIRD"));
    assert.match(output, /STATIC_CANDIDATE_CHECKS: 3/);
    assert.match(output, /STATIC_CANDIDATE_CHECKS_EXECUTED: 3/);
    assert.match(output, /STATIC_CANDIDATE_MATERIALIZATIONS: 1/);
    assert.equal(existsSync(join(fixtureRoot, "artifacts", "validation", "prepush-candidate")), false);
  } finally {
    rmSync(fixtureRoot, { recursive: true, force: true });
  }
});

test("grouped candidate runner stops before a following checker when a checker mutates the candidate", () => {
  const { fixtureRoot, checkerPath } = createFixture();
  try {
    writeFileSync(
      checkerPath,
      "import { writeFileSync } from 'node:fs';\nwriteFileSync('scripts/checks/fixture-dependency.mjs', 'mutated\\n');\nconsole.log('candidate-check: MUTATED');\n",
    );
    git(fixtureRoot, ["add", "scripts/checks/fixture-check.mjs"]);
    git(fixtureRoot, ["commit", "--quiet", "-m", "candidate checker mutates source"]);
    const candidateRef = git(fixtureRoot, ["rev-parse", "HEAD"]);
    const result = runGroupedRunner(fixtureRoot, candidateRef, [
      "scripts/checks/fixture-check.mjs",
      "scripts/checks/fixture-second-check.mjs",
    ]);

    assert.equal(result.status, 1, `${result.stdout}\n${result.stderr}`);
    assert.match(result.stderr, /mutated the candidate source tree/);
    assert.match(result.stdout, /candidate-check: MUTATED/);
    assert.doesNotMatch(result.stdout, /candidate-check: SECOND/);
    assert.equal(existsSync(join(fixtureRoot, "artifacts", "validation", "prepush-candidate")), false);
  } finally {
    rmSync(fixtureRoot, { recursive: true, force: true });
  }
});

test("grouped candidate runner propagates first, middle and last checker failures", () => {
  const cases = [
    { index: 0, marker: "FIRST" },
    { index: 1, marker: "SECOND" },
    { index: 2, marker: "THIRD" },
  ];

  for (const { index, marker } of cases) {
    const { fixtureRoot, checkerPath, secondCheckerPath, thirdCheckerPath } = createFixture();
    try {
      const paths = [checkerPath, secondCheckerPath, thirdCheckerPath];
      writeFileSync(paths[index], `console.log('candidate-check: ${marker}');\nprocess.exitCode = 1;\n`);
      git(fixtureRoot, ["add", "scripts/checks"]);
      git(fixtureRoot, ["commit", "--quiet", "-m", `candidate ${marker.toLowerCase()} checker fails`]);
      const candidateRef = git(fixtureRoot, ["rev-parse", "HEAD"]);
      const result = runGroupedRunner(fixtureRoot, candidateRef, paths.map((file) => file.slice(fixtureRoot.length + 1).replaceAll("\\", "/")));

      assert.equal(result.status, 1, `${result.stdout}\n${result.stderr}`);
      const output = result.stdout;
      assert.match(output, new RegExp(`candidate-check: ${marker}`));
      if (index < 2) {
        const following = cases[index + 1].marker;
        assert.doesNotMatch(output, new RegExp(`candidate-check: ${following}`));
      }
      assert.equal(existsSync(join(fixtureRoot, "artifacts", "validation", "prepush-candidate")), false);
    } finally {
      rmSync(fixtureRoot, { recursive: true, force: true });
    }
  }
});

test("candidate documentation checker scans ai-guides while a dirty checker cannot change the verdict", () => {
  const { fixtureRoot, checkerSource, checkerRelativePath, safePathsRelativePath } = createDocumentationFixture();
  try {
    assert.doesNotMatch(checkerSource, /documentation\/ai-guides\//);
    const candidateRef = git(fixtureRoot, ["rev-parse", "HEAD"]);
    assert.match(
      git(fixtureRoot, ["ls-tree", "-r", "--name-only", candidateRef]),
      /documentation\/security\/dependency-advisory-governance\.md/,
    );
    const candidatePaths = git(fixtureRoot, ["ls-tree", "-r", "--name-only", candidateRef]);
    assert.match(candidatePaths, /scripts\/checks\/quality-evidence\.mjs/);
    assert.match(candidatePaths, /apps\/web\/src\/lib\/documentation\/public-documentation-registry\.ts/);
    const checkerPath = join(fixtureRoot, ...checkerRelativePath.split("/"));
    writeFileSync(
      checkerPath,
      "console.error('dirty documentation checker failure');\nprocess.exitCode = 1;\n",
    );
    writeFileSync(
      join(fixtureRoot, ...safePathsRelativePath.split("/")),
      "throw new Error('dirty safe-paths dependency must be invisible to the candidate');\n",
    );

    const result = runRunner(fixtureRoot, candidateRef, checkerRelativePath);

    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.equal(existsSync(join(fixtureRoot, "artifacts", "validation", "prepush-candidate")), false);
  } finally {
    rmSync(fixtureRoot, { recursive: true, force: true });
  }
});
