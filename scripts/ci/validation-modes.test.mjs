import assert from "node:assert/strict";
import { test } from "node:test";

import {
  classifyValidationFailure,
  createModeValidationPlan,
  getBudgetDecision,
  isSecurityRelevantFile,
  VALIDATION_MODE_BUDGETS,
} from "./validation-modes.mjs";
import {
  resolveAssociatedScriptTestFiles,
  resolveAssociatedWebTestFiles,
  resolveMigrationContracts,
} from "./validation-resolution.mjs";

function ids(plan) {
  return plan.checks.map((check) => check.id);
}

test("DEVELOPMENT docs-only keeps the fast plan targeted", () => {
  const plan = createModeValidationPlan({ mode: "FAST", changedFiles: ["documentation/development/TESTING.md"] });
  assert.ok(ids(plan).includes("file-naming"));
  assert.equal(ids(plan).includes("documentation-governance"), false);
  assert.equal(ids(plan).includes("security-secrets"), false);
  assert.ok(!ids(plan).some((id) => ["test:coverage", "quality:duplication", "quality:cycles", "quality:dead-code", "test:e2e"].includes(id)));
  assert.ok(!ids(plan).includes("build"));
  assert.equal(VALIDATION_MODE_BUDGETS.FAST, 360);
  assert.ok(plan.plannedSeconds <= 360);
  const full = createModeValidationPlan({ mode: "FULL", changedFiles: ["documentation/development/TESTING.md"] });
  assert.ok(ids(full).includes("documentation-governance"));
  assert.ok(ids(full).includes("security-secrets"));
});

test("DEVELOPMENT Web changes stay targeted without automatic quality ratchets", () => {
  const plan = createModeValidationPlan({ mode: "FAST", changedFiles: ["apps/web/src/lib/chat/polls.ts"] });
  assert.ok(ids(plan).includes("typecheck"));
  assert.ok(ids(plan).includes("lint-targeted"));
  assert.ok(ids(plan).includes("vitest-targeted"));
  assert.equal(ids(plan).includes("architecture-import-boundary"), false, "organization architecture audit is delegated to CI");
  assert.equal(ids(plan).includes("test:security"), false);
  assert.equal(ids(plan).includes("test:regression-gates"), false);
  for (const id of ["quality:top-heavy", "quality:complexity", "quality:dead-code", "quality:duplication", "quality:cycles"]) {
    assert.equal(ids(plan).includes(id), false, `${id} must remain FULL-only in DEVELOPMENT`);
  }
  assert.ok(!ids(plan).includes("test:coverage"));
  assert.ok(!ids(plan).includes("build"));
});

test("DEVELOPMENT Mobile changes target affected files without organization-wide audits", () => {
  const plan = createModeValidationPlan({ mode: "FAST", changedFiles: ["apps/mobile/features/account/account.tsx"] });
  assert.equal(ids(plan).includes("architecture-import-boundary"), false);
  assert.ok(ids(plan).includes("mobile-typecheck-incremental"));
  assert.ok(ids(plan).includes("mobile-lint-targeted"));
  assert.equal(ids(plan).includes("mobile:test"), false);
  assert.equal(ids(plan).includes("mobile:security"), false);
});

test("DEVELOPMENT script changes never fan out to the complete script suite", () => {
  const plan = createModeValidationPlan({ mode: "FAST", changedFiles: ["scripts/ci/validation-modes.mjs"] });
  assert.ok(!ids(plan).includes("scripts-tests"));
  assert.ok(ids(plan).includes("scripts-tests-targeted"));
  assert.ok(!ids(plan).includes("quality:duplication"));
});

