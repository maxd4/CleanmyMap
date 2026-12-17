import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { assertMainStable, assertPreflightStable, backupDecision, convergenceDecision, findProof, requestProof, selectWebContracts,
  verifyContractSources, verifyDeployment, verifyRpcSignatures, verifyWebSnapshot } from "./supabase-convergence-automation.mjs";
import { validateEphemeralEvidence } from "./supabase-convergence-gate.mjs";

const projectRef = "trktzkgujgpgsgkoyndn";
const now = Date.parse("2026-12-15T12:00:00Z");
const backup = { status: "completed", conclusion: "success", createdAt: "2026-12-15T11:00:00Z" };
const steps = [
  "Verify backup manifest integrity before restore and encryption",
  "Restore-check schema and data on isolated ephemeral PostgreSQL",
  "Publish encrypted backup to private Cloudflare R2 and verify retrieval",
  "Publish encrypted artifact only",
].map((name) => ({ name, conclusion: "success" }));

test("sensitive application requires a recent verified and restored encrypted backup", () => {
  assert.equal(backupDecision(backup, steps, now), "VERIFIED");
  assert.equal(backupDecision(backup, steps.slice(1), now), "BLOCKED");
  assert.equal(backupDecision({ ...backup, conclusion: "failure" }, steps, now), "BLOCKED");
  assert.equal(backupDecision({ ...backup, status: "in_progress" }, [], now), "WAITING");
  assert.equal(backupDecision({ ...backup, createdAt: "2026-12-14T12:00:00Z" }, steps, now), "REQUIRED");
  assert.equal(backupDecision(null, [], now), "REQUIRED");
  assert.equal(backupDecision({ ...backup, createdAt: "invalid" }, steps, now), "REQUIRED");
});

test("only the verified target and a conforming preflight can advance", () => {
  const base = { projectRef, pendingCount: 2, causes: [] };
  assert.equal(convergenceDecision({ ...base, status: "READY_TO_APPLY" }), "READY");
  assert.equal(convergenceDecision({ ...base, projectRef: "other", status: "READY_TO_APPLY" }), "TARGET_BLOCKED");
  assert.equal(convergenceDecision({ ...base, status: "ALIGNED", pendingCount: 0 }), "ALIGNED");
  assert.equal(convergenceDecision({ ...base, status: "ALIGNED" }), "BLOCKED");
  assert.equal(convergenceDecision({ ...base, status: "DIVERGED" }), "BLOCKED");
  assert.equal(convergenceDecision({ ...base, status: "BLOCKED", causes: [{ code: "SENSITIVE_PROOF_INVALID" }] }), "PROOF_REQUIRED");
  assert.equal(convergenceDecision({ ...base, status: "BLOCKED", causes: [{ code: "SENSITIVE_PROOF_INVALID" }, { code: "MIGRATION_HISTORY_DIVERGED" }] }), "BLOCKED");
});

const migrationRoot = "apps/web/supabase/migrations";
const migrations = fs.readdirSync(migrationRoot).filter((file) => file.endsWith(".sql")).sort()
  .map((file) => ({ id: file.split("_")[0], sql: fs.readFileSync(`${migrationRoot}/${file}`, "utf8") }));
const alias = { projectId: "project", deploymentId: "deployment" };
const deployment = { id: "deployment", projectId: "project", target: "production", readyState: "READY",
  gitSource: { sha: "a".repeat(40) } };

test("independent Web changes do not require a deployment for ordinary migrations", () => {
  assert.deepEqual(selectWebContracts([{ id: "ordinary", sql: "create table example(id int);" }]), []);
  assert.equal(verifyDeployment({ alias, deployment, projectId: "project" }).sha, "a".repeat(40));
});

test("reviewed guarded migrations bind SQL signatures and deployed callers without main Web identity", () => {
  const contracts = selectWebContracts(migrations);
  assert.equal(contracts.length, 5);
  assert.doesNotThrow(() => verifyRpcSignatures(contracts, migrations));
  assert.doesNotThrow(() => verifyContractSources(contracts, (file) =>
    fs.readFileSync(`apps/web/src/${file}`, "utf8")));
  assert.throws(() => selectWebContracts([{ id: "new", sql: "-- WEB_COMPATIBILITY_REQUIRED: pt409-v1" }]), /REVIEW_REQUIRED/);
  assert.throws(() => selectWebContracts([{ id: "20261226000007", sql: "-- WEB_COMPATIBILITY_REQUIRED: unknown" }]), /CONTRACT_UNKNOWN/);
});

