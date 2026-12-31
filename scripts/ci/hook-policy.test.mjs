import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

async function readRepoFile(relativePath) {
  return readFile(path.join(repoRoot, relativePath), "utf8");
}

async function readPrePushGuardBundle() {
  const files = [
    "scripts/ci/pre_push_guard.ps1",
    "scripts/ci/pre_push_guard-inputs.ps1",
    "scripts/ci/pre_push_guard-checks.ps1",
  ];
  return (await Promise.all(files.map(readRepoFile))).join("\n");
}

test("pre-commit uses the changed-surface guard without DEVELOPMENT quality ratchets", async () => {
  const packageJson = JSON.parse(await readRepoFile("package.json"));
  const guard = await readRepoFile("scripts/ci/pre_commit_guard.ps1");

  assert.match(packageJson.scripts["precommit:guard"], /run-powershell\.mjs scripts\/ci\/pre_commit_guard\.ps1/);
  assert.match(packageJson.scripts["checks:staged:quick"], /run-powershell\.mjs scripts\/checks\/check_changed_quick\.ps1 -StagedOnly/);
  assert.match(guard, /check_changed_quick\.ps1 -StagedOnly/);
  const invokedGuardCommands = [...guard.matchAll(/Invoke-GuardStep\s+"[^"]+"\s+\{([^}]*)\}/gs)]
    .map(([, command]) => command);
  assert.ok(invokedGuardCommands.some((command) => /check_changed_quick\.ps1 -StagedOnly/.test(command)),
    "pre-commit must execute its staged quick-check command");
  assert.ok(invokedGuardCommands.some((command) => /secret-audit\.mjs --staged-only/.test(command)),
    "pre-commit must execute its staged secret audit");
  assert.ok(invokedGuardCommands.every((command) => !/run-(?:staged-)?web-coverage\.mjs|run-targeted-web-coverage\.mjs/.test(command)),
    "pre-commit must not execute the post-commit coverage gate");
  const executableGuardSource = guard.replace(/^\s*#.*$/gm, "");
  assert.doesNotMatch(executableGuardSource, /run-(?:staged-)?web-coverage\.mjs|run-targeted-web-coverage\.mjs/,
    "coverage runner references in comments do not count as executed guard behavior");
  for (const qualityGuard of ["check-complexity-policy", "check-top-heavy-files", "quality:complexity", "quality:top-heavy"]) {
    assert.doesNotMatch(guard, new RegExp(qualityGuard.replace(/[.*+?^${}()|[\\]\\]/g, "\\\\$&")));
  }
  assert.doesNotMatch(guard, /workspace-coordination|CMM_WORKSPACE_RUN_ID|check-staged/);
  assert.match(guard, /node scripts\/checks\/secret-audit\.mjs --staged-only/);
  assert.match(guard, /check-patch-whitespace\.mjs --staged/);
  assert.doesNotMatch(guard, /Remove-Item Env:GIT_INDEX_FILE/);
  assert.match(guard, /\$GitIndexFile = \$env:GIT_INDEX_FILE/);
  assert.doesNotMatch(guard, /npm run checks:changed:quick/);
  assert.doesNotMatch(guard, /npm run security:secrets\s*\}/);
  assert.doesNotMatch(guard, /git diff --check\s*\}/);
  assert.doesNotMatch(guard, /pre_push_guard\.ps1|npm run build|vercel build|-IncludeBuild/);
  assert.doesNotMatch(guard, /check-readable-typography|Invoke-GuardStep[^\n]*(?:eslint|vitest)/i);
  const quickCheck = await readRepoFile("scripts/checks/check_changed_quick.ps1");
  assert.doesNotMatch(quickCheck, /&\s+(?:node\s+.*eslint|\$npmCommand[^\r\n]*run\s+test)/i, "pre-commit quick checks must not duplicate DEVELOPMENT behavior checks");
  assert.match(quickCheck, /py_compile/);
});

