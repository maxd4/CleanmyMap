import assert from "node:assert/strict";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  evaluateSupabasePostflight,
  validateEphemeralEvidence,
  verifyGitHubActionsRun,
} from "./supabase-convergence-gate.mjs";

const sha = "a".repeat(40);

test("postflight CLI permits read-only pending only on scheduled or manual events", () => {
  const cli = fileURLToPath(new URL("./supabase-convergence-postflight.mjs", import.meta.url));
  for (const [event, status, exit, expectedCode, expectedMode] of [
    ["push", "ALIGNED", "0", 0, "ALIGNED"],
    ["schedule", "READY_TO_APPLY", "0", 0, "READ_ONLY_PENDING"],
    ["workflow_dispatch", "READY_TO_APPLY", "0", 0, "READ_ONLY_PENDING"],
    ["push", "READY_TO_APPLY", "0", 1, "BLOCKED"],
    ["schedule", "ALIGNED", "1", 1, "BLOCKED"],
  ]) {
    const result = spawnSync(process.execPath, [cli, event, status, exit], { encoding: "utf8", timeout: 10000 });
    assert.equal(result.status, expectedCode, result.stderr);
    assert.match(result.stdout, new RegExp("SUPABASE_POSTFLIGHT: " + expectedMode));
  }
});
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

  // Absent .mjs target on disk with no expectedDependenciesByTarget must be rejected fail-closed
  assert.equal(validateEphemeralEvidence({
    evidence: {
      ...validSource,
      records: [{ path: "e2e/nonexistent-proof.mjs", status: "INTEGRATION_PROOF", outcome: "PASS", contentSha256: "e".repeat(64) }],
    },
    expectedDigests: {
      "apps/web/supabase/migrations/20261130000002_test.sql": "c".repeat(64),
      "e2e/nonexistent-proof.mjs": "e".repeat(64),
    },
    verifyGitHubRun: () => ({ ok: true }),
  }).valid, false);

  // Absent .mjs target with explicit empty expectedDependenciesByTarget passes dependency check if digests match
  assert.equal(validateEphemeralEvidence({
    evidence: {
      ...validSource,
      records: [{ path: "e2e/nonexistent-proof.mjs", status: "INTEGRATION_PROOF", outcome: "PASS", contentSha256: "e".repeat(64) }],
    },
    expectedDigests: {
      "apps/web/supabase/migrations/20261130000002_test.sql": "c".repeat(64),
      "e2e/nonexistent-proof.mjs": "e".repeat(64),
    },
    expectedDependenciesByTarget: { "e2e/nonexistent-proof.mjs": [] },
    verifyGitHubRun: () => ({ ok: true }),
  }).valid, true);

  // Canonical inputs, reviewed migration approvals, and GitHub run verification failures
  assert.equal(validateEphemeralEvidence({
    evidence: { ...validSource, outcome: "FAIL" },
    expectedDigests,
    verifyGitHubRun: () => ({ ok: true }),
  }).valid, false);

  assert.equal(validateEphemeralEvidence({
    evidence: { ...validSource, provenance: "LOCAL" },
    expectedDigests,
    verifyGitHubRun: () => ({ ok: true }),
  }).valid, false);

  assert.equal(validateEphemeralEvidence({
    evidence: { ...validSource, workflowStages: [{ stage: "bootstrap", status: "FAIL" }] },
    expectedDigests,
    verifyGitHubRun: () => ({ ok: true }),
  }).valid, false);

  assert.equal(validateEphemeralEvidence({
    evidence: { ...validSource, canonicalInputs: [{ path: "scripts/ci/seed.sql", contentSha256: "0".repeat(64) }] },
    expectedDigests: { ...expectedDigests, "scripts/ci/seed.sql": "f".repeat(64) },
    verifyGitHubRun: () => ({ ok: true }),
  }).valid, false);

  assert.equal(validateEphemeralEvidence({
    evidence: { ...validSource, canonicalInputs: [{ path: "scripts/ci/seed.sql", contentSha256: "f".repeat(64) }] },
    expectedDigests: { ...expectedDigests, "scripts/ci/seed.sql": "f".repeat(64) },
    verifyGitHubRun: () => ({ ok: true }),
  }).valid, true);

  assert.equal(validateEphemeralEvidence({
    evidence: validSource,
    expectedDigests,
    pendingIds: ["20261225000001"],
    verifyGitHubRun: () => ({ ok: true }),
  }).valid, false);

  assert.equal(validateEphemeralEvidence({
    evidence: {
      ...validSource,
      dependencies: [{ path: "e2e/helper.mjs", contentSha256: "9".repeat(64) }],
    },
    expectedDigests: { ...expectedDigests, "e2e/helper.mjs": "a".repeat(64) },
    verifyGitHubRun: () => ({ ok: true }),
  }).valid, false);

  assert.equal(validateEphemeralEvidence({
    evidence: validSource,
    expectedDigests,
    expectedDependenciesByTarget: {
      "apps/web/supabase/tests/a.pgtap.sql": [{ path: "e2e/dep.mjs", contentSha256: "f".repeat(64) }],
    },
    verifyGitHubRun: () => ({ ok: true }),
  }).valid, false);

  assert.equal(validateEphemeralEvidence({
    evidence: { ...validSource, records: [{ path: "apps/web/supabase/tests/a.pgtap.sql", status: "INTEGRATION_PROOF", outcome: "PASS", contentSha256: "bad" }] },
    expectedDigests,
    verifyGitHubRun: () => ({ ok: true }),
  }).valid, false);

  assert.equal(validateEphemeralEvidence({
    evidence: validSource,
    expectedDigests: { ...expectedDigests, "scripts/ci/invalid.sql": "not-sha256" },
    verifyGitHubRun: () => ({ ok: true }),
  }).valid, false);

  // Real .mjs file on disk with expectedDependenciesByTarget=null (uses sqlProofDependencyEvidence)
  assert.equal(validateEphemeralEvidence({
    evidence: {
      ...validSource,
      records: [{ path: "scripts/ci/supabase-convergence-gate.mjs", status: "INTEGRATION_PROOF", outcome: "PASS", contentSha256: "e".repeat(64) }],
    },
    expectedDigests: {
      "apps/web/supabase/migrations/20261130000002_test.sql": "c".repeat(64),
      "scripts/ci/supabase-convergence-gate.mjs": "e".repeat(64),
    },
    verifyGitHubRun: () => ({ ok: true }),
  }).valid, false);

  // Record with missing path / null record
  assert.equal(validateEphemeralEvidence({
    evidence: {
      ...validSource,
      records: [{ status: "INTEGRATION_PROOF", outcome: "PASS", contentSha256: "d".repeat(64) }],
    },
    expectedDigests,
    verifyGitHubRun: () => ({ ok: true }),
  }).valid, false);

  assert.equal(validateEphemeralEvidence({
    evidence: validSource,
    expectedDigests,
    verifyGitHubRun: () => ({ ok: false, reason: "run failed" }),
  }).valid, false);
});

test("verifyGitHubActionsRun handles malformed JSON and evaluateSupabasePostflight handles non-zero exit", () => {
  assert.equal(verifyGitHubActionsRun({ ...baseGh, runCommand: () => "not-json" }).ok, false);
  assert.equal(evaluateSupabasePostflight({ eventName: "push", status: "ALIGNED", exitCode: 1 }).pass, false);
  assert.equal(evaluateSupabasePostflight({ eventName: "schedule", status: "DIVERGED", exitCode: 0 }).pass, false);
});
