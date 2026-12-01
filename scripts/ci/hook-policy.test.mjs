import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

async function readRepoFile(relativePath) {
  return readFile(path.join(repoRoot, relativePath), "utf8");
}

function sectionMatching(document, headingPattern, label) {
  const match = headingPattern.exec(document);
  assert.ok(match, `missing governance section: ${label}`);
  const section = document.slice(match.index + match[0].length);
  return section.split(/^## /m, 1)[0];
}

function ruleSection(document, ruleId, title) {
  const heading = `### ${ruleId} — ${title}`;
  const start = document.indexOf(heading);
  assert.notEqual(start, -1, `missing governance rule: ${ruleId}`);
  return document.slice(start + heading.length).split(/^### /m, 1)[0].split(/^## /m, 1)[0];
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
});

test("pre-commit and pre-push delegate ordinary and patch whitespace checks to the NUL-safe selector", async () => {
  const selector = await readRepoFile("scripts/ci/check-patch-whitespace.mjs");
  const preCommit = await readRepoFile("scripts/ci/pre_commit_guard.ps1");
  const prePush = await readRepoFile("scripts/ci/pre_push_guard.ps1");

  assert.match(selector, /--name-only", "-z"/);
  assert.match(selector, /relativePath\.toLowerCase\(\)\.endsWith\("\.patch"\)/);
  for (const hook of [preCommit, prePush]) {
    assert.match(hook, /check-patch-whitespace\.mjs/);
  }
  assert.match(selector, /diff", "--cached", "--check"/);
  assert.match(selector, /:\(literal\)\$\{relativePath\}/);
});

test("each publication lot validates an isolated candidate before commit and publishes independently", async () => {
  const root = await readRepoFile("AGENTS.md");
  const scripts = await readRepoFile("scripts/AGENTS.md");
  const testing = await readRepoFile("documentation/development/TESTING.md");
  const coverageGuide = await readRepoFile("documentation/development/testing-quality-coverage.md");
  const executionGuide = await readRepoFile("documentation/development/testing-execution.md");
  const chatgpt = await readRepoFile("CHATGPT.md");
  const repoSkill = await readRepoFile(".agents/skills/cleanmymap-repo/SKILL.md");
  const skillMirror = await readRepoFile(".agents/skills/cleanmymap-release-ci/SKILL.md");
  const publisher = await readRepoFile("scripts/ci/publish-main.mjs");
  const runner = await readRepoFile("scripts/ci/run_validation_mode.mjs");
  const documents = [root, scripts, testing, coverageGuide, executionGuide, chatgpt, repoSkill, skillMirror];
  for (const document of documents) {
    assert.match(document, /avant commit|avant le commit|pré-commit/i);
    assert.match(document, /pousser.{0,30}immédiatement|publication immédiate|immédiatement.{0,30}(?:publication|publier|publisher)/i);
    assert.match(document, /indépendant(?:e|s)? conformes?/i);
    assert.match(document, /défaut obligatoire démontré/i);
  }
  for (const document of documents) assert.match(document, /dirty|hors staging|hors candidat/i);
  assert.match(root, /suspend uniquement V8, pas les tests comportementaux/);
  assert.match(root, /diff Git exact du candidat/);
  assert.match(root, /Tout compte rendu final.*lot conforme non commité ou non poussé/s);
  assert.match(publisher, /coverageGate: \(\{ candidateSha, baseRef \}\) => runCandidateCoverageGate/);
  assert.match(publisher, /Final candidate behavioral and V8 validation/);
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
    "web-vercel-audit": "build_relevant",
    "web-build": "build_relevant",
  };
  for (const [jobId, scopeOutput] of Object.entries(jobs)) {
    const job = extractJob(workflow, jobId);
    assert.match(job, /^    needs: scope$/m, jobId);
    assert.match(job, new RegExp(`if: needs\\.scope\\.outputs\\.${scopeOutput} == 'true'`), jobId);
    assert.match(job, /node-version-file: \$\{\{ env\.NODE_VERSION_FILE \}\}/, jobId);
    assert.match(job, /check-node-version-contract\.mjs/, jobId);
    assert.match(job, /run: npm ci/, jobId);
    assert.doesNotMatch(job, /if: always\(\)/, jobId);
  }
  const qualityJob = extractJob(workflow, "web-quality");
  assert.match(qualityJob, /if: github\.event_name == 'workflow_dispatch' && inputs\.validation_mode == 'FULL'/);
  const staticJob = extractJob(workflow, "web-static");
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
  assert.match(testsJob, /npm run test:security/);
  assert.match(testsJob, /npm run test:regression-gates/);
  assert.match(testsJob, /validation-policy\.mjs --assert-full-suite/);
  assert.match(testsJob, /github\.event_name == 'workflow_dispatch' && inputs\.validation_mode == 'FULL'/);
  assert.match(testsJob, /web_coverage_relevant/);
  assert.match(testsJob, /npm run test:coverage -- --base-ref=/);
  assert.match(testsJob, /coverage_enforcement_suspended == 'false'/);
  assert.match(extractJob(workflow, "web-coverage"), /coverage_enforcement_suspended == 'true'/);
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
  assert.match(extractJob(workflow, "web-vercel-audit"), /npm run audit:vercel:ci/);
  assert.match(extractJob(workflow, "web-build"), /npm run build/);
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
    .split(/\r?\n(?=      - name: )/)
    .filter((step) => /continue-on-error:\s*true/.test(step));
  const toleratedStepNames = toleratedSteps
    .map((step) => step.match(/^      - name: ([^\r\n]+)/m)?.[1])
    .filter(Boolean)
    .sort();
  assert.deepEqual(toleratedStepNames, [
    "Download all FULL coverage evidence",
    "Duplication ratchet",
    "GitNexus cycle ratchet (skipped by policy)",
  ].sort());
  assert.equal((workflow.match(/continue-on-error:\s*true/g) ?? []).length, toleratedSteps.length);
  const fullCoverageDownload = toleratedSteps.find((step) => step.includes("Download all FULL coverage evidence")) ?? "";
  assert.match(fullCoverageDownload, /uses: actions\/download-artifact@/);
  assert.match(fullCoverageDownload, /pattern: '\*-coverage-evidence-\$\{\{ env\.CANDIDATE_SHA \}\}'/);
  const fullCoverageGate = workflow.match(/  full-coverage-gate:[\s\S]*$/)?.[0] ?? "";
  assert.match(fullCoverageGate, /Validate four-domain FULL coverage gate[\s\S]*node scripts\/ci\/full-coverage-gate\.mjs/);
  const qualityJobForGrace = extractJob(workflow, "web-quality");
  for (const stepName of ["Duplication ratchet", "GitNexus cycle ratchet"]) {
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

test("pre-push derives gates from the Git protocol candidate and keeps manual fallback separate", async () => {
  const packageJson = JSON.parse(await readRepoFile("package.json"));
  const guard = await readRepoFile("scripts/ci/pre_push_guard.ps1");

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
    "scripts/checks/check-agent-skill-mirrors.mjs",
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
  assert.match(guard, /Pre-push quick guardrail passed/);
  assert.match(guard, /Invoke-CriticalStaticCandidateChecks/);
  assert.match(guard, /if \(-not \$Full\)/);
  const quickChecks = guard.match(/if \(-not \$Full\) \{[\s\S]*?\n    \}\n\n    Write-Host ""\n    Write-Host "Full PUSH_CANDIDATE checks \(-Full\)"/)?.[0] ?? "";
  assert.notEqual(quickChecks, "", "quick PUSH_CANDIDATE block must remain discoverable");
  assert.doesNotMatch(quickChecks, /Get-CandidateWebCoverageFiles/);
  assert.match(quickChecks, /Invoke-DynamicCoverageCommand -CandidateRef \$candidateRef -BaseRef/);
  assert.match(quickChecks, /Invoke-CoveragePublicationGuard -CandidateRef \$candidateRef -BaseRef/);
  assert.doesNotMatch(quickChecks, /git rev-list --reverse --topo-order/);
  assert.doesNotMatch(quickChecks, /Invoke-DuplicationPublicationGuard/);
  const fullChecks = guard.match(/Write-Host "Full PUSH_CANDIDATE checks \(-Full\)"[\s\S]*?\n    if \(\$SkipVercel\)/)?.[0] ?? "";
  assert.notEqual(fullChecks, "", "full PUSH_CANDIDATE block must remain discoverable");
  assert.match(fullChecks, /Invoke-DynamicDuplicationCommand/);
  assert.match(fullChecks, /Invoke-DuplicationPublicationGuard/);
  for (const criticalCheck of [
    "scripts/checks/check-env-contract.mjs",
    "scripts/checks/check-root-file-hygiene.mjs",
    "scripts/checks/check-canonical-workspaces.mjs",
    "scripts/checks/check-github-actions-security.mjs",
    "scripts/checks/check-lockfile-policy.mjs",
  ]) {
    assert.match(guard, new RegExp(criticalCheck.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  }
  assert.doesNotMatch(guard, /git diff --name-only --diff-filter=ACMRTUXB HEAD --/);
  assert.doesNotMatch(guard, /git diff --cached --name-only/);
  assert.doesNotMatch(guard, /git ls-files --others/);
  assert.match(guard, /candidateRefs/);
  assert.match(guard, /CandidateRef = "HEAD"/);
  assert.doesNotMatch(guard, /npm run check:lockfile-policy\b/);
  assert.doesNotMatch(guard, /npm run audit:vercel:ci\b/);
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
  const guard = await readRepoFile("scripts/ci/pre_push_guard.ps1");

  assert.match(packageJson.scripts["checks:full"], /run_validation_mode\.mjs --mode FULL/);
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
  const prePushGuard = await readRepoFile("scripts/ci/pre_push_guard.ps1");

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
  assert.doesNotMatch(prePushGuard, /per-commit Web coverage proof/);
  assert.match(prePushGuard, /Invoke-CoveragePublicationGuard -CandidateRef \$candidateRef/);
  assert.match(prePushGuard, /\$env:GIT_OPTIONAL_LOCKS\s*=\s*"0"/);
  assert.notEqual(preCommitHook, prePushHook);
});

test("agent identity cannot bypass mandatory candidate guards", async () => {
  const scriptsAgents = await readRepoFile("scripts/AGENTS.md");
  const preCommitGuard = await readRepoFile("scripts/ci/pre_commit_guard.ps1");
  const prePushGuard = await readRepoFile("scripts/ci/pre_push_guard.ps1");
  const candidateGovernance = `${scriptsAgents}\n${preCommitGuard}\n${prePushGuard}`;

  assert.doesNotMatch(candidateGovernance, /CHATGPT_AUTHORIZED_SKIP/);
  assert.doesNotMatch(candidateGovernance, /Dérogation explicite\s+—\s+push effectué par ChatGPT/i);
  assert.match(preCommitGuard, /check_changed_quick\.ps1 -StagedOnly/);
  assert.match(prePushGuard, /PUSH_CANDIDATE/);
  assert.match(prePushGuard, /--candidate-ref=/);
});

test("pre-commit is independent from the retired coordinator", async () => {
  const sessionBootstrap = await readRepoFile("scripts/dev/session_bootstrap.mjs");
  const packageJson = JSON.parse(await readRepoFile("package.json"));

  assert.doesNotMatch(sessionBootstrap, /workspace-coordination|createWorkspaceCoordinator/);
  assert.equal(Object.keys(packageJson.scripts).some((name) => name.startsWith("workspace:")), false);
});

test("root AGENTS owns delivery rules and scoped guidance does not contradict it", async () => {
  const rootAgents = await readRepoFile("AGENTS.md");
  const chatgpt = await readRepoFile("CHATGPT.md");
  const scriptsAgents = await readRepoFile("scripts/AGENTS.md");
  const testingGuide = await readRepoFile("documentation/development/TESTING.md");
  const releaseSkill = await readRepoFile(".agents/skills/cleanmymap-release-ci/SKILL.md");
  const releaseSkillMirror = await readRepoFile(".codex/skills/cleanmymap-release-ci/SKILL.md");
  const supabaseRunbook = await readRepoFile("documentation/operations/runbook-supabase-convergence.md");
  for (let index = 1; index <= 12; index += 1) {
    const rule = `### R${String(index).padStart(2, "0")} —`;
    assert.equal(rootAgents.split(rule).length - 1, 1, `${rule} must have one owner`);
  }
  assert.match(scriptsAgents, /AGENTS\.md` \(R01–R12\)/i);
  assert.match(chatgpt, /AGENTS\.md` est l'autorité unique/i);
  assert.match(testingGuide, /`PUBLISHED` exige un push conforme/);
  assert.doesNotMatch(scriptsAgents, /sans filtrage d['’]attribution/);
  assert.doesNotMatch(testingGuide, /tous les chemins tracked staged\/unstaged et untracked du snapshot initial/);
  assert.match(rootAgents, /ruleset actif l'accorde explicitement/i);
  assert.match(rootAgents, /hooks, contrôles obligatoires.*protections de sécurité/i);
  assert.match(rootAgents, /COMMIT_READY.*PUSH_READY.*PUBLISHED.*INTEGRATION_VALIDATED.*RELEASE_READY.*COMPLETED/s);
  const r05 = ruleSection(rootAgents, "R05", "BLOCAGE DÉMONTRÉ");
  const r09 = ruleSection(rootAgents, "R09", "VALIDATIONS PROPORTIONNÉES");
  const r12 = ruleSection(rootAgents, "R12", "CLÔTURE CONTRÔLÉE");
  assert.match(r05, /échec localisé ne bloque que son lot et ses dépendants démontrés/s);
  assert.match(r05, /causes corrigeables.*diagnostiquées et corrigées/s);
  assert.match(r09, /Jusqu'à nouvel ordre.*application du seuil V8 est suspendue/s);
  assert.match(r09, /contrôles comportementaux.*demeurent obligatoires/s);
  assert.match(r09, /Chaque rapport est rattaché au SHA exact/);
  assert.match(r12, /Ne jamais clore `PARTIEL` tant que les changements restants n'ont pas été inventoriés/s);
  assert.match(r12, /La clôture d'un lot indépendant exige son commit.*worktree propre.*`HEAD = origin\/main`/);
  assert.match(scriptsAgents, /WORKTREE_LIVE.*STAGED.*COMMITTED_SNAPSHOT.*PUSH_CANDIDATE/);
  assert.match(rootAgents, /Chaque writer peut travailler simultanément sur `main`/);
  assert.match(rootAgents, /un worktree dirty ne bloque jamais les opérations indépendantes/i);
  assert.match(rootAgents, /Chaque commit courant contient uniquement le staging attribué à son lot/);
  assert.match(rootAgents, /attribution inconnue, partielle ou historique au niveau des hunks ne bloque pas seule/);
  assert.match(rootAgents, /inventorie automatiquement chaque commit en avance/);
  assert.match(rootAgents, /changements étrangers staged, unstaged ou untracked sont préservés et exclus/);
  assert.match(rootAgents, /Plusieurs lots ne partagent un commit que si attribution et validation/);
  assert.match(rootAgents, /Chaque push vise le candidat exact d'un lot indépendant/);
  assert.match(rootAgents, /si un préfixe est publié, vérifier le SHA distant correspondant sans exiger la convergence globale/);
  assert.match(rootAgents, /La convergence globale est une étape de synchronisation, pas une condition de clôture d'un lot publié/);
  assert.match(rootAgents, /branche, clone, worktree supplémentaire, réécriture d'historique ou force-push/);
  assert.match(chatgpt, /hors du commit de ChatGPT sauf attribution et validation explicites/);
  assert.match(chatgpt, /commits en avance depuis Git, indépendamment de leur auteur/);
  assert.match(chatgpt, /attribution\s+de lot inconnue reste informative/);
  assert.match(scriptsAgents, /contrôles de commit portent sur le lot attribué/);
  assert.match(scriptsAgents, /publish-main\.mjs` peut publier le préfixe historique validé/);
  assert.match(scriptsAgents, /si aucun commit n'est en avance, constater la convergence sans push/);
  assert.match(testingGuide, /périmètre d'un commit.*périmètre d'un push/s);
  assert.match(testingGuide, /si aucun commit n'est en avance, constater la convergence sans lancer de push/);
  assert.equal(releaseSkill, releaseSkillMirror);
  assert.match(releaseSkill, /R11.*autorisation d'update explicitement accordée par un\s+ruleset à l'identité de publication/s);
  assert.doesNotMatch(releaseSkill, /protections actives, sans bypass/i);
  assert.match(releaseSkill, /échec.*diagnostic et les corrections autorisées.*nouvelle validation conforme/s);
  assert.match(releaseSkill, /rejet du pre-push.*commit attribué.*nouvelle tentative/s);
  assert.match(releaseSkill, /R05, R09 et R12 dans `AGENTS\.md`/);
  assert.match(supabaseRunbook, /Les règles R03\/R10 distinguent la publication Git de l'application DB/);
  assert.doesNotMatch(supabaseRunbook, /deux états séparés selon\s+Les règles R03\/R10/);
});