test("incompatible RPC signatures and missing deployed callers block", () => {
  const contracts = selectWebContracts(migrations);
  assert.throws(() => verifyRpcSignatures(contracts, [...migrations, {
    sql: "create or replace function public.sync_environmental_goal_balance(k text) returns jsonb",
  }]), /RPC_CONTRACT_INCOMPATIBLE/);
  assert.throws(() => verifyContractSources(contracts, () => '"PT409"'), /CONTRACT_INCOMPATIBLE/);
  assert.throws(() => verifyContractSources(contracts, () => null), /CONTRACT_INCOMPATIBLE/);
});

test("an unverified, wrong-project or non-production deployment cannot authorize compatibility", () => {
  for (const invalid of [{ ...deployment, id: "other" }, { ...deployment, projectId: "other" },
    { ...deployment, target: "preview" }, { ...deployment, readyState: "BUILDING" },
    { ...deployment, gitSource: {} }]) {
    assert.throws(() => verifyDeployment({ alias, deployment: invalid, projectId: "project" }), /UNVERIFIED/);
  }
  assert.throws(() => verifyDeployment({ alias: { ...alias, deletedAt: 1 }, deployment, projectId: "project" }), /UNVERIFIED/);
});

test("main and the exact preflight queue must remain stable through application", () => {
  const initial = { projectRef, status: "BLOCKED", causes: [{ code: "SENSITIVE_PROOF_INVALID" }],
    pending: ["a", "b"], pendingCount: 2 };
  const final = { ...initial, status: "READY_TO_APPLY", causes: [] };
  assert.doesNotThrow(() => assertPreflightStable(initial, final));
  assert.doesNotThrow(() => assertMainStable("a", "a"));
  assert.throws(() => assertMainStable("a", "b"), /CANDIDATE_CHANGED/);
  assert.throws(() => assertPreflightStable(initial, { ...final, pending: ["b", "a"] }), /PREFLIGHT_CHANGED/);
  assert.throws(() => assertPreflightStable(initial, { ...final, pending: ["a"] }), /PREFLIGHT_CHANGED/);
  assert.throws(() => assertPreflightStable(initial, { ...final, status: "BLOCKED" }), /PREFLIGHT_CHANGED/);
});