test("nested lockfiles preserve dead-code domain without changing FAST/FULL controls", () => {
  const changedFiles = ["tools/package-lock.json", "tools/README.txt"];
  const fast = createModeValidationPlan({ mode: "FAST", changedFiles });
  const full = createModeValidationPlan({ mode: "FULL", changedFiles });

  assert.deepEqual(fast.domains, {
    docsRelevant: false,
    pagesSiteRelevant: false,
    webRelevant: false,
    webRuntimeRelevant: false,
    webSourceRelevant: false,
    motionRelevant: false,
    buildRelevant: false,
    scriptsRelevant: false,
    pythonRelevant: false,
    supabaseRelevant: false,
    migrationRelevant: false,
    securityRelevant: false,
    semgrepRelevant: false,
    regressionRelevant: false,
    githubRelevant: false,
    mobileRelevant: false,
    lockfileRelevant: true,
    dependencyGraphRelevant: true,
    deadCodeRelevant: true,
    deploySmokeRelevant: false,
  });
  assert.deepEqual(ids(fast), [
    "diff-check",
    "file-naming",
    "path-integrity",
    "diff-check-staged",
    "lockfile-policy",
    "dependency-audit",
  ]);
  assert.ok(fast.checks.every((check) => check.id !== "quality:dead-code"));
  assert.equal(full.domains.deadCodeRelevant, true);
  assert.deepEqual(
    ids(full),
    ids(createModeValidationPlan({ mode: "FULL", changedFiles: ["documentation/development/TESTING.md"] })),
  );
});

test("FULL is global even for documentation-only candidates", () => {
  const plan = createModeValidationPlan({ mode: "FULL", changedFiles: ["documentation/development/TESTING.md"] });
  assert.ok(ids(plan).includes("file-naming"));
  for (const id of [
    "test:coverage", "quality:coverage", "typecheck", "lint", "quality:top-heavy",
    "quality:complexity", "quality:dead-code", "quality:duplication", "quality:cycles",
    "quality:mutation", "test:scripts", "mobile:test", "quality:mobile-coverage",
    "python-tests", "test:e2e", "github-security-full", "supabase-full", "build",
  ]) {
    assert.ok(ids(plan).includes(id), `missing FULL check ${id}`);
  }
  assert.deepEqual(plan.checks.find((check) => check.id === "python-tests").command, {
    executable: process.execPath,
    args: ["scripts/ci/run-python-tests.mjs"],
  });
  assert.ok(plan.deduplicated.some((entry) => entry.id === "test:security" && entry.status === "ALREADY_PROVEN"));
  assert.ok(plan.deduplicated.some((entry) => entry.id === "test:regression-gates" && entry.status === "ALREADY_PROVEN"));
  assert.equal(plan.budgetSeconds, null);
});

test("an empty DEVELOPMENT candidate stays targeted while empty FULL remains global", () => {
  const development = createModeValidationPlan({ mode: "FAST", changedFiles: [] });
  assert.equal(ids(development).includes("test:coverage"), false);
  assert.equal(ids(development).includes("quality:duplication"), false);
  assert.equal(ids(development).includes("quality:cycles"), false);

  const full = createModeValidationPlan({ mode: "FULL", changedFiles: [] });
  assert.ok(ids(full).includes("test:coverage"));
  assert.ok(ids(full).includes("quality:duplication"));
  assert.ok(ids(full).includes("quality:cycles"));
  assert.equal(full.budgetSeconds, null);
});

test("FULL is global for mobile-only candidates and retains Web proof", () => {
  const plan = createModeValidationPlan({ mode: "FULL", changedFiles: ["apps/mobile/App.tsx"] });
  assert.ok(ids(plan).includes("test:coverage"));
  assert.ok(ids(plan).includes("mobile:typecheck"));
  assert.ok(ids(plan).includes("mobile:security"));
  assert.ok(ids(plan).includes("quality:mobile-coverage"));
  assert.ok(ids(plan).includes("build"));
});

