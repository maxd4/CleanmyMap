import fs from "node:fs";
import os from "node:os";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import { test } from "node:test";

import { resolveCiScope, resolveCiScopeSelection, serializeCiScopeOutputs } from "./detect-scope.mjs";
import { gitExecutable } from "./git-executable.mjs";

const HEAD = "1111111111111111111111111111111111111111";
const BASE = "2222222222222222222222222222222222222222";
const REPOSITORY_ROOT = resolve(import.meta.dirname, "../..");

function runGit(repositoryRoot, args) {
  return execFileSync(gitExecutable(), args, {
    cwd: repositoryRoot,
    encoding: "utf8",
  }).trim();
}

function commitFixture(repositoryRoot, message) {
  runGit(repositoryRoot, ["add", "."]);
  runGit(repositoryRoot, ["commit", "--quiet", "--message", message]);
  return runGit(repositoryRoot, ["rev-parse", "HEAD"]);
}

function createScopeGitFixture() {
  const repositoryRoot = fs.mkdtempSync(join(os.tmpdir(), "cleanmymap-detect-scope-"));
  try {
    fs.mkdirSync(join(repositoryRoot, "scripts", "checks"), { recursive: true });
    fs.mkdirSync(join(repositoryRoot, "scripts", "ci"), { recursive: true });
    fs.copyFileSync(
      join(REPOSITORY_ROOT, "scripts", "checks", "validation-policy.mjs"),
      join(repositoryRoot, "scripts", "checks", "validation-policy.mjs"),
    );
    fs.copyFileSync(
      join(REPOSITORY_ROOT, "scripts", "ci", "validation-process.mjs"),
      join(repositoryRoot, "scripts", "ci", "validation-process.mjs"),
    );

    runGit(repositoryRoot, ["init", "--quiet"]);
    runGit(repositoryRoot, ["config", "user.email", "codex-tests"]);
    runGit(repositoryRoot, ["config", "user.name", "Codex Tests"]);

    const readmePath = join(repositoryRoot, "README.md");
    fs.writeFileSync(readmePath, "Initial fixture\n", "utf8");
    const initialSha = commitFixture(repositoryRoot, "fixture initial");

    fs.writeFileSync(readmePath, "Documentation-only fixture\n", "utf8");
    const documentationSha = commitFixture(repositoryRoot, "fixture documentation");

    const sourcePath = join(repositoryRoot, "apps", "web", "src", "fixture.ts");
    fs.mkdirSync(join(repositoryRoot, "apps", "web", "src"), { recursive: true });
    fs.writeFileSync(sourcePath, "export const fixture = true;\n", "utf8");
    const codeSha = commitFixture(repositoryRoot, "fixture code");

    return { repositoryRoot, initialSha, documentationSha, codeSha };
  } catch (error) {
    fs.rmSync(repositoryRoot, { recursive: true, force: true });
    throw error;
  }
}

function resolveGitRangeScope(repositoryRoot, baseSha, candidateSha) {
  const changedFiles = runGit(repositoryRoot, ["diff", "--name-only", baseSha, candidateSha])
    .split(/\r?\n/)
    .filter(Boolean);
  const fromGitRange = resolveCiScope({
    repositoryRoot,
    eventName: "push",
    eventBefore: baseSha,
    eventSha: candidateSha,
  });
  const fromExplicitFiles = resolveCiScope({
    repositoryRoot,
    eventName: "push",
    eventBefore: baseSha,
    eventSha: candidateSha,
    changedFiles,
  });
  assert.deepEqual(fromGitRange.scope, fromExplicitFiles.scope);
  return { changedFiles, result: fromGitRange };
}

function currentRepositoryShas() {
  const candidateSha = runGit(REPOSITORY_ROOT, ["rev-parse", "HEAD"]);
  const baseSha = runGit(REPOSITORY_ROOT, ["rev-parse", "HEAD^"]);
  return { baseSha, candidateSha };
}

