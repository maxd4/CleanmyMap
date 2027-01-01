import { test } from "node:test";
import {
  assert,
  assertPgTapPlanMatchesAssertions,
  attestProofResult,
  buildSqlInvestigationFailures,
  inventorySqlProofs,
  mergeSqlProofDiagnosticFailure,
  parseTerritorialRevisionNotice,
  readFileSync,
  sanitizeProofFailureExcerpt,
} from './run-supabase-sql-proof.test-support.mjs';

const expectedMultiSession = [
  "apps/web/supabase/tests/profiles-handle-concurrency.test.mjs",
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
];

test("SQL investigation signatures keep failed proof identity and omit raw diagnostic details", () => {
  const failures = buildSqlInvestigationFailures([
    {
      path: "apps/web/supabase/tests/reports-contract.sql",
      category: "PGTAP",
      outcome: "FAIL",
      failure: {
        category: "POSTGRES_FAIL",
        phase: "sql-proof",
        sqlstate: "23514",
        failedAssertions: [4],
      },
      reason: "private token=must-not-escape",
    },
    { path: "apps/web/supabase/tests/passing-contract.sql", category: "PGTAP", outcome: "PASS" },
  ]);

  assert.equal(failures.length, 1);
  assert.equal(failures[0].signature.file, "apps/web/supabase/tests/reports-contract.sql");
  assert.equal(failures[0].signature.sqlstate, "23514");
  assert.equal(failures[0].signatureId.length, 64);
  assert.doesNotMatch(JSON.stringify(failures), /private token|must-not-escape/);
});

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
    "apps/web/supabase/tests/community-page-evaluations.pgtap.sql",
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
  assert.deepEqual(inventory.multisession, expectedMultiSession);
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

test("community page evaluation pgTAP plan matches its assertions", () => {
  const path = new URL("../../apps/web/supabase/tests/community-page-evaluations.pgtap.sql", import.meta.url);
  assertPgTapPlanMatchesAssertions(readFileSync(path, "utf8"), "community page evaluations");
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