test("FULL keeps canonical Web command and does not relaunch covered groups", () => {
  const baseRef = "b".repeat(40);
  const candidateSha = "a".repeat(40);
  const plan = createModeValidationPlan({ mode: "FULL", baseRef, candidateSha, changedFiles: ["package.json"] });
  assert.deepEqual(plan.checks.find((check) => check.id === "test:coverage").command, {
    executable: "npm",
    args: ["run", "test:coverage", "--", `--base-ref=${baseRef}`],
  });
  assert.deepEqual(plan.checks.find((check) => check.id === "quality:coverage").command, {
    executable: "npm",
    args: ["run", "quality:coverage", "--", `--base-ref=${baseRef}`, `--current-ref=${candidateSha}`],
  });
  assert.equal(ids(plan).includes("test:security"), false);
  assert.equal(ids(plan).includes("test:regression-gates"), false);
  assert.equal(new Set(ids(plan)).size, ids(plan).length);
});

test("DEPLOY selects only the Web release controls and keeps FULL global", () => {
  const deploy = createModeValidationPlan({
    mode: "DEPLOY",
    candidateSha: "a".repeat(40),
    baseRef: "origin/main",
    changedFiles: ["apps/web/src/lib/chat/polls.ts"],
  });
  const deployIds = ids(deploy);
  for (const id of [
    "deploy-candidate",
    "security-secrets",
    "deploy-web-security",
    "deploy-regression",
    "vitest-targeted",
    "typecheck",
    "lint",
    "build",
    "audit:vercel-ci",
    "vercel-deploy-preflight",
  ]) {
    assert.ok(deployIds.includes(id), `missing DEPLOY check ${id}`);
  }
  for (const id of [
    "mobile:test",
    "python-tests",
    "test:coverage",
    "quality:coverage",
    "quality:mutation",
    "quality:duplication",
    "quality:complexity",
    "quality:dead-code",
    "quality:cycles",
    "test:e2e",
  ]) {
    assert.equal(deployIds.includes(id), false, `${id} must not run in DEPLOY`);
  }
  assert.equal(deploy.budgetSeconds, 900);
  assert.deepEqual(deploy.checks.find((check) => check.id === "deploy-candidate").command.args, [
    "scripts/ci/check-deploy-candidate.mjs",
    `--sha=${"a".repeat(40)}`,
    "--base-ref=origin/main",
  ]);
  const proofPlan = createModeValidationPlan({
    mode: "DEPLOY",
    candidateSha: "a".repeat(40),
    changedFiles: ["apps/web/src/lib/chat/polls.ts"],
    publicationReference: { sha: "b".repeat(40) },
    publicationProofPath: "artifacts/vercel-proof.json",
  });
  assert.ok(proofPlan.checks.find((check) => check.id === "deploy-candidate").command.args.includes("--deployment-proof=artifacts/vercel-proof.json"));
  assert.ok(ids(createModeValidationPlan({ mode: "FULL", changedFiles: [] })).includes("quality:mutation"));
});

test("DEPLOY adds dependency, migration and smoke controls only for the affected scope", () => {
  const plan = createModeValidationPlan({
    mode: "DEPLOY",
    changedFiles: [
      "package-lock.json",
      "apps/web/supabase/migrations/20260915000021_action_registrations_browser_deny_policy.sql",
      "apps/web/src/app/api/actions/route.ts",
    ],
  });
  const deployIds = ids(plan);
  assert.ok(deployIds.includes("dependency-audit"));
  assert.ok(deployIds.includes("supabase-migration-tree"));
  assert.ok(deployIds.includes("deploy-smoke"));
  assert.ok(deployIds.includes("action-registrations-contract"));
  assert.ok(plan.checks
    .filter((check) => !["diff-check", "file-naming", "path-integrity", "deploy-candidate"].includes(check.id))
    .every((check) => check.dependencies.includes("deploy-candidate")));
});

