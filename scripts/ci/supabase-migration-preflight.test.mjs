import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import { parseSupabaseJson } from "./audit-supabase-release.mjs";
import { classifyMigrationSql, findSqlContractCompatibilityIssues } from "./supabase-migration-sql.mjs";
import {
  buildReadOnlyCommandArgs,
  buildSensitiveExpectedDigests,
  classifyMigrationRisk,
  evaluatePreflight,
  isSensitiveMigration,
  preflightExitCode,
  proofFilesForMigration,
  readEvidencePayload,
  readLocalMigrations,
  resolveSqlProofPlan,
  restrictedPublicGrantIssues,
  runPreflight,
} from "./supabase-migration-preflight.mjs";
import { canonicalProofInputEvidence, sqlProofDependencyEvidence } from "./supabase-sql-proof-lifecycle.mjs";

function alignedHistory(localIds = ["20261113000001", "20261114000001"], remoteIds = localIds) {
  return { localIds, remoteIds, pending: localIds.slice(remoteIds.length), aligned: remoteIds.every((id, index) => id === localIds[index]) };
}

test("scopes sensitive proof only for the exact reviewed migration content", () => {
  const migrations = readLocalMigrations().filter((entry) => ["20261223000001", "20261224000001"].includes(entry.id));
  const plan = resolveSqlProofPlan(migrations);
  assert.equal(plan.requiredByMigration.length, 2);
  assert.ok(plan.requiredByMigration[0].proofPaths.includes("apps/web/supabase/tests/personal-ai-scoped-links.pgtap.sql"));
  assert.ok(plan.requiredByMigration[1].proofPaths.includes("apps/web/supabase/tests/personal-ai-unified-persistence.pgtap.sql"));
  assert.ok(plan.requiredTargets.includes("e2e/personal-ai-write-concurrency.mjs"));
  const changed = resolveSqlProofPlan([{ ...migrations[0], sqlSha256: "0".repeat(64) }]);
  assert.ok(changed.requiredTargets.length > plan.requiredByMigration[0].proofPaths.length);
});

const readyContext = { projectRef: "a".repeat(20), projectMatched: true, authSource: "NATIVE_CREDENTIAL_STORE" };

