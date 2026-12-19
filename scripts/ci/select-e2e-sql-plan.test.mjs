import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { E2E_CAMPAIGN_SUSPENSION, resolveE2eCampaignPolicy } from "./e2e-campaign-policy.mjs";
import {
  ALL_CI_E2E_PROJECTS,
  CI_EXECUTABLE_PROJECTS,
  FULL_COMPATIBILITY_PROJECTS,
  isLocalOnlyE2eSpec,
  matchCiProjectsForFile,
} from "./e2e-project-catalog.mjs";
import {
  computeContentDigest,
  isPureDocumentationFile,
  listActiveCandidateE2eFiles,
  planE2eAndSql as planE2eAndSqlActual,
  resolveCandidateSha,
} from "./select-e2e-sql-plan.mjs";
import { proofFilesForMigration, readLocalMigrations, resolveSqlProofPlan } from "./supabase-migration-preflight.mjs";
import {
  assertUnmappedSpecsExecutedInReport,
  buildPersistentPlaywrightArgs,
  collectExecutedSpecFilesFromReport,
  resolvePersistentGrep,
  resolvePersistentProjects,
  resolvePersistentTestFiles,
} from "../../e2e/run-github-actions-persistent.mjs";

function planE2eAndSql(options = {}) {
  return planE2eAndSqlActual({ now: "2026-12-12T12:00:00Z", ...options });
}

test("temporary E2E campaign suspension expires inclusively after its final day", () => {
  assert.deepEqual(
    [E2E_CAMPAIGN_SUSPENSION.startDate, E2E_CAMPAIGN_SUSPENSION.endDate],
    ["2026-12-13", "2027-03-13"],
  );
  assert.equal(resolveE2eCampaignPolicy({ eventName: "push", now: "2026-12-12T23:59:59Z" }).suspended, false);
  assert.equal(resolveE2eCampaignPolicy({ eventName: "push", now: "2026-12-13T00:00:00Z" }).suspended, true);
  assert.equal(resolveE2eCampaignPolicy({ eventName: "schedule", now: "2027-03-13T23:59:59Z" }).suspended, true);
  assert.equal(resolveE2eCampaignPolicy({ eventName: "schedule", now: "2027-03-14T00:00:00Z" }).suspended, false);
});

test("push E2E is explicitly suspended while SQL selection remains enabled", () => {
  const plan = planE2eAndSql({
    eventName: "push",
    validationMode: "DEVELOPMENT",
    changedFiles: ["e2e/spogomi-authenticated.test.ts", "apps/web/supabase/tests/spogomi-team-referees.pgtap.sql"],
    activeE2eFiles: ["e2e/spogomi-authenticated.test.ts"],
    now: "2027-01-15T12:00:00Z",
  });
  assert.equal(plan.e2e_campaign_status, "SUSPENDED");
  assert.equal(plan.e2e_status, "NOT_RUN");
  assert.equal(plan.e2e_suspension_end_date, "2027-03-13");
  assert.equal(plan.e2e_should_run, false);
  assert.equal(plan.run_persistent_e2e, false);
  assert.equal(plan.run_spogomi_integration, false);
  assert.equal(plan.run_spogomi_browser, false);
  assert.equal(plan.sql_should_run, true);
  assert.match(plan.reason, /suspended-until-2027-03-13/);
});

test("SPOGOMI helper changes retain business integration and leave browser suspension separate", () => {
  const plan = planE2eAndSql({
    eventName: "push",
    validationMode: "DEVELOPMENT",
    changedFiles: ["e2e/spogomi-cachan-local-app.test.mjs"],
    now: "2027-01-15T12:00:00Z",
  });
  assert.equal(plan.e2e_campaign_status, "SUSPENDED");
  assert.equal(plan.e2e_status, "NOT_RUN");
  assert.equal(plan.run_spogomi_integration, true);
  assert.equal(plan.run_persistent_e2e, false);
  assert.equal(plan.run_spogomi_independent_tests, true);
  assert.equal(plan.run_spogomi_browser, false);

  const workflow = fs.readFileSync(path.resolve(import.meta.dirname, "../../.github/workflows/e2e-supabase.yml"), "utf8");
  const lane = workflow.slice(workflow.indexOf("  spogomi-independent-tests:"), workflow.indexOf("  persistent-e2e:"));
  assert.match(lane, /node --test e2e\/spogomi-cachan-local-app\.test\.mjs/);
  assert.doesNotMatch(lane, /playwright install|start-supabase|require-clerk|SUPABASE_SERVICE_ROLE_KEY/i);
});

test("weekly, manual and targeted campaigns require explicit owner authorization during suspension", () => {
  const schedule = planE2eAndSql({ eventName: "schedule", now: "2027-02-01T12:00:00Z" });
  assert.equal(schedule.e2e_campaign_status, "SUSPENDED");
  assert.equal(schedule.e2e_status, "NOT_RUN");
  assert.equal(schedule.e2e_should_run, false);
  assert.equal(schedule.sql_should_run, true);

  const manualDevelopment = planE2eAndSql({
    eventName: "workflow_dispatch",
    validationMode: "DEVELOPMENT",
    targetE2eFiles: ["e2e/action-sharing.spec.ts"],
    activeE2eFiles: ["e2e/action-sharing.spec.ts"],
    now: "2027-02-01T12:00:00Z",
  });
  assert.equal(manualDevelopment.e2e_should_run, false);
  assert.equal(manualDevelopment.e2e_campaign_status, "SUSPENDED");
  assert.equal(manualDevelopment.e2e_status, "NOT_RUN");
  const authorized = planE2eAndSql({
    eventName: "workflow_dispatch", validationMode: "DEVELOPMENT",
    targetE2eFiles: ["e2e/action-sharing.spec.ts"], activeE2eFiles: ["e2e/action-sharing.spec.ts"],
    ownerE2eAuthorization: "owner request", now: "2027-02-01T12:00:00Z",
  });
  assert.equal(authorized.run_persistent_e2e, true);

  for (const validationMode of ["FULL", "RELEASE"]) {
    const explicit = planE2eAndSql({ eventName: "workflow_dispatch", validationMode, now: "2027-02-01T12:00:00Z" });
    assert.equal(explicit.e2e_should_run, false);
    assert.equal(explicit.run_persistent_e2e, false);
    assert.equal(explicit.run_spogomi_browser, false);
    assert.equal(explicit.sql_should_run, true);
    const authorized = planE2eAndSql({ eventName: "workflow_dispatch", validationMode,
      ownerE2eAuthorization: "owner request", now: "2027-02-01T12:00:00Z" });
    assert.equal(authorized.run_persistent_e2e, true);
  }
});

test("automatic, pull request, scheduled and retry paths stay suspended while SQL remains selectable", () => {
  const e2ePaths = [
    "e2e/action-sharing.spec.ts",
    "e2e/spogomi-cachan-integration.mjs",
    "e2e/dashboard-clerk-validation.test.ts",
  ];
  for (const eventName of ["push", "pull_request", "schedule", "workflow_run"]) {
    for (const changedE2eFile of e2ePaths) {
      const plan = planE2eAndSql({
        eventName,
        validationMode: "DEVELOPMENT",
        changedFiles: [changedE2eFile, "apps/web/supabase/tests/spogomi-team-referees.pgtap.sql"],
        activeE2eFiles: e2ePaths,
        now: "2027-02-01T12:00:00Z",
      });
      assert.equal(plan.e2e_campaign_status, "SUSPENDED", `${eventName} ${changedE2eFile}`);
      assert.equal(plan.e2e_status, "NOT_RUN");
      assert.equal(plan.e2e_should_run, false);
      assert.equal(plan.run_persistent_e2e, false);
      assert.equal(plan.run_spogomi_browser, false);
      assert.equal(plan.playwright_projects, "");
      assert.equal(plan.playwright_test_files, "");
      assert.equal(plan.sql_should_run, true, "independent SQL proof selection must survive browser suspension");
      if (eventName === "schedule") assert.equal(plan.validate_all_sql, true);
      else assert.ok(plan.sql_proof_targets.includes("spogomi-team-referees.pgtap.sql"));
    }
  }

  const manual = planE2eAndSql({
    eventName: "workflow_dispatch",
    validationMode: "DEVELOPMENT",
    targetE2eFiles: ["e2e/action-sharing.spec.ts"],
    activeE2eFiles: ["e2e/action-sharing.spec.ts"],
    now: "2027-02-01T12:00:00Z",
  });
  assert.equal(manual.e2e_campaign_status, "SUSPENDED");
  assert.equal(manual.e2e_status, "NOT_RUN");
  assert.equal(manual.run_persistent_e2e, false);
  assert.equal(manual.playwright_projects, "");
  assert.equal(manual.sql_should_run, false);
});