test("pre-commit and pre-push delegate ordinary and patch whitespace checks to the NUL-safe selector", async () => {
  const selector = await readRepoFile("scripts/ci/check-patch-whitespace.mjs");
  const preCommit = await readRepoFile("scripts/ci/pre_commit_guard.ps1");
  const prePush = await readPrePushGuardBundle();

  assert.match(selector, /--name-only", "-z"/);
  assert.match(selector, /relativePath\.toLowerCase\(\)\.endsWith\("\.patch"\)/);
  for (const hook of [preCommit, prePush]) {
    assert.match(hook, /check-patch-whitespace\.mjs/);
  }
  assert.match(selector, /diff", "--cached", "--check"/);
  assert.match(selector, /:\(literal\)\$\{relativePath\}/);
});

test("commit-msg requires one attribution trailer and runs no heavyweight checks", async () => {
  const hook = await readRepoFile(".githooks/commit-msg");
  const publisher = await readRepoFile("scripts/ci/publish-main-candidate.mjs");

  assert.match(hook, /^#!\/bin\/sh/);
  assert.match(hook, /CleanMyMap-Attribution-Intent/);
  assert.doesNotMatch(hook, /^\s*(?:awk|sed|grep|node|npm|npx)\s/m);
  assert.doesNotMatch(hook, /^\s*(?:npm|node|npx|eslint|vitest)\b/m);
  assert.doesNotMatch(hook, /check-complexity-policy|check-top-heavy-files|run-targeted-web-coverage/);
  assert.match(publisher, /CleanMyMap-Attribution-Intent: \$\{intent\.intentId\}/);
  assert.match(publisher, /CleanMyMap-Attribution-Intent: \$\{intent\.intentId\}/g);
});

test("each publication lot commits and pushes when complementary proof is unavailable", async () => {
  const root = await readRepoFile("AGENTS.md");
  const detailedGovernance = await readRepoFile("documentation/operations/agent-governance-procedures.md");
  const canonicalGovernance = `${root}\n${detailedGovernance}`;
  const scripts = await readRepoFile("scripts/AGENTS.md");
  const testing = await readRepoFile("documentation/development/TESTING.md");
  const executionGuide = await readRepoFile("documentation/development/testing-execution.md");
  const workflow = await readRepoFile("AI_WORKFLOW.md");
  const repoSkill = await readRepoFile(".agents/skills/cleanmymap-repo/SKILL.md");
  const skillMirror = await readRepoFile(".agents/skills/cleanmymap-release-ci/SKILL.md");
  const publisher = await readRepoFile("scripts/ci/publish-main.mjs");
  const runner = await readRepoFile("scripts/ci/run-validation-mode-runner.mjs");
  const publicationRules = root.split("### R05 —")[1]?.split("### R06 —")[0];
  assert.ok(publicationRules, "R05 must define publication rules");
  for (const document of [`${publicationRules}\n${detailedGovernance}`, testing, executionGuide, skillMirror]) {
    assert.match(document, /poussé[\s\S]{0,30}immédiatement|pousser[\s\S]{0,30}immédiatement|publication immédiate/i);
    assert.match(document, /indépendant|conforme/i);
    assert.match(document, /sécurité|intégrité|risque/i);
  }
  assert.match(repoSkill, /R01–R06[\s\S]{0,120}AGENTS\.md/);
  assert.match(scripts, /`AGENTS\.md` est l'owner unique du workflow général \(R01–R06\)/i);
  assert.match(scripts, /\[procédure R05\]\(\.\.\/documentation\/operations\/agent-governance-procedures\.md#r05--détails-git-attribution-et-publication\)/i);
  assert.match(scripts, /Utiliser `npm run publish:main`, jamais `git commit` direct/i);
  assert.match(workflow, /AGENTS\.md[\s\S]{0,100}unique source des règles universelles/i);
  assert.match(canonicalGovernance, /Publier tout préfixe conforme que le\s+publisher peut isoler/i);
  assert.match(canonicalGovernance, /fichiers et hunks dirty étrangers/);
  assert.match(root, /publier tout le worktree/i);
  assert.match(root, /demande explicite de publier tout le worktree ou globalement autorise l'intégration des changements préexistants après inventaire et inspection/i);
  assert.match(canonicalGovernance, /nouvelle intention authentique liée au parent,\s+à l'arbre,\s+aux\s+chemins et aux preuves,\s+avant le commit/i);
  assert.match(canonicalGovernance, /documents `CANDIDAT` et `PLAN`[\s\S]{0,250}ne les valide\s+pas et ne les promeut\s+pas en `CURRENT`/i);
  assert.match(canonicalGovernance, /demande explicite de publier tout le worktree/i);
  assert.match(canonicalGovernance, /nouvelle intention authentique liée au parent reconstruit avant chaque nouveau commit/i);
  assert.match(canonicalGovernance, /UNKNOWN_PREEXISTING/);
  assert.match(workflow, /AGENTS\.md[\s\S]{0,100}unique source des règles universelles/i);
  const documentationRules = await readRepoFile("documentation/AGENTS.md");
  assert.match(documentationRules, /publie tout le worktree/i);
  assert.ok(documentationRules.includes("un `CANDIDAT` ou `PLAN` reste tel quel"));
  assert.match(documentationRules, /n'est ni validé/);
  assert.match(documentationRules, /ni promu en/);
  assert.match(documentationRules, /`CURRENT`/);
  assert.match(executionGuide, /changements\s+étrangers\s+staged, unstaged ou untracked restent intacts/i);
  assert.match(publicationRules, /pas de branche, clone, worktree, commit\/push direct/i);
  assert.match(publicationRules, /Seul `npm run publish:main` peut publier le préfixe vérifié en fast-forward/);
  assert.match(canonicalGovernance, /validation non impérative `BLOCKED`, `PENDING` ou `NOT_RUN`/);
  assert.match(canonicalGovernance, /Plan ou difficulté ne suspend pas l'implémentation; blocage doit être concret et non résoluble/);
  assert.match(publisher, /publishMain\(\{/);
  assert.doesNotMatch(publisher, /coverageGate: \(\{ candidateSha, baseRef \}\) => runCandidateCoverageGate/);
  assert.ok(runner.indexOf("runChecksWithScheduler({") < runner.indexOf("runtime.commitCandidate ?? commitCandidate"),
    "mandatory candidate checks must complete before candidate commit");
  assert.ok(runner.indexOf("runtime.commitCandidate ?? commitCandidate") < runner.indexOf("runtime.publishMain ?? publishMain"),
    "publication must follow the exact validated candidate commit");
});

function extractJob(workflow, jobId) {
  const marker = `  ${jobId}:\n`;
  const start = workflow.indexOf(marker);
  assert.notEqual(start, -1, `missing job ${jobId}`);
  const bodyStart = start + marker.length;
  const remainder = workflow.slice(bodyStart);
  const nextJob = remainder.search(/\n  [a-z0-9-]+:\n/);
  return nextJob === -1 ? remainder : remainder.slice(0, nextJob);
}

test("CI exposes independent Web gates with direct scope dependencies", async () => {
  const workflow = await readRepoFile(".github/workflows/ci.yml");
  const jobs = {
    "web-static": "web_code_relevant",
    "web-tests": "web_code_relevant",
    "web-build": "build_relevant",
  };
  for (const [jobId, scopeOutput] of Object.entries(jobs)) {
    const job = extractJob(workflow, jobId);
    if (jobId === "web-build") {
      assert.match(job, /^    needs: \[scope, web-static\]$/m, jobId);
    } else {
      assert.match(job, /^    needs: scope$/m, jobId);
    }
    assert.match(job, new RegExp(`if: needs\\.scope\\.outputs\\.${scopeOutput} == 'true'`), jobId);
    assert.match(job, /node-version-file: \$\{\{ env\.NODE_VERSION_FILE \}\}/, jobId);
    assert.match(job, /check-node-version-contract\.mjs/, jobId);
    assert.match(job, /run: npm ci/, jobId);
    assert.doesNotMatch(job, /if: always\(\)/, jobId);
  }
  const qualityJob = extractJob(workflow, "web-quality");
  assert.match(qualityJob, /if: github\.event_name == 'workflow_dispatch' && inputs\.validation_mode == 'FULL'/);
  const staticJob = extractJob(workflow, "web-static");
  assert.match(staticJob, /if: .*needs\.scope\.outputs\.build_relevant == 'true'/);
  for (const command of ["npm run check:semgrep", "npm run check:lockfile-policy", "npm run typecheck", "npm run check:utf8-fr", "npm run lint"]) {
    assert.match(staticJob, new RegExp(command.replace(/[.*+?^${}()|[\\]\\]/g, "\\$&")), command);
  }
  for (const command of ["npm run quality:top-heavy", "npm run quality:dead-code", "npm run quality:complexity", "npm run quality:duplication", "npm run quality:cycles"]) {
    assert.match(qualityJob, new RegExp(command.replace(/[.*+?^${}()|[\\]\\]/g, "\\$&")), command);
  }
  assert.doesNotMatch(staticJob, /npm run quality:top-heavy/);
  assert.match(qualityJob, /github\.event_name == 'workflow_dispatch' && inputs\.validation_mode == 'FULL'/);
  assert.match(qualityJob, /quality:top-heavy/);
  assert.match(qualityJob, /quality:complexity/);
  assert.match(qualityJob, /npm run audit:gitnexus/);
  const gitNexusInitialization = qualityJob.indexOf("gitnexus analyze --index-only");
  const gitNexusAudit = qualityJob.indexOf("npm run audit:gitnexus");
  assert.ok(gitNexusInitialization >= 0, "web-quality initializes the GitNexus candidate index");
  assert.ok(gitNexusInitialization < gitNexusAudit, "GitNexus initialization precedes the audit");
  const testsJob = extractJob(workflow, "web-tests");
  assert.match(testsJob, /--run-vitest --groups security,regression/);
  assert.doesNotMatch(testsJob, /npm run test:security|npm run test:regression-gates/);
  assert.match(testsJob, /validation-policy\.mjs --assert-full-suite/);
  assert.match(testsJob, /github\.event_name == 'workflow_dispatch' && inputs\.validation_mode == 'FULL'/);
  assert.match(testsJob, /web_coverage_relevant/);
  assert.match(testsJob, /npm run test:coverage -- --base-ref=/);
  assert.match(testsJob, /coverage_enforcement_suspended == 'false'/);
  assert.match(extractJob(workflow, "web-coverage"), /coverage_enforcement_suspended == 'false'/);
  assert.match(testsJob, /run-targeted-web-coverage\.mjs --base-ref/);
  assert.match(testsJob, /CMM_COVERAGE_BASE_SHA/);
  assert.match(testsJob, /coverage-targeted-tests\.json/);
  assert.match(testsJob, /actions\/upload-artifact@/);
  assert.match(testsJob, /apps\/web\/coverage/);
  assert.doesNotMatch(testsJob, /quality:coverage/);
  const coverageJob = extractJob(workflow, "web-coverage");
  assert.match(coverageJob, /npm run quality:coverage/);
  assert.match(coverageJob, /node scripts\/ci\/coverage-publication\.mjs --candidate-ref/);
  assert.match(coverageJob, /if \[ "\$\{\{ github\.event_name \}\}" = "workflow_dispatch" \].*FULL/);
  assert.match(coverageJob, /actions\/download-artifact@/);
  assert.match(coverageJob, /name: web-coverage-evidence-\$\{\{ env\.CANDIDATE_SHA \}\}[\s\S]*path: \./);
  assert.match(coverageJob, /Verify Web coverage artifact layout/);
  assert.match(workflow, /coverage-diagnostics-\$\{\{ env\.CANDIDATE_SHA \}\}/);
  assert.match(coverageJob, /--from-existing-summary/);
  assert.doesNotMatch(coverageJob, /npm run test\s/);
  const buildJob = extractJob(workflow, "web-build");
  assert.match(buildJob, /npm run audit:vercel -- ci/);
  assert.match(buildJob, /npm run build/);
  assert.equal((buildJob.match(/run: npm ci --ignore-scripts/g) ?? []).length, 1);
  assert.doesNotMatch(workflow, /web-vercel-audit:/);
  assert.match(workflow, /schedule:[\s\S]*cron: "17 4 \* \* 1"/);
  assert.match(extractJob(workflow, "dependency-audit"), /needs\.scope\.outputs\.dependency_audit_relevant/);
  assert.match(extractJob(workflow, "dependency-audit"), /if: needs\.scope\.outputs\.dependency_audit_controller_relevant == 'true'/);
  assert.doesNotMatch(extractJob(workflow, "dependency-audit"), /npm ci/);
  assert.match(workflow, /cancel-in-progress: \$\{\{ !\(github\.event_name == 'workflow_dispatch' && inputs\.validation_mode == 'FULL'\) \}\}/);
  assert.match(extractJob(workflow, "secret-audit"), /if: github\.event_name != 'schedule'/);
  const codeql = await readRepoFile(".github/workflows/codeql.yml");
  const pullRequestBlock = codeql.match(/  pull_request:[\s\S]*?(?=  (?:push|pull_request|schedule):|\n\njobs:)/)?.[0] ?? "";
  assert.match(pullRequestBlock, /paths-ignore:/);
  assert.ok(pullRequestBlock.includes("'**/*.md'"));
  assert.ok(pullRequestBlock.includes("'**/*.mdx'"));
  assert.ok(pullRequestBlock.includes("'documentation/**'"));
  assert.doesNotMatch(codeql, /^  push:/m, "CodeQL uses pull requests and its scheduled scan instead of a duplicate main push scan");
  const restoreProof = await readRepoFile(".github/workflows/supabase-backup-restore-proof.yml");
  assert.match(restoreProof, /schedule:[\s\S]*cron:/);
  assert.match(restoreProof, /cancel-in-progress: false/);
  const pythonJob = extractJob(workflow, "python-validation");
  assert.match(pythonJob, /if: needs\.scope\.outputs\.python_coverage_relevant == 'true'/);
  assert.match(pythonJob, /actions\/setup-python@/);
  assert.match(pythonJob, /requirements-dev\.txt/);
  assert.match(pythonJob, /scripts\/ci\/run_checks\.ps1 -Scope full/);
  assert.match(pythonJob, /npm run test:coverage:python/);
  const nodeCoverageJob = extractJob(workflow, "node-coverage");
  assert.match(nodeCoverageJob, /if: needs\.scope\.outputs\.node_coverage_relevant == 'true'/);
  assert.match(nodeCoverageJob, /npm run test:coverage:node/);
  const mobileJob = extractJob(workflow, "mobile-validation");
  assert.match(mobileJob, /^    needs: scope$/m);
  assert.match(mobileJob, /if: needs\.scope\.outputs\.mobile_code_relevant == 'true'.*inputs\.validation_mode == 'MOBILE'/);
  assert.doesNotMatch(
    workflow,
    /chmod 644 apps\/mobile\/vendor\/image-size\/bin\/image-size\.js/,
    "CI must preserve the tracked executable mode of the declared npm bin",
  );
  for (const command of ["npm run mobile:security", "npm run mobile:typecheck", "npm run mobile:coverage", "node scripts/checks/check-coverage.mjs --scope=mobile --from-existing-summary", "npm run mobile:lint"]) {
    assert.match(mobileJob, new RegExp(command.replace(/[.*+?^${}()|[\\]\\]/g, "\\$&")), command);
  }
  assert.match(mobileJob, /name: mobile-coverage-evidence-\$\{\{ env\.CANDIDATE_SHA \}\}[\s\S]*artifacts\/coverage-publication/);
  assert.doesNotMatch(mobileJob, /npm run mobile:test/);
  assert.doesNotMatch(mobileJob, /npm run quality:mobile-coverage/);
  assert.doesNotMatch(mobileJob, /npm run security:secrets/);
  assert.match(mobileJob, /npm run check:semgrep/);
  assert.match(mobileJob, /web_code_relevant != 'true'/);
  assert.doesNotMatch(mobileJob, /Mobile Vitest tests \(FULL only\)/);
  assert.doesNotMatch(mobileJob, /Mobile Vitest coverage comparison \(FULL only\)/);
  assert.match(mobileJob, /coverage_enforcement_suspended == 'false'/);
  assert.match(mobileJob, /coverage_enforcement_suspended == 'true'/);
  assert.match(workflow, /build_relevant: \$\{\{ steps\.detect-scope\.outputs\.build_relevant \}\}/);
  assert.match(workflow, /web_coverage_relevant: \$\{\{ steps\.detect-scope\.outputs\.web_coverage_relevant \}\}/);
  const scopeJob = extractJob(workflow, "scope");
  assert.match(scopeJob, /VALIDATION_MODE: \$\{\{ inputs\.validation_mode \}\}/);
  assert.match(scopeJob, /run: node scripts\/ci\/detect-scope\.mjs/);
  const scopeScript = await readRepoFile("scripts/ci/detect-scope.mjs");
  assert.match(scopeScript, /event === "workflow_dispatch"/);
  assert.match(scopeScript, /event !== "push" && event !== "pull_request"/);
  assert.match(scopeScript, /workflow_dispatch FULL is independent of the diff/);
  assert.match(scopeScript, /has no base SHA/);
  assert.match(scopeScript, /scripts\/checks\/validation-policy\.mjs/);
  assert.match(scopeScript, /"--scope", "changed", "--json"/);
  assert.doesNotMatch(scopeScript, /git rev-list/);
  assert.match(workflow, /web_coverage_relevant == 'true'[\s\S]*needs\.web-tests\.result == 'success'/);
  assert.doesNotMatch(extractJob(workflow, "web-coverage"), /needs\.scope\.outputs\.web_code_relevant/);
  const toleratedSteps = workflow
    .split(/\r?\n(?=      - name: |  [a-z][a-z-]*:)/)
    .filter((step) => /^      - name: /.test(step) && /continue-on-error:\s*true/.test(step));
  const toleratedStepNames = toleratedSteps
    .map((step) => step.match(/^      - name: ([^\r\n]+)/m)?.[1])
    .filter(Boolean)
    .sort();
  assert.deepEqual(toleratedStepNames, [
    "Download all FULL coverage evidence",
    "Duplication ratchet",
    "Compare TypeScript native shadow",
  ].sort());
  const shadowJob = extractJob(workflow, "typescript-shadow");
  assert.match(shadowJob, /^    continue-on-error: true$/m);
  assert.equal((workflow.match(/continue-on-error:\s*true/g) ?? []).length, toleratedSteps.length + 1);
  const fullCoverageDownload = toleratedSteps.find((step) => step.includes("Download all FULL coverage evidence")) ?? "";
  assert.match(fullCoverageDownload, /uses: actions\/download-artifact@/);
  assert.match(fullCoverageDownload, /pattern: '\*-coverage-evidence-\$\{\{ env\.CANDIDATE_SHA \}\}'/);
  const fullCoverageGate = workflow.match(/  full-coverage-gate:[\s\S]*$/)?.[0] ?? "";
  assert.match(fullCoverageGate, /Validate four-domain FULL coverage gate[\s\S]*node scripts\/ci\/full-coverage-gate\.mjs/);
  const qualityJobForGrace = extractJob(workflow, "web-quality");
  for (const stepName of ["Duplication ratchet"]) {
    const step = qualityJobForGrace.match(new RegExp(`- name: ${stepName}[\\s\\S]*?(?=\\n      - name:|\\n\\n  [a-z0-9-]+:)`))?.[0] ?? "";
    assert.match(step, /continue-on-error:\s*true/);
  }
  assert.match(workflow, /- name: Web coverage comparison from existing evidence[\s\S]*?npm run quality:coverage/);
  const coverageStep = extractJob(workflow, "web-coverage").match(/- name: Web coverage comparison from existing evidence[\s\S]*$/)?.[0] ?? "";
  assert.doesNotMatch(coverageStep, /continue-on-error:\s*true/);
  const summaryStep = qualityJobForGrace.match(/- name: Publish web-quality summary[\s\S]*?(?=\n      - name:|\n\n  [a-z0-9-]+:)/)?.[0] ?? "";
  assert.doesNotMatch(summaryStep, /continue-on-error:\s*true/);
  assert.doesNotMatch(workflow, /web-validation:/);
});

test("CI owns complementary repository governance checks outside the local push gate", async () => {
  const workflow = await readRepoFile(".github/workflows/ci.yml");
  const scoped = await readRepoFile(".github/AGENTS.md");
  const complementaryStep = workflow.match(/- name: Run complementary repository checks[\s\S]*?(?=\n      - name:|\n\n  [a-z0-9-]+:)/)?.[0] ?? "";

  assert.notEqual(complementaryStep, "");
  for (const check of [
    "check-root-file-hygiene.mjs",
    "check-canonical-workspaces.mjs",
    "check-agent-governance.mjs",
    "check-agent-skills.mjs",
    "check-stack-doc-drift.mjs",
    "check-9c-public-facades.mjs",
  ]) assert.match(complementaryStep, new RegExp(check.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.match(scoped, /résultat ne retarde pas le commit ou le push local/i);
});

test("pre-push derives gates from the Git protocol candidate and keeps manual fallback separate", async () => {
  const packageJson = JSON.parse(await readRepoFile("package.json"));
  const guardEntry = await readRepoFile("scripts/ci/pre_push_guard.ps1");
  const checks = await readRepoFile("scripts/ci/pre_push_guard-checks.ps1");
  const guard = await readPrePushGuardBundle();

  assert.match(packageJson.scripts["prepush:guard"], /pre_push_guard\.ps1/);
  for (const requiredStep of [
    "Get-PrePushRecords",
    "mode = push-protocol",
    "PUSH_CANDIDATE",
    "check-patch-whitespace.mjs",
    "--candidate-ref=",
    "--candidate-range=",
    "run-static-candidate-check.mjs",
    "scripts/checks/check-env-contract.mjs",
    "scripts/checks/validation-policy.mjs",
    "scripts/checks/check-root-file-hygiene.mjs",
    "scripts/checks/check-documentation-governance.mjs",
    "scripts/checks/check-agent-governance.mjs",
    "scripts/checks/check-agent-skills.mjs",
    "scripts/checks/check-stack-doc-drift.mjs",
    "scripts/checks/check-github-actions-security.mjs",
    "scripts/checks/check-9c-public-facades.mjs",
    "scripts/checks/check-doc-visuals.mjs",
    "scripts/audits/audit-supabase-migration-trees.mjs",
    "scripts/ci/duplication-publication.mjs",
    "Invoke-DuplicationPublicationGuard",
    "DUPLICATION_PUBLICATION_ROOT",
    "run-dynamic-candidate-check.mjs",
  ]) {
    assert.match(guard, new RegExp(requiredStep.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
  assert.match(guard, /RemoteName/);
  assert.match(guard, /RemoteUrl/);
  assert.match(guard, /\[Console\]::In\.ReadToEnd/);
  assert.match(guard, /mode = manual-fallback/);
  assert.match(guard, /\.\.\.HEAD/);
  assert.match(guard, /\[switch\]\$Full/);
  assert.match(guard, /Quick PUSH_CANDIDATE checks/);
  assert.match(guard, /Pre-push essential guardrail passed/);
  assert.match(guard, /Invoke-CriticalStaticCandidateChecks/);
  assert.match(guardEntry, /-CandidateRanges \$candidateRanges/);
  const criticalChecks = checks.match(/function Invoke-CriticalStaticCandidateChecks[\s\S]*?function Invoke-DynamicCandidateCommand/)?.[0] ?? "";
  assert.notEqual(criticalChecks, "", "critical candidate checks must be discoverable");
  assert.match(criticalChecks, /select-env-contract-candidate\.mjs/);
  assert.match(criticalChecks, /--range=\$range/);
  assert.match(criticalChecks, /if \(\$selection\.run/);
  assert.match(guard, /if \(-not \$Full\)/);
  const quickChecks = guard.match(/if \(-not \$Full\) \{[\s\S]*?\n    \}\n\n    Write-Host ""\n    Write-Host "Full PUSH_CANDIDATE checks \(-Full\)"/)?.[0] ?? "";
  assert.notEqual(quickChecks, "", "quick PUSH_CANDIDATE block must remain discoverable");
  assert.doesNotMatch(quickChecks, /Get-CandidateWebCoverageFiles/);
  assert.match(quickChecks, /do not gate Git publication/);
  assert.doesNotMatch(quickChecks, /Invoke-DynamicCoverageCommand|Invoke-CoveragePublicationGuard/);
  assert.doesNotMatch(quickChecks, /git rev-list --reverse --topo-order/);
  assert.doesNotMatch(quickChecks, /Invoke-DuplicationPublicationGuard/);
  const fullChecks = guard.match(/Write-Host "Full PUSH_CANDIDATE checks \(-Full\)"[\s\S]*?\n    if \(\$SkipVercel\)/)?.[0] ?? "";
  assert.notEqual(fullChecks, "", "full PUSH_CANDIDATE block must remain discoverable");
  assert.match(fullChecks, /Invoke-DynamicDuplicationCommand/);
  assert.match(fullChecks, /Invoke-DuplicationPublicationGuard/);
  for (const criticalCheck of [
    "scripts/checks/check-env-contract.mjs",
    "scripts/checks/check-github-actions-security.mjs",
    "scripts/checks/check-lockfile-policy.mjs",
  ]) {
    assert.match(guard, new RegExp(criticalCheck.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
  for (const complementaryCheck of [
    "scripts/checks/check-root-file-hygiene.mjs",
    "scripts/checks/check-canonical-workspaces.mjs",
    "scripts/checks/check-agent-governance.mjs",
  ]) assert.doesNotMatch(guard.match(/function Invoke-CriticalStaticCandidateChecks[\s\S]*?function Invoke-DynamicCandidateCommand/)?.[0] ?? "", new RegExp(complementaryCheck.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.doesNotMatch(guard, /git diff --name-only --diff-filter=ACMRTUXB HEAD --/);
  assert.doesNotMatch(guard, /git diff --cached --name-only/);
  assert.doesNotMatch(guard, /git ls-files --others/);
  assert.match(guard, /candidateRefs/);
  assert.match(guard, /CandidateRef = "HEAD"/);
  assert.doesNotMatch(guard, /npm run check:lockfile-policy\b/);
  assert.doesNotMatch(guard, /npm run audit:vercel -- ci\b/);
  assert.doesNotMatch(guard, /npm run quality:top-heavy\b/);
  assert.match(guard, /STATIC_CANDIDATE/);
  assert.match(guard, /exact Git tree named by --ref/);
  assert.match(guard, /DYNAMIC_CANDIDATE/);
  assert.match(guard, /--dependency-mode=\$DependencyMode/);
  assert.match(guard, /-DependencyMode "reuse"/);
  assert.match(guard, /-DependencyMode "isolated"/);
  assert.match(guard, /--dependency-mode=isolated/);
  assert.doesNotMatch(guard, /(?<!run-dynamic-candidate-check\.mjs[^\r\n]*)npm run (?:test:scripts|lint|typecheck|build)/);
  assert.doesNotMatch(guard, /npm run check:doc-governance \}/);
  assert.doesNotMatch(guard, /npm run test:regression-gates/);
  assert.match(guard, /Write-SkippedGuardStep/);
});

test("pre-push leaves the complete release validation available separately", async () => {
  const packageJson = JSON.parse(await readRepoFile("package.json"));
  const guard = await readPrePushGuardBundle();

  assert.match(packageJson.scripts["checks:full"], /run-validation-mode\.mjs --mode FULL/);
  assert.match(guard, /Full PUSH_CANDIDATE checks \(-Full\)/);
  assert.match(guard, /-Full/);
  assert.match(guard, /No changed files detected in manual fallback; validating the HEAD candidate tree only/);
  assert.doesNotMatch(guard, /Invoke-GuardStep "full validation"/);
  assert.match(guard, /--script=\$script/);
  for (const requiredStep of [
    "scripts/checks/check-root-file-hygiene.mjs",
    "scripts/checks/check-gitnexus-hygiene.mjs",
    "scripts/checks/check-9c-public-facades.mjs",
  ]) {
    assert.match(guard, new RegExp(requiredStep.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
});

test("pre-commit and pre-push are blocking candidate guards", async () => {
  const packageJson = JSON.parse(await readRepoFile("package.json"));
  const preCommitHook = await readRepoFile(".githooks/pre-commit");
  const postCommitHook = await readRepoFile(".githooks/post-commit");
  const prePushHook = await readRepoFile(".githooks/pre-push");
  const prePushGuard = await readPrePushGuardBundle();

  assert.match(preCommitHook, /npm run precommit:guard/);
  assert.match(preCommitHook, /CMM_GIT_HOOK_STAGE=pre-commit/);
  assert.match(preCommitHook, /MINGW\*\|MSYS\*\|CYGWIN\*/);
  assert.match(preCommitHook, /hook_shell_pid=\$\$/);
  assert.match(preCommitHook, /ps -W \| awk/);
  assert.match(preCommitHook, /exec npm run precommit:guard/);
  assert.match(preCommitHook, /CMM_GIT_HOOK_SHELL_PID=/);
  assert.match(postCommitHook, /run-powershell\.mjs scripts\/ci\/release-finalization-lock\.ps1/);
  assert.match(postCommitHook, /CMM_GIT_HOOK_SHELL_PID=/);
  assert.match(packageJson.scripts["precommit:guard"], /run-powershell\.mjs scripts\/ci\/pre_commit_guard\.ps1/);
  assert.match(packageJson.scripts["prepush:guard"], /run-powershell\.mjs scripts\/ci\/pre_push_guard\.ps1/);
  assert.match(prePushHook, /exec npm run prepush:guard/);
  assert.match(prePushHook, /CMM_GIT_HOOK_STAGE=pre-push/);
  assert.match(prePushHook, /MINGW\*\|MSYS\*\|CYGWIN\*/);
  assert.match(prePushHook, /hook_shell_pid=\$\$/);
  assert.match(prePushHook, /ps -W \| awk/);
  assert.match(prePushHook, /CMM_GIT_HOOK_SHELL_PID=/);
  assert.match(prePushHook, /"\$@"/);
  assert.match(prePushHook, /GIT_OPTIONAL_LOCKS=0\s+exec npm run prepush:guard/);
  assert.match(prePushGuard, /PUSH_CANDIDATE/);
  assert.match(prePushGuard, /--candidate-ref=/);
  assert.match(prePushGuard, /Get-CandidateWebCoverageFiles -CandidateRef \$plan\.CandidateRef -BaseRef/);
  const quickBlock = prePushGuard.match(/if \(-not \$Full\) \{[\s\S]*?Pre-push essential guardrail passed[\s\S]*?return\n    \}/)?.[0] ?? "";
  assert.notEqual(quickBlock, "");
  assert.doesNotMatch(quickBlock, /Get-CandidateWebCoverageFiles|Invoke-CoveragePublicationGuard|run-targeted-web-coverage\.mjs/);
  assert.doesNotMatch(prePushGuard, /per-commit Web coverage proof/);
  assert.match(prePushGuard, /do not gate Git publication/);
  assert.match(prePushGuard, /\$env:GIT_OPTIONAL_LOCKS\s*=\s*"0"/);
  assert.notEqual(preCommitHook, prePushHook);
});

test("agent identity cannot bypass mandatory candidate guards", async () => {
  const scriptsAgents = await readRepoFile("scripts/AGENTS.md");
  const preCommitGuard = await readRepoFile("scripts/ci/pre_commit_guard.ps1");
  const prePushGuard = await readPrePushGuardBundle();
  const candidateGovernance = `${scriptsAgents}\n${preCommitGuard}\n${prePushGuard}`;

  assert.doesNotMatch(candidateGovernance, /CHATGPT_AUTHORIZED_SKIP/);
  assert.doesNotMatch(candidateGovernance, /Dérogation explicite\s+—\s+push effectué par ChatGPT/i);
  assert.match(preCommitGuard, /check_changed_quick\.ps1 -StagedOnly/);
  assert.match(prePushGuard, /PUSH_CANDIDATE/);
  assert.match(prePushGuard, /--candidate-ref=/);
});

test("pre-commit is independent from the retired coordinator", async () => {
  const sessionBootstrap = await readRepoFile("scripts/dev/session-bootstrap.mjs");
  const packageJson = JSON.parse(await readRepoFile("package.json"));

  assert.doesNotMatch(sessionBootstrap, /workspace-coordination|createWorkspaceCoordinator/);
  assert.equal(Object.keys(packageJson.scripts).some((name) => name.startsWith("workspace:")), false);
});

test("root AGENTS owns delivery rules and scoped guidance does not contradict it", async () => {
  const rootAgents = await readRepoFile("AGENTS.md");
  const detailedGovernance = await readRepoFile("documentation/operations/agent-governance-procedures.md");
  const canonicalGovernance = `${rootAgents}\n${detailedGovernance}`;
  const workflow = await readRepoFile("AI_WORKFLOW.md");
  const scriptsAgents = await readRepoFile("scripts/AGENTS.md");
  const testingGuide = await readRepoFile("documentation/development/TESTING.md");
  const releaseSkill = await readRepoFile(".agents/skills/cleanmymap-release-ci/SKILL.md");
  const supabaseRunbook = await readRepoFile("documentation/operations/runbook-supabase-convergence.md");
  for (let index = 1; index <= 6; index += 1) {
    const rule = `### R${String(index).padStart(2, "0")} —`;
    assert.equal(rootAgents.split(rule).length - 1, 1, `${rule} must have one owner`);
  }
  assert.match(scriptsAgents, /AGENTS\.md` est l'owner unique/i);
  assert.match(workflow, /AGENTS\.md` est l'unique source/i);
  assert.match(testingGuide, /Tout lot conforme est commité et poussé immédiatement/);
  assert.doesNotMatch(scriptsAgents, /sans filtrage d['’]attribution/);
  assert.doesNotMatch(testingGuide, /tous les chemins tracked staged\/unstaged et untracked du snapshot initial/);
  assert.match(rootAgents, /Seul `npm run publish:main` peut publier le préfixe vérifié en fast-forward/);
  assert.match(canonicalGovernance, /inventorier les commits locaux en attente/);
  assert.match(canonicalGovernance, /publier immédiatement tous les commits en attente éligibles/);
  assert.match(canonicalGovernance, /même s'ils\s+sont indépendants du chantier courant/);
  assert.match(canonicalGovernance, /leur présence seule ne bloque jamais un push/);
  assert.match(canonicalGovernance, /`FULL` est réservé aux audits globaux explicitement demandés/);
  assert.match(canonicalGovernance, /`RELEASE_READY`, la couverture exhaustive[\s\S]+ne conditionnent pas la publication Git/);
  const publicationRules = rootAgents.split("### R05 —")[1]?.split("### R06 —")[0];
  assert.ok(publicationRules, "R05 must define publication rules");
  assert.match(canonicalGovernance, /Publier tout préfixe conforme que le\s+publisher peut isoler/i);
  assert.match(scriptsAgents, /`AGENTS\.md` est l'owner unique du workflow général \(R01–R06\)/i);
  assert.match(scriptsAgents, /\[procédure R05\]\(\.\.\/documentation\/operations\/agent-governance-procedures\.md#r05--détails-git-attribution-et-publication\)/i);
  assert.match(scriptsAgents, /Utiliser `npm run publish:main`, jamais `git commit` direct/i);
  assert.match(workflow, /AGENTS\.md[\s\S]{0,100}unique source des règles universelles/i);
  assert.match(testingGuide, /Les hooks\s+bloquent les invariants critiques/);
  assert.match(releaseSkill, /AGENTS\.md/);
  assert.match(releaseSkill, /Chaque lot fonctionnel terminé et conforme est commité et poussé immédiatement/i);
  assert.match(releaseSkill, /Ni FULL, ni RELEASE, ni couverture exhaustive ne conditionnent ce push/);
  assert.match(releaseSkill, /Ne jamais contourner un contrôle obligatoire/);
  assert.match(supabaseRunbook, /publication Git/i);
});