test("workflow_dispatch FULL does not require event.before and keeps the candidate SHA", () => {
  const selection = resolveCiScopeSelection({
    eventName: "workflow_dispatch",
    validationMode: "FULL",
    eventSha: HEAD,
    eventBefore: "",
  });
  assert.equal(selection.kind, "full");
  assert.equal(selection.candidateSha, HEAD);
  assert.equal(selection.baseSha, null);
});

test("scheduled CI selects only the dependency audit lane", () => {
  const result = resolveCiScope({ eventName: "schedule", eventSha: HEAD });
  assert.equal(result.selection.kind, "dependency-audit");
  assert.equal(result.scope.dependencyAuditRelevant, true);
  assert.equal(result.scope.webCodeRelevant, false);
  assert.equal(result.scope.mobileCodeRelevant, false);
});

test("dependency audit controller tests run only for controller or test changes", () => {
  const { baseSha, candidateSha } = currentRepositoryShas();
  const controller = resolveCiScope({
    repositoryRoot: REPOSITORY_ROOT,
    eventName: "push",
    eventBefore: baseSha,
    eventSha: candidateSha,
    changedFiles: ["scripts/security/audit-dependencies.mjs"],
  });
  const unrelatedDependency = resolveCiScope({
    repositoryRoot: REPOSITORY_ROOT,
    eventName: "push",
    eventBefore: baseSha,
    eventSha: candidateSha,
    changedFiles: ["apps/web/package-lock.json"],
  });
  assert.equal(controller.scope.dependencyAuditControllerRelevant, true);
  assert.equal(controller.scope.githubActionsRelevant, false);
  assert.equal(unrelatedDependency.scope.dependencyAuditRelevant, true);
  assert.equal(unrelatedDependency.scope.dependencyAuditControllerRelevant, false);
});

test("workflow_dispatch MOBILE selects only the dedicated mobile lane", () => {
  const resolved = resolveCiScope({
    eventName: "workflow_dispatch",
    validationMode: "MOBILE",
    eventSha: HEAD,
  });
  assert.equal(resolved.selection.kind, "mobile");
  assert.equal(resolved.selection.candidateSha, HEAD);
  assert.equal(resolved.scope.mobileCodeRelevant, true);
  assert.equal(resolved.scope.mobileOnly, true);
  assert.equal(resolved.scope.webCodeRelevant, false);
  assert.equal(resolved.scope.nodeCoverageRelevant, false);
  assert.equal(resolved.scope.pythonCoverageRelevant, false);
});

test("workflow_dispatch DEVELOPMENT without event.before stays explicitly empty", () => {
  const selection = resolveCiScopeSelection({
    eventName: "workflow_dispatch",
    validationMode: "DEVELOPMENT",
    eventSha: HEAD,
  });
  assert.equal(selection.kind, "empty");
  assert.equal(selection.candidateSha, HEAD);
  assert.equal(selection.baseSha, null);
});

test("push with valid SHAs selects a diff scope", () => {
  const selection = resolveCiScopeSelection({
    eventName: "push",
    eventBefore: BASE,
    eventSha: HEAD,
  });
  assert.deepEqual(selection, {
    kind: "diff",
    candidateSha: HEAD,
    baseSha: BASE,
    reason: "push diff scope",
  });
});

test("pull_request uses distinct base and head SHAs", () => {
  const selection = resolveCiScopeSelection({
    eventName: "pull_request",
    prBaseSha: BASE,
    prHeadSha: HEAD,
    eventSha: "3333333333333333333333333333333333333333",
  });
  assert.equal(selection.kind, "diff");
  assert.equal(selection.baseSha, BASE);
  assert.equal(selection.candidateSha, HEAD);
});

test("an absent base SHA never becomes a fabricated git reference", () => {
  for (const eventName of ["push", "pull_request"]) {
    const selection = resolveCiScopeSelection({
      eventName,
      eventSha: HEAD,
      prHeadSha: HEAD,
      eventBefore: "",
      prBaseSha: "",
    });
    assert.equal(selection.kind, "empty");
    assert.equal(selection.baseSha, null);
  }
});

