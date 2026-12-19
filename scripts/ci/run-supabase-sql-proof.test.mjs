import assert from "node:assert/strict";
import { readFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { test } from "node:test";
import {
  extractPlan,
  inventorySqlProofs,
  attestProofResult,
  buildSqlInvestigationFailures,
  formatSqlProofFailureSummary,
  main,
  parsePgTapOutput,
  reportMainRejection,
  mergeSqlProofDiagnosticFailure,
  runSupabaseSqlProof,
  runCommand,
  assertEphemeralSupabaseTestEnvironment,
  captureProcessText,
  classifyProofFailure,
  sanitizeProofFailureExcerpt,
  sanitizePublicEvidenceText,
  supabaseNetworkArgs,
  pgtapCliPath,
  pgtapDiagnosticArgs,
  pgtapDiagnosticArgsForSchema,
  pgtapRuntimeSchemaQueryArgs,
  pgtapInstallArgs,
  parsePgtapRuntimeSchema,
  prioritizePaths,
  validateSqlContractMarkerPlacement,
} from "./run-supabase-sql-proof.mjs";

test("SQL investigation signatures keep failed proof identity and omit raw diagnostic details", () => {
  const failures = buildSqlInvestigationFailures([
    { path: "apps/web/supabase/tests/reports-contract.sql", category: "PGTAP", outcome: "FAIL", failure: { category: "POSTGRES_FAIL", phase: "sql-proof", sqlstate: "23514", failedAssertions: [4] }, reason: "private token=must-not-escape" },
    { path: "apps/web/supabase/tests/passing-contract.sql", category: "PGTAP", outcome: "PASS" },
  ]);

  assert.equal(failures.length, 1);
  assert.equal(failures[0].signature.file, "apps/web/supabase/tests/reports-contract.sql");
  assert.equal(failures[0].signature.sqlstate, "23514");
  assert.equal(failures[0].signatureId.length, 64);
  assert.doesNotMatch(JSON.stringify(failures), /private token|must-not-escape/);
});
import { classifyDbResetFailure } from "./supabase-sql-proof-lifecycle.mjs";
import { parseTerritorialRevisionNotice } from "../../e2e/territorial-legend-revision-concurrency.mjs";

const PG_TAP_ASSERTION = /^\s*select\s+(?:ok|is|isnt|results_eq|throws_ok|lives_ok|has_table|has_index|has_column|col_not_null|has_function_privilege|has_table_privilege)\s*\(/gim;

function assertPgTapPlanMatchesAssertions(sql, label) {
  const plans = [...sql.matchAll(/^\s*select\s+plan\s*\(([^)]*)\)\s*;\s*$/gim)];
  assert.equal(plans.length, 1, `${label}: expected exactly one valid plan(n) declaration`);

  const rawPlan = plans[0][1].trim();
  assert.match(rawPlan, /^[1-9]\d*$/, `${label}: plan(n) must be a positive integer`);
  const plan = Number(rawPlan);
  assert.ok(Number.isSafeInteger(plan), `${label}: plan(n) must be a safe integer`);

  const assertions = sql.match(PG_TAP_ASSERTION) ?? [];
  assert.equal(plan, assertions.length, `${label}: plan(n) must equal the declared SQL assertion count`);
}

test("inventory includes all current pgTAP, SQL contract and multi-session proof files", () => {
  const inventory = inventorySqlProofs();
  assert.equal(inventory.unregistered.length, 0);
  const expectedPgTap = [
    "apps/web/supabase/tests/action-accessibility-support.pgtap.sql",
    "apps/web/supabase/tests/action-attendance-claims-visibility.pgtap.sql",
    "apps/web/supabase/tests/action-attendance-explicit-reactivation.pgtap.sql",
    "apps/web/supabase/tests/action-attendance-ordinal-composition-regression.pgtap.sql",
    "apps/web/supabase/tests/action-attendance-registry.pgtap.sql",
    "apps/web/supabase/tests/action-attendance-retention.pgtap.sql",
    "apps/web/supabase/tests/action-attendance-team-composition.pgtap.sql",
    "apps/web/supabase/tests/action-attendance-teams.pgtap.sql",
    "apps/web/supabase/tests/action-buddy-contract.pgtap.sql",
    "apps/web/supabase/tests/action-collection-context-reference-rpc.pgtap.sql",
    "apps/web/supabase/tests/action-collection-integrity.pgtap.sql",
    "apps/web/supabase/tests/action-collection-reference-averages.pgtap.sql",
    "apps/web/supabase/tests/action-equipment-needs.pgtap.sql",
    "apps/web/supabase/tests/action-event-timezones-integrity.pgtap.sql",
    "apps/web/supabase/tests/action-field-roles-server-boundary.pgtap.sql",
    "apps/web/supabase/tests/action-form-editors.pgtap.sql",
    "apps/web/supabase/tests/action-media-route-reference.pgtap.sql",
    "apps/web/supabase/tests/action-need-offers-contract.pgtap.sql",
    "apps/web/supabase/tests/action-needs-contract.pgtap.sql",
    "apps/web/supabase/tests/action-organizer-atomic-mutations.pgtap.sql",
    "apps/web/supabase/tests/action-organizer-types.pgtap.sql",
    "apps/web/supabase/tests/action-retention-and-statistical-versions.pgtap.sql",
    "apps/web/supabase/tests/action-retrospectives-contract.pgtap.sql",
    "apps/web/supabase/tests/action-rides-contract.pgtap.sql",
    "apps/web/supabase/tests/action-rides-transactions-contract.pgtap.sql",
    "apps/web/supabase/tests/action-server-boundary.pgtap.sql",
    "apps/web/supabase/tests/action-statistical-public-views.pgtap.sql",
    "apps/web/supabase/tests/action-statistical-revocation-and-retention.pgtap.sql",
    "apps/web/supabase/tests/action-statistical-version-propagation.pgtap.sql",
    "apps/web/supabase/tests/action-volunteer-composition-partial.pgtap.sql",
    "apps/web/supabase/tests/association-action-announcement-retry.pgtap.sql",
    "apps/web/supabase/tests/association-action-review-formalities.pgtap.sql",
    "apps/web/supabase/tests/brigade-verte-contract.pgtap.sql",
    "apps/web/supabase/tests/brigade-verte-historical-reconciliation.pgtap.sql",
    "apps/web/supabase/tests/chat-message-server-boundary.pgtap.sql",
    "apps/web/supabase/tests/community-digest-runs-contract.pgtap.sql",
    "apps/web/supabase/tests/community-event-server-boundary.pgtap.sql",
    "apps/web/supabase/tests/community-helper-skills-contract.pgtap.sql",
    "apps/web/supabase/tests/community-subscriptions-server-boundary.pgtap.sql",
    "apps/web/supabase/tests/enterprise-action-creation-atomic-link.pgtap.sql",
    "apps/web/supabase/tests/enterprise-action-detach-audit.pgtap.sql",
    "apps/web/supabase/tests/enterprise-action-lifecycle-behavior.pgtap.sql",
    "apps/web/supabase/tests/enterprise-internal-action-access.pgtap.sql",
    "apps/web/supabase/tests/enterprise-organization-foundation.pgtap.sql",
    "apps/web/supabase/tests/external-action-sync-engine-state.pgtap.sql",
    "apps/web/supabase/tests/external-action-sync-integrity.pgtap.sql",
    "apps/web/supabase/tests/gamification-progression-boundary.pgtap.sql",
    "apps/web/supabase/tests/gamification-progression-grants.pgtap.sql",
    "apps/web/supabase/tests/gps-point-lifecycle-boundary.pgtap.sql",
    "apps/web/supabase/tests/newsletter-server-boundary.pgtap.sql",
    "apps/web/supabase/tests/notifications-decision-boundary.pgtap.sql",
    "apps/web/supabase/tests/organization-directory-convergence.pgtap.sql",
    "apps/web/supabase/tests/organization-environmental-contributions.pgtap.sql",
    "apps/web/supabase/tests/organization-environmental-reports.pgtap.sql",
    "apps/web/supabase/tests/pedestrian-observation-cache-lease-atomicity.pgtap.sql",
    "apps/web/supabase/tests/pedestrian-risk-projection-pagination-contract.pgtap.sql",
    "apps/web/supabase/tests/personal-ai-declarations-rls.pgtap.sql",
    "apps/web/supabase/tests/public-action-map-reconstruction-projection.pgtap.sql",
    "apps/web/supabase/tests/public-impact-temporal-eligibility.pgtap.sql",
    "apps/web/supabase/tests/public-impact-waste-coverage.pgtap.sql",
    "apps/web/supabase/tests/quiz-progression-rpc-boundary.pgtap.sql",
    "apps/web/supabase/tests/scientific-projection-volume-lot-reconciliation.pgtap.sql",
    "apps/web/supabase/tests/spogomi-division-regulation-configuration.pgtap.sql",
    "apps/web/supabase/tests/spogomi-event-chat.pgtap.sql",
    "apps/web/supabase/tests/spogomi-mapping-coherence.pgtap.sql",
    "apps/web/supabase/tests/spogomi-volunteer-help-proposals.pgtap.sql",
    "apps/web/supabase/tests/territorial-legend-rewards-contract.pgtap.sql",
    "apps/web/supabase/tests/user-data-boundaries.pgtap.sql",
  ];
  assert.deepEqual(inventory.pgtap.filter((file) => expectedPgTap.includes(file)), expectedPgTap);
  assert.equal(inventory.contracts.length, 13);
  assert.equal(inventory.contracts.includes("apps/web/supabase/tests/spogomi-referee-qualification.sql"), true);
  assert.equal(inventory.contracts.includes("apps/web/supabase/tests/spogomi-team-referees.sql"), true);
  assert.equal(inventory.contracts.includes("apps/web/supabase/tests/spogomi-registration-quiz.sql"), true);
  assert.deepEqual(inventory.multisession, [
    "e2e/action-attendance-composition-concurrency.mjs",
    "e2e/action-attendance-registry-concurrency.mjs",
    "e2e/action-attendance-teams-concurrency.mjs",
    "e2e/action-buddy-concurrency.mjs",
    "e2e/action-collection-concurrency.mjs",
    "e2e/action-equipment-needs-concurrency.mjs",
    "e2e/action-media-route-reference-concurrency.mjs",
    "e2e/action-organizer-mutation-concurrency.mjs",
    "e2e/action-reconciliation-concurrency.mjs",
    "e2e/action-role-attestation-concurrency.mjs",
    "e2e/ai-beneficiary-resolution-concurrency.mjs",
    "e2e/collection-part-distribution-concurrency.mjs",
    "e2e/collective-environmental-action-concurrency.mjs",
    "e2e/community-helper-skills-concurrency.mjs",
    "e2e/enterprise-internal-action-concurrency.mjs",
    "e2e/enterprise-organization-concurrency.mjs",
    "e2e/environmental-goal-allocation-concurrency.mjs",
    "e2e/external-action-sync-concurrency.mjs",
    "e2e/gamification-reconciliation-concurrency.mjs",
    "e2e/personal-ai-write-concurrency.mjs",
    "e2e/quiz-progression-concurrency.mjs",
    "e2e/reports-postgres-concurrency.mjs",
    "e2e/security-02-two-sessions.mjs",
    "e2e/spogomi-concurrency.mjs",
    "e2e/spogomi-event-chat-concurrency.mjs",
    "e2e/territorial-legend-revision-concurrency.mjs",
  ]);
});

test("attendance composition concurrency proof preserves consumed ordinals across two sessions", () => {
  const source = readFileSync(new URL("../../e2e/action-attendance-composition-concurrency.mjs", import.meta.url), "utf8");
  assert.match(source, /attendance-composition-writer-a/);
  assert.match(source, /attendance-composition-writer-b/);
  assert.match(source, /waitForActivity/);
  assert.match(source, /assign_action_attendance_structure_with_count_sync/);
  assert.match(source, /mutate_action_attendance_team_composition/);
  assert.match(source, /3:2:1:1:1/);
  assert.match(source, /created_by_clerk_id = 'attendance-composition-setup'/);
});

test("personal AI declarations pgTAP plan matches its assertion count", () => {
  const path = new URL("../../apps/web/supabase/tests/personal-ai-declarations-rls.pgtap.sql", import.meta.url);
  const sql = readFileSync(path, "utf8");
  assertPgTapPlanMatchesAssertions(sql, "personal AI declarations");
});

test("Brigade Verte reconciliation pgTAP plan matches its assertion count", () => {
  const path = new URL("../../apps/web/supabase/tests/brigade-verte-historical-reconciliation.pgtap.sql", import.meta.url);
  const sql = readFileSync(path, "utf8");
  assertPgTapPlanMatchesAssertions(sql, "Brigade Verte historical reconciliation");
});

test("action accessibility support pgTAP plan matches its assertion count", () => {
  const path = new URL("../../apps/web/supabase/tests/action-accessibility-support.pgtap.sql", import.meta.url);
  const sql = readFileSync(path, "utf8");
  assertPgTapPlanMatchesAssertions(sql, "action accessibility support");
});

test("equipment authorization pgTAP plan matches its behavioral assertions", () => {
  const path = new URL("../../apps/web/supabase/tests/action-equipment-needs.pgtap.sql", import.meta.url);
  assertPgTapPlanMatchesAssertions(readFileSync(path, "utf8"), "action equipment needs");
});

test("action attendance registry pgTAP plan matches its assertion count", () => {
  const path = new URL("../../apps/web/supabase/tests/action-attendance-registry.pgtap.sql", import.meta.url);
  const sql = readFileSync(path, "utf8");
  assertPgTapPlanMatchesAssertions(sql, "action attendance registry");
});

test("action attendance explicit reactivation pgTAP plan matches its assertion count", () => {
  const path = new URL("../../apps/web/supabase/tests/action-attendance-explicit-reactivation.pgtap.sql", import.meta.url);
  const sql = readFileSync(path, "utf8");
  assertPgTapPlanMatchesAssertions(sql, "action attendance explicit reactivation");
});

test("action attendance retention pgTAP plan matches its assertion count", () => {
  const path = new URL("../../apps/web/supabase/tests/action-attendance-retention.pgtap.sql", import.meta.url);
  assertPgTapPlanMatchesAssertions(readFileSync(path, "utf8"), "action attendance retention");
});

test("enterprise organization pgTAP plan matches its assertion count", () => {
  const path = new URL("../../apps/web/supabase/tests/enterprise-organization-foundation.pgtap.sql", import.meta.url);
  assertPgTapPlanMatchesAssertions(readFileSync(path, "utf8"), "enterprise organization foundation");
});

test("enterprise internal action pgTAP plan matches its assertion count", () => {
  const path = new URL("../../apps/web/supabase/tests/enterprise-internal-action-access.pgtap.sql", import.meta.url);
  assertPgTapPlanMatchesAssertions(readFileSync(path, "utf8"), "enterprise internal action access");
});

test("attendance claims and route-reference pgTAP plans match their assertions", () => {
  assertPgTapPlanMatchesAssertions(readFileSync(new URL("../../apps/web/supabase/tests/action-attendance-claims-visibility.pgtap.sql", import.meta.url), "utf8"), "attendance claims visibility");
  assertPgTapPlanMatchesAssertions(readFileSync(new URL("../../apps/web/supabase/tests/action-media-route-reference.pgtap.sql", import.meta.url), "utf8"), "route-reference media");
});

test("attendance and action editor pgTAP fixtures provide the service role JWT claim", () => {
  for (const file of [
    "action-attendance-claims-visibility.pgtap.sql",
    "action-attendance-explicit-reactivation.pgtap.sql",
    "action-attendance-registry.pgtap.sql",
    "action-attendance-teams.pgtap.sql",
    "action-form-editors.pgtap.sql",
    "action-media-route-reference.pgtap.sql",
  ]) {
    const sql = readFileSync(new URL(`../../apps/web/supabase/tests/${file}`, import.meta.url), "utf8");
    assert.match(sql, /request\.jwt\.claims'.*\"role\":\"service_role\"/s, `${file} must set the service JWT role claim`);
    assert.match(sql, /request\.jwt\.claim\.role', 'service_role'/, `${file} must set the service JWT role setting`);
  }
});

test("action attendance teams pgTAP plan matches its assertion count", () => {
  const path = new URL("../../apps/web/supabase/tests/action-attendance-teams.pgtap.sql", import.meta.url);
  const sql = readFileSync(path, "utf8");
  assertPgTapPlanMatchesAssertions(sql, "action attendance teams");
});

test("action collection and participation pgTAP plan matches its assertion count", () => {
  const path = new URL("../../apps/web/supabase/tests/action-collection-structures.pgtap.sql", import.meta.url);
  assertPgTapPlanMatchesAssertions(readFileSync(path, "utf8"), "action collection and participation");
});

test("action attendance team composition pgTAP plan matches its assertion count", () => {
  const path = new URL("../../apps/web/supabase/tests/action-attendance-team-composition.pgtap.sql", import.meta.url);
  const sql = readFileSync(path, "utf8");
  assertPgTapPlanMatchesAssertions(sql, "action attendance team composition");
});

test("attendance ordinal and demographic regression pgTAP plan matches its assertions", () => {
  const path = new URL("../../apps/web/supabase/tests/action-attendance-ordinal-composition-regression.pgtap.sql", import.meta.url);
  assertPgTapPlanMatchesAssertions(readFileSync(path, "utf8"), "attendance ordinal composition regression");
});

test("attendance and organizer introspection assertions use pgTAP assertion functions directly", () => {
  const files = [
    "action-attendance-team-composition.pgtap.sql",
    "action-attendance-registry.pgtap.sql",
    "action-attendance-multiple-team-leaders.pgtap.sql",
    "action-organizer-atomic-mutations.pgtap.sql",
  ];
  for (const file of files) {
    const sql = readFileSync(new URL(`../../apps/web/supabase/tests/${file}`, import.meta.url), "utf8");
    assert.doesNotMatch(sql, /ok\s*\(\s*has_(?:column|table)\s*\(/i, `${file}: has_column/has_table return TAP records, not booleans`);
    assertPgTapPlanMatchesAssertions(sql, file);
  }
});

test("SQL failure diagnostics retain SQLSTATE and numeric source location without query text", () => {
  const output = [
    'ERROR: confidential value must not escape SQLSTATE=42601',
    'LINE 2: private query parameters must not escape',
    'POSITION: 47',
    'INTERNAL POSITION: 12',
    'CONTEXT: PL/pgSQL function public.mutate_action_attendance_team_batch(jsonb) line 8 at SQL statement',
  ].join("\n");
  const excerpt = sanitizeProofFailureExcerpt(output);
  assert.match(excerpt, /SQLSTATE=42601/);
  assert.match(excerpt, /POSITION=47/);
  assert.match(excerpt, /INTERNAL_POSITION=12/);
  assert.match(excerpt, /LINE=2/);
  assert.match(excerpt, /ROUTINE=public\.mutate_action_attendance_team_batch FUNCTION_LINE=8/);
  assert.doesNotMatch(excerpt, /confidential|private query parameters|SQL statement/);
  const missingFunction = sanitizeProofFailureExcerpt("psql:attendance.pgtap.sql:42: ERROR: 42883: function public.fixture_rpc(uuid, text) does not exist");
  assert.match(missingFunction, /SQLSTATE=42883 MISSING_FUNCTION=public\.fixture_rpc\(uuid, text\) SOURCE_LINE=42/);
});

test("SQL proof diagnostics preserve known primary details and fill unknowns from the psql replay", () => {
  const primary = { category: "UNCAUGHT_SQL_ERROR", origin: "UNPROVEN", sqlstate: null, contextRoutine: "spogomi_enforce_team_capacity" };
  const merged = mergeSqlProofDiagnosticFailure(primary, {
    code: 3,
    output: "ERROR: 23503: division missing\nLINE 2: insert into spogomi_teams;\nCONTEXT: PL/pgSQL function public.spogomi_enforce_team_capacity() line 24 at RAISE",
  });
  assert.equal(merged.category, "UNCAUGHT_SQL_ERROR");
  assert.equal(merged.origin, "POSTGRESQL");
  assert.equal(merged.sqlstate, "23503");
  assert.equal(merged.contextRoutine, "spogomi_enforce_team_capacity");
  assert.equal(merged.line, 2);
  assert.equal(merged.functionLine, 24);
});

test("SQL proof diagnostics preserve the primary failure when psql replay cannot resolve pgTAP plan", () => {
  const primary = { category: "UNCAUGHT_SQL_ERROR", origin: "POSTGRESQL", sqlstate: "23503", contextRoutine: "spogomi_enforce_team_capacity" };
  const merged = mergeSqlProofDiagnosticFailure(primary, {
    code: 3,
    output: "ERROR: 42883: function plan(integer) does not exist\\nLINE 2: select plan(25);",
  });
  assert.equal(merged, primary);
});

test("primary pg_prove errors retain safely parsed missing-function metadata", () => {
  const record = { category: "PGTAP", path: "example.pgtap.sql", expectedAssertions: 1 };
  assert.throws(() => attestProofResult(record, {
    code: 1,
    output: "ERROR: 42883: function public.fixture_rpc(uuid) does not exist\\nLINE 8: select public.fixture_rpc(null);",
  }, () => null));
  assert.equal(record.failure.missingFunction, "public.fixture_rpc(uuid)");
  assert.doesNotMatch(JSON.stringify(record.failure), /fixture_rpc\(null\)/);
});

test("action organizer types pgTAP plan matches its assertion count", () => {
  const path = new URL("../../apps/web/supabase/tests/action-organizer-types.pgtap.sql", import.meta.url);
  const sql = readFileSync(path, "utf8");
  assertPgTapPlanMatchesAssertions(sql, "action organizer types");
});

test("pgTAP assertion plan validation accepts a larger coherent plan and rejects a mismatch", () => {
  const largerCoherentProof = [
    "begin;",
    "select plan(3);",
    "select ok(true, 'first assertion');",
    "select is(1, 1, 'second assertion');",
    "select lives_ok('select 1', 'third assertion');",
    "rollback;",
  ].join("\n");
  assert.doesNotThrow(() => assertPgTapPlanMatchesAssertions(largerCoherentProof, "synthetic proof"));

  const mismatchedProof = largerCoherentProof.replace("plan(3)", "plan(4)");
  assert.throws(
    () => assertPgTapPlanMatchesAssertions(mismatchedProof, "synthetic proof"),
    /plan\(n\) must equal the declared SQL assertion count/,
  );
});

test("Knip declares the PostgreSQL multi-session scripts as explicit entrypoints", () => {
  const knipConfig = JSON.parse(readFileSync(new URL("../knip.json", import.meta.url), "utf8"));
  const entries = new Set(knipConfig.workspaces["."].entry);
  for (const entrypoint of [
    "e2e/action-media-route-reference-concurrency.mjs",
    "e2e/action-collection-concurrency.mjs",
    "e2e/action-reconciliation-concurrency.mjs",
    "e2e/action-attendance-teams-concurrency.mjs",
    "e2e/action-organizer-mutation-concurrency.mjs",
    "e2e/community-helper-skills-concurrency.mjs",
    "e2e/gamification-reconciliation-concurrency.mjs",
    "e2e/quiz-progression-concurrency.mjs",
    "e2e/reports-postgres-concurrency.mjs",
    "e2e/enterprise-internal-action-concurrency.mjs",
  ]) {
    assert.equal(entries.has(entrypoint), true, `missing Knip entrypoint: ${entrypoint}`);
  }
});

test("route-reference concurrency proof exercises quota locks and tombstone CAS", () => {
  const source = readFileSync(new URL("../../e2e/action-media-route-reference-concurrency.mjs", import.meta.url), "utf8");
  assert.match(source, /pg_advisory_lock\(\$\{ownKey\}\)/);
  assert.match(source, /ROUTE_REFERENCE_QUOTA_RESULT=accepted/);
  assert.match(source, /ROUTE_REFERENCE_QUOTA_RESULT=denied/);
  assert.match(source, /purpose = 'route_reference'/);
  assert.match(source, /user_removed_pending_cleanup/);
  assert.match(source, /set upload_state = 'ready', failure_reason = null[\s\S]*upload_state = 'pending' and failure_reason is null/);
  assert.match(source, /UPDATE 0/);
  assert.match(source, /resolveLocalEphemeralDbUrl/);
});

test("attendance team concurrency proof uses scoped fixtures and two-session serialization", () => {
  const source = readFileSync(new URL("../../e2e/action-attendance-teams-concurrency.mjs", import.meta.url), "utf8");
  assert.match(source, /attendance-teams-writer-a/);
  assert.match(source, /attendance-teams-writer-b/);
  assert.match(source, /waitForActivity/);
  assert.match(source, /PT409\.\*revision_conflict/);
  assert.match(source, /created_by_clerk_id = 'attendance-teams-setup'/);
});

test("organizer mutation proof uses two sessions and preserves independent grants", () => {
  const source = readFileSync(new URL("../../e2e/action-organizer-mutation-concurrency.mjs", import.meta.url), "utf8");
  assert.match(source, /action-organizer-writer-a/);
  assert.match(source, /action-organizer-writer-b/);
  assert.match(source, /waitForActivity/);
  assert.match(source, /mutate_action_organizer/);
  assert.match(source, /2:0:2/);
  assert.match(source, /created_by_clerk_id = 'action-organizer-creator'/);
});

test("collection concurrency proof uses service-role claims and scoped cleanup", () => {
  const source = readFileSync(new URL("../../e2e/action-collection-concurrency.mjs", import.meta.url), "utf8");
  assert.match(source, /collection-concurrency-cleanup/);
  assert.match(source, /collection-concurrency-a/);
  assert.match(source, /collection-concurrency-b/);
  assert.match(source, /concurrentFailure\.message/);
  assert.match(source, /delete from public\.action_participants where id in \('\$\{firstId\}'::uuid, '\$\{secondId\}'::uuid\)/);
  assert.match(source, /created_by_clerk_id = 'collection-concurrency-setup'/);
});

test("territorial revision proof uses explicit session barriers and the RPC contract", () => {
  const source = readFileSync(new URL("../../e2e/territorial-legend-revision-concurrency.mjs", import.meta.url), "utf8");
  assert.match(source, /set_config\('request\.jwt\.claim\.role', 'service_role', true\)/g);
  assert.match(source, /const oldRevisionResult = await runQuery\(readOldRevisionSql, "read-old-revision"\)/);
  assert.match(source, /const freshResult = await runQuery\(freshSessionSql, "fresh-publication"\)/);
  assert.match(source, /const staleResult = await runQuery\(staleSessionSql\(oldRevision\), "stale-publication"\)/);
  assert.match(source, /TERRITORIAL_PHASE=\$\{phase\}/);
  assert.match(source, /TERRITORIAL_PHASE=parse-old-revision ERROR=/);
  assert.match(source, /TERRITORIAL_FRESH_RESULT=/);
  assert.match(source, /freshRpcResult\.status, "applied"/);
  assert.match(source, /freshRpcResult\.affectedUserIds\.includes\("legend-revision-fresh"\)/);
  assert.match(source, /TERRITORIAL_STALE_REJECTED=/);
  assert.doesNotMatch(source, /assert\.match\(output\(freshResult\), \/fresh-after-delete\//);
  assert.match(source, /'freshFingerprints'/);
  assert.match(source, /to_char\(public\.get_territorial_legend_fact_revision\(\) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS\.US'\) \|\| '\+00:00'/);
  assert.match(source, /parseTerritorialRevisionNotice\(oldOutput\)/);
  assert.match(source, /'\$\{oldRevision\}'::timestamptz/);
  assert.doesNotMatch(source, /TERRITORIAL_OLD_REVISION=\(\[\^\\s\]\+\)/);
});

test("territorial revision parser preserves a complete PostgreSQL timestamp", () => {
  const revision = parseTerritorialRevisionNotice([
    "NOTICE: TERRITORIAL_OLD_REVISION=2026-11-06T14:29:51.123456+00:00",
  ].join("\n"));
  assert.equal(revision, "2026-11-06T14:29:51.123456+00:00");
});

test("territorial revision parser rejects truncation, malformed values and missing notices", () => {
  for (const output of [
    "NOTICE: TERRITORIAL_OLD_REVISION=2026-11-06",
    "NOTICE: TERRITORIAL_OLD_REVISION=2026-11-06T14:29:51.12345+00:00",
    "NOTICE: TERRITORIAL_OLD_REVISION=2026-11-06T14:29:51.123456",
    "NOTICE: TERRITORIAL_OLD_REVISION=not-a-timestamp",
    "NOTICE: another notice",
  ]) {
    assert.throws(() => parseTerritorialRevisionNotice(output));
  }
});

test("territorial pgTAP purges every current fixture before the 2025 campaign", () => {
  const source = readFileSync(new URL("../../apps/web/supabase/tests/territorial-legend-rewards-contract.pgtap.sql", import.meta.url), "utf8");
  assert.match(source, /select plan\(81\);/);
  const reactivation = source.indexOf("reactivation creates a new non-retroactive watermark");
  const historicalPurge = source.indexOf("-- Isolate the historical campaign");
  const historicalCampaign = source.indexOf("date '2025-07-05'");
  const proofPurge = source.indexOf("delete from public.territorial_legend_award_proofs", historicalPurge);
  const periodPurge = source.indexOf("delete from public.territorial_legend_hold_periods", proofPurge);
  const consentPeriodPurge = source.indexOf("where user_id = 'legend-consent-contract';", periodPurge);
  const consentPurge = source.indexOf("delete from public.territorial_legend_consents", historicalPurge);
  assert.ok(reactivation > -1 && historicalPurge > reactivation && historicalCampaign > historicalPurge);
  assert.ok(proofPurge > -1 && periodPurge > proofPurge);
  assert.ok(consentPeriodPurge > periodPurge && consentPeriodPurge < historicalCampaign);
  assert.ok(consentPurge > consentPeriodPurge && consentPurge < historicalCampaign);
  assert.match(source.slice(proofPurge, historicalCampaign), /where user_id like 'legend-contract-%';/g);
  assert.match(source.slice(periodPurge, historicalCampaign), /delete from public\.territorial_legend_hold_periods[\s\S]*where user_id = 'legend-consent-contract';/);
});

test("pedestrian publication revision proof uses the canonical table and replay-safe sequence floor", () => {
  const migration = readFileSync(new URL("../../apps/web/supabase/migrations/20261105000015_pedestrian_risk_projection_publication_revision.sql", import.meta.url), "utf8");
  const contract = readFileSync(new URL("../../apps/web/supabase/tests/pedestrian-risk-projection-pagination-contract.pgtap.sql", import.meta.url), "utf8");
  assert.match(migration, /greatest\(1, coalesce\(\(select max\(publication_revision\) from public\.pedestrian_risk_projection_versions\), 0\)\)/);
  assert.match(contract, /from public\.pedestrian_risk_projection_versions where id = '22222222-2222-4222-8222-222222222222'/);
  assert.doesNotMatch(contract, /get_active_pedestrian_risk_projection_versions/);
});

test("pedestrian lease failure validates expiry after locking and at mutation", () => {
  const migration = readFileSync(new URL("../../apps/web/supabase/migrations/20261106000002_pedestrian_observation_cache_lease_expiry_after_lock.sql", import.meta.url), "utf8");
  const contract = readFileSync(new URL("../../apps/web/supabase/tests/pedestrian-observation-cache-lease-atomicity.pgtap.sql", import.meta.url), "utf8");
  const firstLock = migration.indexOf("for v_event in");
  const firstLockEnd = migration.indexOf("end loop;", firstLock);
  const postLockClock = migration.indexOf("v_now := clock_timestamp();", firstLockEnd);
  assert.ok(firstLock > -1 && firstLockEnd > firstLock && postLockClock > firstLockEnd);
  assert.match(migration, /event\.lease_expires_at > clock_timestamp\(\);/);
  assert.match(migration, /invalidation lease changed during failure release/);
  assert.match(contract, /select plan\(24\);/);
  assert.match(contract, /one expired event rejects the complete failure batch/);
  assert.match(contract, /an expired batch leaves every event unreleased/);
  assert.match(contract, /failure release rejects duplicated event identifiers/);
});

test("pgTAP parser accepts an exact complete plan", () => {
  assert.equal(extractPlan("begin; select plan(2);"), 2);
  assert.deepEqual(parsePgTapOutput("ok 1 - first\nok 2 - second\n1..2\n", 2), {
    expectedPlan: 2,
    actualPlan: 2,
    planned: 2,
    executed: 2,
    passed: 2,
    failures: 0,
    verificationMode: "tap-detailed",
  });
});

test("pgTAP parser accepts an initial plan, ordinary words and diagnostics", () => {
  assert.deepEqual(parsePgTapOutput([
    "1..2",
    "# diagnostic: skip and todo are ordinary words here",
    "ok 1 - skip is part of the description",
    "ok 2 - todo is part of the description",
  ].join("\n"), 2), {
    expectedPlan: 2,
    actualPlan: 2,
    planned: 2,
    executed: 2,
    passed: 2,
    failures: 0,
    verificationMode: "tap-detailed",
  });
});

test("pgTAP parser accepts the real pg_prove summary and preserves its verification mode", () => {
  const output = [
    "/tmp/supabase/tests/example.pgtap.sql .. ok",
    "All tests successful.",
    "Files=1, Tests=16, 0 Failed, 0 Ignored, 0 Todo, 0 Skipped, 0% ok",
    "Result: PASS",
  ].join("\n");

  assert.deepEqual(parsePgTapOutput(output, 16), {
    expectedPlan: 16,
    actualPlan: null,
    planned: 16,
    executed: 16,
    passed: 16,
    failures: 0,
    files: 1,
    tests: 16,
    failed: 0,
    ignored: 0,
    todo: 0,
    skipped: 0,
    verificationMode: "pg-prove-summary",
  });
});

test("pgTAP parser cross-checks detailed TAP with a present pg_prove summary", () => {
  const output = [
    "ok 1 - first",
    "ok 2 - second",
    "1..2",
    "Files=1, Tests=2, 0 Failed",
    "Result: PASS",
  ].join("\n");

  assert.deepEqual(parsePgTapOutput(output, 2), {
    expectedPlan: 2,
    actualPlan: 2,
    planned: 2,
    executed: 2,
    passed: 2,
    failures: 0,
    verificationMode: "tap-detailed",
  });
});

test("pgTAP parser rejects missing, failing, incomplete or ambiguous proof", () => {
  assert.throws(() => parsePgTapOutput("ok 1 - first\n1..2\n", 2), /incomplete/);
  assert.throws(() => parsePgTapOutput("ok 1 - first\nok 1 - duplicate\n1..2\n", 2), /numbering is incomplete or inconsistent/);
  assert.throws(() => parsePgTapOutput("ok 1 - first\nok 3 - outside plan\n1..2\n", 2), /numbering is incomplete or inconsistent/);
  assert.throws(() => parsePgTapOutput("ok 2 - second\nok 3 - outside plan\n1..2\n", 2), /numbering is incomplete or inconsistent/);
  assert.throws(() => parsePgTapOutput("ok 1 - first\nnot ok 2 - second\n1..2\n", 2), /failing assertion/);
  assert.throws(() => parsePgTapOutput("ok 1 - first\n1..1\n", 2), /plan mismatch/);
  assert.throws(() => parsePgTapOutput("Files=1, Tests=2\n", 2), /summary is incomplete/);
  assert.throws(() => parsePgTapOutput("Files=1, Tests=2\nResult: FAIL\n", 2), /Result: FAIL/);
  assert.throws(() => parsePgTapOutput("Files=1, Tests=2, 1 Failed\nResult: PASS\n", 2), /failed tests/);
  assert.throws(() => parsePgTapOutput("Files=2, Tests=2\nResult: PASS\n", 2), /one file/);
  assert.throws(() => parsePgTapOutput("Files=1, Tests=1\nResult: PASS\n", 2), /test count mismatch/);
  assert.throws(() => parsePgTapOutput("Files=1, Tests=2\nResult: PASS\nResult: PASS\n", 2), /ambiguous/);
  assert.throws(() => parsePgTapOutput("All tests successful.\n", 2), /neither/);
  assert.throws(() => parsePgTapOutput("1..2\nok 1 - first\n", 2), /incomplete/);
  assert.throws(() => parsePgTapOutput("1..2\nFiles=1, Tests=2\nResult: PASS\n", 2), /incomplete TAP/);
  assert.throws(() => parsePgTapOutput("Files=1, Tests=2\nResult: PASS\nResult: FAIL\n", 2), /ambiguous/);
  assert.throws(() => parsePgTapOutput("Files=1, Tests=2\nResult: PASS\n", null), /no explicit plan/);
  assert.throws(() => parsePgTapOutput("Files=1, Tests=2, 0 Failed, 0 Ignored, 1 Todo, 0 Skipped\nResult: PASS\n", 2), /does not prove/);
  assert.throws(() => parsePgTapOutput("Files=1, Tests=2, 0 Failed, 1 Ignored, 0 Todo, 0 Skipped\nResult: PASS\n", 2), /does not prove/);
  assert.throws(() => parsePgTapOutput("Files=1, Tests=2, 0 Failed, 0 Ignored, 0 Todo, 2 Skipped\nResult: PASS\n", 2), /does not prove/);
  assert.throws(() => parsePgTapOutput("Files=1, Tests=2, 0 Failed, 0 Ignored, 0 Todo, 0 Skipped\nResult: PASS\nResult: PASS\n", 2), /ambiguous/);
  assert.throws(() => parsePgTapOutput("Files=1, Tests=2, 0 Failed, 1 Failed\nResult: PASS\n", 2), /ambiguous/);
  assert.throws(() => parsePgTapOutput("1..2\nok 1 - first\nok 2 - second\n1..2\n", 2), /multiple plans/);
  assert.throws(() => parsePgTapOutput("1..2\nok 1 - first\n1..3\nok 2 - second\n", 2), /multiple plans/);
  assert.throws(() => parsePgTapOutput("1..2\nok 1 - first # SKIP environment missing\nok 2 - second\n", 2), /SKIP assertion/);
  assert.throws(() => parsePgTapOutput("1..2\nok 1 - first # tOdO known defect\nok 2 - second\n", 2), /TODO assertion/);
  assert.throws(() => parsePgTapOutput("1..2\nok 1 - first # sKiP environment missing\nok 2 - second\n", 2), /SKIP assertion/);
  assert.throws(() => parsePgTapOutput("1..2\nok 1 - first\nBail out! Connection lost\n", 2), /Bail out/);
  assert.throws(() => parsePgTapOutput("1..2\nok 1 - first\nok 2 - second\nBail out! Connection lost\n", 2), /Bail out/);
  assert.throws(() => parsePgTapOutput("1..2\nok 1 - first\nok 2 - second\nBail out! Connection lost\nFiles=1, Tests=2, 0 Failed\nResult: PASS\n", 2), /Bail out/);
});

test("pgTAP parser rejects Bail out interruptions regardless of case", () => {
  for (const marker of ["Bail out!", "BAIL OUT!", "bail out!", "bAiL oUt!"]) {
    const output = [
      "1..2",
      "ok 1 - first",
      "ok 2 - second",
      `${marker} Connection lost`,
      "Files=1, Tests=2, 0 Failed, 0 Ignored, 0 Todo, 0 Skipped",
      "Result: PASS",
    ].join("\n");
    assert.throws(() => parsePgTapOutput(output, 2), /Bail out/);
  }
});

test("pgTAP parser keeps an embedded ordinary phrase distinct from a bailout marker", () => {
  assert.deepEqual(parsePgTapOutput(
    "1..1\nok 1 - documentation mentions Bail out! as ordinary text\n",
    1,
  ), {
    expectedPlan: 1,
    actualPlan: 1,
    planned: 1,
    executed: 1,
    passed: 1,
    failures: 0,
    verificationMode: "tap-detailed",
  });
});

test("pgTAP parser rejects detailed and summary divergence", () => {
  const output = [
    "ok 1 - first",
    "ok 2 - second",
    "1..2",
    "Files=1, Tests=3, 0 Failed, 0 Ignored, 0 Todo, 0 Skipped",
    "Result: PASS",
  ].join("\n");

  assert.throws(() => parsePgTapOutput(output, 2), /test count mismatch/);
});

test("proof attestation maps verified and failed executions to explicit statuses", () => {
  const passingRecord = { path: "example.pgtap.sql", category: "PGTAP", expectedAssertions: 2, status: "NOT_RUN", outcome: "NOT_RUN" };
  attestProofResult(
    passingRecord,
    { code: 0, output: "Files=1, Tests=2\nResult: PASS\n" },
    (output) => parsePgTapOutput(output, 2),
  );
  assert.equal(passingRecord.status, "INTEGRATION_PROOF");
  assert.equal(passingRecord.outcome, "PASS");
  assert.equal(passingRecord.details.verificationMode, "pg-prove-summary");
  assert.deepEqual(passingRecord.counts, { planned: 2, executed: 2, passed: 2, failed: 0 });

  const failedRecord = { path: "example.pgtap.sql", category: "PGTAP", expectedAssertions: 61, status: "NOT_RUN", outcome: "NOT_RUN" };
  assert.throws(
    () => attestProofResult(failedRecord, { code: 1, output: "PERSONAL_AI_PHASE=CONCURRENT_OVERLAP_SQL\nnot ok 61 - private test label\nERROR: permission denied\nResult: FAIL" }, () => ({ unreachable: true })),
    /command exited with 1; category=PRIVILEGE_ERROR; origin=POSTGRESQL; phase=concurrent_overlap_sql; diagnostic=.*permission denied/,
  );
  assert.equal(failedRecord.status, "INTEGRATION_PROOF");
  assert.equal(failedRecord.outcome, "FAIL");
  assert.equal(failedRecord.failure.category, "PRIVILEGE_ERROR");
  assert.equal(failedRecord.failure.phase, "concurrent_overlap_sql");
  assert.deepEqual(failedRecord.failure.failedAssertions, [61]);
  assert.deepEqual(failedRecord.counts, { planned: 61, executed: 1, passed: 0, failed: 1 });
  assert.doesNotMatch(JSON.stringify(failedRecord), /private test label/);
  assert.equal("sqlLine" in failedRecord, false);

  const incompleteRecord = { path: "example.pgtap.sql", status: "NOT_RUN", outcome: "NOT_RUN" };
  assert.throws(
    () => attestProofResult(incompleteRecord, { code: 0, output: "Files=1, Tests=1\nResult: PASS" }, (output) => parsePgTapOutput(output, 2)),
    /category=PLAN_INCOMPLETE_OR_INTERRUPTED; origin=PGTAP_STREAM; diagnostic=.*TEST_COUNT_MISMATCH/,
  );
  assert.equal(incompleteRecord.status, "INTEGRATION_PROOF");
  assert.equal(incompleteRecord.outcome, "FAIL");

  const expectedErrorMismatch = { path: "personal-ai.pgtap.sql", category: "PGTAP", status: "NOT_RUN", outcome: "NOT_RUN" };
  assert.throws(
    () => attestProofResult(expectedErrorMismatch, {
      code: 1,
      output: "NOTICE: PROOF_PHASE=personal_ai.incomplete_period SQLSTATE=23P01 PROOF_EXPECTED_ERROR_ASSERTION=1\nnot ok 61 - private test label\nResult: FAIL",
    }, () => ({ unreachable: true })),
    /category=EXPECTED_ERROR_ASSERTION_MISMATCH; origin=PGTAP_EXPECTED_ERROR; sqlstate=23P01; phase=personal_ai\.incomplete_period/,
  );
  assert.deepEqual(expectedErrorMismatch.failure, {
    category: "EXPECTED_ERROR_ASSERTION_MISMATCH",
    origin: "PGTAP_EXPECTED_ERROR",
    sqlstate: "23P01",
    phase: "personal_ai.incomplete_period",
    expectedErrorAssertion: true,
    failedAssertions: [61],
  });
  assert.doesNotMatch(JSON.stringify(expectedErrorMismatch), /private test label/);
});

test("SQL comparison diagnostics keep assertion values only when scalar and redact fixture text", async () => {
  const record = { path: "example.pgtap.sql", category: "PGTAP", expectedAssertions: 2, status: "NOT_RUN", outcome: "NOT_RUN" };
  assert.throws(() => attestProofResult(record, {
    code: 1,
    signal: null,
    timedOut: false,
    output: 'not ok 1 - private name\n#         have: 2\n#         want: "private@example.test"\nnot ok 2 - private label\n#         have: "secret fixture"\n#         want: "other fixture"',
  }, () => ({ unreachable: true })));
  assert.deepEqual(record.failure, {
    category: "ASSERTION_FAILED",
    origin: "PGTAP_ASSERTION",
    sqlstate: null,
    failedAssertions: [1, 2],
    actual: "2",
    expected: "<redacted:string>",
    comparisons: [
      { actual: "2", expected: "<redacted:string>" },
      { actual: "<redacted:string>", expected: "<redacted:string>" },
    ],
  });
  assert.doesNotMatch(JSON.stringify(record), /private name|private@example\.test/);
});

test("proof diagnostics classify only observed causes and ignore ambiguous SQL line numbers", () => {
  assert.deepEqual(classifyProofFailure({ output: "ERROR: permission denied\nLINE 2: SELECT plan(3);" }), {
    category: "PRIVILEGE_ERROR",
    origin: "POSTGRESQL",
    sqlstate: null,
  });
  assert.deepEqual(classifyProofFailure({ output: "ERROR: invalid input\nSQLSTATE 22P02\nLINE 2: SELECT plan(3);" }), {
    category: "UNCAUGHT_SQL_ERROR",
    origin: "POSTGRESQL",
    sqlstate: "22P02",
  });
  assert.deepEqual(classifyProofFailure({ output: "ERROR: 23505: duplicate key violates a constraint\nCONTEXT: private row" }), {
    category: "UNCAUGHT_SQL_ERROR",
    origin: "POSTGRESQL",
    sqlstate: "23505",
  });
  assert.deepEqual(classifyProofFailure({ output: "not ok 4 - expected participant" }), {
    category: "ASSERTION_FAILED",
    origin: "PGTAP_ASSERTION",
    sqlstate: null,
  });
  assert.deepEqual(classifyProofFailure({ output: "PROOF_EXPECTED_ERROR_ASSERTION=1 SQLSTATE=42501" }), {
    category: "EXPECTED_AUTHZ_REFUSAL_MISMATCH",
    origin: "PGTAP_EXPECTED_ERROR",
    sqlstate: "42501",
  });
  assert.deepEqual(classifyProofFailure({ timedOut: true, signal: "SIGTERM" }), {
    category: "PROCESS_INTERRUPTED",
    origin: "PROCESS",
    sqlstate: null,
  });
  assert.equal(captureProcessText("abc", "defgh", 5), "abcde");
  assert.ok(Buffer.byteLength(captureProcessText("", "é", 1), "utf8") <= 1);
});

test("subprocess timeout terminates the child and caps private log capture", async () => {
  const timeoutLog = `test-timeout-${process.pid}`;
  const outputLog = `test-output-${process.pid}`;
  const logRoot = resolve("artifacts/ci/supabase-sql");
  try {
    const timedOut = await runCommand(process.execPath, ["-e", "setTimeout(() => {}, 5000)"], { logName: timeoutLog, env: process.env, timeoutMs: 100 });
    assert.equal(timedOut.timedOut, true);
    const bounded = await runCommand(process.execPath, ["-e", "process.stdout.write('x'.repeat(2 * 1024 * 1024))"], { logName: outputLog, env: process.env, timeoutMs: 5000 });
    assert.equal(bounded.outputTruncated, true);
    assert.ok(Buffer.byteLength(bounded.stdout, "utf8") <= 1024 * 1024);
  } finally {
    rmSync(resolve(logRoot, `${timeoutLog}.log`), { force: true });
    rmSync(resolve(logRoot, `${outputLog}.log`), { force: true });
  }
});

test("subprocess supervision preserves success and CLI failure exit codes", async () => {
  const successLog = `test-process-success-${process.pid}`;
  const failureLog = `test-process-failure-${process.pid}`;
  const logRoot = resolve("artifacts/ci/supabase-sql");
  try {
    const success = await runCommand(process.execPath, ["-e", "process.stdout.write('ready')"], { logName: successLog, env: process.env, timeoutMs: 5000 });
    const failure = await runCommand(process.execPath, ["-e", "process.stderr.write('cli failed'); process.exitCode = 23"], { logName: failureLog, env: process.env, timeoutMs: 5000 });
    assert.equal(success.code, 0);
    assert.equal(success.stdout, "ready");
    assert.equal(failure.code, 23);
    assert.match(failure.stderr, /cli failed/);
    assert.equal(failure.timedOut, false);
  } finally {
    rmSync(resolve(logRoot, `${successLog}.log`), { force: true });
    rmSync(resolve(logRoot, `${failureLog}.log`), { force: true });
  }
});

test("external termination is distinct from timeout and cleans the process group", async () => {
  const logName = `test-process-cancel-${process.pid}`;
  const logRoot = resolve("artifacts/ci/supabase-sql");
  try {
    const pending = runCommand(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { logName, env: process.env, timeoutMs: 10_000 });
    await new Promise((resolveWait) => setTimeout(resolveWait, 100));
    process.emit("SIGTERM");
    const result = await pending;
    assert.equal(result.externallyCancelled, true);
    assert.equal(result.timedOut, false);
    assert.equal(result.signal, "SIGTERM");
  } finally {
    rmSync(resolve(logRoot, `${logName}.log`), { force: true });
  }
});

test("a completed CLI keeps its exit code while descendants holding stdout are reaped", { skip: process.platform === "win32" }, async () => {
  const logName = `test-held-pipe-${process.pid}`;
  const logRoot = resolve("artifacts/ci/supabase-sql");
  const startedAt = Date.now();
  const script = [
    "const { spawn } = require('node:child_process');",
    "const child = spawn(process.execPath, ['-e', \"process.on('SIGTERM', () => {}); setInterval(() => {}, 1000)\"], { stdio: 'inherit' });",
    "process.stdout.write(`descendant=${child.pid}\\n`);",
    "child.unref();",
  ].join("\n");
  const result = await runCommand(process.execPath, ["-e", script], { logName, env: process.env, timeoutMs: 5000 });
  try {
    assert.equal(result.code, 0);
    assert.equal(result.timedOut, false);
    assert.match(result.stdout, /descendant=\d+/);
    assert.ok(Date.now() - startedAt < 8000, "timeout must close inherited pipes within its bounded cleanup window");
  } finally {
    rmSync(resolve(logRoot, `${logName}.log`), { force: true });
  }
});

test("canonical reset diagnostics classify only explicit phase evidence", () => {
  assert.deepEqual(classifyDbResetFailure("Applying migration 20261123000005\nERROR: invalid input SQLSTATE 22P02", 1), {
    category: "MIGRATION_FAILURE", origin: "MIGRATION_REPLAY", sqlstate: "22P02", migrationId: "20261123000005", code: 1,
  });
  assert.deepEqual(classifyDbResetFailure("Seeding data from apps/web/supabase/seed.sql\nERROR: duplicate SQLSTATE 23505", 1), {
    category: "SEED_FAILURE", origin: "SEED", sqlstate: "23505", migrationId: null, code: 1,
  });
  assert.deepEqual(classifyDbResetFailure("connection refused SQLSTATE 08006", 1), {
    category: "INFRASTRUCTURE_FAILURE", origin: "INFRASTRUCTURE", sqlstate: "08006", migrationId: null, code: 1,
  });
  const ambiguous = classifyDbResetFailure("Applying migration 20261123000005\nApplying migration 20261123000006\nERROR: invalid input SQLSTATE 22P02", 1);
  assert.deepEqual(ambiguous, {
    category: "MIGRATION_FAILURE", origin: "MIGRATION_REPLAY", sqlstate: "22P02", migrationId: null, code: 1,
  });
  assert.equal(ambiguous.origin, "MIGRATION_REPLAY");
  assert.equal(ambiguous.migrationId, null);
  assert.equal("output" in ambiguous, false);
  const phaseMismatch = classifyDbResetFailure("SQLSTATE 22P02\nSeeding data from seed.sql\nERROR: details unavailable", 1);
  assert.equal(phaseMismatch.category, "RESET_FAILURE_UNCLASSIFIED");
  assert.equal(phaseMismatch.origin, "UNPROVEN");
});

test("proof failure excerpts are bounded and redact sensitive values", () => {
  const excerpt = sanitizeProofFailureExcerpt([
    "NOTICE: an ordinary non-diagnostic line",
    "ERROR: password=super-secret-value at /home/runner/work/project",
    "not ok 4 - assertion failed for 0123456789abcdef0123456789abcdef",
    "Result: FAIL",
  ].join("\n"));
  assert.match(excerpt, /ERROR/);
  assert.match(excerpt, /not ok 4/);
  assert.doesNotMatch(excerpt, /<path>|<redacted-secret>|runner|project/);
  assert.doesNotMatch(excerpt, /super-secret-value/);
  assert.doesNotMatch(excerpt, /0123456789abcdef0123456789abcdef/);
  assert.ok(excerpt.length <= 1200);
  assert.match(sanitizeProofFailureExcerpt("TERRITORIAL_PHASE=fresh-publication"), /TERRITORIAL_PHASE=fresh-publication/);
  const structured = sanitizeProofFailureExcerpt("PROOF_PHASE=spogomi.requalification ERROR: 23514: private fixture detail\nDETAIL: clerk_id=private");
  assert.match(structured, /PROOF_PHASE=spogomi\.requalification SQLSTATE=23514/);
  assert.doesNotMatch(structured, /private fixture|clerk_id/);
  assert.match(
    sanitizeProofFailureExcerpt("NOTICE: PROOF_PHASE=personal_ai.incomplete_period SQLSTATE=23P01 PROOF_EXPECTED_ERROR_ASSERTION=1 private fixture"),
    /PROOF_PHASE=personal_ai\.incomplete_period SQLSTATE=23P01 PROOF_EXPECTED_ERROR_ASSERTION=1/,
  );
  const constraint = sanitizeProofFailureExcerpt("PROOF_PHASE=spogomi.grant SQLSTATE=23514 PROOF_CONSTRAINT=spogomi_event_reviewers_role_check\nDETAIL: clerk_id=private");
  assert.match(constraint, /PROOF_PHASE=spogomi\.grant SQLSTATE=23514 PROOF_CONSTRAINT=spogomi_event_reviewers_role_check/);
  assert.doesNotMatch(constraint, /clerk_id|private/);
  const errorCode = sanitizeProofFailureExcerpt("PROOF_PHASE=spogomi.grant SQLSTATE=23514 PROOF_ERROR_CODE=invalid_event_access_arguments\nDETAIL: clerk_id=private");
  assert.match(errorCode, /PROOF_PHASE=spogomi\.grant SQLSTATE=23514 PROOF_ERROR_CODE=invalid_event_access_arguments/);
  assert.doesNotMatch(errorCode, /clerk_id|private/);
  const routine = sanitizeProofFailureExcerpt("PROOF_PHASE=spogomi.grant SQLSTATE=23514 PROOF_CONSTRAINT=none PROOF_ERROR_CODE=unclassified_postgres_error PROOF_ROUTINE=spogomi_set_event_access\nDETAIL: clerk_id=private");
  assert.match(routine, /PROOF_ROUTINE=spogomi_set_event_access/);
  assert.doesNotMatch(routine, /clerk_id|private/);
});

test("local Supabase proofs reuse the workflow's isolated Docker network when provided", () => {
  assert.deepEqual(supabaseNetworkArgs({}), []);
  assert.deepEqual(
    supabaseNetworkArgs({ CMM_SUPABASE_NETWORK_ID: "cleanmymap-supabase-123-1" }),
    ["--network-id", "cleanmymap-supabase-123-1"],
  );
});

test("pgTAP CLI paths resolve from the checkout root to the canonical test files", () => {
  assert.equal(
    pgtapCliPath("apps/web/supabase/tests/action-buddy-contract.pgtap.sql"),
    "apps/web/supabase/tests/action-buddy-contract.pgtap.sql",
  );
});

test("verbose pgTAP replay inspects the installed extension schema before setting search_path", () => {
  const args = pgtapDiagnosticArgs("apps/web/supabase/tests/example.pgtap.sql", "postgresql://localhost/test", "extensions");
  assert.deepEqual(args.slice(5, 7), ["-c", "SET search_path = extensions, extensions, public"]);
  assert.equal(args.at(-1), "postgresql://localhost/test");
  assert.match(pgtapRuntimeSchemaQueryArgs("postgresql://localhost/test")[6], /pg_extension[\s\S]*extname = 'pgtap'[\s\S]*plan\(integer\)/);
  assert.equal(parsePgtapRuntimeSchema("extensions\n", 0), "extensions");
  assert.throws(() => parsePgtapRuntimeSchema("", 0), /PGTAP_EXTENSION_OR_PLAN_MISSING/);
  assert.throws(() => parsePgtapRuntimeSchema("public\nextensions\n", 0), /PGTAP_RUNTIME_SCHEMA_AMBIGUOUS/);
  assert.throws(() => pgtapDiagnosticArgsForSchema("example.sql", "postgresql://localhost/test", "extensions; DROP SCHEMA public"), /PGTAP_RUNTIME_SCHEMA_INVALID/);
});

test("ephemeral pgTAP setup installs and verifies the extension only on a local database", () => {
  const args = pgtapInstallArgs("postgresql://localhost/test");
  assert.ok(args.includes("create extension if not exists pgtap with schema extensions"));
  assert.equal(args.at(-1), "postgresql://localhost/test");
  assert.throws(() => pgtapInstallArgs("postgresql://remote.example/test"), /Refusing non-local DB_URL/);
});

test("changed pgTAP files can be executed first without changing the inventory", () => {
  const paths = ["a.pgtap.sql", "changed.pgtap.sql", "z.pgtap.sql"];
  assert.deepEqual(prioritizePaths(paths, ["changed.pgtap.sql"]), ["changed.pgtap.sql", "a.pgtap.sql", "z.pgtap.sql"]);
  assert.deepEqual(prioritizePaths(paths, ["missing.pgtap.sql"]), paths);
});

test("targeted proof runner rejects unknown and empty entries before selecting proofs", async () => {
  for (const targets of [
    ["apps/web/supabase/tests/not-registered.pgtap.sql"],
    ["apps/web/supabase/tests/action-needs-contract.pgtap.sql", ""],
  ]) {
    await assert.rejects(() => runSupabaseSqlProof({ targets, run: false, writeReportImpl: () => assert.fail("must reject before writing evidence") }), /Unknown SQL proof target|empty entry/);
  }
});

test("fixture phase failures remain distinct from runtime proof assertions", () => {
  assert.deepEqual(classifyProofFailure({ output: "PROOF_PHASE=fixture.prepare SQLSTATE=22P02" }), {
    category: "FIXTURE_INVALID",
    origin: "FIXTURE_DIAGNOSTIC",
    sqlstate: "22P02",
  });
});

test("pgTAP uses the detailed local CLI path and records a safe first diagnostic", async () => {
  let report;
  const calls = [];
  await assert.rejects(() => runSupabaseSqlProof({
    commandRunner: async (command, args) => {
      calls.push({ command, args });
      return { code: 1, signal: null, timedOut: false, output: "ERROR: permission denied SQLSTATE 42501\nLINE 2: SELECT plan(3);\nnot ok 1 - private fixture" };
    },
    writeReportImpl: (value) => { report = value; },
  }));
  assert.ok(calls[0].args.includes("--debug"));
  assert.ok(calls[0].args.includes("--local"));
  assert.equal(report.firstFailure.stage, "PGTAP");
  assert.equal(report.firstFailure.origin, "POSTGRESQL");
  assert.equal(report.firstFailure.sqlstate, "42501");
  assert.equal(report.firstFailure.evidenceArtifact, "artifacts/ci/supabase-sql-evidence.json");
  assert.deepEqual(report.firstFailure.failedAssertions, [1]);
  assert.equal(report.firstFailure.counts.planned, report.records[0].expectedAssertions);
  assert.deepEqual(report.firstFailure.counts, { planned: report.records[0].expectedAssertions, executed: 1, passed: 0, failed: 1 });
  assert.equal("sqlLine" in report.records[0], false);
  assert.doesNotMatch(JSON.stringify(report), /private fixture/);
});

test("SQL proof diagnostics retain safe phase, SQLSTATE, and constraint metadata", async () => {
  let report;
  await assert.rejects(() => runSupabaseSqlProof({
    commandRunner: async () => ({ code: 1, signal: null, timedOut: false, output: "PROOF_PHASE=spogomi.grant\nSQLSTATE=23514 PROOF_CONSTRAINT=spogomi_event_reviewers_role_check PROOF_ERROR_CODE=invalid_event_access_arguments PROOF_ROUTINE=spogomi_set_event_access\nERROR: 23514: private fixture detail\nPOSITION: 41\nLINE 2: private query values\nCONTEXT: PL/pgSQL function public.spogomi_set_event_access(uuid) line 8 at SQL statement" }),
    writeReportImpl: (value) => { report = value; },
    targets: ["apps/web/supabase/tests/spogomi-referee-qualification.sql"],
  }));
  assert.equal(report.firstFailure.file, "apps/web/supabase/tests/spogomi-referee-qualification.sql");
  assert.equal(report.firstFailure.stage, "SQL_CONTRACT");
  assert.equal(report.firstFailure.phase, "spogomi.grant");
  assert.equal(report.firstFailure.sqlstate, "23514");
  assert.equal(report.firstFailure.constraint, "spogomi_event_reviewers_role_check");
  assert.equal(report.firstFailure.errorCode, "invalid_event_access_arguments");
  assert.equal(report.firstFailure.routine, "spogomi_set_event_access");
  assert.equal(report.records[0].failure.constraint, "spogomi_event_reviewers_role_check");
  assert.equal(report.records[0].failure.position, 41);
  assert.equal(report.records[0].failure.line, 2);
  assert.equal(report.records[0].failure.contextRoutine, "public.spogomi_set_event_access");
  assert.equal(report.records[0].failure.functionLine, 8);
  assert.match(report.records[0].reason, /position=41; line=2; function_line=8/);
  assert.doesNotMatch(JSON.stringify(report), /private fixture detail/);
  assert.doesNotMatch(JSON.stringify(report), /private query values|SQL statement/);
});

test("rejected proof reaches the runner failure exit code", async () => {
  const rejectedRecord = { path: "example.pgtap.sql", status: "NOT_RUN", outcome: "NOT_RUN" };
  assert.throws(
    () => attestProofResult(
      rejectedRecord,
      { code: 0, output: "Files=1, Tests=2, 0 Failed, 0 Ignored, 1 Skipped\nResult: PASS\n" },
      (output) => parsePgTapOutput(output, 2),
    ),
    (error) => /step=SQL_PROOF;/.test(error.message) && !/every planned assertion/.test(error.message),
  );
  assert.equal(rejectedRecord.status, "INTEGRATION_PROOF");
  assert.equal(rejectedRecord.outcome, "FAIL");

  const bailedRecord = { path: "example.pgtap.sql", status: "NOT_RUN", outcome: "NOT_RUN" };
  let bailError;
  assert.throws(
    () => attestProofResult(
      bailedRecord,
      { code: 0, output: "1..2\nok 1 - first\nok 2 - second\nBail out! Connection lost\n" },
      (output) => parsePgTapOutput(output, 2),
    ),
    (error) => {
      bailError = error;
      return /Bail out/.test(error.message);
    },
  );
  assert.equal(bailedRecord.status, "INTEGRATION_PROOF");
  assert.equal(bailedRecord.outcome, "FAIL");
  const originalConsoleError = console.error;
  console.error = () => {};
  try {
    assert.equal(await main(async () => { throw bailError; }), 1);
  } finally {
    console.error = originalConsoleError;
  }
});

test("main rejection returns failure without logging rejected secret details", () => {
  const originalConsoleError = console.error;
  const diagnostics = [];
  console.error = (...args) => diagnostics.push(args.join(" "));
  try {
    assert.equal(reportMainRejection(new Error("token=super-secret-value")), 1);
  } finally {
    console.error = originalConsoleError;
  }
  assert.match(diagnostics.join("\n"), /SUPABASE_SQL_EVIDENCE: FAIL main rejected/);
  assert.doesNotMatch(diagnostics.join("\n"), /super-secret-value/);
});

test("process spawn rejections reach the report as an unexecuted database proof", async () => {
  let report;
  await assert.rejects(
    () => runSupabaseSqlProof({
      commandRunner: async () => { throw new Error("spawn failed"); },
      writeReportImpl: (nextReport) => { report = nextReport; },
    }),
    /COMMAND_START_FAILED/,
  );
  assert.equal(report.outcome, "FAIL");
  const failedRecord = report.records.find((record) => record.category === "PGTAP");
  assert.equal(failedRecord.status, "DB_SEMANTICS_NOT_EXECUTED");
  assert.equal(failedRecord.outcome, "FAIL");
  assert.match(failedRecord.reason, /COMMAND_START_FAILED/);
  assert.doesNotMatch(failedRecord.reason, /spawn failed/);
  assert.ok(report.records.filter((record) => record.status === "NOT_RUN").every((record) => /not reached after failure/.test(record.reason)));
});

test("SQL evidence binds migration and proof file hashes to the checked-out candidate", async () => {
  let report;
  const result = await runSupabaseSqlProof({
    run: false,
    writeReportImpl: (nextReport) => { report = nextReport; },
  });
  const migration = result.migrations.find(({ id }) => id === "20261122000014");
  const proof = result.records.find(({ path }) => path === "apps/web/supabase/tests/action-attendance-registry.pgtap.sql");
  assert.equal(report, result);
  assert.equal(migration.contentSha256, "2f4b4ea37497fa05d67b3566a78b57ef927644c70b41a2983b2487958d885234");
  assert.equal(proof.contentSha256, "3b3d5bfec34afd22791042476c57bae958efadb5ea26249a4893998ba2df203b");
});

test("SQL completion markers cannot precede a later assertion", () => {
  assert.equal(validateSqlContractMarkerPlacement("raise exception 'failure';\nNOTICE_MARKER", "NOTICE_MARKER"), true);
  assert.throws(
    () => validateSqlContractMarkerPlacement("NOTICE_MARKER\nraise exception 'failure';", "NOTICE_MARKER"),
    /precedes a later assertion/,
  );
});

test("destructive Supabase proofs require explicit local ephemeral authorization", () => {
  assert.throws(
    () => assertEphemeralSupabaseTestEnvironment({}),
    /explicit ephemeral authorization/,
  );
  assert.throws(
    () => assertEphemeralSupabaseTestEnvironment({
      CMM_SUPABASE_TEST_ENVIRONMENT: "ephemeral",
      CMM_SUPABASE_EPHEMERAL_TEST_AUTHORIZATION: "I_UNDERSTAND_EPHEMERAL_ONLY",
      SUPABASE_URL: "https://production.supabase.co",
    }),
    /refuse non-local/,
  );
  assert.equal(assertEphemeralSupabaseTestEnvironment({
    CMM_SUPABASE_TEST_ENVIRONMENT: "ephemeral",
    CMM_SUPABASE_EPHEMERAL_TEST_AUTHORIZATION: "I_UNDERSTAND_EPHEMERAL_ONLY",
    SUPABASE_URL: "http://127.0.0.1:54321",
  }), true);
});

test("public evidence sanitization strips forbidden authentication/session vocabulary from markers and excerpts", () => {
  const forbiddenPattern = /\b(?:authorization|cookie|set-cookie|bearer|storageState|access_token|refresh_token|session(?:_?id|_?token)?|clerk(?:_?session)?|supabase(?:_?service)?_?role)\b/i;
  const rawMarker = "EXECUTED_DB_CONTRACT: optimistic individual-impact revision, partial PATCH, authorization withdrawal and two-session contract passed";
  const sanitized = sanitizePublicEvidenceText(rawMarker);
  assert.doesNotMatch(sanitized, forbiddenPattern);

  const excerpt = sanitizeProofFailureExcerpt("ERROR: two-session authorization check failed for clerk_session");
  assert.doesNotMatch(excerpt, forbiddenPattern);
});

test("targeted SQL proof selection runs only requested targets and continues across independent failures with timing", async () => {
  let report;
  const targets = [
    "e2e/profile-security.sql",
    "e2e/security-03-bug-report.sql",
  ];
  let callIndex = 0;
  await assert.rejects(() => runSupabaseSqlProof({
    targets,
    commandRunner: async () => {
      callIndex += 1;
      if (callIndex === 1) {
        return { code: 1, signal: null, timedOut: false, output: "ERROR: forced failure SQLSTATE 42501" };
      }
      return {
        code: 0,
        signal: null,
        timedOut: false,
        output: "EXECUTED_DB_CONTRACT: SECURITY-03 bug-report boundary contract passed",
      };
    },
    writeReportImpl: (nextReport) => { report = nextReport; },
  }));
  assert.equal(callIndex, 2);
  assert.equal(report.selectionMode, "targeted");
  assert.equal(report.records.length, 2);
  assert.equal(report.records[0].outcome, "FAIL");
  assert.equal(report.records[1].outcome, "PASS");
  assert.equal(typeof report.records[0].durationMs, "number");
  assert.equal(report.timingSummary.count, 2);
});

test("main prints a bounded redacted summary of all failed SQL proof records without secrets", async () => {
  const report = {
    outcome: "FAIL",
    records: [
      {
        path: "apps/web/supabase/tests/first.pgtap.sql",
        outcome: "FAIL",
        evidenceArtifact: "artifacts/ci/supabase-sql-evidence.json",
        counts: { planned: 10, executed: 10, passed: 9, failed: 1 },
        failure: {
          category: "ASSERTION_FAILED",
          phase: "TAP",
          sqlstate: "23514",
          sourceLine: 48,
          constraint: "personal_ai_snapshot_shape token=super-secret-value",
          routine: "enforce_association_action_review_contract",
          failedAssertions: [3, 8],
        },
      },
      {
        path: "apps/web/supabase/tests/second.pgtap.sql",
        outcome: "FAIL",
        evidenceArtifact: "artifacts/ci/supabase-sql-evidence.json",
        counts: { planned: 5, executed: 2, passed: 2, failed: 0 },
        failure: { category: "UNCAUGHT_SQL_ERROR", sqlstate: "23503", sourceLine: 74 },
      },
      {
        path: "apps/web/supabase/tests/passing.pgtap.sql",
        outcome: "PASS",
      },
    ],
  };

  const fullSummary = formatSqlProofFailureSummary(report);
  assert.match(fullSummary, /SUPABASE_SQL_FAILURE\[1\/2\]: file=apps\/web\/supabase\/tests\/first\.pgtap\.sql/);
  assert.match(fullSummary, /sqlstate=23514/);
  assert.match(fullSummary, /line=48/);
  assert.match(fullSummary, /assertions=3,8/);
  assert.match(fullSummary, /SUPABASE_SQL_FAILURE\[2\/2\]: file=apps\/web\/supabase\/tests\/second\.pgtap\.sql/);
  assert.doesNotMatch(fullSummary, /passing\.pgtap\.sql/);
  assert.doesNotMatch(fullSummary, /super-secret-value/);

  const bounded = formatSqlProofFailureSummary(report, { maxFailures: 1 });
  assert.match(bounded, /SUPABASE_SQL_FAILURE_TRUNCATED: omitted=1/);

  const originalConsoleError = console.error;
  const captured = [];
  console.error = (...args) => captured.push(args.join(" "));
  try {
    assert.equal(await main(async () => { throw new Error("sql failed"); }, { readReport: () => report }), 1);
    assert.equal(await main(async () => { throw new Error("sql failed"); }, { readReport: () => { throw new Error("ENOENT"); } }), 1);
  } finally {
    console.error = originalConsoleError;
  }
  const output = captured.join("\n");
  assert.match(output, /SUPABASE_SQL_FAILURE\[1\/2\]/);
  assert.match(output, /SUPABASE_SQL_FAILURE\[2\/2\]/);
  assert.doesNotMatch(output, /super-secret-value/);
});
