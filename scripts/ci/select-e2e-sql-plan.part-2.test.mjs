import { test } from "node:test";
import {
  ALL_CI_E2E_PROJECTS,
  FULL_COMPATIBILITY_PROJECTS, assert,
  assertUnmappedSpecsExecutedInReport, collectExecutedSpecFilesFromReport,
  computeContentDigest, fs,
  isLocalOnlyE2eSpec, listActiveCandidateE2eFiles,
  matchCiProjectsForFile,
  path, planE2eAndSql,
  resolvePersistentProjects,
  verifyActiveE2eSpecCatalog, verifyCatalogChangeSelection,
  verifyE2eWorkflowPathCoverage, verifyPlaywrightCatalogAlignment,
} from "./select-e2e-sql-plan.test-support.mjs";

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

  const routeReferenceSpec = "e2e/route-reference-action-sharing.test.ts";
  const routeRefPlan = planE2eAndSql({ changedFiles: [routeReferenceSpec] });
  assert.equal(routeRefPlan.e2e_should_run, true);
  assert.equal(routeRefPlan.playwright_projects, "action sharing");

  const bootstrapScript = "scripts/ci/start-supabase-ephemeral.sh";
  const bootstrapPlan = planE2eAndSql({ changedFiles: [bootstrapScript] });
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

  const annuaireSpec = "e2e/annuaire-public-cleanliness.test.ts";
  const annuairePlan = planE2eAndSql({ changedFiles: [annuaireSpec] });
  assert.equal(annuairePlan.e2e_should_run, true);
  assert.equal(annuairePlan.playwright_projects, "local public");

  const authSessionSource = "apps/web/src/lib/auth/session.ts";
  const authPlan = planE2eAndSql({ changedFiles: [authSessionSource] });
  assert.equal(authPlan.e2e_should_run, true);
  assert.equal(authPlan.run_spogomi_integration, true);
});

test("every active E2E spec on disk is classified and mixed commits never skip unmapped specs", () => {
  const root = path.resolve(import.meta.dirname, "../..");
  verifyActiveE2eSpecCatalog(root);
  verifyE2eWorkflowPathCoverage(root);
});

test("catalog changes, separated domain projects, PR SHA digest, and Playwright alignment stay consistent", () => {
  const root = path.resolve(import.meta.dirname, "../..");
  verifyCatalogChangeSelection();
  verifyPlaywrightCatalogAlignment(root);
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
  assert.ok(!workflow.includes("script-portability:"));
  assert.ok(!workflow.includes("portable_scripts_relevant"));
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

  const accountSettingsSource = "apps/web/src/components/account/account-settings-editor.tsx";
  const accountPlan = planE2eAndSql({ changedFiles: [accountSettingsSource] });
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