test("DEPLOY adds Mobile and E2E controls for a mixed candidate", () => {
  const plan = createModeValidationPlan({
    mode: "DEPLOY",
    changedFiles: [
      "apps/web/src/app/page.tsx",
      "apps/mobile/App.tsx",
      "e2e/homepage.spec.ts",
    ],
  });
  const deployIds = ids(plan);
  for (const id of ["mobile:typecheck", "mobile:test", "mobile:security", "mobile:lint", "e2e-artifact-security", "test:e2e"]) {
    assert.ok(deployIds.includes(id), `missing mixed DEPLOY check ${id}`);
  }
  assert.equal(plan.domains.e2eRelevant, undefined);
});

test("DEPLOY does not audit dependencies for a scripts-only package manifest change", () => {
  const plan = createModeValidationPlan({ mode: "DEPLOY", changedFiles: ["package.json"] });
  assert.equal(ids(plan).includes("dependency-audit"), false);
  assert.equal(ids(plan).includes("lockfile-policy"), false);
});

test("DEPLOY audits a real package dependency change and makes lockfile drift blocking", () => {
  const plan = createModeValidationPlan({
    mode: "DEPLOY",
    candidateSha: "a".repeat(40),
    baseRef: "b".repeat(40),
    dependencyGraphChanged: true,
    changedFiles: ["package.json"],
  });
  assert.equal(ids(plan).includes("dependency-audit"), true);
  assert.equal(ids(plan).includes("lockfile-policy"), true);
  assert.match(
    plan.checks.find((check) => check.id === "lockfile-policy").command.args.join(" "),
    /--base-ref=b{40}/,
  );
});

test("DEPLOY with no exploitable Web diff plans only the provenance gate", () => {
  const plan = createModeValidationPlan({ mode: "DEPLOY", changedFiles: [] });
  assert.deepEqual(ids(plan), ["diff-check", "file-naming", "path-integrity", "deploy-candidate"]);
});

test("bootstrap DEPLOY stays independent of FULL and selects only essential Web controls", () => {
  const plan = createModeValidationPlan({
    mode: "DEPLOY",
    candidateScope: "DYNAMIC_CANDIDATE",
    candidateSha: "a".repeat(40),
    baseRef: "BOOTSTRAP_NO_VERIFIED_PRODUCTION_SHA",
    bootstrapUnverifiedProduction: true,
    changedFiles: [
      "package.json",
      "package-lock.json",
      "apps/web/src/app/page.tsx",
      "apps/web/supabase/migrations/20260101000000_example.sql",
      "apps/web/src/app/api/actions/route.ts",
      "e2e/homepage.spec.ts",
      "apps/mobile/App.tsx",
      "maintenance/python/src/app.py",
    ],
  });
  const deployIds = ids(plan);
  for (const id of ["deploy-candidate", "security-secrets", "deploy-web-security", "deploy-regression", "typecheck", "lint", "build", "audit:vercel-ci", "vercel-deploy-preflight", "dependency-audit", "supabase-migration-tree", "supabase-migration-preflight"]) {
    assert.ok(deployIds.includes(id), `missing bootstrap DEPLOY check ${id}`);
  }
  for (const id of ["mobile:typecheck", "mobile:test", "mobile:security", "mobile:lint", "python-tests", "test:e2e", "e2e-artifact-security", "test:coverage", "quality:coverage", "quality:complexity", "quality:mutation", "quality:duplication", "quality:cycles", "vitest-targeted", "deploy-smoke", "action-registrations-contract"]) {
    assert.equal(deployIds.includes(id), false, `${id} must not run in bootstrap DEPLOY`);
  }
  const candidateCheck = plan.checks.find((check) => check.id === "deploy-candidate");
  assert.ok(candidateCheck.command.args.includes("--bootstrap-unverified-production"));
  assert.equal(plan.domains.mobileRelevant, false);
  assert.equal(plan.domains.pythonRelevant, false);
});