test("only an explicitly authorized targeted DEVELOPMENT dispatch resumes the selected browser", () => {
  for (const ownerE2eAuthorization of [undefined, "", " \t ", 1, {}, ["owner request"]]) {
    const plan = planE2eAndSql({
      eventName: "workflow_dispatch",
      validationMode: "DEVELOPMENT",
      targetE2eFiles: ["e2e/action-sharing.spec.ts"],
      activeE2eFiles: ["e2e/action-sharing.spec.ts"],
      ownerE2eAuthorization,
      now: "2027-02-01T12:00:00Z",
    });
    assert.equal(plan.e2e_campaign_status, "SUSPENDED");
    assert.equal(plan.e2e_status, "NOT_RUN");
    assert.equal(plan.run_persistent_e2e, false);
    assert.equal(plan.sql_should_run, false);
  }

  const authorized = planE2eAndSql({
    eventName: "workflow_dispatch",
    validationMode: "DEVELOPMENT",
    targetE2eFiles: ["e2e/action-sharing.spec.ts"],
    activeE2eFiles: ["e2e/action-sharing.spec.ts"],
    ownerE2eAuthorization: "owner request for E2E",
    now: "2027-02-01T12:00:00Z",
  });
  assert.equal(authorized.e2e_campaign_status, "");
  assert.equal(authorized.run_persistent_e2e, true);
  assert.equal(authorized.playwright_test_files, "e2e/action-sharing.spec.ts");
  assert.equal(authorized.sql_should_run, false);
});

test("SQL-only manual proofs remain independent of E2E authorization and suspension", () => {
  const target = "apps/web/supabase/tests/spogomi-team-referees.sql";
  for (const ownerE2eAuthorization of [undefined, "owner request for E2E"]) {
    const plan = planE2eAndSql({
      eventName: "workflow_dispatch",
      validationMode: "DEVELOPMENT",
      targetSqlFiles: [target],
      ownerE2eAuthorization,
      now: "2027-02-01T12:00:00Z",
    });
    assert.equal(plan.sql_should_run, true);
    assert.equal(plan.sql_proof_targets, target);
    assert.equal(plan.e2e_should_run, false);
    assert.equal(plan.run_persistent_e2e, false);
    assert.equal(plan.run_spogomi_browser, false);
  }
});

test("push automatic campaigns resume after the suspension window", () => {
  const plan = planE2eAndSql({
    eventName: "push",
    validationMode: "DEVELOPMENT",
    changedFiles: ["e2e/action-sharing.spec.ts"],
    now: "2027-03-14T00:00:00Z",
  });
  assert.equal(plan.e2e_should_run, true);
  assert.equal(plan.e2e_campaign_status, "");
});

