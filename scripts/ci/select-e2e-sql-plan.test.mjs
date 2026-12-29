import { test } from "node:test";
import {
  ALL_CI_E2E_PROJECTS, E2E_CAMPAIGN_SUSPENSION,
  assert, buildPersistentPlaywrightArgs,
  fs, isLocalOnlyE2eSpec,
  isPureDocumentationFile, matchCiProjectsForFile,
  path, planE2eAndSql,
  proofFilesForMigration, readLocalMigrations,
  resolveE2eCampaignPolicy, resolvePersistentGrep,
  resolvePersistentTestFiles, resolveSqlProofPlan,
} from "./select-e2e-sql-plan.test-support.mjs";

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

test("profile handle two-session proof is selected as SQL without selecting browser E2E", () => {
  const plan = planE2eAndSql({
    eventName: "push",
    validationMode: "DEVELOPMENT",
    changedFiles: ["apps/web/supabase/tests/profiles-handle-concurrency.mjs"],
    now: "2026-12-29T12:00:00Z",
  });
  assert.equal(plan.sql_should_run, true);
  assert.equal(plan.e2e_should_run, false);
  assert.equal(plan.run_persistent_e2e, false);
  assert.equal(plan.sql_proof_targets, "apps/web/supabase/tests/profiles-handle-concurrency.mjs");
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