test("verified DEPLOY can validate the Web inventory without broad cross-workspace gates", () => {
  const plan = createModeValidationPlan({
    mode: "DEPLOY",
    candidateSha: "a".repeat(40),
    baseRef: "b".repeat(40),
    validateWebInventory: true,
    changedFiles: ["apps/web/src/app/page.tsx", "apps/web/src/app/api/health/route.ts"],
  });
  const checks = ids(plan);
  for (const id of ["deploy-candidate", "security-secrets", "deploy-web-security", "deploy-regression", "typecheck", "lint", "build", "audit:vercel-ci", "vercel-deploy-preflight", "supabase-migration-preflight"]) {
    assert.ok(checks.includes(id), `missing Web inventory DEPLOY check ${id}`);
  }
  for (const id of ["mobile:test", "python-tests", "test:e2e", "quality:coverage", "quality:cycles", "vitest-targeted", "deploy-smoke", "scripts-tests-targeted"]) {
    assert.equal(checks.includes(id), false, `${id} must not run for Web inventory DEPLOY`);
  }
  assert.ok(plan.checks.find((check) => check.id === "deploy-candidate").command.args.includes("--validate-web-inventory"));
});

test("FULL runs the equivalent mobile suite once and keeps coverage status separate", () => {
  const plan = createModeValidationPlan({ mode: "FULL", changedFiles: ["apps/mobile/App.tsx"] });
  const mobileTests = plan.checks.find((check) => check.id === "mobile:test");
  const mobileCoverage = plan.checks.find((check) => check.id === "quality:mobile-coverage");

  assert.deepEqual(mobileTests.command, {
    executable: "npm",
    args: ["run", "mobile:coverage"],
  });
  assert.deepEqual(mobileCoverage.command, {
    executable: process.execPath,
    args: ["scripts/checks/check-coverage.mjs", "--scope=mobile", "--from-existing-summary"],
  });
  assert.deepEqual(mobileCoverage.dependencies, ["mobile:test"]);
  assert.equal(mobileCoverage.estimatedSeconds, 5);
  assert.equal(plan.checks.filter((check) => check.id === "mobile:test").length, 1);
  assert.equal(plan.checks.filter((check) => check.id === "quality:mobile-coverage").length, 1);
});

test("FULL annotates categories and protects known exclusive resources", () => {
  const plan = createModeValidationPlan({ mode: "FULL", changedFiles: [] });
  const coverage = plan.checks.find((check) => check.id === "quality:coverage");
  const webTests = plan.checks.find((check) => check.id === "test:coverage");
  const build = plan.checks.find((check) => check.id === "build");
  const e2e = plan.checks.find((check) => check.id === "test:e2e");
  const github = plan.checks.find((check) => check.id === "github-security-full");

  assert.equal(webTests.category, "Web");
  assert.deepEqual(coverage.dependencies, ["test:coverage"]);
  assert.deepEqual(coverage.resources, ["web-coverage"]);
  assert.deepEqual(build.resources, ["web-runtime"]);
  assert.deepEqual(e2e.resources, ["web-runtime"]);
  assert.equal(build.parallelizable, false);
  assert.equal(e2e.parallelizable, false);
  assert.deepEqual(github.resources, ["external-github"]);
  assert.equal(github.parallelizable, false);
});

test("migration families retain their specialized FAST contract", () => {
  const migration = "apps/web/supabase/migrations/20260915000021_action_registrations_browser_deny_policy.sql";
  assert.deepEqual(resolveMigrationContracts([migration]), [{
    family: "action_registrations",
    scriptTests: ["scripts/checks/action-registrations-contract.test.mjs"],
    vitestTests: [],
  }]);
  const plan = createModeValidationPlan({ mode: "FAST", changedFiles: [migration] });
  assert.ok(ids(plan).includes("action-registrations-contract"));
  assert.equal(ids(plan).includes("test:scripts"), false);
});

test("chat message write boundary migrations retain their focused contract", () => {
  assert.deepEqual(resolveMigrationContracts([
    "apps/web/supabase/migrations/20261018000007_harden_chat_message_write_boundaries.sql",
  ]), [{
    family: "chat_message_write_boundaries",
    scriptTests: [],
    vitestTests: ["src/lib/chat/chat-message-write-boundaries-migration.test.ts"],
  }]);
});