test("FULL selection is independent of the changed-file list", () => {
  const first = resolveCiScopeSelection({ eventName: "workflow_dispatch", validationMode: "FULL", eventSha: HEAD });
  const second = resolveCiScopeSelection({ eventName: "workflow_dispatch", validationMode: "FULL", eventSha: HEAD, eventBefore: BASE });
  assert.deepEqual(first, second);
});

test("DEVELOPMENT never becomes FULL implicitly", () => {
  const selection = resolveCiScopeSelection({
    eventName: "workflow_dispatch",
    validationMode: "DEVELOPMENT",
    eventSha: HEAD,
    eventBefore: BASE,
  });
  assert.notEqual(selection.kind, "full");
});

test("invalid events, modes, and SHAs fail closed", () => {
  assert.throws(
    () => resolveCiScopeSelection({ eventName: "repository_dispatch", eventSha: HEAD }),
    /Unsupported GitHub event/,
  );
  assert.throws(
    () => resolveCiScopeSelection({ eventName: "workflow_dispatch", validationMode: "QUICK", eventSha: HEAD }),
    /Unsupported workflow_dispatch validation mode/,
  );
  assert.throws(
    () => resolveCiScopeSelection({ eventName: "workflow_dispatch", validationMode: "FULL", eventSha: "not-a-sha" }),
    /Invalid workflow_dispatch candidate SHA/,
  );
  assert.throws(
    () => resolveCiScopeSelection({ eventName: "push", eventBefore: "not-a-sha", eventSha: HEAD }),
    /Invalid push base SHA/,
  );
});

test("diff scope derives source-sensitive flags without widening a documentation-only change", () => {
  const { baseSha, candidateSha } = currentRepositoryShas();

  const codeScope = resolveCiScope({
    repositoryRoot: REPOSITORY_ROOT,
    eventName: "push",
    eventBefore: baseSha,
    eventSha: candidateSha,
    changedFiles: [
      "apps/web/src/page.tsx",
      "apps/mobile/src/internal.ts",
      "scripts/checks/secret-audit.mjs",
      "package.json",
    ],
  });
  assert.equal(codeScope.selection.kind, "diff");
  assert.equal(codeScope.scope.docsOnly, false);
  assert.equal(codeScope.scope.webCodeRelevant, true);
  assert.equal(codeScope.scope.mobileCodeRelevant, true);
  assert.equal(codeScope.scope.webOnly, false);
  assert.equal(codeScope.scope.mobileOnly, false);
  assert.equal(codeScope.scope.dependencyGraphRelevant, true);
  assert.equal(codeScope.scope.webCoverageRelevant, true);
  assert.equal(codeScope.scope.nodeCoverageRelevant, true);
  assert.equal(codeScope.scope.pythonCoverageRelevant, false);

  const docsScope = resolveCiScope({
    repositoryRoot: REPOSITORY_ROOT,
    eventName: "push",
    eventBefore: baseSha,
    eventSha: candidateSha,
    changedFiles: ["documentation/README.md", "apps/mobile/README.md"],
  });
  assert.equal(docsScope.scope.docsOnly, true);
  assert.equal(docsScope.scope.webCodeRelevant, false);
  assert.equal(docsScope.scope.mobileCodeRelevant, false);
  assert.equal(docsScope.scope.webOnly, false);
  assert.equal(docsScope.scope.mobileOnly, false);
  assert.equal(docsScope.scope.webCoverageRelevant, false);
  assert.equal(docsScope.scope.nodeCoverageRelevant, false);
  assert.equal(docsScope.scope.pythonCoverageRelevant, false);

  const webDocumentationScope = resolveCiScope({
    repositoryRoot: REPOSITORY_ROOT,
    eventName: "push",
    eventBefore: baseSha,
    eventSha: candidateSha,
    changedFiles: ["apps/web/README.md", "apps/web/docs/usage.mdx"],
  });
  assert.equal(webDocumentationScope.scope.docsOnly, true);
  assert.equal(webDocumentationScope.scope.webCodeRelevant, false);
  assert.equal(webDocumentationScope.scope.webCoverageRelevant, false);

  const coverageControlScope = resolveCiScope({
    repositoryRoot: REPOSITORY_ROOT,
    eventName: "push",
    eventBefore: baseSha,
    eventSha: candidateSha,
    changedFiles: ["scripts/ci/coverage-publication.mjs"],
  });
  assert.equal(coverageControlScope.scope.docsOnly, false);
  assert.equal(coverageControlScope.scope.webCodeRelevant, true);
  assert.equal(coverageControlScope.scope.webCoverageRelevant, false);
  assert.equal(coverageControlScope.scope.webCodeRelevant, true);
});