test("findProof aggregates disjoint compatible runs and rejects invalid or mismatched artifacts", () => {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-findproof-"));
  try {
    const migPath = "apps/web/supabase/migrations/20261130000002_example.sql";
    const testA = "apps/web/supabase/tests/a.pgtap.sql";
    const testB = "apps/web/supabase/tests/b.pgtap.sql";
    const digests = { [migPath]: "a".repeat(64), [testA]: "b".repeat(64), [testB]: "c".repeat(64) };
    const baseEvidence = (runId, candidateSha, records) => ({
      schemaVersion: 2,
      kind: "cleanmymap-supabase-sql-evidence",
      workflow: "supabase-sql-proof-ephemeral",
      provenance: "COMMITTED_SNAPSHOT",
      proofMode: "PROOF",
      outcome: "PASS",
      candidateSha,
      githubActions: { repository: "maxd4/CleanmyMap", workflow: "supabase-sql-proof-ephemeral", ref: "refs/heads/main", runId, runAttempt: "1" },
      workflowStages: ["bootstrap", "dbReset", "migrations", "seed", "schemaSeedValidation", "sqlProofRunner"].map((stage) => ({ stage, status: "PASS" })),
      migrations: [{ id: "20261130000002", path: migPath, contentSha256: "a".repeat(64) }],
      records,
    });
    const runArtifacts = {
      "201": baseEvidence("201", "1".repeat(40), [{ path: testA, contentSha256: "9".repeat(64), status: "INTEGRATION_PROOF", outcome: "PASS" }]),
      "202": baseEvidence("202", "2".repeat(40), [{ path: testA, contentSha256: "b".repeat(64), status: "INTEGRATION_PROOF", outcome: "PASS" }]),
      "203": baseEvidence("203", "3".repeat(40), [{ path: testB, contentSha256: "c".repeat(64), status: "INTEGRATION_PROOF", outcome: "PASS" }]),
    };

    const result = findProof({ pending: ["20261130000002"] }, workDir, {
      readMigrations: () => [{ id: "20261130000002", path: migPath, riskClass: "SENSITIVE" }],
      buildDigests: () => ({ digests, missingFiles: [], missingProofDeclarations: [] }),
      listRuns: () => [
        { databaseId: 201, status: "completed", conclusion: "success" },
        { databaseId: 202, status: "completed", conclusion: "success" },
        { databaseId: 203, status: "completed", conclusion: "success" },
      ],
      downloadRun: (runId, dest) => {
        const targetFile = path.join(dest, "supabase-sql.json");
        fs.writeFileSync(targetFile, JSON.stringify(runArtifacts[String(runId)]), "utf8");
        return targetFile;
      },
      validate: (args) => validateEphemeralEvidence({ ...args, verifyGitHubRun: () => ({ ok: true }) }),
    });

    assert.ok(result);
    assert.deepEqual(result.runIds, ["202", "203"]);
    assert.equal(result.runId, "202+203");
    assert.equal(result.rejections.length, 1);
    assert.equal(result.rejections[0].runId, "201");
    const aggregated = JSON.parse(fs.readFileSync(result.file, "utf8"));
    assert.equal(aggregated.length, 2);

    assert.throws(() => findProof({ pending: ["20261130000002"] }, workDir, {
      readMigrations: () => [{ id: "20261130000002", path: migPath, riskClass: "SENSITIVE" }],
      buildDigests: () => ({ digests: {}, missingFiles: [], missingProofDeclarations: ["20261130000002"] }),
    }), /PROOF_INPUTS_MISSING/);

    const nestedResult = findProof({ pending: ["20261130000002"] }, workDir, {
      readMigrations: () => [{ id: "20261130000002", path: migPath, riskClass: "SENSITIVE" }],
      buildDigests: () => ({ digests, missingFiles: [], missingProofDeclarations: [] }),
      listRuns: () => [
        { databaseId: 204, status: "completed", conclusion: "success" },
        { databaseId: 205, status: "completed", conclusion: "success" },
      ],
      downloadRun: (runId, dest) => {
        const targetFile = path.join(dest, "supabase-sql.json");
        const payload = runId === 204 ? [runArtifacts["202"]] : runArtifacts["203"];
        fs.writeFileSync(targetFile, JSON.stringify(payload), "utf8");
        return targetFile;
      },
      validate: (args) => validateEphemeralEvidence({ ...args, verifyGitHubRun: () => ({ ok: true }) }),
    });
    assert.ok(nestedResult);
    const flattened = JSON.parse(fs.readFileSync(nestedResult.file, "utf8"));
    assert.equal(Array.isArray(flattened), true);
    assert.equal(flattened.length, 2);
    assert.equal(Array.isArray(flattened[0]), false);

    // Exhausted / failing downloads return null without throwing
    const exhausted = findProof({ pending: ["20261130000002"] }, workDir, {
      readMigrations: () => [{ id: "20261130000002", path: migPath, riskClass: "SENSITIVE" }],
      buildDigests: () => ({ digests, missingFiles: [], missingProofDeclarations: [] }),
      listRuns: () => [
        { databaseId: 206, status: "completed", conclusion: "success" },
        { databaseId: 207, status: "completed", conclusion: "success" },
        { databaseId: 208, status: "completed", conclusion: "success" },
      ],
      downloadRun: (runId, dest) => {
        if (runId === 206) throw new Error("download error");
        const targetFile = path.join(dest, "supabase-sql.json");
        fs.writeFileSync(targetFile, runId === 207 ? "[]" : JSON.stringify(runArtifacts["202"]), "utf8");
        return targetFile;
      },
      validate: (args) => validateEphemeralEvidence({ ...args, verifyGitHubRun: () => ({ ok: true }) }),
    });
    assert.equal(exhausted, null);
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});

test("verifyWebSnapshot rejects missing or non-matching snapshot SHAs cleanly", () => {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-websnap-"));
  try {
    const dep = { sha: "a".repeat(40) };
    const contract = { sources: [["lib/http/api-errors.ts", "ApiError"]] };
    assert.throws(() => verifyWebSnapshot(dep, [contract], workDir), /WEB_CONTRACT_PROOF_UNAVAILABLE/);
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});

test("requestProof avoids duplicate workflow_dispatch when push already runs or failed on the same SHA", () => {
  const sha = "a".repeat(40);
  let dispatched = 0;

  assert.equal(requestProof(sha, ["t1"], {
    listRuns: () => [{ headSha: sha, status: "in_progress", event: "push", databaseId: 10 }],
    dispatchWorkflow: () => { dispatched += 1; },
  }), "WAITING_SQL_PROOF");
  assert.equal(dispatched, 0);

  assert.throws(() => requestProof(sha, ["t1"], {
    listRuns: () => [{ headSha: sha, status: "completed", conclusion: "failure", event: "push", databaseId: 11 }],
    dispatchWorkflow: () => { dispatched += 1; },
  }), /SQL_PROOF_FAILED_OR_INCOMPATIBLE_11/);
  assert.equal(dispatched, 0);

  assert.equal(requestProof(sha, ["t1"], {
    listRuns: () => [{ headSha: sha, status: "completed", conclusion: "success", event: "push", databaseId: 12 }],
    dispatchWorkflow: () => { dispatched += 1; },
  }), "REQUESTED_SQL_PROOF");
  assert.equal(dispatched, 1);
});