test("preflight invokes only read-only commands and fails closed on malformed or failed CLI responses", () => {
  const directory = mkdtempSync(resolve(tmpdir(), "cmm-preflight-cli-"));
  const id = "20261113000001";
  try {
    writeFileSync(resolve(directory, id + "_example.sql"), "create table public.example(id integer);");
    assert.throws(() => runPreflight({ argv: [] }), /dry-run is mandatory/);
    for (const mode of ["aligned", "pending", "malformed", "failed", "advisors"]) {
      const calls = [];
      const runner = (args) => {
        calls.push(args);
        if (mode === "failed" && args[0] === "branches") return { status: 1, stderr: "unavailable" };
        if (mode === "malformed" && args[0] === "migration") return { status: 0, stdout: "invalid JSON" };
        const payload = args[0] === "projects" ? [{ ref: readyContext.projectRef }]
          : args[0] === "migration" ? { migrations: mode === "aligned" ? [{ local: id, remote: id }] : [] }
          : args[0] === "db" && args[1] === "push" ? { migrations: mode === "aligned" ? [] : [id] }
          : args[1] === "advisors" && mode === "advisors" ? { findings: [
            { level: "WARN" }, { severity: "ERROR", regression: true }, { critical: true, introducedBy: "pending" },
          ] } : [];
        return { status: 0, stdout: JSON.stringify(payload), stderr: "" };
      };
      const result = runPreflight({ argv: ["--dry-run"], env: { SUPABASE_PROJECT_REF: readyContext.projectRef, CI: "true" }, runner, migrationRoot: directory });
      assert.equal(result.status, mode === "aligned" ? "ALIGNED" : mode === "pending" ? "READY_TO_APPLY" : "BLOCKED");
      assert.equal(result.remoteWrites, "NONE");
      if (mode === "advisors") {
        assert.ok(result.causes.some((cause) => cause.code === "SECURITY_ADVISOR_CRITICAL"));
        assert.ok(result.causes.some((cause) => cause.code === "ADVISOR_REGRESSION"));
        assert.equal(result.advisors.historicalSecurityCount, 1);
      }
      assert.equal(calls.length, 6);
      assert.ok(calls.filter((args) => args[0] === "db" && args[1] === "push").every((args) => args.includes("--dry-run")));
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("reads multiple explicitly supplied SQL evidence artifacts without falling back when one is missing", () => {
  const directory = mkdtempSync(resolve(tmpdir(), "cmm-supabase-evidence-"));
  try {
    const first = { githubActions: { runId: "1" } };
    const second = { githubActions: { runId: "2" } };
    const firstPath = resolve(directory, "first.json");
    const secondPath = resolve(directory, "second.json");
    writeFileSync(firstPath, JSON.stringify(first));
    writeFileSync(secondPath, JSON.stringify(second));

    assert.deepEqual(readEvidencePayload({ argv: [`--evidence=${firstPath}`, `--evidence=${secondPath}`] }), [first, second]);
    assert.equal(readEvidencePayload({ argv: [`--evidence=${firstPath}`, `--evidence=${resolve(directory, "missing.json")}`] }), null);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("skips missing optional default evidence paths and de-duplicates the configured path", () => {
  const directory = mkdtempSync(resolve(tmpdir(), "cmm-supabase-default-evidence-"));
  try {
    const payload = { schemaVersion: 2, candidateSha: "a".repeat(40) };
    const configuredPath = resolve(directory, "evidence.json");
    writeFileSync(configuredPath, JSON.stringify(payload));

    assert.deepEqual(readEvidencePayload({
      env: { CMM_SUPABASE_EVIDENCE_PATH: configuredPath },
    }, directory), payload);
    assert.equal(readEvidencePayload({
      env: { CMM_SUPABASE_EVIDENCE_PATH: resolve(directory, "missing.json") },
    }, directory), null);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("parses the single CLI JSON payload with human stdout and stderr diagnostics", () => {
  const payload = { migrations: [{ local: "20261114000001", remote: "" }] };
  assert.deepEqual(parseSupabaseJson({ status: 0, stdout: `Would push these migrations:\n${JSON.stringify(payload)}`, stderr: "Connecting to remote database..." }, "migration list"), payload);
  assert.deepEqual(parseSupabaseJson({ status: 0, stdout: `DRY RUN:\n${JSON.stringify({ dryRun: true, migrations: ["20261114000001.sql"] })}`, stderr: "Connecting to remote database..." }, "Supabase db push dry-run"), { dryRun: true, migrations: ["20261114000001.sql"] });
});

test("rejects malformed or ambiguous CLI payloads", () => {
  assert.throws(() => parseSupabaseJson({ status: 0, stdout: "not json", stderr: "" }, "migration list"), /no JSON payload/);
  assert.throws(() => parseSupabaseJson({ status: 0, stdout: "{}", stderr: "{}" }, "migration list"), /ambiguous JSON payload/);
  assert.throws(() => parseSupabaseJson({ status: 0, stdout: "{} {}", stderr: "" }, "migration list"), /ambiguous JSON payload/);
  assert.throws(() => parseSupabaseJson({ status: 0, stdout: "{}", stderr: "diagnostic {}" }, "migration list"), /ambiguous JSON payload on stderr/);
  assert.throws(() => parseSupabaseJson({ status: 0, stdout: 'text {"migrations": []} trailing text', stderr: "" }, "migration list"), /no JSON payload/);
  assert.throws(() => parseSupabaseJson({ status: 0, stdout: "{}", stderr: "" }, "migration list"), /unsupported structured payload/);
  assert.throws(() => parseSupabaseJson({ status: 1, stdout: "", stderr: "permission denied" }, "migration list"), /unavailable/);
});

test("classifies RPC DML as embedded and migration DML as executed", () => {
  const rpc = classifyMigrationSql("create function public.write_row() returns void language plpgsql as $$ begin insert into public.rows(id) values (1); end $$;");
  assert.equal(rpc.dataMutation, false);
  assert.equal(rpc.embeddedDml, true);
  assert.deepEqual(classifyMigrationSql("insert into public.rows(id) values (1); update public.rows set id = 2;"), { dataMutation: true, destructive: false, embeddedDml: false, reviewRequired: false, authorizationChanges: false, classification: ["EXECUTED_DML"] });
  assert.equal(classifyMigrationSql("do $$ begin delete from public.rows; end $$;").dataMutation, true);
});

test("qualifies only the reviewed welcome-contact catalog migration", () => {
  const file = "20261122000004_action_accessibility_welcome_contact_role.sql";
  const sql = readFileSync(resolve("apps/web/supabase/migrations", file), "utf8");
  const approved = classifyMigrationSql(sql, { id: "20261122000004", file });
  assert.equal(approved.dataMutation, false);
  assert.equal(approved.reviewedDataMutation, "20261122000004");
  assert.equal(approved.approval.kind, "BOUNDED_IDEMPOTENT_BACKFILL");
  for (const [id, candidateFile, candidateSql] of [
    ["20261122000005", file, sql],
    ["20261122000004", "other.sql", sql],
    ["20261122000004", file, sql.replace("welcome_contact", "another_role")],
    ["20261122000004", file, `${sql}\ndelete from public.action_field_role_catalog;`],
  ]) {
    const result = classifyMigrationSql(candidateSql, { id, file: candidateFile });
    assert.equal(result.dataMutation, true);
    assert.equal(result.reviewedDataMutation, undefined);
  }
});

test("approves only the exact attendance registry backfill and leaves destructive SQL blocked", () => {
  const file = "20261122000014_private_action_attendance_registry.sql";
  const sql = readFileSync(resolve("apps/web/supabase/migrations", file), "utf8");
  const approved = classifyMigrationSql(sql, { id: "20261122000014", file });
  assert.equal(approved.dataMutation, false);
  assert.equal(approved.reviewedDataMutation, "20261122000014");
  assert.deepEqual(approved.approval.proofs.map(({ path: proofPath }) => proofPath), [
    "apps/web/supabase/tests/action-attendance-registry.pgtap.sql",
    "e2e/action-attendance-registry-concurrency.mjs",
  ]);
  assert.equal(classifyMigrationSql(`${sql}\ndelete from public.actions;`, { id: "20261122000014", file }).dataMutation, true);
  assert.equal(classifyMigrationSql(sql.replace(/do nothing/i, "DO UPDATE SET revision = revision"), { id: "20261122000014", file }).dataMutation, true);
});

test("approves only the exact current-snapshot collector denominator backfill", () => {
  const file = "20261201000001_use_admissible_snapshots_for_collection_reference_v2.sql";
  const sql = readFileSync(resolve("apps/web/supabase/migrations", file), "utf8");
  const approved = classifyMigrationSql(sql, { id: "20261201000001", file });
  assert.equal(approved.dataMutation, false);
  assert.equal(approved.reviewedDataMutation, "20261201000001");
  assert.deepEqual(approved.approval.proofs.map(({ path: proofPath }) => proofPath), [
    "apps/web/supabase/tests/action-statistical-public-views.pgtap.sql",
  ]);
  assert.equal(classifyMigrationSql(`${sql}\ndelete from public.actions;`, { id: "20261201000001", file }).dataMutation, true);
  assert.equal(classifyMigrationSql(sql.replace("v.collectors_count is distinct from a.collectors_count", "false"), { id: "20261201000001", file }).dataMutation, true);
});

test("requires review for SQL whose execution timing is indeterminate", () => {
  assert.equal(classifyMigrationSql("alter table public.rows execute format('delete from public.rows');").reviewRequired, true);
});

test("detects a dropped RPC consumed by the application but ignores a recreated RPC", () => {
  const source = 'supabase.rpc("old_contract")';
  assert.deepEqual(findSqlContractCompatibilityIssues("drop function public.old_contract();", source), [{ contract: "public.old_contract", consumer: "rpc" }]);
  assert.deepEqual(findSqlContractCompatibilityIssues("drop function public.old_contract(); create function public.old_contract() returns void language sql as $$ select 1 $$;", source), []);
});

test("returns ALIGNED for convergent history without runtime or application proof", () => {
  const summary = evaluatePreflight({ ...readyContext, history: alignedHistory(), dryRunIds: [], advisors: { rlsFindings: [{ level: "WARN" }], historicalSecurity: [{ level: "WARN" }], historicalPerformance: [{ level: "INFO" }] } });
  assert.equal(summary.status, "ALIGNED");
  assert.deepEqual(summary.pending, []);
});

test("returns READY_TO_APPLY from canonical Supabase evidence without deployment proof", () => {
  const localIds = ["20261113000001", "20261114000001", "20261114000002", "20261114000003"];
  const pending = localIds.slice(2);
  const summary = evaluatePreflight({ ...readyContext, authSource: "ENV_SECRET", history: alignedHistory(localIds, localIds.slice(0, 2)), dryRunIds: pending, advisors: { rlsFindings: [{ level: "INFO" }], actionableSecurity: [{ level: "WARN" }], actionablePerformance: [{ level: "WARN" }], criticalSecurity: [], criticalPerformance: [], regressions: [] }, analyses: pending.map((id) => ({ id, dataMutation: false, destructive: false, reviewRequired: false, forwardDependencies: [], sqlContractIssues: [] })) });
  assert.equal(summary.status, "READY_TO_APPLY");
  assert.deepEqual(summary.pending, pending);
});

test("favorable statuses alone are the only zero-exit preflight results", () => {
  assert.equal(preflightExitCode("ALIGNED"), 0);
  assert.equal(preflightExitCode("READY_TO_APPLY"), 0);
  assert.equal(preflightExitCode("BLOCKED"), 2);
  assert.equal(preflightExitCode("DIVERGED"), 2);
});

test("does not require deployment proof for a compatible migration queue", () => {
  const base = { ...readyContext, history: alignedHistory(["20261114000001", "20261114000002"], ["20261114000001"]), dryRunIds: ["20261114000002"], analyses: [{ id: "20261114000002", dataMutation: false, destructive: false, reviewRequired: false, forwardDependencies: [], sqlContractIssues: [] }] };
  const summary = evaluatePreflight(base);
  assert.equal(summary.status, "READY_TO_APPLY");
});

test("returns DIVERGED when the remote sequence is not a local prefix", () => {
  const localIds = ["20261113000001", "20261114000001", "20261114000002"];
  const summary = evaluatePreflight({ ...readyContext, history: { ...alignedHistory(localIds, [localIds[0], "20261114000099"]), pending: [localIds[2]], aligned: false }, dryRunIds: [localIds[2]] });
  assert.equal(summary.status, "DIVERGED");
  assert.ok(summary.causes.some((cause) => cause.code === "MIGRATION_HISTORY_DIVERGED"));
});

test("attributes the first blocker to its migration and reports unrelated failures globally", () => {
  const pending = ["20261114000001", "20261114000002"];
  const analyses = [{ id: pending[1], dataMutation: true }];
  assert.equal(evaluatePreflight({
    ...readyContext,
    history: alignedHistory(pending, []),
    dryRunIds: pending,
    analyses,
    commandFailures: ["Supabase security advisors"],
  }).firstBlockingMigration, pending[1]);
  assert.equal(evaluatePreflight({
    ...readyContext,
    history: alignedHistory(pending, []),
    dryRunIds: pending,
    commandFailures: ["Supabase security advisors"],
  }).firstBlockingMigration, "GLOBAL");
});

test("blocks unverified access, actual mutations, indeterminate SQL and critical regressions", () => {
  const base = { ...readyContext, history: alignedHistory(["20261114000001", "20261114000002"], ["20261114000001"]), dryRunIds: ["20261114000002"] };
  const access = evaluatePreflight({ ...base, projectMatched: false, authSource: "UNKNOWN" });
  assert.equal(access.status, "BLOCKED");
  assert.ok(access.causes.some((cause) => cause.code === "CLI_AUTH_OR_TARGET_UNVERIFIED"));
  const mutation = evaluatePreflight({ ...base, analyses: [{ id: "20261114000002", dataMutation: true, destructive: false, forwardDependencies: [] }] });
  assert.equal(mutation.status, "BLOCKED");
  assert.ok(mutation.causes.some((cause) => cause.code === "MIGRATION_DATA_RISK"));
  const review = evaluatePreflight({ ...base, analyses: [{ id: "20261114000002", dataMutation: false, destructive: false, reviewRequired: true, forwardDependencies: [] }] });
  assert.ok(review.causes.some((cause) => cause.code === "MIGRATION_REVIEW_REQUIRED"));
  const critical = evaluatePreflight({ ...base, advisors: { criticalSecurity: [{ level: "CRITICAL" }], criticalPerformance: [], regressions: [] } });
  assert.equal(critical.status, "BLOCKED");
  assert.ok(critical.causes.some((cause) => cause.code === "SECURITY_ADVISOR_CRITICAL"));
  const error = evaluatePreflight({ ...base, advisors: { criticalSecurity: [{ level: "ERROR" }], criticalPerformance: [], regressions: [] } });
  assert.equal(error.status, "BLOCKED");
  const regression = evaluatePreflight({ ...base, advisors: { criticalSecurity: [], criticalPerformance: [], regressions: [{ level: "WARN", regression: true }] } });
  assert.equal(regression.status, "BLOCKED");
});

test("blocks a pending incompatible SQL contract", () => {
  const summary = evaluatePreflight({ ...readyContext, history: alignedHistory(["20261114000001", "20261114000002"], ["20261114000001"]), dryRunIds: ["20261114000002"], analyses: [{ id: "20261114000002", dataMutation: false, destructive: false, forwardDependencies: [], sqlContractIssues: [{ contract: "public.old_rpc" }] }] });
  assert.equal(summary.status, "BLOCKED");
  assert.ok(summary.causes.some((cause) => cause.code === "SQL_CONTRACT_INCOMPATIBLE"));
});

test("exposes only read-only Supabase commands", () => {
  const commands = buildReadOnlyCommandArgs("a".repeat(20));
  const rendered = commands.flat().join(" ").toLowerCase();
  assert.equal(commands.some((command) => command.includes("--yes")), false);
  assert.equal(rendered.includes("migration repair"), false);
  assert.equal(rendered.includes("reset"), false);
  assert.equal(rendered.includes("db push --dry-run"), true);
  assert.equal(rendered.includes("--project-ref=aaaaaaaaaaaaaaaaaaaa"), true);
  assert.equal(commands[2].includes("--linked"), false);
  assert.equal(commands[3].includes("--linked"), false);
  assert.deepEqual(commands[2].slice(-2), ["--output-format", "json"]);
  assert.deepEqual(commands[3].slice(-2), ["--output-format", "json"]);
});

test("requires valid ephemeral evidence with matching canonical digests for sensitive pending migrations", () => {
  const file = "20261122000014_private_action_attendance_registry.sql";
  const sql = readFileSync(resolve("apps/web/supabase/migrations", file), "utf8");
  const sensitiveAnalysis = { id: "20261122000014", file, forwardDependencies: [], sqlContractIssues: [], ...classifyMigrationSql(sql, { id: "20261122000014", file }) };
  const { digests, missingFiles, missingProofDeclarations, requiredProofTargets } = buildSensitiveExpectedDigests([sensitiveAnalysis]);
  assert.deepEqual(missingFiles, []);
  assert.deepEqual(missingProofDeclarations, []);
  assert.equal(Object.keys(digests).length, 11);
  assert.deepEqual(requiredProofTargets, ["apps/web/supabase/tests/action-attendance-registry.pgtap.sql", "e2e/action-attendance-registry-concurrency.mjs"]);

  const base = {
    ...readyContext,
    history: alignedHistory(["20261122000013", "20261122000014"], ["20261122000013"]),
    dryRunIds: ["20261122000014"],
    analyses: [sensitiveAnalysis],
    verifyGitHubRun: () => ({ ok: true }),
  };

  const missing = evaluatePreflight(base);
  assert.equal(missing.status, "BLOCKED");
  assert.equal(missing.sensitiveProofStatus, "BLOCKED");
  assert.ok(missing.causes.some((cause) => cause.code === "SENSITIVE_PROOF_INVALID"));

  const validEvidence = {
    schemaVersion: 2,
    kind: "cleanmymap-supabase-sql-evidence",
    workflow: "supabase-sql-proof-ephemeral",
    githubActions: {
      repository: "maxd4/CleanmyMap",
      workflow: "supabase-sql-proof-ephemeral",
      ref: "refs/heads/main",
      runId: "45578866716",
      runAttempt: "1",
    },
    candidateSha: "1".repeat(40),
    headSha: "1".repeat(40),
    provenance: "COMMITTED_SNAPSHOT",
    proofMode: "PROOF",
    outcome: "PASS",
    canonicalInputs: canonicalProofInputEvidence(),
    dependencies: sqlProofDependencyEvidence(requiredProofTargets),
    workflowStages: [
      { stage: "bootstrap", status: "PASS" },
      { stage: "dbReset", status: "PASS" },
      { stage: "migrations", status: "PASS" },
      { stage: "seed", status: "PASS" },
      { stage: "schemaSeedValidation", status: "PASS" },
      { stage: "sqlProofRunner", status: "PASS" },
    ],
    migrations: [
      { id: "20261122000014", path: `apps/web/supabase/migrations/${file}`, contentSha256: digests[`apps/web/supabase/migrations/${file}`] },
    ],
    records: [
      { path: "apps/web/supabase/tests/action-attendance-registry.pgtap.sql", status: "INTEGRATION_PROOF", outcome: "PASS", contentSha256: digests["apps/web/supabase/tests/action-attendance-registry.pgtap.sql"] },
      { path: "e2e/action-attendance-registry-concurrency.mjs", status: "INTEGRATION_PROOF", outcome: "PASS", contentSha256: digests["e2e/action-attendance-registry-concurrency.mjs"] },
    ],
  };

  const passed = evaluatePreflight({ ...base, evidence: validEvidence });
  assert.equal(passed.status, "READY_TO_APPLY", JSON.stringify(passed.causes));
  assert.equal(passed.sensitiveProofStatus, "PASS");

  // Declarative COMMITTED_SNAPSHOT without verified GitHub Actions run fails
  const unverifiedOrigin = evaluatePreflight({ ...base, evidence: validEvidence, verifyGitHubRun: () => ({ ok: false, reason: "gh unavailable" }) });
  assert.equal(unverifiedOrigin.status, "BLOCKED");
  assert.ok(unverifiedOrigin.causes.some((cause) => cause.code === "SENSITIVE_PROOF_INVALID"));

  const wrongProvenance = evaluatePreflight({ ...base, evidence: { ...validEvidence, provenance: "WORKTREE_LIVE" } });
  assert.equal(wrongProvenance.status, "BLOCKED");
  assert.ok(wrongProvenance.causes.some((cause) => cause.code === "SENSITIVE_PROOF_INVALID"));
});

test("resolves all proof targets once with stable deduplication and complete missing-target output", () => {
  const known = "apps/web/supabase/tests/action-statistical-public-views.pgtap.sql";
  const missing = "apps/web/supabase/tests/not-yet-created.pgtap.sql";
  const analyses = [
    { id: "20261201000001", approval: { proofs: [{ path: known }] } },
    { id: "20261201000002", approval: { proofs: [{ path: known }, { path: missing }] } },
  ];
  const plan = resolveSqlProofPlan(analyses);
  assert.deepEqual(plan.requiredTargets, [known, missing]);
  assert.deepEqual(plan.missingTargets, [missing]);
  assert.deepEqual(plan.requiredByMigration.map(({ proofPaths }) => proofPaths), [[known], [known, missing]]);
});

test("selects map projection proofs by modified contract, not shared table references", () => {
  const migration = "20261130000001_public_map_notes_projection.sql";
  const mapProofs = [
    "apps/web/supabase/tests/action-statistical-public-views.pgtap.sql",
    "apps/web/supabase/tests/action-event-timezones-integrity.pgtap.sql",
  ];
  const unrelatedProofs = [
    "apps/web/supabase/tests/action-rides-transactions-contract.pgtap.sql",
    "apps/web/supabase/tests/spogomi-registration-quiz.sql",
    "apps/web/supabase/tests/spogomi-referee-qualification.sql",
    "apps/web/supabase/tests/reports-persistent-contract.sql",
  ];
  const { digests, missingFiles, missingProofDeclarations } = buildSensitiveExpectedDigests([{
    id: migration.slice(0, 14),
    file: migration,
    securityDefinerChanges: true,
    modifiedObjects: [
      "public.public_action_map_observed_coverage",
      "public.public_action_map_notes",
      "public.actions_map_feed",
    ],
    // Shared tables are read by the RPC but are not changed by this migration.
    referencedObjects: ["public.actions", "public.spotter_sites"],
  }]);

  assert.deepEqual(missingFiles, []);
  assert.deepEqual(missingProofDeclarations, []);
  const selected = Object.keys(digests);
  for (const proof of mapProofs) assert.ok(selected.includes(proof), `${proof} remains required`);
  for (const proof of unrelatedProofs) assert.ok(!selected.includes(proof), `${proof} has no declared dependency`);

  const reconciliation = readLocalMigrations().find(({ id }) => id === "20261129160000");
  assert.ok(reconciliation.modifiedObjects.includes("private.apply_brigade_verte_action_reconciliation"));
  assert.deepEqual(proofFilesForMigration(reconciliation).sort(), [
    "apps/web/supabase/tests/brigade-verte-historical-reconciliation.pgtap.sql",
    "e2e/action-reconciliation-concurrency.mjs",
  ]);
});

test("readLocalMigrations includes GRANT, REVOKE and TRIGGER targets before selecting proofs", () => {
  const directory = mkdtempSync(resolve(tmpdir(), "cmm-supabase-modified-privilege-targets-"));
  try {
    writeFileSync(resolve(directory, "20261201000001_map_projection.sql"), `
      create or replace function public.actions_map_feed()
      returns jsonb language sql security definer as $$ select '{}'::jsonb $$;
    `);
    writeFileSync(resolve(directory, "20261201000002_mixed_map_grant.sql"), `
      create or replace function public.actions_map_feed()
      returns jsonb language sql security definer as $$ select '{}'::jsonb $$;
      grant select on table private.organizer_notes to anon;
      revoke update on table public.actions from anon;
    `);
    writeFileSync(resolve(directory, "20261201000003_trigger_targets.sql"), `
      create trigger organizer_notes_audit before update on private.organizer_notes
        for each row execute function private.audit_organizer_notes();
      alter trigger organizer_notes_audit on private.organizer_notes rename to organizer_notes_audit_v2;
      drop trigger if exists organizer_notes_audit_v2 on private.organizer_notes;
    `);
    writeFileSync(resolve(directory, "20261201000004_unresolved_grant.sql"), `
      grant select on all tables in schema private to anon;
    `);
    writeFileSync(resolve(directory, "20261201000005_unresolved_trigger.sql"), `
      do $$ begin
        execute format('create trigger %I before update on %I.%I for each row execute function private.audit_row()', 'dynamic_audit', 'private', 'organizer_notes');
      end $$;
    `);
    writeFileSync(resolve(directory, "20261201000006_function_signature_grants.sql"), `
      grant execute on function
        public.actions_map_feed(text, numeric(12, 2)),
        public.actions_map_feed(uuid)
      to authenticated;
    `);

    const analyses = readLocalMigrations(directory);
    const projection = analyses.find(({ id }) => id === "20261201000001");
    const mixed = analyses.find(({ id }) => id === "20261201000002");
    const trigger = analyses.find(({ id }) => id === "20261201000003");
    const unresolvedGrant = analyses.find(({ id }) => id === "20261201000004");
    const unresolvedTrigger = analyses.find(({ id }) => id === "20261201000005");
    const functionGrants = analyses.find(({ id }) => id === "20261201000006");

    assert.deepEqual(proofFilesForMigration(projection).sort(), [
      "apps/web/supabase/tests/action-event-timezones-integrity.pgtap.sql",
      "apps/web/supabase/tests/action-statistical-public-views.pgtap.sql",
    ]);
    assert.ok(mixed.modifiedObjects.includes("private.organizer_notes"));
    assert.ok(mixed.modifiedObjects.includes("public.actions"));
    assert.equal(mixed.grantChanges, true);
    assert.equal(mixed.riskClass, "SENSITIVE");
    assert.ok(proofFilesForMigration(mixed).includes("apps/web/supabase/tests/action-rides-transactions-contract.pgtap.sql"));
    assert.ok(trigger.modifiedObjects.includes("private.organizer_notes"));
    assert.equal(trigger.triggerChanges, true);
    assert.ok(proofFilesForMigration(trigger).includes("apps/web/supabase/tests/action-rides-transactions-contract.pgtap.sql"));
    assert.ok(unresolvedGrant.modifiedObjects.includes("__unresolved_modified_object__"));
    assert.ok(proofFilesForMigration(unresolvedGrant).includes("apps/web/supabase/tests/action-rides-transactions-contract.pgtap.sql"));
    assert.ok(unresolvedTrigger.modifiedObjects.includes("__unresolved_modified_object__"));
    assert.ok(proofFilesForMigration(unresolvedTrigger).includes("apps/web/supabase/tests/action-rides-transactions-contract.pgtap.sql"));
    assert.deepEqual(functionGrants.modifiedObjects, ["public.actions_map_feed"]);
    assert.deepEqual(proofFilesForMigration(functionGrants).sort(), [
      "apps/web/supabase/tests/action-event-timezones-integrity.pgtap.sql",
      "apps/web/supabase/tests/action-statistical-public-views.pgtap.sql",
    ]);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("blocks post-cutoff grants that reopen private action and signalement columns", () => {
  const cases = [
    ["table select", "grant select on table public.actions to anon;"],
    ["combined table privileges", "grant select, update on table public.actions to authenticated;"],
    ["all table", "grant all privileges on public.actions to authenticated;"],
    ["dynamic format", "do $$ begin execute format('grant select (%s) on table public.actions to %s', 'notes, preparation_data', 'anon'); end $$;"],
    ["action private columns", "grant select (notes, preparation_data) on public.actions to anon;"],
    ["organizer identity", "grant select (organizer_clerk_id) on public.action_organizers to authenticated;"],
    ["signalement insert", "grant insert on public.trash_spotter_spots to anon;"],
    ["signalement private column", "grant select (user_id) on public.trash_spotter_spots to authenticated;"],
  ];
  for (const [label, sql] of cases) {
    assert.ok(restrictedPublicGrantIssues(sql).length > 0, label);
  }

  const directory = mkdtempSync(resolve(tmpdir(), "cmm-preflight-action-grants-"));
  const migrationRoot = resolve(directory, "apps/web/supabase/migrations");
  const id = "20270101000002";
  const file = `${id}_reopen_public_action_grants.sql`;
  try {
    mkdirSync(migrationRoot, { recursive: true });
    writeFileSync(resolve(migrationRoot, file), cases.map(([, sql]) => sql).join("\n"));
    const blocked = evaluatePreflight({
      ...readyContext,
      root: directory,
      history: alignedHistory([id], []),
      dryRunIds: [id],
      analyses: [{ id, file, grantChanges: true, riskClass: "SENSITIVE" }],
      expectedDigests: {},
      advisors: { rlsFindings: [], actionableSecurity: [], actionablePerformance: [], criticalSecurity: [], criticalPerformance: [], regressions: [] },
    });
    assert.equal(blocked.status, "BLOCKED");
    assert.equal(blocked.migrationRiskCounts.REVIEW_REQUIRED, 1);
    assert.ok(blocked.causes.some((cause) => cause.code === "PUBLIC_ACTION_GRANT_REVIEW_REQUIRED" && cause.migrationId === id));
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("accepts public-column allowlists and service_role grants and ignores the cutoff migration", () => {
  const sql = `
    revoke select on public.actions from anon, authenticated;
    grant select (id, status, published_at) on public.actions to anon, authenticated;
    grant select on public.actions to service_role;
    grant all on public.action_organizers to service_role;
  `;
  assert.deepEqual(restrictedPublicGrantIssues(sql), []);

  const directory = mkdtempSync(resolve(tmpdir(), "cmm-preflight-action-grant-cutoff-"));
  const migrationRoot = resolve(directory, "apps/web/supabase/migrations");
  const id = "20270101000001";
  const file = `${id}_historical_cutoff.sql`;
  try {
    mkdirSync(migrationRoot, { recursive: true });
    writeFileSync(resolve(migrationRoot, file), "grant select on public.actions to anon;");
    const acceptedAtCutoff = evaluatePreflight({
      ...readyContext,
      root: directory,
      history: alignedHistory([id], []),
      dryRunIds: [id],
      analyses: [{ id, file, riskClass: "ORDINARY" }],
      expectedDigests: {},
      advisors: { rlsFindings: [], actionableSecurity: [], actionablePerformance: [], criticalSecurity: [], criticalPerformance: [], regressions: [] },
    });
    assert.equal(acceptedAtCutoff.status, "READY_TO_APPLY");
    assert.equal(acceptedAtCutoff.causes.some((cause) => cause.code === "PUBLIC_ACTION_GRANT_REVIEW_REQUIRED"), false);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("classifies effective migration changes instead of risk words in comments", () => {
  const directory = mkdtempSync(resolve(tmpdir(), "cmm-migration-risk-"));
  try {
    writeFileSync(resolve(directory, "20261201000001_ordinary.sql"), `
      -- SECURITY DEFINER, GRANT, REVOKE, TRIGGER, LOCK TABLE, ROW LEVEL SECURITY
      /* historical note: pg_advisory_xact_lock and mutation are not executed */
      alter table public.actions add column if not exists performance_note text;
    `);
    writeFileSync(resolve(directory, "20261201000002_sensitive.sql"), `
      create policy action_read_policy on public.actions for select using (true);
    `);
    writeFileSync(resolve(directory, "20261201000003_review.sql"), `
      alter table public.actions execute format('alter table %I add column x text', 'actions');
    `);
    writeFileSync(resolve(directory, "20261201000004_definer.sql"), `
      create function public.private_report() returns integer
      language sql security definer as $$ select 1 $$;
    `);
    writeFileSync(resolve(directory, "20261201000005_integrity.sql"), `
      alter table public.actions add constraint actions_note_check check (length(notes) < 5000);
    `);
    writeFileSync(resolve(directory, "20261201000006_lock.sql"), `
      create function public.locked_action() returns void language plpgsql as $$
      begin perform pg_advisory_xact_lock(42); end $$;
    `);
    const analyses = readLocalMigrations(directory);
    const ordinary = analyses.find(({ id }) => id === "20261201000001");
    const sensitive = analyses.find(({ id }) => id === "20261201000002");
    const review = analyses.find(({ id }) => id === "20261201000003");
    const definer = analyses.find(({ id }) => id === "20261201000004");
    const integrity = analyses.find(({ id }) => id === "20261201000005");
    const lock = analyses.find(({ id }) => id === "20261201000006");

    assert.equal(ordinary.riskClass, "ORDINARY");
    assert.equal(isSensitiveMigration(ordinary), false);
    assert.equal(sensitive.riskClass, "SENSITIVE");
    assert.equal(isSensitiveMigration(sensitive), true);
    assert.equal(review.riskClass, "REVIEW_REQUIRED");
    assert.equal(definer.securityDefinerChanges, true);
    assert.equal(definer.riskClass, "SENSITIVE");
    assert.equal(integrity.integrityChanges, true);
    assert.equal(integrity.riskClass, "SENSITIVE");
    assert.equal(lock.transactionLockChanges, true);
    assert.equal(lock.riskClass, "SENSITIVE");
    const sensitiveSummary = evaluatePreflight({
      ...readyContext,
      history: alignedHistory([sensitive.id], []),
      dryRunIds: [sensitive.id],
      analyses: [sensitive],
      expectedDigests: {},
      evidence: null,
      advisors: { rlsFindings: [], actionableSecurity: [], actionablePerformance: [], criticalSecurity: [], criticalPerformance: [], regressions: [] },
    });
    assert.equal(sensitiveSummary.status, "BLOCKED");
    assert.equal(sensitiveSummary.sensitiveProofStatus, "BLOCKED");
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});

test("classifies dynamic EXECUTE replace of privileged function guards as sensitive", () => {
  const migration = readLocalMigrations().find(({ id }) => id === "20261122000007");
  assert.ok(migration, "the published service-role compatibility migration must be present");
  assert.equal(migration.authorizationChanges, true);
  assert.equal(migration.reviewRequired, false);
  assert.ok(migration.classification.includes("DYNAMIC_AUTHORIZATION"));
  assert.equal(migration.riskClass, "SENSITIVE");
  assert.equal(migration.dataMutation, false);

  const uncertainDynamicSql = classifyMigrationSql("do $$ begin execute v_generated_sql; end $$;");
  assert.equal(uncertainDynamicSql.authorizationChanges, false);
  assert.equal(uncertainDynamicSql.reviewRequired, true);
  assert.ok(uncertainDynamicSql.classification.includes("REVIEW_REQUIRED"));
});

test("ordinary pending migrations reach READY_TO_APPLY without ephemeral PostgreSQL evidence", () => {
  const ordinary = readLocalMigrations().find(({ id }) => id === "20260913000001");
  assert.ok(ordinary, "the real additive department-attribution migration must be present");
  const pending = [ordinary.id];
  assert.equal(classifyMigrationRisk(ordinary), "ORDINARY");
  const summary = evaluatePreflight({
    ...readyContext,
    history: alignedHistory(pending, []),
    dryRunIds: pending,
    analyses: [ordinary],
    expectedDigests: {},
    evidence: null,
    advisors: { rlsFindings: [], actionableSecurity: [], actionablePerformance: [], criticalSecurity: [], criticalPerformance: [], regressions: [] },
  });
  assert.equal(summary.status, "READY_TO_APPLY");
  assert.equal(summary.sensitiveProofStatus, "NOT_REQUIRED");
});

test("classifies RLS, grants, triggers, security definer and transaction locks as sensitive and blocks without proof", () => {
  for (const [label, flag] of [
    ["rls", { rlsPolicyChanges: true }],
    ["grant", { grantChanges: true }],
    ["trigger", { triggerChanges: true }],
    ["security_definer", { securityDefinerChanges: true }],
    ["transaction_lock", { transactionLockChanges: true }],
  ]) {
    const analysis = {
      id: "20261125000099",
      file: "20261125000099_sensitive.sql",
      dataMutation: false,
      destructive: false,
      reviewRequired: false,
      forwardDependencies: [],
      sqlContractIssues: [],
      ...flag,
    };
    assert.equal(isSensitiveMigration(analysis), true, label);
    const blocked = evaluatePreflight({
      ...readyContext,
      history: alignedHistory(["20261125000098", "20261125000099"], ["20261125000098"]),
      dryRunIds: ["20261125000099"],
      analyses: [analysis],
      verifyGitHubRun: () => ({ ok: true }),
    });
    assert.equal(blocked.status, "BLOCKED", label);
    assert.equal(blocked.sensitiveProofStatus, "BLOCKED", label);
    assert.ok(blocked.causes.some((cause) => cause.code === "SENSITIVE_PROOF_INVALID"), label);
  }
});

test("buildSensitiveExpectedDigests and convergence gate enforce transitive SQL proof helper digests", () => {
  const file = "20261122000014_private_action_attendance_registry.sql";
  const sql = readFileSync(resolve("apps/web/supabase/migrations", file), "utf8");
  const sensitiveAnalysis = { id: "20261122000014", file, forwardDependencies: [], sqlContractIssues: [], ...classifyMigrationSql(sql, { id: "20261122000014", file }) };
  const expected = buildSensitiveExpectedDigests([sensitiveAnalysis]);
  assert.ok(expected.digests["e2e/supabase-local-psql.mjs"]);

  const evidenceWithoutDeps = {
    schemaVersion: 2,
    kind: "cleanmymap-supabase-sql-evidence",
    workflow: "supabase-sql-proof-ephemeral",
    githubActions: { repository: "maxd4/CleanmyMap", workflow: "supabase-sql-proof-ephemeral", ref: "refs/heads/main", runId: "45578866716", runAttempt: "1" },
    candidateSha: "1".repeat(40),
    headSha: "1".repeat(40),
    provenance: "COMMITTED_SNAPSHOT",
    proofMode: "PROOF",
    outcome: "PASS",
    canonicalInputs: canonicalProofInputEvidence(),
    workflowStages: ["bootstrap", "dbReset", "migrations", "seed", "schemaSeedValidation", "sqlProofRunner"].map((stage) => ({ stage, status: "PASS" })),
    migrations: [{ id: "20261122000014", path: `apps/web/supabase/migrations/${file}`, contentSha256: expected.digests[`apps/web/supabase/migrations/${file}`] }],
    records: [
      { path: "apps/web/supabase/tests/action-attendance-registry.pgtap.sql", status: "INTEGRATION_PROOF", outcome: "PASS", contentSha256: expected.digests["apps/web/supabase/tests/action-attendance-registry.pgtap.sql"] },
      { path: "e2e/action-attendance-registry-concurrency.mjs", status: "INTEGRATION_PROOF", outcome: "PASS", contentSha256: expected.digests["e2e/action-attendance-registry-concurrency.mjs"] },
    ],
  };

  const blocked = evaluatePreflight({
    ...readyContext,
    history: alignedHistory(["20261122000013", "20261122000014"], ["20261122000013"]),
    dryRunIds: ["20261122000014"],
    analyses: [sensitiveAnalysis],
    evidence: evidenceWithoutDeps,
    verifyGitHubRun: () => ({ ok: true }),
  });
  assert.equal(blocked.status, "BLOCKED");
  assert.match(blocked.causes[0].detail, /e2e\/supabase-local-psql\.mjs/);

  // Inter-source compensation check: Source B attesting the helper must NEVER compensate for Source A missing it.
  const sourceA = {
    ...evidenceWithoutDeps,
    records: [
      { path: "e2e/action-attendance-registry-concurrency.mjs", status: "INTEGRATION_PROOF", outcome: "PASS", contentSha256: expected.digests["e2e/action-attendance-registry-concurrency.mjs"] },
    ],
  };
  const sourceB = {
    ...evidenceWithoutDeps,
    githubActions: { ...evidenceWithoutDeps.githubActions, runId: "45578866717" },
    dependencies: sqlProofDependencyEvidence(["e2e/action-attendance-registry-concurrency.mjs"]),
    records: [
      { path: "apps/web/supabase/tests/action-attendance-registry.pgtap.sql", status: "INTEGRATION_PROOF", outcome: "PASS", contentSha256: expected.digests["apps/web/supabase/tests/action-attendance-registry.pgtap.sql"] },
    ],
  };
  const compensated = evaluatePreflight({
    ...readyContext,
    history: alignedHistory(["20261122000013", "20261122000014"], ["20261122000013"]),
    dryRunIds: ["20261122000014"],
    analyses: [sensitiveAnalysis],
    evidence: [sourceA, sourceB],
    verifyGitHubRun: () => ({ ok: true }),
  });
  assert.equal(compensated.status, "BLOCKED");
  assert.match(compensated.causes[0].detail, /e2e\/supabase-local-psql\.mjs/);
});