test("application-only changes select only their validation lane", () => {
  const { baseSha, candidateSha } = currentRepositoryShas();
  const mobile = resolveCiScope({
    repositoryRoot: REPOSITORY_ROOT,
    eventName: "push",
    eventBefore: baseSha,
    eventSha: candidateSha,
    changedFiles: ["apps/mobile/features/tracking/map-screen.tsx"],
  });
  assert.equal(mobile.scope.mobileCodeRelevant, true);
  assert.equal(mobile.scope.mobileOnly, true);
  assert.equal(mobile.scope.webCodeRelevant, false);
  assert.equal(mobile.scope.webOnly, false);

  const web = resolveCiScope({
    repositoryRoot: REPOSITORY_ROOT,
    eventName: "push",
    eventBefore: baseSha,
    eventSha: candidateSha,
    changedFiles: ["apps/web/src/app/page.tsx"],
  });
  assert.equal(web.scope.webCodeRelevant, true);
  assert.equal(web.scope.webOnly, true);
  assert.equal(web.scope.mobileCodeRelevant, false);
  assert.equal(web.scope.mobileOnly, false);
});

test("Python source and every consumed dependency manifest select only the Python lane", () => {
  const { baseSha, candidateSha } = currentRepositoryShas();
  const pythonFiles = [
    "maintenance/python/src/fixture.py",
    "maintenance/python/scripts/fixture.py",
    "maintenance/python/requirements.txt",
    "maintenance/python/requirements-dev.txt",
    "maintenance/python/requirements-lock.txt",
    "maintenance/python/requirements-pip-audit.txt",
    "maintenance/python/requirements-sonarqube-source.txt",
  ];

  for (const file of pythonFiles) {
    const scope = resolveCiScope({
      repositoryRoot: REPOSITORY_ROOT,
      eventName: "push",
      eventBefore: baseSha,
      eventSha: candidateSha,
      changedFiles: [file],
    });
    assert.equal(scope.scope.pythonCoverageRelevant, true, file);
    assert.equal(scope.scope.webCoverageRelevant, false, file);
    assert.equal(scope.scope.webCodeRelevant, false, file);
    assert.equal(scope.scope.mobileCodeRelevant, false, file);
  }

  for (const file of ["documentation/python.md", "apps/web/src/page.tsx"]) {
    const scope = resolveCiScope({
      repositoryRoot: REPOSITORY_ROOT,
      eventName: "push",
      eventBefore: baseSha,
      eventSha: candidateSha,
      changedFiles: [file],
    });
    assert.equal(scope.scope.pythonCoverageRelevant, false, file);
  }
});

test("Python dependency selection is identical for Git diff and explicit file lists", () => {
  const fixture = createScopeGitFixture();
  try {
    const dependencyPath = join(
      fixture.repositoryRoot,
      "maintenance",
      "python",
      "requirements-lock.txt",
    );
    fs.mkdirSync(join(fixture.repositoryRoot, "maintenance", "python"), { recursive: true });
    fs.writeFileSync(dependencyPath, "pytest==9.1.0\n", "utf8");
    const dependencySha = commitFixture(fixture.repositoryRoot, "fixture Python dependency");
    const dependency = resolveGitRangeScope(
      fixture.repositoryRoot,
      fixture.codeSha,
      dependencySha,
    );

    assert.deepEqual(dependency.changedFiles, ["maintenance/python/requirements-lock.txt"]);
    assert.equal(dependency.result.scope.pythonCoverageRelevant, true);
    assert.equal(dependency.result.scope.webCoverageRelevant, false);
    assert.equal(dependency.result.scope.webCodeRelevant, false);
  } finally {
    fs.rmSync(fixture.repositoryRoot, { recursive: true, force: true });
  }
});

