import assert from "node:assert/strict";
import test from "node:test";
import {
  evaluateSupabasePostflight,
  validateEphemeralEvidence,
  verifyGitHubActionsRun,
} from "./supabase-convergence-gate.mjs";

const sha = "a".repeat(40);
const baseGh = {
  repository: "maxd4/CleanmyMap",
  workflow: "supabase-sql-proof-ephemeral",
  ref: "refs/heads/main",
  runId: "50096182753",
  candidateSha: sha,
};

test("verifyGitHubActionsRun validates repository, workflow, ref, runId, sha, and gh CLI response", () => {
  assert.equal(verifyGitHubActionsRun({ ...baseGh, repository: "other/repo" }).ok, false);
  assert.equal(verifyGitHubActionsRun({ ...baseGh, workflow: "other" }).ok, false);
  assert.equal(verifyGitHubActionsRun({ ...baseGh, ref: "refs/heads/dev" }).ok, false);
  assert.equal(verifyGitHubActionsRun({ ...baseGh, runId: "abc" }).ok, false);
  assert.equal(verifyGitHubActionsRun({ ...baseGh, candidateSha: "bad" }).ok, false);

  assert.equal(verifyGitHubActionsRun({ ...baseGh, runCommand: () => { throw new Error("gh failed"); } }).ok, false);
  assert.equal(verifyGitHubActionsRun({ ...baseGh, runCommand: () => JSON.stringify({ workflowName: "other", headBranch: "main", headSha: sha, status: "completed", conclusion: "success" }) }).ok, false);
  assert.equal(verifyGitHubActionsRun({ ...baseGh, runCommand: () => JSON.stringify({ workflowName: "supabase-sql-proof-ephemeral", headBranch: "dev", headSha: sha, status: "completed", conclusion: "success" }) }).ok, false);
  assert.equal(verifyGitHubActionsRun({ ...baseGh, runCommand: () => JSON.stringify({ workflowName: "supabase-sql-proof-ephemeral", headBranch: "main", headSha: "b".repeat(40), status: "completed", conclusion: "success" }) }).ok, false);
  assert.equal(verifyGitHubActionsRun({ ...baseGh, runCommand: () => JSON.stringify({ workflowName: "supabase-sql-proof-ephemeral", headBranch: "main", headSha: sha, status: "in_progress", conclusion: "success" }) }).ok, false);
  assert.equal(verifyGitHubActionsRun({ ...baseGh, runCommand: () => JSON.stringify({ workflowName: "supabase-sql-proof-ephemeral", headBranch: "main", headSha: sha, status: "completed", conclusion: "failure" }) }).ok, false);

  const ok = verifyGitHubActionsRun({
    ...baseGh,
    runCommand: () => JSON.stringify({
      workflowName: "supabase-sql-proof-ephemeral",
      headBranch: "main",
      headSha: sha,
      status: "completed",
      conclusion: "success",
    }),
  });
  assert.equal(ok.ok, true);
});

test("evaluateSupabasePostflight allows only ALIGNED after convergence", () => {
  assert.equal(evaluateSupabasePostflight({ eventName: "push", status: "ALIGNED", exitCode: 0 }).pass, true);
  assert.equal(evaluateSupabasePostflight({ eventName: "workflow_dispatch", status: "READY_TO_APPLY", exitCode: 0 }).pass, true);
  assert.equal(evaluateSupabasePostflight({ eventName: "push", status: "READY_TO_APPLY", exitCode: 0 }).pass, false);
  assert.equal(evaluateSupabasePostflight({ eventName: "push", status: "BLOCKED", exitCode: 1 }).pass, false);
});

test("validateEphemeralEvidence rejects malformed inputs, diagnostic mode, bad stages, and invalid digests", () => {
  assert.equal(validateEphemeralEvidence({ evidence: [], expectedDigests: { a: "b".repeat(64) } }).valid, false);
  assert.equal(validateEphemeralEvidence({ evidence: {}, expectedDigests: null }).valid, false);
  assert.equal(validateEphemeralEvidence({ evidence: [null], expectedDigests: { a: "b".repeat(64) } }).valid, false);

  const validSource = {
    schemaVersion: 2,
    kind: "cleanmymap-supabase-sql-evidence",
    workflow: "supabase-sql-proof-ephemeral",
    provenance: "COMMITTED_SNAPSHOT",
    proofMode: "PROOF",
    outcome: "PASS",
    candidateSha: sha,
    githubActions: { repository: "maxd4/CleanmyMap", workflow: "supabase-sql-proof-ephemeral", ref: "refs/heads/main", runId: "123" },
    workflowStages: ["bootstrap", "dbReset", "migrations", "seed", "schemaSeedValidation", "sqlProofRunner"].map((stage) => ({ stage, status: "PASS" })),
    migrations: [{ id: "20261130000002", path: "apps/web/supabase/migrations/20261130000002_test.sql", contentSha256: "c".repeat(64) }],
    records: [{ path: "apps/web/supabase/tests/a.pgtap.sql", status: "INTEGRATION_PROOF", outcome: "PASS", contentSha256: "d".repeat(64) }],
  };
  const expectedDigests = {
    "apps/web/supabase/migrations/20261130000002_test.sql": "c".repeat(64),
    "apps/web/supabase/tests/a.pgtap.sql": "d".repeat(64),
  };

  assert.equal(validateEphemeralEvidence({
    evidence: { ...validSource, proofMode: "DIAGNOSTIC" },
    expectedDigests,
    verifyGitHubRun: () => ({ ok: true }),
  }).valid, false);

  assert.equal(validateEphemeralEvidence({
    evidence: { ...validSource, githubActions: null },
    expectedDigests,
    verifyGitHubRun: () => ({ ok: true }),
  }).valid, false);

  assert.equal(validateEphemeralEvidence({
    evidence: { ...validSource, records: [{ path: "apps/web/supabase/tests/a.pgtap.sql", status: "INTEGRATION_PROOF", outcome: "FAIL", contentSha256: "d".repeat(64) }] },
    expectedDigests,
    verifyGitHubRun: () => ({ ok: true }),
  }).valid, false);

  assert.equal(validateEphemeralEvidence({
    evidence: validSource,
    expectedDigests: { ...expectedDigests, "apps/web/supabase/tests/a.pgtap.sql": "not-a-sha256" },
    verifyGitHubRun: () => ({ ok: true }),
  }).valid, false);

  assert.equal(validateEphemeralEvidence({
    evidence: validSource,
    expectedDigests,
    verifyGitHubRun: () => ({ ok: true }),
  }).valid, true);
});