test("SPOGOMI business integration stays selected while only its browser step is suspended", () => {
  const changedFiles = ["e2e/spogomi-cachan-integration.mjs"];
  const before = planE2eAndSql({ eventName: "push", validationMode: "DEVELOPMENT", changedFiles, now: "2026-12-12T23:59:59Z" });
  const during = planE2eAndSql({ eventName: "push", validationMode: "DEVELOPMENT", changedFiles, now: "2027-01-15T12:00:00Z" });
  const after = planE2eAndSql({ eventName: "push", validationMode: "DEVELOPMENT", changedFiles, now: "2027-03-14T00:00:00Z" });

  assert.equal(before.run_spogomi_integration, true);
  assert.equal(before.run_spogomi_browser, true);
  assert.equal(during.e2e_campaign_status, "SUSPENDED");
  assert.equal(during.e2e_status, "NOT_RUN");
  assert.equal(during.e2e_should_run, false);
  assert.equal(during.run_spogomi_integration, true);
  assert.equal(during.run_spogomi_browser, false);
  assert.equal(during.run_persistent_e2e, false);
  assert.equal(after.run_spogomi_integration, true);
  assert.equal(after.run_spogomi_browser, true);

  const manual = planE2eAndSql({ eventName: "workflow_dispatch", validationMode: "DEVELOPMENT", changedFiles, now: "2027-01-15T12:00:00Z" });
  assert.equal(manual.e2e_campaign_status, "SUSPENDED");
  assert.equal(manual.run_spogomi_integration, true);
  assert.equal(manual.run_spogomi_browser, false);

  const workflow = fs.readFileSync(path.resolve(import.meta.dirname, "../../.github/workflows/e2e-supabase.yml"), "utf8");
  assert.match(workflow, /needs\.plan\.outputs\.run_spogomi_browser == 'true'.*playwright_cache/s);
  assert.match(workflow, /SPOGOMI integration and browser campaign separately/);
  const integration = fs.readFileSync(path.resolve(import.meta.dirname, "../../e2e/spogomi-cachan-integration.mjs"), "utf8");
  assert.doesNotMatch(integration, /^import\s+\{\s*chromium\s*\}\s+from\s+["']playwright["']/m);
  assert.match(integration, /await import\(["']playwright["']\)/);
  assert.match(integration, /SPOGOMI_BROWSER_STATUS: .*SUSPENDED \/ NOT_RUN/);
});

function listE2eSpecsRecursively(dir, prefix = "e2e") {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = `${prefix}/${entry.name}`;
    if (entry.isDirectory()) {
      results.push(...listE2eSpecsRecursively(path.join(dir, entry.name), rel));
    } else if (entry.isFile() && /\.(?:spec|test)\.ts$/.test(entry.name)) {
      results.push(rel);
    }
  }
  return results.sort();
}

test("pure documentation changes skip all E2E and SQL runs", () => {
  assert.equal(isPureDocumentationFile("documentation/features/annuaire.md"), true);
  assert.equal(isPureDocumentationFile("README.md"), true);
  assert.equal(isPureDocumentationFile("documentation/features/spogomi-references/fixtures/cachan.json"), false);

  const plan = planE2eAndSql({
    eventName: "push",
    validationMode: "DEVELOPMENT",
    changedFiles: [
      "documentation/features/paris-cleanwalk-network-3d.md",
      "AGENTS.md",
    ],
  });

  assert.equal(plan.docs_only, true);
  assert.equal(plan.e2e_should_run, false);
  assert.equal(plan.sql_should_run, false);
  assert.equal(plan.reason, "docs-only");
});

test("local E2E spec change selects only the directly affected Playwright project", () => {
  const plan = planE2eAndSql({
    eventName: "pull_request",
    validationMode: "DEVELOPMENT",
    changedFiles: ["e2e/action-sharing.spec.ts"],
  });

  assert.equal(plan.docs_only, false);
  assert.equal(plan.e2e_should_run, true);
  assert.equal(plan.run_spogomi_integration, false);
  assert.equal(plan.run_spogomi_business_tests, false);
  assert.equal(plan.run_persistent_e2e, true);
  assert.equal(plan.playwright_projects, "action sharing");
  assert.equal(plan.playwright_test_files, "e2e/action-sharing.spec.ts");
  assert.equal(plan.playwright_grep, "");
  assert.equal(plan.sql_should_run, false);
});

test("route campaign 3C is a targeted authenticated ephemeral CI scenario", () => {
  const target = "e2e/route-campaign-3c.spec.ts";
  assert.equal(isLocalOnlyE2eSpec(target), false);
  assert.deepEqual(matchCiProjectsForFile(target), ["route campaign 3c"]);
  const plan = planE2eAndSql({
    eventName: "workflow_dispatch",
    validationMode: "DEVELOPMENT",
    targetE2eFiles: [target],
    activeE2eFiles: [target],
  });
  assert.equal(plan.e2e_should_run, true);
  assert.equal(plan.run_persistent_e2e, true);
  assert.equal(plan.playwright_projects, "route campaign 3c");
  assert.equal(plan.playwright_test_files, target);
  assert.equal(plan.sql_should_run, false);
});

test("map runtime changes select only mapped map scenarios and preserve exact files", () => {
  const active = [
    "e2e/action-sharing.spec.ts",
    "e2e/public-first-campaign.spec.ts",
    "e2e/reports-public.test.ts",
    "e2e/smoke-public.spec.ts",
  ];
  const pagePlan = planE2eAndSql({
    eventName: "push",
    changedFiles: ["apps/web/src/app/(app)/actions/map/page-client.tsx"],
    activeE2eFiles: active,
  });
  assert.equal(pagePlan.playwright_projects, "local public");
  assert.equal(pagePlan.playwright_test_files, "e2e/public-first-campaign.spec.ts");
  assert.equal(pagePlan.playwright_test_file_count, 1);
  assert.equal(pagePlan.playwright_scenario_count, 5);
  assert.match(pagePlan.playwright_grep, /public map renders anonymously/);
  assert.match(pagePlan.playwright_grep, /map controls, layers, attribution and scrollable panels fit representative widths/);
  assert.doesNotMatch(pagePlan.playwright_grep, /public directory renders anonymously/);

  const apiPlan = planE2eAndSql({
    eventName: "push",
    changedFiles: ["apps/web/src/app/api/actions/map/route.ts"],
    activeE2eFiles: active,
  });
  assert.deepEqual(apiPlan.playwright_test_files.split(","), [
    "e2e/action-sharing.spec.ts",
    "e2e/public-first-campaign.spec.ts",
  ]);
  assert.equal(apiPlan.playwright_scenario_count, 4);
  assert.match(apiPlan.playwright_grep, /shares externally, then opens and joins through canonical action flow/);
  assert.doesNotMatch(apiPlan.playwright_grep, /public directory renders anonymously/);
});

test("missing exact spec in a multi-project source selection cannot narrow the campaign", () => {
  const plan = planE2eAndSql({
    changedFiles: ["apps/web/src/app/api/actions/map/route.ts", "e2e/action-sharing.spec.ts"],
    activeE2eFiles: ["e2e/action-sharing.spec.ts"],
  });
  assert.equal(plan.playwright_test_files, "");
  assert.equal(plan.playwright_grep, "");
  assert.ok(plan.playwright_projects.includes("local public"));
});

test("shared action shell and chat sources schedule actual consuming projects", () => {
  const active = [
    "e2e/public-first-campaign.spec.ts",
    "e2e/formalities-interface.test.ts",
    "e2e/public-interactions-campaign-3a.spec.ts",
    "e2e/authenticated-campaign.spec.ts",
    "e2e/action-sharing.spec.ts",
    "e2e/route-reference-action-sharing.test.ts",
    "e2e/smoke-public.spec.ts",
    "e2e/security-authenticated-boundaries.test.ts",
  ];
  const action = planE2eAndSql({
    changedFiles: ["apps/web/src/components/actions/action-creation-shell.tsx"],
    activeE2eFiles: active,
  });
  for (const project of ["local public", "authenticated campaign", "action sharing"]) {
    assert.ok(action.playwright_projects.includes(project));
  }
  assert.ok(action.playwright_test_files.includes("e2e/route-reference-action-sharing.test.ts"));
  assert.ok(action.playwright_test_files.includes("e2e/public-first-campaign.spec.ts"));
  assert.equal(action.playwright_grep, "");
  const chat = planE2eAndSql({
    changedFiles: ["apps/web/src/app/api/chat/route.post-execution.ts"],
    activeE2eFiles: active,
  });
  assert.ok(chat.playwright_test_files.includes("e2e/action-sharing.spec.ts"));
  assert.ok(chat.playwright_test_files.includes("e2e/smoke-public.spec.ts"));
  assert.equal(chat.playwright_grep, "");
});

test("security boundary changes schedule refusal probes and common auth responses remain broad", () => {
  const active = ["e2e/security-boundaries.spec.ts", "e2e/smoke-public.spec.ts"];
  const plan = planE2eAndSql({
    changedFiles: ["apps/web/src/app/api/missions/route.ts"],
    activeE2eFiles: active,
  });
  assert.equal(plan.playwright_test_files, "e2e/security-boundaries.spec.ts");
  assert.equal(plan.playwright_grep, "");
  assert.equal(planE2eAndSql({ changedFiles: ["apps/web/src/lib/http/auth-responses.ts"] }).run_spogomi_integration, true);
  assert.equal(planE2eAndSql({ changedFiles: ["e2e/browser-validation-consent.mjs"] }).playwright_test_files, "");
});

test("authenticated security dependencies select the persistent boundary proof and admin triggers", () => {
  const active = ["e2e/security-authenticated-boundaries.test.ts", "e2e/action-sharing.spec.ts", "e2e/smoke-public.spec.ts", "e2e/authenticated-enterprise-organization.test.ts"];
  for (const source of [
    "apps/web/src/app/api/actions/route.ts",
    "apps/web/src/app/api/actions/[actionId]/route.ts",
    "apps/web/src/app/api/actions/[actionId]/cancel/route.ts",
    "apps/web/src/app/api/chat/route.ts",
    "apps/web/src/app/api/admin/organizations/route.ts",
    "apps/web/src/lib/authz.ts",
    "apps/web/src/lib/actions/permissions.ts",
  ]) {
    const plan = planE2eAndSql({ changedFiles: [source], activeE2eFiles: active });
    assert.ok(plan.e2e_should_run, `Expected security E2E for ${source}`);
    assert.ok(plan.playwright_projects.includes("security authenticated"), `Expected security project for ${source}`);
    if (source !== "apps/web/src/lib/authz.ts") {
      assert.ok(plan.playwright_test_files.includes("e2e/security-authenticated-boundaries.test.ts"), `Expected exact security proof for ${source}`);
    } else {
      assert.equal(plan.playwright_test_files, "", "Common authorization changes must retain broad project execution.");
    }
  }
  const workflow = fs.readFileSync(path.join(path.resolve(import.meta.dirname, "../.."), ".github/workflows/e2e-supabase.yml"), "utf8");
  const push = workflow.slice(workflow.indexOf("  push:"), workflow.indexOf("  pull_request:"));
  const pullRequest = workflow.slice(workflow.indexOf("  pull_request:"), workflow.indexOf("env:"));
  assert.ok(push.includes("apps/web/src/app/api/admin/**"));
  assert.ok(pullRequest.includes("apps/web/src/app/api/admin/**"));
});

test("runner plumbing keeps contract smokes targeted while cross-cutting setup remains broad", () => {
  const active = ["e2e/action-sharing.spec.ts", "e2e/smoke-public.spec.ts", "e2e/reports-public.test.ts"];
  const runnerPlan = planE2eAndSql({
    eventName: "push",
    changedFiles: ["e2e/run-github-actions-persistent.mjs"],
    activeE2eFiles: active,
  });
  assert.deepEqual(runnerPlan.playwright_test_files.split(",").sort(), [
    "e2e/action-sharing.spec.ts",
    "e2e/smoke-public.spec.ts",
  ]);
  assert.deepEqual(runnerPlan.playwright_projects.split(",").sort(), ["action sharing", "local public"]);

  const wiredRunnerPlan = planE2eAndSql({
    eventName: "push",
    changedFiles: ["e2e/run-github-actions-persistent.mjs", ".github/workflows/e2e-supabase.yml"],
    activeE2eFiles: active,
  });
  assert.deepEqual(wiredRunnerPlan.playwright_test_files.split(",").sort(), [
    "e2e/action-sharing.spec.ts",
    "e2e/smoke-public.spec.ts",
  ]);

  const workflowOnlyPlan = planE2eAndSql({
    eventName: "push",
    changedFiles: [".github/workflows/e2e-supabase.yml"],
    activeE2eFiles: active,
  });
  assert.equal(workflowOnlyPlan.playwright_test_files, "");
  assert.deepEqual(workflowOnlyPlan.playwright_projects.split(",").sort(), [...ALL_CI_E2E_PROJECTS].sort());

  const setupPlan = planE2eAndSql({
    eventName: "push",
    changedFiles: ["e2e/global.setup.ts"],
    activeE2eFiles: active,
  });
  assert.equal(setupPlan.playwright_test_files, "");
  assert.deepEqual(setupPlan.playwright_projects.split(",").sort(), [...ALL_CI_E2E_PROJECTS].sort());
});

test("persistent runner validates and forwards exact files and scenario filters", () => {
  const files = resolvePersistentTestFiles("e2e/public-first-campaign.spec.ts", ["local public"]);
  assert.deepEqual(files, ["e2e/public-first-campaign.spec.ts"]);
  assert.throws(() => resolvePersistentTestFiles("../secrets.test.ts", ["local public"]), /Unsupported or unmapped/);
  assert.throws(() => resolvePersistentTestFiles("e2e/action-sharing.spec.ts", ["local public"]), /Unsupported or unmapped/);
  assert.throws(() => resolvePersistentTestFiles("e2e/public-first-campaign.spec.ts,e2e/public-first-campaign.spec.ts", ["local public"]), /Duplicate/);

  const grep = "(?:public map renders anonymously|empty public map keeps the export unavailable)";
  assert.equal(resolvePersistentGrep(grep), grep);
  assert.throws(() => resolvePersistentGrep("("), /scenario selection is invalid/);
  assert.throws(() => resolvePersistentGrep(`${"a".repeat(4097)}`), /scenario selection is invalid/);
  assert.deepEqual(buildPersistentPlaywrightArgs({
    projects: ["local public"],
    testFiles: files,
    grep,
  }), ["test", "e2e/public-first-campaign.spec.ts", "--project=local public", "--grep", grep]);
  const playwrightConfig = fs.readFileSync(path.resolve(import.meta.dirname, "../../playwright.config.ts"), "utf8");
  assert.match(playwrightConfig, /name: "action sharing"[\s\S]{0,260}dependencies: \["global setup"\]/);
  assert.match(playwrightConfig, /name: "global setup"[\s\S]{0,140}teardown: "global teardown"/);
  const workflow = fs.readFileSync(path.resolve(import.meta.dirname, "../../.github/workflows/e2e-supabase.yml"), "utf8");
  assert.match(workflow, /PLAYWRIGHT_TEST_FILES:\s*\$\{\{ needs\.plan\.outputs\.playwright_test_files \}\}/);
  assert.match(workflow, /PLAYWRIGHT_GREP:\s*\$\{\{ needs\.plan\.outputs\.playwright_grep \}\}/);
  assert.match(workflow, /E2E_SUPABASE_START_DURATION_MS:/);
  assert.match(workflow, /E2E_BROWSER_INSTALL_DURATION_MS:/);
});

test("LEARN runtime dependencies select only public and authenticated LEARN projects without SQL", () => {
  const cases = [
    ["apps/web/src/app/learn/sentrainer/page.tsx", ["local public", "authenticated campaign"]],
    ["apps/web/src/app/learn/sentrainer/client.tsx", ["local public", "authenticated campaign"]],
    ["apps/web/src/components/learn/quiz/quiz-access-picker.tsx", ["local public", "authenticated campaign"]],
    ["apps/web/src/lib/learning/quiz/quiz-entry-state.ts", ["local public", "authenticated campaign"]],
    ["apps/web/src/app/learn/comprendre/page.tsx", ["local public"]],
    ["apps/web/src/components/learn/learn-practice-theme-tabs.tsx", ["local public"]],
    ["apps/web/src/lib/learning/policies/environmental-policy-registry.ts", ["local public"]],
    ["apps/web/src/data/content/giec-reports.ts", ["local public"]],
    ["apps/web/src/lib/gamification/progression/impact-proxy-config.ts", ["local public"]],
    ["apps/web/src/components/ui/site-preferences-provider.tsx", ["local public", "authenticated campaign"]],
  ];

  for (const [file, expectedProjects] of cases) {
    for (const eventName of ["push", "pull_request"]) {
      const plan = planE2eAndSql({ eventName, changedFiles: [file] });
      assert.equal(plan.e2e_should_run, true, `${eventName} should select E2E for ${file}`);
      assert.equal(plan.run_persistent_e2e, true, `${eventName} should use the persistent E2E lane for ${file}`);
      assert.deepEqual(plan.playwright_projects.split(","), expectedProjects, `${eventName} projects for ${file}`);
      assert.equal(plan.sql_should_run, false, `${eventName} must not select SQL for ${file}`);
    }
  }

  const sourceTest = planE2eAndSql({ changedFiles: ["apps/web/src/app/learn/sentrainer/page.test.tsx"] });
  assert.equal(sourceTest.e2e_should_run, false, "a Web unit test change must not select browser E2E");
});

test("methodology runtime dependencies select the public methodology E2E without SQL", () => {
  const cases = [
    "apps/web/src/components/sections/rubriques/methodologie-page-navigation.tsx",
    "apps/web/src/components/sections/rubriques/methodologie-page-composition.tsx",
    "apps/web/src/components/sections/rubriques/methodologie-route-foundations.tsx",
    "apps/web/src/components/ui/cookie-consent-banner.tsx",
    "apps/web/src/styles/methodologie.css",
  ];

  for (const file of cases) {
    for (const eventName of ["push", "pull_request"]) {
      const plan = planE2eAndSql({ eventName, changedFiles: [file] });
      assert.equal(plan.e2e_should_run, true, `${eventName} should select methodology E2E for ${file}`);
      assert.equal(plan.run_persistent_e2e, true, `${eventName} should use the public E2E lane for ${file}`);
      assert.equal(plan.playwright_projects, "local public");
      assert.equal(plan.sql_should_run, false, `${eventName} must not select SQL for ${file}`);
    }
  }
});

test("local SQL contract change selects only that SQL proof without triggering E2E", () => {
  const plan = planE2eAndSql({
    eventName: "push",
    validationMode: "DEVELOPMENT",
    changedFiles: ["apps/web/supabase/tests/reports-persistent-contract.sql"],
  });

  assert.equal(plan.e2e_should_run, false);
  assert.equal(plan.sql_should_run, true);
  assert.equal(plan.sql_proof_targets, "apps/web/supabase/tests/reports-persistent-contract.sql");
  assert.equal(plan.validate_all_sql, false);
});

test("unmapped migration change remains conservative", () => {
  const plan = planE2eAndSql({
    eventName: "push",
    validationMode: "DEVELOPMENT",
    changedFiles: ["apps/web/supabase/migrations/20261125000005_fix.sql"],
  });

  assert.equal(plan.e2e_should_run, true);
  assert.equal(plan.run_spogomi_integration, true);
  assert.equal(plan.run_persistent_e2e, true);
  assert.equal(plan.sql_should_run, true);
  assert.equal(plan.sql_proof_targets, "");
  assert.equal(plan.validate_all_sql, true);
});

test("risk-classified ordinary migrations skip PostgreSQL replay and sensitive migrations select catalog proofs", () => {
  const migration = "apps/web/supabase/migrations/20261130000001_public_map_notes_projection.sql";
  const analyses = readLocalMigrations();
  const mapAnalysis = analyses.find((analysis) => migration.endsWith(analysis.file));
  assert.equal(mapAnalysis.riskClass, "SENSITIVE");
  const canonicalProofPlan = resolveSqlProofPlan([mapAnalysis]);
  assert.deepEqual(canonicalProofPlan.missingTargets, []);
  assert.deepEqual(canonicalProofPlan.requiredTargets, proofFilesForMigration(mapAnalysis).sort());
  const mapPlan = planE2eAndSql({
    eventName: "push",
    changedFiles: [migration],
    migrationRiskByFile: { [migration]: mapAnalysis.riskClass },
    migrationProofFilesByFile: { [migration]: proofFilesForMigration(mapAnalysis) },
  });
  assert.equal(mapPlan.sql_should_run, true);
  assert.equal(mapPlan.validate_all_sql, false);
  assert.deepEqual(mapPlan.sql_proof_targets.split(",").sort(), [
    "apps/web/supabase/tests/action-event-timezones-integrity.pgtap.sql",
    "apps/web/supabase/tests/action-statistical-public-views.pgtap.sql",
  ]);
  assert.equal(mapPlan.e2e_should_run, false);

  const ordinary = "apps/web/supabase/migrations/20260420000007_performance_indexes.sql";
  const ordinaryAnalysis = analyses.find((analysis) => ordinary.endsWith(analysis.file));
  assert.equal(ordinaryAnalysis.riskClass, "ORDINARY");
  const ordinaryPlan = planE2eAndSql({
    eventName: "push",
    changedFiles: [ordinary],
    migrationRiskByFile: { [ordinary]: ordinaryAnalysis.riskClass },
    migrationProofFilesByFile: { [ordinary]: proofFilesForMigration(ordinaryAnalysis) },
  });
  assert.equal(ordinaryPlan.sql_should_run, false);
  assert.equal(ordinaryPlan.validate_all_sql, false);
  assert.equal(ordinaryPlan.e2e_should_run, false);
});

test("equipment authorization migration selects its behavioral and two-session PostgreSQL proofs", () => {
  const migration = "apps/web/supabase/migrations/20261204000002_action_equipment_transactional_authorization.sql";
  const analyses = readLocalMigrations();
  const analysis = analyses.find((entry) => migration.endsWith(entry.file));
  assert.ok(analysis);
  assert.equal(analysis.riskClass, "SENSITIVE");
  const proofPlan = resolveSqlProofPlan([analysis]);
  assert.deepEqual(proofPlan.missingTargets, []);
  assert.deepEqual(proofPlan.requiredTargets, [
    "apps/web/supabase/tests/action-equipment-needs.pgtap.sql",
    "e2e/action-equipment-needs-concurrency.mjs",
  ]);
  const plan = planE2eAndSql({
    eventName: "push",
    changedFiles: [migration],
    migrationRiskByFile: { [migration]: analysis.riskClass },
    migrationProofFilesByFile: { [migration]: proofPlan.requiredTargets },
  });
  assert.equal(plan.sql_should_run, true);
  assert.equal(plan.validate_all_sql, false);
  assert.deepEqual(plan.sql_proof_targets.split(",").sort(), proofPlan.requiredTargets);
});

test("enterprise organization migrations select only their PostgreSQL contract in DEVELOPMENT", () => {
  const plan = planE2eAndSql({
    eventName: "push",
    validationMode: "DEVELOPMENT",
    changedFiles: [
      "apps/web/supabase/migrations/20261128000005_enterprise_member_aggregate_report_scope.sql",
    ],
  });

  assert.equal(plan.e2e_should_run, false);
  assert.equal(plan.run_spogomi_integration, false);
  assert.equal(plan.sql_should_run, true);
  assert.equal(plan.sql_proof_targets, "apps/web/supabase/tests/enterprise-organization-foundation.pgtap.sql");
  assert.equal(plan.validate_all_sql, false);
});

test("internal organization migrations select internal, Actions, public projection, and authenticated E2E proofs", () => {
  const plan = planE2eAndSql({
    eventName: "push",
    validationMode: "DEVELOPMENT",
    changedFiles: [
      "apps/web/supabase/migrations/20261129150000_internal_organization_action_access.sql",
      "apps/web/supabase/migrations/20261129170000_protect_linked_action_organizer_identity.sql",
      "apps/web/supabase/migrations/20261129160000_reconcile_brigade_verte_historical_actions.sql",
    ],
  });

  assert.equal(plan.e2e_should_run, true);
  assert.equal(plan.run_spogomi_integration, false);
  assert.equal(plan.run_persistent_e2e, true);
  assert.deepEqual(plan.playwright_projects.split(",").sort(), [
    "action sharing",
    "enterprise organization",
    "local public",
  ]);
  assert.equal(plan.sql_should_run, true);
  assert.equal(plan.validate_all_sql, false);
  assert.deepEqual(plan.sql_proof_targets.split(",").sort(), [
    "apps/web/supabase/tests/action-event-timezones-integrity.pgtap.sql",
    "apps/web/supabase/tests/action-needs-contract.pgtap.sql",
    "apps/web/supabase/tests/action-statistical-public-views.pgtap.sql",
    "apps/web/supabase/tests/enterprise-action-lifecycle-behavior.pgtap.sql",
    "apps/web/supabase/tests/enterprise-internal-action-access.pgtap.sql",
    "apps/web/supabase/tests/brigade-verte-historical-reconciliation.pgtap.sql",
    "apps/web/supabase/tests/public-action-map-reconstruction-projection.pgtap.sql",
    "e2e/action-reconciliation-concurrency.mjs",
    "e2e/enterprise-internal-action-concurrency.mjs",
  ].sort());
  assert.ok(!plan.sql_proof_targets.includes("enterprise-organization-foundation.pgtap.sql"));
});

test("internal access migration selects only internal consumers without a foreign Brigade Verte migration", () => {
  const plan = planE2eAndSql({
    eventName: "push",
    validationMode: "DEVELOPMENT",
    changedFiles: [
      "apps/web/supabase/migrations/20261129150000_internal_organization_action_access.sql",
      "apps/web/supabase/migrations/20261129170000_protect_linked_action_organizer_identity.sql",
    ],
  });

  assert.equal(plan.sql_should_run, true);
  assert.equal(plan.validate_all_sql, false);
  assert.ok(plan.sql_proof_targets.includes("enterprise-internal-action-access.pgtap.sql"));
  assert.ok(plan.sql_proof_targets.includes("action-needs-contract.pgtap.sql"));
  assert.ok(plan.sql_proof_targets.includes("action-statistical-public-views.pgtap.sql"));
  assert.ok(plan.sql_proof_targets.includes("public-action-map-reconstruction-projection.pgtap.sql"));
  assert.ok(!plan.sql_proof_targets.includes("brigade-verte-historical-reconciliation.pgtap.sql"));
});

test("isolated SPOGOMI migration selects only domain SQL contracts", () => {
  const plan = planE2eAndSql({
    changedFiles: ["apps/web/supabase/migrations/20261128000001_spogomi_event_scoped_reviewer_grants.sql"],
  });
  assert.equal(plan.e2e_should_run, false);
  assert.equal(plan.run_spogomi_integration, false);
  assert.equal(plan.run_persistent_e2e, false);
  assert.equal(plan.sql_should_run, true);
  assert.equal(plan.validate_all_sql, false);
  assert.ok(plan.sql_proof_targets.includes("spogomi-team-referees.sql"));
  assert.ok(plan.sql_proof_targets.includes("spogomi-referee-qualification.sql"));
  assert.equal(plan.sql_proof_targets.split(",").length, 2);
  assert.ok(plan.sql_proof_targets.split(",").every((target) => target.includes("spogomi-")));
});

test("mixed-division replay pgTAP is selected directly and through its migration", () => {
  const replayProof = "apps/web/supabase/tests/spogomi-mixed-division-replay.pgtap.sql";
  const direct = planE2eAndSql({ changedFiles: [replayProof] });
  assert.equal(direct.sql_should_run, true);
  assert.equal(direct.sql_proof_targets, replayProof);

  const migration = planE2eAndSql({
    eventName: "push",
    validationMode: "DEVELOPMENT",
    changedFiles: ["apps/web/supabase/migrations/20261219000002_spogomi_division_composition_scope.sql"],
  });
  assert.equal(migration.sql_should_run, true);
  assert.ok(migration.sql_proof_targets.split(",").includes(replayProof));
});

test("FULL validation mode or schedule runs the complete campaign", () => {
  for (const input of [
    { eventName: "workflow_dispatch", validationMode: "FULL", changedFiles: ["README.md"] },
    { eventName: "workflow_dispatch", validationMode: "RELEASE", changedFiles: ["README.md"] },
    { eventName: "schedule", validationMode: "DEVELOPMENT", changedFiles: [] },
  ]) {
    const plan = planE2eAndSql(input);
    assert.equal(plan.e2e_should_run, true);
    assert.equal(plan.run_spogomi_integration, true);
    assert.equal(plan.run_spogomi_business_tests, true);
    assert.equal(plan.run_persistent_e2e, true);
    assert.equal(plan.run_browser_compatibility, true);
    assert.deepEqual(
      plan.playwright_projects.split(",").slice(-FULL_COMPATIBILITY_PROJECTS.length),
      FULL_COMPATIBILITY_PROJECTS,
    );
    assert.equal(plan.playwright_projects.split(",").includes("compat chromium"), false);
    assert.equal(plan.playwright_test_files, "");
    assert.equal(plan.playwright_grep, "");
    assert.equal(plan.sql_should_run, true);
    assert.equal(plan.sql_proof_targets, "");
    assert.equal(plan.validate_all_sql, true);
  }
});

test("DEVELOPMENT plans do not add the full Firefox/WebKit compatibility campaign", () => {
  const targeted = planE2eAndSql({
    eventName: "push",
    validationMode: "DEVELOPMENT",
    changedFiles: ["e2e/annuaire-public-cleanliness.test.ts"],
  });
  const uncertain = planE2eAndSql({
    eventName: "push",
    validationMode: "DEVELOPMENT",
    changedFiles: [],
    scopeUncertain: true,
  });

  assert.equal(targeted.run_browser_compatibility, false);
  assert.equal(uncertain.run_browser_compatibility, false);
  assert.ok(!targeted.playwright_projects.includes("compat firefox"));
  assert.ok(!uncertain.playwright_projects.includes("compat webkit"));
});

test("persistent E2E runner accepts only cataloged full compatibility project names", () => {
  assert.deepEqual(resolvePersistentProjects("compat firefox,compat webkit"), [
    "compat firefox",
    "compat webkit",
  ]);
  assert.throws(() => resolvePersistentProjects("compat chromium"), /Unsupported Playwright project/);
});

test("signalements API, route-reference-action-sharing spec, bootstrap infra, and uncertain scope select safely", () => {
  const signalementPlan = planE2eAndSql({
    changedFiles: ["apps/web/src/app/api/signalements/me/route.ts"],
  });
  assert.equal(signalementPlan.e2e_should_run, true);
  assert.equal(signalementPlan.playwright_projects, "signalement campaign 2");

  const routeRefPlan = planE2eAndSql({
    changedFiles: ["e2e/route-reference-action-sharing.test.ts"],
  });
  assert.equal(routeRefPlan.e2e_should_run, true);
  assert.equal(routeRefPlan.playwright_projects, "action sharing");

  const bootstrapPlan = planE2eAndSql({
    changedFiles: ["scripts/ci/start-supabase-ephemeral.sh"],
  });
  assert.equal(bootstrapPlan.e2e_should_run, true);
  assert.equal(bootstrapPlan.run_spogomi_integration, true);
  assert.equal(bootstrapPlan.run_persistent_e2e, true);
  assert.equal(bootstrapPlan.sql_should_run, true);

  const uncertainPlan = planE2eAndSql({
    eventName: "push",
    changedFiles: [],
    scopeUncertain: true,
  });
  assert.equal(uncertainPlan.e2e_should_run, true);
  assert.equal(uncertainPlan.sql_should_run, true);
  assert.equal(uncertainPlan.reason, "uncertain-scope-conservative");

  const annuairePlan = planE2eAndSql({
    changedFiles: ["e2e/annuaire-public-cleanliness.test.ts"],
  });
  assert.equal(annuairePlan.e2e_should_run, true);
  assert.equal(annuairePlan.playwright_projects, "local public");

  const authPlan = planE2eAndSql({
    changedFiles: ["apps/web/src/lib/auth/session.ts"],
  });
  assert.equal(authPlan.e2e_should_run, true);
  assert.equal(authPlan.run_spogomi_integration, true);
});

test("every active E2E spec on disk is classified and mixed commits never skip unmapped specs", () => {
  const root = path.resolve(import.meta.dirname, "../..");
  const e2eFiles = listE2eSpecsRecursively(path.join(root, "e2e"));

  for (const file of e2eFiles) {
    const matched = matchCiProjectsForFile(file);
    assert.ok(
      matched.length > 0 || isLocalOnlyE2eSpec(file),
      `Unclassified E2E spec on disk: ${file}`,
    );
  }

  assert.deepEqual(matchCiProjectsForFile("e2e/learn-sentrainer-authenticated.spec.ts"), ["authenticated campaign"]);
  assert.equal(
    CI_EXECUTABLE_PROJECTS.find((project) => project.name === "authenticated campaign")?.requiresAuth,
    true,
    "LEARN-2 must remain in an authenticated CI project",
  );
  assert.equal(
    planE2eAndSql({ changedFiles: ["e2e/learn-sentrainer-authenticated.spec.ts"] }).playwright_projects,
    "authenticated campaign",
    "LEARN-2 must be selected when its authenticated spec changes",
  );
  assert.deepEqual(matchCiProjectsForFile("e2e/learn-vulgarisation-browser.spec.ts"), ["local public"]);

  const mixedPlan = planE2eAndSql({
    changedFiles: ["e2e/action-sharing.spec.ts", "e2e/unmapped-new-scenario.spec.ts"],
  });
  assert.deepEqual(mixedPlan.playwright_projects.split(",").sort(), [...ALL_CI_E2E_PROJECTS].sort());
  assert.equal(mixedPlan.unmapped_e2e_files, "e2e/unmapped-new-scenario.spec.ts");

  const organizationPlan = planE2eAndSql({
    changedFiles: ["e2e/authenticated-enterprise-organization.test.ts"],
  });
  assert.equal(organizationPlan.run_persistent_e2e, true);
  assert.ok(organizationPlan.playwright_projects.split(",").includes("enterprise organization"));

  const fullPlan = planE2eAndSql({ eventName: "workflow_dispatch", validationMode: "FULL" });
  for (const required of ["local public", "settings authenticated", "homepage chromium"]) {
    assert.ok(fullPlan.playwright_projects.split(",").includes(required), `FULL missing ${required}`);
  }

  const workflow = fs.readFileSync(path.join(root, ".github/workflows/e2e-supabase.yml"), "utf8");
  const sqlWorkflow = fs.readFileSync(path.join(root, ".github/workflows/supabase-sql-proof.yml"), "utf8");
  const pushSection = workflow.slice(workflow.indexOf("  push:"), workflow.indexOf("  pull_request:"));
  const prSection = workflow.slice(workflow.indexOf("  pull_request:"), workflow.indexOf("env:"));

  for (const trigger of [
    "e2e/*.spec.ts",
    "e2e/*.test.ts",
    "scripts/ci/e2e-project-catalog.mjs",
    "apps/web/src/lib/spogomi/**",
    "apps/web/src/app/api/spogomi/**",
    "apps/web/src/app/api/gamification/spogomi/**",
    "apps/web/src/components/spogomi/**",
    "apps/web/src/app/(app)/spogomi/**",
    "apps/web/src/app/(app)/dashboard/spogomi/**",
    "apps/web/src/lib/auth/**",
    "apps/web/src/components/auth/**",
    "apps/web/src/app/(auth)/**",
    "apps/web/src/lib/profiles*",
    "apps/web/src/lib/partners/**",
    "apps/web/src/components/sections/rubriques/annuaire/**",
    "apps/web/src/app/learn/comprendre/**",
    "apps/web/src/app/learn/sentrainer/**",
    "apps/web/src/components/learn/**",
    "apps/web/src/lib/learning/**",
    "apps/web/src/data/content/giec-reports*",
    "apps/web/src/data/content/sustainable-goals*",
    "apps/web/src/lib/gamification/progression/impact-proxy-config*",
    "apps/web/src/components/ui/site-preferences-provider*",
    "apps/web/src/app/(app)/actions/map/**",
    "apps/web/src/app/(app)/actions/new/**",
    "apps/web/src/app/(app)/signalement/**",
    "apps/web/src/app/api/admin/codex-usage/**",
    "apps/web/src/app/api/chat/**",
    "apps/web/src/app/api/email/test/**",
    "apps/web/src/app/api/funding/**",
    "apps/web/src/app/api/gamification/**",
    "apps/web/src/app/api/missions/**",
    "apps/web/src/app/api/send/**",
    "apps/web/src/components/actions/action-creation-*",
    "apps/web/src/components/actions/action-creation-legal-panel*",
    "apps/web/src/components/actions/action-declaration/**",
    "apps/web/src/components/actions/action-formalities-*",
    "apps/web/src/components/actions/use-action-creation-*",
    "apps/web/src/components/chat/**",
    "apps/web/src/components/map/**",
    "apps/web/src/components/sections/rubriques/funding-section*",
    "apps/web/src/components/sections/rubriques/gamification/**",
    "apps/web/src/components/sections/rubriques/open-data-*",
    "apps/web/src/components/sections/rubriques/use-funding-public-summary*",
    "apps/web/src/lib/chat/**",
    "apps/web/src/lib/data/map-records*",
    "apps/web/src/lib/funding/**",
    "apps/web/src/lib/http/auth-responses.ts",
    "apps/web/src/lib/maps/**",
    "apps/web/src/styles/maps.css",
    "e2e/browser-validation-consent.mjs",
    "e2e/clerk-environment.mjs",
    "e2e/clerk-lifecycle.mjs",
    "e2e/worker-clerk-identity.mjs",
  ]) {
    assert.ok(pushSection.includes(trigger), `e2e-supabase.yml push.paths missing trigger: ${trigger}`);
    assert.ok(prSection.includes(trigger), `e2e-supabase.yml pull_request.paths missing trigger: ${trigger}`);
  }
  assert.equal(sqlWorkflow.includes("scripts/ci/e2e-project-catalog.mjs"), false, "catalog changes must not trigger SQL proof");
});

test("catalog changes, separated domain projects, PR SHA digest, and Playwright alignment stay consistent", () => {
  const root = path.resolve(import.meta.dirname, "../..");
  const catalogPlan = planE2eAndSql({
    eventName: "pull_request",
    changedFiles: ["scripts/ci/e2e-project-catalog.mjs"],
    activeE2eFiles: ["e2e/action-sharing.spec.ts", "e2e/smoke-public.spec.ts"],
  });
  assert.equal(catalogPlan.e2e_should_run, true);
  assert.equal(catalogPlan.run_persistent_e2e, true);
  assert.deepEqual(catalogPlan.playwright_test_files.split(",").sort(), [
    "e2e/action-sharing.spec.ts",
    "e2e/smoke-public.spec.ts",
  ]);
  assert.deepEqual(catalogPlan.playwright_projects.split(",").sort(), ["action sharing", "local public"]);
  assert.equal(catalogPlan.sql_should_run, false);

  for (const spogomiFile of [
    "apps/web/src/components/spogomi/spogomi-event-cockpit.tsx",
    "apps/web/src/app/(app)/spogomi/[eventSlug]/espace/page.tsx",
    "apps/web/src/app/(app)/dashboard/spogomi/page.tsx",
    "apps/web/src/app/api/gamification/spogomi/collection/route.ts",
  ]) {
    const plan = planE2eAndSql({ changedFiles: [spogomiFile] });
    assert.equal(plan.e2e_should_run, true, `Expected E2E to run for ${spogomiFile}`);
    assert.equal(plan.run_spogomi_integration, true, `Expected SPOGOMI integration for ${spogomiFile}`);
    assert.ok(
      plan.playwright_projects.split(",").includes("spogomi authenticated"),
      `Expected SPOGOMI authenticated project for ${spogomiFile}`,
    );
    assert.equal(plan.playwright_projects.split(",").includes("enterprise organization"), false);
  }

  const enterprisePlan = planE2eAndSql({ changedFiles: ["apps/web/src/app/api/organizations/members/route.ts"] });
  assert.equal(enterprisePlan.playwright_projects, "enterprise organization");
  assert.equal(enterprisePlan.run_spogomi_integration, false);

  const enterpriseComponentTestPlan = planE2eAndSql({
    changedFiles: ["apps/web/src/components/pilotage/enterprise-organization-workspace.test.tsx"],
  });
  assert.equal(enterpriseComponentTestPlan.e2e_should_run, false);

  const publicSpogomiPlan = planE2eAndSql({ changedFiles: ["e2e/spogomi-navigation.spec.ts"] });
  assert.equal(publicSpogomiPlan.playwright_projects, "spogomi public");
  assert.equal(publicSpogomiPlan.run_spogomi_integration, false);

  assert.equal(
    resolveCandidateSha({
      eventName: "pull_request",
      eventSha: "merge-commit-sha",
      prHeadSha: "pr-head-sha",
      githubSha: "merge-commit-sha",
    }),
    "pr-head-sha",
  );
  assert.equal(
    resolveCandidateSha({
      eventName: "push",
      eventSha: "push-sha",
      prHeadSha: "",
      githubSha: "push-sha",
    }),
    "push-sha",
  );

  // Parse Playwright projects and verify every CI-cataloged spec matches its Playwright project testMatch.
  const pwConfigSource = fs.readFileSync(path.join(root, "playwright.config.ts"), "utf8");
  const pwProjects = new Map();
  const projectBlockRegex = /\{\s*name:\s*"([^"]+)",\s*testMatch:\s*(\/[^\r\n]+\/[gimsuy]*),/g;
  for (const match of pwConfigSource.matchAll(projectBlockRegex)) {
    const [, name, literal] = match;
    const lastSlash = literal.lastIndexOf("/");
    const regex = new RegExp(literal.slice(1, lastSlash), literal.slice(lastSlash + 1));
    pwProjects.set(name, regex);
  }

  const e2eFiles = listE2eSpecsRecursively(path.join(root, "e2e"));

  for (const project of CI_EXECUTABLE_PROJECTS) {
    const pwTestMatch = pwProjects.get(project.name);
    assert.ok(pwTestMatch, `playwright.config.ts missing CI project: ${project.name}`);
    const catalogMatched = e2eFiles.filter((file) => project.specPatterns.some((pattern) => pattern.test(file)));
    const pwMatched = e2eFiles.filter((file) => pwTestMatch.test(file));
    assert.deepEqual(
      pwMatched.sort(),
      catalogMatched.sort(),
      `Playwright project "${project.name}" testMatch diverges from e2e-project-catalog.mjs`,
    );
  }

  const expectedCompatibilitySpecs = [
    "e2e/homepage-reveal.spec.ts",
    "e2e/pdf-export-browser-report.test.ts",
    "e2e/public-first-campaign.spec.ts",
    "e2e/public-interactions-campaign-3a.spec.ts",
    "e2e/reports-public.test.ts",
    "e2e/smoke-public.spec.ts",
  ];
  for (const name of FULL_COMPATIBILITY_PROJECTS) {
    const testMatch = pwProjects.get(name);
    assert.ok(testMatch, `playwright.config.ts missing literal compatibility project: ${name}`);
    assert.deepEqual(
      e2eFiles.filter((file) => testMatch.test(file)).sort(),
      expectedCompatibilitySpecs,
      `${name} must run the same curated cross-browser suite`,
    );
  }

  // Every spec matched by non-CI Playwright projects must still be explicitly accounted for.
  const ciSet = new Set(ALL_CI_E2E_PROJECTS);
  for (const [name, pwTestMatch] of pwProjects.entries()) {
    if (ciSet.has(name) || name === "global setup" || name === "global teardown") continue;
    const matchedFiles = e2eFiles.filter((file) => pwTestMatch.test(file));
    for (const file of matchedFiles) {
      assert.ok(
        matchCiProjectsForFile(file).length > 0 || isLocalOnlyE2eSpec(file),
        `Playwright project "${name}" matches ${file} which is omitted from CI catalog and LOCAL_ONLY_E2E_SPECS`,
      );
    }
  }

  const runnerSource = fs.readFileSync(path.join(root, "e2e/run-github-actions-persistent.mjs"), "utf8");
  assert.ok(runnerSource.includes("UNMAPPED_E2E_FILES"), "persistent runner must enforce UNMAPPED_E2E_FILES coverage");
});

test("Clerk gamification acceptance runs in the ephemeral persistent E2E lane", () => {
  const spec = "e2e/dashboard-clerk-validation.test.ts";
  const file = "apps/web/src/proxy.ts";

  assert.deepEqual(matchCiProjectsForFile(spec), ["gamification clerk acceptance"]);
  assert.equal(isLocalOnlyE2eSpec(spec), false);

  for (const eventName of ["push", "pull_request"]) {
    const plan = planE2eAndSql({ eventName, changedFiles: [spec, file] });
    assert.equal(plan.run_persistent_e2e, true, `${eventName} must run authenticated gamification checks`);
    assert.equal(plan.playwright_projects.includes("gamification clerk acceptance"), true);
  }

  const manual = planE2eAndSql({
    eventName: "workflow_dispatch",
    validationMode: "DEVELOPMENT",
    changedFiles: [],
    activeE2eFiles: [spec],
    targetE2eFiles: [spec],
  });
  assert.equal(manual.run_persistent_e2e, true);
  assert.equal(manual.playwright_projects, "gamification clerk acceptance");
  assert.equal(manual.sql_should_run, false);
});

test("visual regression pilot remains local-only and does not schedule persistent E2E or SQL", () => {
  const spec = "e2e/visual-regression-primitives.spec.ts";
  assert.equal(isLocalOnlyE2eSpec(spec), true);
  assert.deepEqual(matchCiProjectsForFile(spec), []);

  const plan = planE2eAndSql({ changedFiles: [spec] });
  assert.equal(plan.e2e_should_run, false);
  assert.equal(plan.run_persistent_e2e, false);
  assert.equal(plan.sql_should_run, false);
  assert.equal(plan.unmapped_e2e_files, "");
});

test("persistent lane validates Clerk before setup and avoids unconditional Playwright discovery", () => {
  const root = path.resolve(import.meta.dirname, "../..");
  const workflow = fs.readFileSync(path.join(root, ".github/workflows/e2e-supabase.yml"), "utf8");
  assert.equal(workflow.includes("cancel-in-progress: false"), true);
  assert.ok(
    workflow.indexOf("Validate Clerk Development credentials before environment setup") <
      workflow.indexOf("Start ephemeral Supabase"),
  );
  assert.equal(workflow.includes("Verify persistent Playwright projects are listable"), false);
  assert.ok(workflow.includes("timeout-minutes: 60"), "persistent FULL/RELEASE lane must leave bounded headroom for the browser matrix");
  assert.ok(workflow.includes("run_browser_compatibility: ${{ steps.select.outputs.run_browser_compatibility }}"));
  assert.ok(workflow.includes("browsers+=(firefox webkit)"));
  assert.ok(workflow.includes("playwright install-deps \"${browsers[@]}\""));
  assert.match(workflow, /run_spogomi_browser == 'true'.*playwright_cache/s);
  assert.ok(workflow.includes("Portable script contracts (${{ matrix.os }})"));
  for (const os of ["windows-latest", "ubuntu-latest", "macos-latest"]) {
    assert.ok(workflow.includes(os), `portable script matrix missing ${os}`);
  }
  assert.ok(workflow.includes("npm run test:portable:scripts"));
  assert.ok(workflow.includes("audit:repository-tree:self-test"));
});

test("settings authenticated and homepage chromium dependencies trigger catalog, selector, and workflows", () => {
  const root = path.resolve(import.meta.dirname, "../..");
  const workflow = fs.readFileSync(path.join(root, ".github/workflows/e2e-supabase.yml"), "utf8");
  const pushSection = workflow.slice(workflow.indexOf("  push:"), workflow.indexOf("  pull_request:"));
  const prSection = workflow.slice(workflow.indexOf("  pull_request:"), workflow.indexOf("env:"));

  const settingsPlan = planE2eAndSql({
    changedFiles: ["apps/web/src/app/reglages/page.tsx"],
  });
  assert.equal(settingsPlan.e2e_should_run, true);
  assert.equal(settingsPlan.playwright_projects, "settings authenticated");

  const accountPlan = planE2eAndSql({
    changedFiles: ["apps/web/src/components/account/account-settings-editor.tsx"],
  });
  assert.equal(accountPlan.e2e_should_run, true);
  assert.equal(accountPlan.playwright_projects, "settings authenticated");

  for (const settingsApiFile of [
    "apps/web/src/app/api/users/profile/display-name-mode/route.ts",
    "apps/web/src/app/api/account/age-band/route.ts",
  ]) {
    const plan = planE2eAndSql({ changedFiles: [settingsApiFile] });
    assert.equal(plan.e2e_should_run, true, `Expected settings E2E for ${settingsApiFile}`);
    assert.equal(plan.playwright_projects, "settings authenticated");
  }

  for (const reportsFile of [
    "apps/web/src/app/(app)/reports/page.tsx",
    "apps/web/src/components/reports/reports-files.tsx",
    "apps/web/src/app/api/reports/generations/route.ts",
    "apps/web/src/lib/reports/single-action-report.ts",
  ]) {
    const plan = planE2eAndSql({ changedFiles: [reportsFile] });
    assert.equal(plan.e2e_should_run, true, `Expected reports E2E for ${reportsFile}`);
    assert.equal(plan.playwright_projects, (reportsFile.startsWith("apps/web/src/app/api/reports/") || reportsFile.startsWith("apps/web/src/lib/reports/"))
      ? "reports authenticated,security authenticated"
      : "reports authenticated");
  }

  for (const homepageFile of [
    "apps/web/src/app/page.tsx",
    "apps/web/src/app/api/homepage/activity/route.ts",
    "apps/web/src/components/accueil/accueil-community-credibility.tsx",
    "apps/web/src/lib/accueil/data.ts",
  ]) {
    const plan = planE2eAndSql({ changedFiles: [homepageFile] });
    assert.equal(plan.e2e_should_run, true, `Expected homepage E2E for ${homepageFile}`);
    assert.equal(plan.playwright_projects, "homepage chromium");
  }

  for (const trigger of [
    "apps/web/src/app/reglages/**",
    "apps/web/src/components/account/**",
    "apps/web/src/app/api/users/profile/**",
    "apps/web/src/app/api/account/age-band/**",
    "apps/web/src/app/(app)/reports/**",
    "apps/web/src/components/reports/**",
    "apps/web/src/app/api/reports/**",
    "apps/web/src/lib/reports/**",
    "apps/web/src/app/page.tsx",
    "apps/web/src/app/api/homepage/**",
    "apps/web/src/components/accueil/**",
    "apps/web/src/lib/accueil/**",
    "scripts/dev/**",
    "scripts/ci/**",
    ".githooks/**",
    "e2e/**/*.spec.ts",
    "e2e/**/*.test.ts",
    "package.json",
  ]) {
    assert.ok(pushSection.includes(trigger), `push.paths missing ${trigger}`);
    assert.ok(prSection.includes(trigger), `pull_request.paths missing ${trigger}`);
  }
  for (const enterpriseTrigger of [
    "apps/web/src/app/api/organizations/**",
    "apps/web/src/app/api/admin/organizations/**",
    "apps/web/src/lib/organizations/**",
    "apps/web/src/components/pilotage/enterprise-organization-workspace*",
    "apps/web/src/app/(app)/sponsor-portal/page.tsx",
  ]) {
    assert.ok(pushSection.includes(enterpriseTrigger), `e2e-supabase.yml push.paths missing enterprise trigger: ${enterpriseTrigger}`);
    assert.ok(prSection.includes(enterpriseTrigger), `e2e-supabase.yml pull_request.paths missing enterprise trigger: ${enterpriseTrigger}`);
  }
});

test("root package.json and scripts/dev/ trigger shared E2E infra and contribute to content digest", () => {
  for (const sharedFile of ["package.json", "scripts/dev/dev-with-fallback-port.mjs"]) {
    const plan = planE2eAndSql({ changedFiles: [sharedFile] });
    assert.equal(plan.e2e_should_run, true, `Expected E2E for ${sharedFile}`);
    assert.deepEqual(plan.playwright_projects.split(",").sort(), [...ALL_CI_E2E_PROJECTS].sort());
  }

  const headDigest = computeContentDigest("HEAD");
  assert.notEqual(headDigest, "UNAVAILABLE");
  assert.match(headDigest, /^[0-9a-f]{64}$/);
  const activeSpecs = listActiveCandidateE2eFiles("HEAD");
  assert.ok(activeSpecs.includes("e2e/homepage-reveal.spec.ts"));
  assert.throws(
    () => listActiveCandidateE2eFiles(""),
    /candidateSha is required/,
  );
  assert.throws(
    () => listActiveCandidateE2eFiles("0000000000000000000000000000000000000000"),
    /Failed to list active E2E files/,
  );
});

test("FULL and uncertain plans detect active unmapped E2E specs including subdirs while ignoring deleted specs", async () => {
  const activeWithSubdir = [
    "e2e/action-sharing.spec.ts",
    "e2e/nested/new-uncatalogued.spec.ts",
  ];
  const fullPlan = planE2eAndSql({
    eventName: "workflow_dispatch",
    validationMode: "FULL",
    activeE2eFiles: activeWithSubdir,
    deletedFiles: ["e2e/deleted-unmapped.spec.ts"],
  });
  assert.equal(fullPlan.unmapped_e2e_files, "e2e/nested/new-uncatalogued.spec.ts");

  const uncertainPlan = planE2eAndSql({
    scopeUncertain: true,
    activeE2eFiles: activeWithSubdir,
  });
  assert.equal(uncertainPlan.unmapped_e2e_files, "e2e/nested/new-uncatalogued.spec.ts");

  const deletedOnlyPlan = planE2eAndSql({
    changedFiles: ["e2e/deleted-unmapped.spec.ts"],
    activeE2eFiles: ["e2e/action-sharing.spec.ts"],
    deletedFiles: ["e2e/deleted-unmapped.spec.ts"],
  });
  assert.equal(deletedOnlyPlan.unmapped_e2e_files, "");

  // Distinguish --list discovery from actual execution in Playwright JSON report
  const os = await import("node:os");
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-e2e-report-"));
  try {
    const reportPath = path.join(tmpDir, "results.json");
    fs.writeFileSync(
      reportPath,
      JSON.stringify({
        suites: [
          {
            suites: [
              {
                specs: [
                  {
                    file: "e2e/nested/new-uncatalogued.spec.ts",
                    tests: [{ results: [{ status: "passed" }] }],
                  },
                  {
                    file: "e2e/skipped-only.spec.ts",
                    tests: [{ results: [{ status: "skipped" }] }],
                  },
                  {
                    file: "e2e/empty-results.spec.ts",
                    tests: [{ results: [] }],
                  },
                  {
                    file: "e2e/no-tests.spec.ts",
                  },
                ],
              },
            ],
          },
        ],
      }),
    );
    const collected = collectExecutedSpecFilesFromReport(JSON.parse(fs.readFileSync(reportPath, "utf8")));
    assert.ok(collected.has("e2e/nested/new-uncatalogued.spec.ts"));
    assert.ok(!collected.has("e2e/skipped-only.spec.ts"));
    assert.ok(!collected.has("e2e/empty-results.spec.ts"));
    assert.ok(!collected.has("e2e/no-tests.spec.ts"));
    await assertUnmappedSpecsExecutedInReport("e2e/nested/new-uncatalogued.spec.ts", reportPath);
    await assert.rejects(
      () => assertUnmappedSpecsExecutedInReport("e2e/skipped-only.spec.ts", reportPath),
      /not executed in Playwright results\.json/,
    );
    await assert.rejects(
      () => assertUnmappedSpecsExecutedInReport("e2e/empty-results.spec.ts", reportPath),
      /not executed in Playwright results\.json/,
    );
    await assert.rejects(
      () => assertUnmappedSpecsExecutedInReport("e2e/missing-from-execution.spec.ts", reportPath),
      /not executed in Playwright results\.json/,
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("manual DEVELOPMENT can target one active mapped E2E file without expanding the project plan", () => {
  const target = "e2e/authenticated-enterprise-organization.test.ts";
  const plan = planE2eAndSql({
    eventName: "workflow_dispatch",
    validationMode: "DEVELOPMENT",
    targetE2eFiles: [target],
    activeE2eFiles: [target, "e2e/action-sharing.spec.ts"],
    scopeUncertain: true,
  });
  assert.equal(plan.playwright_projects, "enterprise organization");
  assert.equal(plan.sql_should_run, false);
  assert.equal(plan.run_spogomi_integration, false);

  assert.throws(() => planE2eAndSql({
    eventName: "workflow_dispatch",
    targetE2eFiles: ["e2e/not-a-project.test.ts"],
    activeE2eFiles: ["e2e/not-a-project.test.ts"],
  }), /active, mapped top-level CI spec/);
  assert.throws(() => planE2eAndSql({
    eventName: "workflow_dispatch",
    validationMode: "FULL",
    targetE2eFiles: [target],
    activeE2eFiles: [target],
  }), /only for workflow_dispatch DEVELOPMENT/);
});

test("manual enterprise collections proof selects only the collections spec", () => {
  const target = "e2e/authenticated-enterprise-collections.test.ts";
  const plan = planE2eAndSql({
    eventName: "workflow_dispatch",
    validationMode: "DEVELOPMENT",
    targetE2eFiles: [target],
    activeE2eFiles: [target, "e2e/authenticated-enterprise-organization.test.ts"],
  });
  assert.equal(plan.playwright_projects, "enterprise organization");
  assert.equal(plan.playwright_test_files, target);
  assert.equal(plan.sql_should_run, false);
});

test("internal organization access migration selects its scoped PostgreSQL proof", () => {
  const plan = planE2eAndSql({
    eventName: "push",
    validationMode: "DEVELOPMENT",
    changedFiles: ["apps/web/supabase/migrations/20261226000021_enterprise_organization_internal_action_read.sql"],
  });
  assert.ok(plan.sql_proof_targets.includes("apps/web/supabase/tests/enterprise-internal-action-access.pgtap.sql"));
});

test("manual DEVELOPMENT SQL targets are selected only from the canonical proof inventory", () => {
  const target = "apps/web/supabase/tests/action-needs-contract.pgtap.sql";
  const plan = planE2eAndSql({
    eventName: "workflow_dispatch",
    validationMode: "DEVELOPMENT",
    targetSqlFiles: [target, target],
    scopeUncertain: true,
  });
  assert.equal(plan.reason, "manual-canonical-sql-targets");
  assert.equal(plan.sql_should_run, true);
  assert.equal(plan.validate_all_sql, false);
  assert.equal(plan.sql_proof_targets, target);
  assert.equal(plan.e2e_should_run, false);

  for (const unknown of ["apps/web/supabase/tests/does-not-exist.pgtap.sql", "../secret.sql", "e2e/unknown-concurrency.mjs"]) {
    assert.throws(() => planE2eAndSql({
      eventName: "workflow_dispatch",
      validationMode: "DEVELOPMENT",
      targetSqlFiles: [unknown],
    }), /Unknown canonical SQL proof target/);
  }
  assert.throws(() => planE2eAndSql({
    eventName: "workflow_dispatch",
    validationMode: "FULL",
    targetSqlFiles: [target],
  }), /only for workflow_dispatch DEVELOPMENT/);
  assert.throws(() => planE2eAndSql({
    eventName: "push",
    validationMode: "DEVELOPMENT",
    targetSqlFiles: [target],
  }), /only for workflow_dispatch DEVELOPMENT/);
  assert.throws(() => planE2eAndSql({
    eventName: "workflow_dispatch",
    validationMode: "DEVELOPMENT",
    manualProofMode: "isolate-replay",
    targetSqlFiles: [target],
  }), /complete-proof workflow mode/);
  assert.throws(() => planE2eAndSql({
    eventName: "workflow_dispatch",
    validationMode: "DEVELOPMENT",
    targetSqlFiles: [target],
    targetE2eFiles: ["e2e/action-sharing.spec.ts"],
  }), /cannot be combined/);
});

test("SQL proof workflow exposes strict catalog selection through manual DEVELOPMENT dispatch", () => {
  const repositoryRoot = path.resolve(import.meta.dirname, "../..");
  const workflow = fs.readFileSync(path.join(repositoryRoot, ".github/workflows/supabase-sql-proof.yml"), "utf8");
  assert.match(workflow, /sql_targets:[\s\S]*?type: string[\s\S]*?default: ""/);
  assert.match(workflow, /TARGET_SQL_FILES: \$\{\{ inputs\.sql_targets \}\}/);
  assert.match(workflow, /WORKFLOW_PROOF_MODE: \$\{\{ inputs\.mode \}\}/);
  assert.match(workflow, /CMM_SUPABASE_SQL_TARGETS: \$\{\{ needs\.plan\.outputs\.sql_proof_targets \}\}/);
  assert.match(workflow, /SQL_PROOF_TARGETS: \$\{\{ needs\.plan\.outputs\.sql_proof_targets \}\}/);
});

test("association detach selects scoped organization proofs", () => {
  const plan = planE2eAndSql({
    eventName: "push",
    validationMode: "DEVELOPMENT",
    changedFiles: ["apps/web/supabase/migrations/20261226000020_enterprise_organization_association_action_detach.sql"],
  });
  assert.equal(plan.validate_all_sql, false);
  assert.ok(plan.sql_proof_targets.split(",").includes("apps/web/supabase/tests/enterprise-association-action-detach.pgtap.sql"));
  assert.ok(plan.playwright_projects.split(",").includes("enterprise organization"));
});

test("classified migrations retain targeted SQL proofs alongside application and test changes", () => {
  const migration = "apps/web/supabase/migrations/20261226000029_preserve_collection_identity_contracts.sql";
  const proof = "apps/web/supabase/tests/unique-contributive-structure-identity.pgtap.sql";
  const options = {
    eventName: "push",
    changedFiles: [migration, proof, "apps/web/src/lib/actions/participation/collection-structures.ts"],
    migrationRiskByFile: { [migration]: "SENSITIVE" },
    migrationProofFilesByFile: { [migration]: [proof] },
  };
  const plan = planE2eAndSql(options);
  assert.equal(plan.validate_all_sql, false);
  assert.deepEqual(plan.sql_proof_targets.split(","), [proof]);
  for (const extra of ["apps/web/supabase/config.toml", "apps/web/src/lib/auth/session.ts"]) {
    assert.equal(planE2eAndSql({ ...options, changedFiles: [...options.changedFiles, extra] }).validate_all_sql, true);
  }
});