test("co-located Web and script tests are resolved without inventing tests", () => {
  assert.deepEqual(resolveAssociatedWebTestFiles(["apps/web/src/lib/chat/polls.ts"], {
    existingFiles: ["apps/web/src/lib/chat/polls.ts", "apps/web/src/lib/chat/polls.test.ts"],
  }), ["src/lib/chat/polls.test.ts"]);
  assert.deepEqual(resolveAssociatedScriptTestFiles(["scripts/ci/validation-modes.mjs"], {
    existingFiles: ["scripts/ci/validation-modes.mjs", "scripts/ci/validation-modes.test.mjs"],
  }), ["scripts/ci/validation-modes.test.mjs"]);
  assert.deepEqual(resolveAssociatedScriptTestFiles(["scripts/ci/no-test-here.mjs"], {
    existingFiles: ["scripts/ci/no-test-here.mjs"],
  }), []);
});

test("candidate scopes select the matching diff and secret boundaries", () => {
  const worktreePlan = createModeValidationPlan({ mode: "FAST", candidateScope: "WORKTREE" });
  const stagedPlan = createModeValidationPlan({ mode: "FAST", candidateScope: "STAGED" });
  assert.ok(ids(worktreePlan).includes("diff-check-staged"));
  assert.equal(ids(stagedPlan).includes("diff-check-staged"), false);
  assert.deepEqual(stagedPlan.checks[0].command.args, ["diff", "--cached", "--check"]);
  assert.equal(ids(worktreePlan).includes("security-secrets"), false);
  assert.equal(ids(stagedPlan).includes("security-secrets"), false);
});

test("budget decision is deterministic and FULL has no global budget", () => {
  assert.equal(getBudgetDecision({ elapsedSeconds: 359, estimatedSeconds: 2, budgetSeconds: 360 }).status, "NOT_RUN_TIME_BUDGET");
  assert.equal(getBudgetDecision({ elapsedSeconds: 350, estimatedSeconds: 2, budgetSeconds: 360 }).decision, "execute");
  assert.equal(getBudgetDecision({ elapsedSeconds: 10, estimatedSeconds: 2, budgetSeconds: null }).decision, "execute");
  assert.equal(VALIDATION_MODE_BUDGETS.FULL, null);
});

test("foreign failures require a verified pre-existing proof", () => {
  assert.equal(classifyValidationFailure({
    candidateChangedFiles: ["apps/web/src/example.ts"],
    failureFiles: ["apps/mobile/src/parallel.ts"],
  }), "FAIL");
  assert.equal(classifyValidationFailure({
    candidateChangedFiles: ["apps/web/src/example.ts"],
    failureFiles: ["apps/mobile/src/parallel.ts"],
    preexistingProof: { verified: true, kind: "baseline", source: "baseline" },
  }), "PREEXISTING_PARALLEL_FAILURE");
});

test("sensitive Web boundaries select security proof without treating every source as sensitive", () => {
  for (const file of [
    "apps/web/src/app/api/actions/route.ts",
    "apps/web/src/lib/auth/action-request-access.ts",
    "apps/web/src/lib/supabase/server.ts",
    "apps/web/src/lib/actions/action-update-status.ts",
    "apps/web/src/lib/validation/action.ts",
    "apps/web/src/components/actions/permissions-panel.tsx",
    "apps/web/supabase/migrations/20261022000001_contract.sql",
  ]) {
    assert.equal(isSecurityRelevantFile(file), true, file);
  }
  assert.equal(isSecurityRelevantFile("apps/web/src/lib/formatters/date.ts"), false);
  const actionPlan = createModeValidationPlan({
    mode: "FAST",
    changedFiles: ["apps/web/src/lib/actions/action-update-status.ts"],
  });
  assert.ok(ids(actionPlan).includes("test:security"));
});