test("Python coverage producer selection is identical for explicit files and a real Git range", () => {
  const fixture = createScopeGitFixture();
  try {
    const producerPath = join(
      fixture.repositoryRoot,
      "scripts",
      "ci",
      "run-python-coverage.mjs",
    );
    fs.writeFileSync(producerPath, "export const pythonCoverageProducer = true;\n", "utf8");
    const producerSha = commitFixture(fixture.repositoryRoot, "fixture Python coverage producer");
    const producer = resolveGitRangeScope(
      fixture.repositoryRoot,
      fixture.codeSha,
      producerSha,
    );

    assert.deepEqual(producer.changedFiles, ["scripts/ci/run-python-coverage.mjs"]);
    assert.equal(producer.result.scope.pythonCoverageRelevant, true);
    assert.equal(producer.result.scope.nodeCoverageRelevant, true);
    assert.equal(producer.result.scope.webCoverageRelevant, false);
    assert.equal(producer.result.scope.webCodeRelevant, false);
    assert.equal(producer.result.scope.mobileCodeRelevant, false);
  } finally {
    fs.rmSync(fixture.repositoryRoot, { recursive: true, force: true });
  }
});

test("An unrelated JavaScript CI script does not select Python coverage", () => {
  const { baseSha, candidateSha } = currentRepositoryShas();
  const scope = resolveCiScope({
    repositoryRoot: REPOSITORY_ROOT,
    eventName: "push",
    eventBefore: baseSha,
    eventSha: candidateSha,
    changedFiles: ["scripts/ci/unrelated-node-helper.mjs"],
  });

  assert.equal(scope.scope.pythonCoverageRelevant, false);
  assert.equal(scope.scope.nodeCoverageRelevant, true);
});

test("Changes to the Python lane selector itself select Python validation", () => {
  const { baseSha, candidateSha } = currentRepositoryShas();
  const scope = resolveCiScope({
    repositoryRoot: REPOSITORY_ROOT,
    eventName: "push",
    eventBefore: baseSha,
    eventSha: candidateSha,
    changedFiles: ["scripts/ci/detect-scope.mjs"],
  });

  assert.equal(scope.scope.pythonCoverageRelevant, true);
  assert.equal(scope.scope.nodeCoverageRelevant, true);
  assert.equal(scope.scope.webCoverageRelevant, false);
});

test("CI consumes the Python scope signal for the exact candidate checkout", () => {
  const workflow = fs.readFileSync(join(REPOSITORY_ROOT, ".github", "workflows", "ci.yml"), "utf8");
  assert.match(workflow, /python_coverage_relevant:\s*\$\{\{\s*steps\.detect-scope\.outputs\.python_coverage_relevant\s*\}\}/);
  assert.match(
    workflow,
    /python-validation:[\s\S]*?needs:\s*scope[\s\S]*?python_coverage_relevant == 'true'/,
  );
  assert.match(workflow, /maintenance\/python\/requirements-dev\.txt/);
  assert.match(workflow, /maintenance\/python\/requirements-lock\.txt/);
  assert.match(workflow, /npm run test:coverage:python/);
});

test("diff scope reads deterministic Git ranges without depending on the checkout HEAD", () => {
  const fixture = createScopeGitFixture();
  try {
    const documentation = resolveGitRangeScope(
      fixture.repositoryRoot,
      fixture.initialSha,
      fixture.documentationSha,
    );
    assert.deepEqual(documentation.changedFiles, ["README.md"]);
    assert.equal(documentation.result.selection.baseSha, fixture.initialSha);
    assert.equal(documentation.result.selection.candidateSha, fixture.documentationSha);
    assert.equal(documentation.result.scope.docsOnly, true);
    assert.equal(documentation.result.scope.webCodeRelevant, false);
    assert.equal(documentation.result.scope.mobileCodeRelevant, false);

    const code = resolveGitRangeScope(
      fixture.repositoryRoot,
      fixture.documentationSha,
      fixture.codeSha,
    );
    assert.deepEqual(code.changedFiles, ["apps/web/src/fixture.ts"]);
    assert.equal(code.result.selection.baseSha, fixture.documentationSha);
    assert.equal(code.result.selection.candidateSha, fixture.codeSha);
    assert.equal(code.result.scope.docsOnly, false);
    assert.equal(code.result.scope.webCodeRelevant, true);
    assert.equal(code.result.scope.mobileCodeRelevant, false);

    fs.appendFileSync(join(fixture.repositoryRoot, "README.md"), "Foreign dirty change\n", "utf8");
    fs.writeFileSync(join(fixture.repositoryRoot, "foreign-untracked.ts"), "export {};\n", "utf8");
    const codeWithForeignFiles = resolveGitRangeScope(
      fixture.repositoryRoot,
      fixture.documentationSha,
      fixture.codeSha,
    );
    assert.deepEqual(codeWithForeignFiles.result.scope, code.result.scope);
  } finally {
    fs.rmSync(fixture.repositoryRoot, { recursive: true, force: true });
  }
});

