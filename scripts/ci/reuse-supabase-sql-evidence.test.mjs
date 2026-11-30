import assert from "node:assert/strict";
import test from "node:test";
import { validateReusableSqlEvidence } from "./reuse-supabase-sql-evidence.mjs";

const candidateSha = "a".repeat(40);
const target = "apps/web/supabase/tests/action-needs-contract.pgtap.sql";
const targetDigest = "b".repeat(64);
const migration = {
  id: "20261130000002",
  path: "apps/web/supabase/migrations/20261130000002_restore_public_open_action_need_utc_eligibility.sql",
  contentSha256: "c".repeat(64),
};

function evidence(overrides = {}) {
  return {
    schemaVersion: 2,
    kind: "cleanmymap-supabase-sql-evidence",
    candidateSha,
    headSha: candidateSha,
    provenance: "COMMITTED_SNAPSHOT",
    workflow: "supabase-sql-proof-ephemeral",
    githubActions: {
      repository: "maxd4/CleanmyMap",
      workflow: "supabase-sql-proof-ephemeral",
      ref: "refs/heads/main",
      runId: "46521385903",
      runAttempt: "1",
    },
    outcome: "PASS",
    selectionMode: "targeted",
    selectedTargets: [target, "apps/web/supabase/tests/action-event-timezones-integrity.pgtap.sql"],
    migrations: [migration],
    records: [
      { path: target, contentSha256: targetDigest, status: "INTEGRATION_PROOF", outcome: "PASS" },
      { path: "apps/web/supabase/tests/action-event-timezones-integrity.pgtap.sql", contentSha256: "d".repeat(64), status: "INTEGRATION_PROOF", outcome: "PASS" },
    ],
    workflowStages: ["bootstrap", "dbReset", "migrations", "seed", "schemaSeedValidation", "sqlProofRunner"].map((stage) => ({ stage, status: "PASS" })),
    ...overrides,
  };
}

const verifyGitHubRun = () => ({ ok: true });
const expected = {
  candidateSha,
  selectedTargets: [target],
  expectedMigrations: [migration],
  expectedTargetDigests: { [target]: targetDigest },
  verifyGitHubRun,
};

test("reuses only a completed exact-candidate artifact whose migration tree and target proofs match", () => {
  const result = validateReusableSqlEvidence({ evidence: evidence(), ...expected });
  assert.equal(result.valid, true);
  assert.equal(result.runId, "46521385903");
  assert.equal(result.recordCount, 2);
});

test("rejects evidence from another candidate, an unverified run, or an incomplete replay", () => {
  assert.equal(validateReusableSqlEvidence({ evidence: evidence({ candidateSha: "e".repeat(40) }), ...expected }).valid, false);
  assert.equal(validateReusableSqlEvidence({ evidence: evidence({ githubActions: { ...evidence().githubActions, repository: "maxd4/CleanMyMap" } }), ...expected }).valid, false);
  assert.equal(validateReusableSqlEvidence({ evidence: evidence(), ...expected, verifyGitHubRun: () => ({ ok: false, reason: "run is not a success" }) }).valid, false);
  assert.equal(validateReusableSqlEvidence({ evidence: evidence({ workflowStages: evidence().workflowStages.filter((entry) => entry.stage !== "seed") }), ...expected }).valid, false);
});

test("rejects a migration hash drift or a requested target missing its exact PASS record", () => {
  assert.match(validateReusableSqlEvidence({ evidence: evidence(), ...expected, expectedMigrations: [{ ...migration, contentSha256: "f".repeat(64) }] }).reason, /migration hashes differ/);
  assert.match(validateReusableSqlEvidence({ evidence: evidence(), ...expected, selectedTargets: [target, "apps/web/supabase/tests/action-statistical-public-views.pgtap.sql"], expectedTargetDigests: { [target]: targetDigest } }).reason, /requested SQL proof targets/);
  assert.match(validateReusableSqlEvidence({ evidence: evidence({ records: evidence().records.map((record) => ({ ...record, outcome: "SKIPPED" })) }), ...expected }).reason, /non-PASS proof record/);
});

test("a FULL request cannot be satisfied by a targeted artifact", () => {
  const result = validateReusableSqlEvidence({ evidence: evidence(), ...expected, selectedTargets: [] });
  assert.equal(result.valid, false);
  assert.match(result.reason, /full proof can only reuse a full SQL campaign/);
});