test("scope outputs preserve the workflow's snake_case contract", () => {
  const output = serializeCiScopeOutputs({
    docsOnly: false,
    webCodeRelevant: true,
    mobileCodeRelevant: true,
    buildRelevant: true,
    dependencyGraphRelevant: true,
    dependencyAuditRelevant: true,
    securityToolingRelevant: true,
    webCoverageRelevant: true,
    nodeCoverageRelevant: true,
    pythonCoverageRelevant: true,
  });
  assert.match(output, /docs_only=false/);
  assert.match(output, /web_code_relevant=true/);
  assert.match(output, /web_only=false/);
  assert.match(output, /mobile_only=false/);
  assert.match(output, /dependency_graph_relevant=true/);
  assert.match(output, /web_coverage_relevant=true/);
  assert.match(output, /node_coverage_relevant=true/);
  assert.match(output, /python_coverage_relevant=true/);
  assert.doesNotMatch(output, /docsOnly|webCodeRelevant/);
});

test("governance_relevant triggers web-governance for mixed docs and non-web changes and GitHub config changes", () => {
  const { baseSha, candidateSha } = currentRepositoryShas();

  const mixedMobile = resolveCiScope({
    repositoryRoot: REPOSITORY_ROOT,
    eventName: "push",
    eventBefore: baseSha,
    eventSha: candidateSha,
    changedFiles: ["documentation/README.md", "apps/mobile/src/App.tsx"],
  });
  assert.equal(mixedMobile.scope.docsOnly, false);
  assert.equal(mixedMobile.scope.webCodeRelevant, false);
  assert.equal(mixedMobile.scope.mobileCodeRelevant, true);
  assert.equal(mixedMobile.scope.governanceRelevant, true);

  const mixedPython = resolveCiScope({
    repositoryRoot: REPOSITORY_ROOT,
    eventName: "push",
    eventBefore: baseSha,
    eventSha: candidateSha,
    changedFiles: ["documentation/README.md", "maintenance/python/src/tool.py"],
  });
  assert.equal(mixedPython.scope.docsOnly, false);
  assert.equal(mixedPython.scope.webCodeRelevant, false);
  assert.equal(mixedPython.scope.pythonCoverageRelevant, true);
  assert.equal(mixedPython.scope.governanceRelevant, true);

  const dependabotOnly = resolveCiScope({
    repositoryRoot: REPOSITORY_ROOT,
    eventName: "push",
    eventBefore: baseSha,
    eventSha: candidateSha,
    changedFiles: [".github/dependabot.yml"],
  });
  assert.equal(dependabotOnly.scope.docsOnly, false);
  assert.equal(dependabotOnly.scope.webCodeRelevant, false);
  assert.equal(dependabotOnly.scope.governanceRelevant, true);

  const workflow = fs.readFileSync(join(REPOSITORY_ROOT, ".github", "workflows", "ci.yml"), "utf8");
  assert.match(workflow, /governance_relevant:\s*\$\{\{\s*steps\.detect-scope\.outputs\.governance_relevant\s*\}\}/);
  assert.match(workflow, /web-governance:[\s\S]*?governance_relevant == 'true'/);
});
