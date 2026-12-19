import assert from "node:assert/strict";
import childProcess, { spawnSync } from "node:child_process";
import { syncBuiltinESMExports } from "node:module";
import test from "node:test";
import { sqlProofInputsDigest, sqlProofKeyFromTitle, sqlProofObligationKey } from "./sql-proof-obligations.mjs";
import { CANONICAL_PROOF_INPUTS } from "./supabase-sql-proof-lifecycle.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { assertMainStable, assertPreflightStable, backupDecision, convergenceDecision, ensureBackup, findProof, reportIssue, requestProof, selectWebContracts, shouldReportConvergenceIssue,
  verifyContractSources, verifyDeployment, verifyRpcSignatures, verifyWebSnapshot } from "./supabase-convergence-automation.mjs";
import { validateEphemeralEvidence } from "./supabase-convergence-gate.mjs";

test("convergence issues never access GitHub outside a valid Actions run", () => {
  for (const env of [
    {}, { GITHUB_ACTIONS: "false", GITHUB_RUN_ID: "123456" },
    { GITHUB_ACTIONS: "true" }, { GITHUB_ACTIONS: "true", GITHUB_RUN_ID: "unknown" },
    { GITHUB_ACTIONS: "true", GITHUB_RUN_ID: "0" }, { GITHUB_ACTIONS: "true", GITHUB_RUN_ID: "12x" },
  ]) {
    const calls = [];
    const logs = [];
    assert.equal(shouldReportConvergenceIssue(env), false);
    for (const code of ["PROJECT_LINK_FAILED", "TARGET_BLOCKED"]) {
      assert.equal(reportIssue(code, [], { env, runGh: (...args) => calls.push(args), log: (message) => logs.push(message) }), "SKIPPED_NON_CI");
    }
    assert.deepEqual(calls, []);
    assert.deepEqual(logs, [
      "CONVERGENCE_ISSUE_SKIPPED_NON_CI: PROJECT_LINK_FAILED",
      "CONVERGENCE_ISSUE_SKIPPED_NON_CI: TARGET_BLOCKED",
    ]);
  }
});

test("CI lists open issues without search and reuses the marked issue", () => {
  const env = { GITHUB_ACTIONS: "true", GITHUB_RUN_ID: "123456" };
  const marker = "<!-- cleanmymap-supabase-convergence -->";
  const calls = [];
  let issues = [
    { number: 31, title: "Renamed", body: marker, assignees: [] },
    { number: 32, title: "Supabase production convergence blocked", body: marker, assignees: [] },
  ];
  const runGh = (args) => {
    calls.push(args);
    return args[1] === "list" ? JSON.stringify(issues) : "";
  };
  assert.equal(shouldReportConvergenceIssue(env), true);
  assert.equal(reportIssue("TARGET_BLOCKED", ["a", "b"], { env, runGh }), "UPDATED");
  assert.deepEqual(calls[0], ["issue", "list", "--state", "open", "--limit", "100", "--json", "number,title,body,assignees"]);
  assert.equal(calls[1][1], "edit");
  assert.equal(calls[1][2], "31");
  assert.match(calls[1][4], /actions\/runs\/123456/);
  assert.equal(calls.some((args) => args[1] === "create"), false);
  issues = [{ number: 31, body: calls[1][4], assignees: [{ login: "maxd4" }] }];
  calls.length = 0;
  assert.equal(reportIssue("TARGET_BLOCKED", ["a", "b"], { env, runGh }), "UNCHANGED");
  assert.equal(calls.length, 1);
});

test("CI creates a convergence issue only when no marked issue is open", () => {
  const calls = [];
  const runGh = (args) => {
    calls.push(args);
    return args[1] === "list" ? JSON.stringify([{ number: 1, title: "Unrelated", body: null }]) : "";
  };
  assert.equal(reportIssue("PROJECT_LINK_FAILED", [], {
    env: { GITHUB_ACTIONS: "true", GITHUB_RUN_ID: "123456" }, runGh,
  }), "CREATED");
  assert.equal(calls[1][1], "create");
  assert.match(calls[1][5], /PROJECT_LINK_FAILED/);
});

test("local CLI reports skipped issues and preserves the blocked exit status", () => {
  const script = path.resolve("scripts/ci/supabase-convergence-automation.mjs");
  const env = { GITHUB_ACTIONS: "false", GITHUB_RUN_ID: "unknown", SUPABASE_PROJECT_REF: "wrong-ref", PATH: "" };
  const linkFailure = spawnSync(process.execPath, [script, "--report-link-failure"], { env, encoding: "utf8" });
  assert.equal(linkFailure.status, 0, linkFailure.stderr);
  assert.match(linkFailure.stdout, /CONVERGENCE_ISSUE_SKIPPED_NON_CI: PROJECT_LINK_FAILED/);
  const blocked = spawnSync(process.execPath, [script], { env, encoding: "utf8" });
  assert.equal(blocked.status, 1, blocked.stderr);
  assert.match(blocked.stdout, /CONVERGENCE_ISSUE_SKIPPED_NON_CI: TARGET_BLOCKED/);
  assert.match(blocked.stdout, /SUPABASE_CONVERGENCE: BLOCKED/);
});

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
  // The verifier reads the deployed snapshot, whose source layout can differ
  // from main. Use a fixed historical snapshot with the inline conflict handler.
  const webSnapshot = "3be22f461b546610613440ea06e1f18164c56387";
  assert.doesNotThrow(() => verifyContractSources(contracts, (file) =>
    childProcess.execFileSync("git", ["show", `${webSnapshot}:apps/web/src/${file}`], { encoding: "utf8" })));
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

test("proof requests compare obligations, input digests and campaign state", () => {
  const sha = "a".repeat(40);
  const inputsDigest = "b".repeat(64);
  const key = sqlProofObligationKey({ targets: ["t1", "t2"], inputsDigest });
  const title = "SQL proof [" + key + "]";
  const run = { headSha: sha, displayTitle: title, databaseId: 10, status: "in_progress" };
  const calls = [];
  const options = (history, digest = inputsDigest) => ({
    inputsDigest: digest, listRuns: () => history, describeRun: () => null, dispatchWorkflow: (args) => calls.push(args),
  });
  assert.equal(requestProof(sha, ["t2", "t1", "t1"], options([run])), "WAITING_SQL_PROOF");
  assert.equal(calls.length, 0);
  assert.throws(() => requestProof(sha, ["t1", "t2"], options([{ ...run, status: "completed", conclusion: "failure" }])), /CAUSAL_CORRECTION_REQUIRED_10/);
  assert.equal(requestProof(sha, ["t1", "t2"], options([{ ...run, status: "completed", conclusion: "success" }])), "REQUESTED_SQL_PROOF");
  assert.equal(requestProof(sha, ["t1", "t2"], options([{ ...run, status: "completed", conclusion: "cancelled" }])), "REQUESTED_SQL_PROOF");
  assert.equal(requestProof(sha, ["t3"], options([run])), "REQUESTED_SQL_PROOF");
  assert.equal(requestProof(sha, ["t1", "t2"], options([{ ...run, status: "completed", conclusion: "failure" }], "c".repeat(64))), "REQUESTED_SQL_PROOF");
  assert.equal(requestProof(sha, ["t1"], options([{ headSha: sha, status: "completed", conclusion: "failure", event: "push" }])), "REQUESTED_SQL_PROOF");
  assert.ok(calls[2].includes("sql_targets=t3"));
  assert.ok(calls[2].some((arg) => arg.startsWith("obligation_key=")));
});

test("SQL obligation fingerprints bind selected inputs and validation modes", () => {
  const sha = "a".repeat(40);
  const target = "apps/web/supabase/tests/example.pgtap.sql";
  const paths = [...CANONICAL_PROOF_INPUTS, target, "apps/web/supabase/migrations/one.sql"];
  const tree = paths.map((file) => "100644 blob abc\t" + file + "\n").join("");
  const options = { dependencies: () => [], listTree: () => tree };
  const digest = sqlProofInputsDigest(sha, [target], options);
  const key = sqlProofObligationKey({ targets: [target], inputsDigest: digest });
  assert.equal(sqlProofKeyFromTitle("SQL proof [" + key + "]"), key);
  assert.equal(sqlProofKeyFromTitle("SQL proof [automatic]"), null);
  assert.notEqual(key, sqlProofObligationKey({ targets: [target], inputsDigest: digest, validationMode: "FULL" }));
  assert.notEqual(key, sqlProofObligationKey({ targets: [target], inputsDigest: digest, mode: "isolate-replay" }));
  assert.notEqual(digest, sqlProofInputsDigest(sha, [target], { ...options, listTree: () => tree.replace("blob abc", "blob def") }));
  assert.throws(() => sqlProofInputsDigest(sha, ["../outside"], options), /INPUTS_UNAVAILABLE/);
  assert.throws(() => sqlProofInputsDigest(sha, [target], { ...options, listTree: () => "" }), /INPUTS_UNAVAILABLE/);
});

test("SQL input fingerprints use the candidate Git objects and canonical dependency discovery", () => {
  const sha = childProcess.execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const target = "apps/web/supabase/tests/action-accessibility-support.pgtap.sql";
  assert.match(sqlProofInputsDigest(sha, [target]), /^[a-f0-9]{64}$/);
});

test("automatic SQL campaigns are compared using the completed plan's recorded obligations", (t) => {
  const sha = "a".repeat(40);
  const inputsDigest = "b".repeat(64);
  const key = sqlProofObligationKey({ targets: ["target"], inputsDigest });
  let log = "SQL_PROOF_OBLIGATION: " + key;
  const mocked = t.mock.method(childProcess, "spawnSync", (executable, args) => {
    assert.equal(executable, "gh");
    const stdout = args[1].endsWith("/jobs") ? "123" : log;
    return { status: 0, stdout };
  });
  syncBuiltinESMExports();
  try {
    const options = { inputsDigest, listRuns: () => [{ headSha: sha, databaseId: 7, status: "in_progress", event: "push" }],
      dispatchWorkflow: () => assert.fail("unexpected dispatch") };
    assert.equal(requestProof(sha, ["target"], options), "WAITING_SQL_PROOF");
    log = "SQL_PROOF_OBLIGATION: " + "c".repeat(64);
    assert.equal(requestProof(sha, ["target"], { ...options, dispatchWorkflow: () => {} }), "REQUESTED_SQL_PROOF");
  } finally {
    mocked.mock.restore();
    syncBuiltinESMExports();
  }
});

test("proof discovery ignores unreadable artifacts and stops after exhausting successful runs", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-proof-exhausted-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const downloads = [];
  const result = findProof({ pending: ["migration"] }, directory, {
    readMigrations: () => [{ id: "migration", riskClass: "SENSITIVE" }],
    buildDigests: () => ({ digests: { input: "digest" }, missingFiles: [], missingProofDeclarations: [] }),
    listRuns: () => [
      { databaseId: 1, status: "in_progress" },
      { databaseId: 2, status: "completed", conclusion: "failure" },
      { databaseId: 3, status: "completed", conclusion: "success" },
      { databaseId: 4, status: "completed", conclusion: "success" },
    ],
    downloadRun: (id, destination) => {
      downloads.push(id);
      if (id === 3) throw new Error("unavailable");
      const file = path.join(destination, "invalid.json");
      fs.writeFileSync(file, "{");
      return file;
    },
  });
  assert.equal(result, null);
  assert.deepEqual(downloads, [3, 4]);
});

test("proof requests reject missing targets or unmeasurable inputs", () => {
  const dispatchWorkflow = () => assert.fail("unexpected workflow dispatch");
  assert.throws(() => requestProof("a".repeat(40), [], { inputsDigest: "b".repeat(64), listRuns: () => [], dispatchWorkflow }), /SQL_PROOF_TARGETS_MISSING/);
  assert.throws(() => requestProof("a".repeat(40), ["target"], { inputsDigest: "UNAVAILABLE", listRuns: () => [], dispatchWorkflow }), /SQL_PROOF_INPUTS_UNAVAILABLE/);
});

test("convergence decisions distinguish wrong targets, pending work and mixed failures", () => {
  assert.equal(convergenceDecision({ projectRef: "wrong", status: "ALIGNED", pendingCount: 0 }), "TARGET_BLOCKED");
  assert.equal(convergenceDecision({ projectRef, status: "READY_TO_APPLY", pendingCount: 0 }), "BLOCKED");
  assert.equal(convergenceDecision({ projectRef, status: "BLOCKED", causes: [
    { code: "SENSITIVE_PROOF_INVALID" }, { code: "OTHER" },
  ] }), "BLOCKED");
  assert.equal(convergenceDecision({ projectRef, status: "BLOCKED", causes: [
    { code: "SENSITIVE_PROOF_INVALID" },
  ] }), "PROOF_REQUIRED");
});

test("backup orchestration verifies completed jobs and requests only missing backups", async () => {
  const { ensureBackup } = await import("./supabase-convergence-automation.mjs");
  const calls = [];
  const options = {
    listRuns: () => [],
    viewRun: (id) => { calls.push(["view", id]); return { jobs: [] }; },
    requestBackup: () => calls.push(["request"]),
  };
  assert.equal(ensureBackup(options), "REQUESTED_BACKUP");
  assert.deepEqual(calls, [["request"]]);
  calls.length = 0;
  assert.equal(ensureBackup({ ...options, listRuns: () => [{ status: "in_progress" }] }), "WAITING_BACKUP");
  assert.deepEqual(calls, []);
  assert.throws(() => ensureBackup({ ...options, listRuns: () => [{
    databaseId: 7, status: "completed", conclusion: "success", createdAt: new Date().toISOString(),
  }] }), /BACKUP_FAILED_OR_UNVERIFIED/);
  assert.deepEqual(calls, [["view", 7]]);
  const jobs = [{ name: "Export, encrypt, verify, and retain Supabase backup", conclusion: "success",
    steps: steps.map((step) => ({ ...step })) }];
  assert.equal(ensureBackup({ ...options, listRuns: () => [{
    databaseId: 8, status: "completed", conclusion: "success", createdAt: new Date().toISOString(),
  }], viewRun: () => ({ jobs }) }), "VERIFIED");
});

test("wrong project blocks convergence locally before any remote operation", async (t) => {
  const { runConvergence } = await import("./supabase-convergence-automation.mjs");
  const oldRef = process.env.SUPABASE_PROJECT_REF;
  const oldActions = process.env.GITHUB_ACTIONS;
  process.env.SUPABASE_PROJECT_REF = "wrong";
  process.env.GITHUB_ACTIONS = "false";
  t.after(() => {
    if (oldRef === undefined) delete process.env.SUPABASE_PROJECT_REF;
    else process.env.SUPABASE_PROJECT_REF = oldRef;
    if (oldActions === undefined) delete process.env.GITHUB_ACTIONS;
    else process.env.GITHUB_ACTIONS = oldActions;
  });
  assert.equal(await runConvergence(), "BLOCKED");
});

test("convergence gates application on proof, backup, stable deployment and postflight", async (t) => {
  const { runConvergence } = await import("./supabase-convergence-automation.mjs");
  const old = process.env.SUPABASE_PROJECT_REF;
  process.env.SUPABASE_PROJECT_REF = projectRef;
  t.after(() => {
    if (old === undefined) delete process.env.SUPABASE_PROJECT_REF;
    else process.env.SUPABASE_PROJECT_REF = old;
  });
  const ready = { projectRef, status: "READY_TO_APPLY", pending: ["m1"], pendingCount: 1, sensitivePendingCount: 1, requiredProofTargets: ["m1"] };
  const events = [];
  let reads = 0;
  const options = {
    candidate: () => "sha",
    preflight: () => ++reads <= 2 ? ready : { ...ready, status: "ALIGNED", pending: [], pendingCount: 0 },
    locateProof: () => ({ file: "proof", runId: "1" }),
    backup: () => "VERIFIED",
    verifyWeb: async () => ({ sha: "web" }),
    currentWeb: async () => ({ sha: "web" }),
    applyMigrations: () => { events.push("apply"); return { status: 0 }; },
    notify: (code) => events.push(code),
    askProof: () => { events.push("proof"); return "REQUESTED_SQL_PROOF"; },
  };
  assert.equal(await runConvergence({ ...options, locateProof: () => null }), "REQUESTED_SQL_PROOF");
  assert.deepEqual(events.splice(0), ["proof"]);
  assert.equal(await runConvergence({ ...options, backup: () => "WAITING_BACKUP" }), "WAITING_BACKUP");
  assert.deepEqual(events, []);
  reads = 0;
  assert.equal(await runConvergence({ ...options, currentWeb: async () => ({ sha: "changed" }) }), "BLOCKED");
  assert.deepEqual(events.splice(0), ["WEB_DEPLOYMENT_CHANGED"]);
  reads = 0;
  assert.equal(await runConvergence(options), "ALIGNED");
  assert.deepEqual(events.splice(0), ["apply"]);
  reads = 0;
  const failing = { ...options, preflight: () => { reads++; return ready; }, applyMigrations: () => ({ status: 1, stderr: "SQLSTATE 42P01" }) };
  assert.equal(await runConvergence(failing), "BLOCKED");
  assert.deepEqual(events, ["CLI_APPLY_FAILED_SQLSTATE_42P01"]);
});

test("default GitHub adapters list, inspect and request workflows through the expected CLI", (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-convergence-cli-"));
  const calls = [];
  let backupRuns = [{ databaseId: 7, status: "completed", conclusion: "success", createdAt: new Date().toISOString() }];
  const mock = t.mock.method(childProcess, "spawnSync", (executable, args) => {
    calls.push([executable, ...args]);
    if (executable !== "gh") throw new Error("Unexpected executable");
    const [area, operation] = args;
    let output = "";
    if (area === "run" && operation === "list") {
      output = JSON.stringify(args.includes("supabase-backup.yml") ? backupRuns :
        args.includes("supabase-sql-proof.yml") && args.includes("--branch")
          ? [{ databaseId: 9, status: "completed", conclusion: "success" }] : []);
    } else if (area === "run" && operation === "view") {
      output = JSON.stringify({ jobs: [{ name: "Export, encrypt, verify, and retain Supabase backup",
        conclusion: "success", steps }] });
    } else if (area === "run" && operation === "download") {
      const destination = args[args.indexOf("--dir") + 1];
      fs.mkdirSync(path.join(destination, "evidence"), { recursive: true });
      fs.writeFileSync(path.join(destination, "evidence", "supabase-sql.json"), JSON.stringify({ source: "fixture" }));
    } else if (!(area === "workflow" && operation === "run")) {
      throw new Error("Unexpected GitHub command");
    }
    return { status: 0, stdout: output };
  });
  syncBuiltinESMExports();
  try {
    assert.equal(ensureBackup(), "VERIFIED");
    backupRuns = [];
    assert.equal(ensureBackup(), "REQUESTED_BACKUP");
    assert.equal(requestProof("a".repeat(40), ["target"], { inputsDigest: "b".repeat(64) }), "REQUESTED_SQL_PROOF");
    const proof = findProof({ pending: ["m"] }, directory, {
      readMigrations: () => [{ id: "m", riskClass: "SENSITIVE" }],
      buildDigests: () => ({ digests: { input: "digest" }, missingFiles: [], missingProofDeclarations: [] }),
      validate: ({ evidence }) => ({ valid: evidence[0]?.source === "fixture" }),
    });
    assert.equal(proof?.runId, "9");
    assert.deepEqual(JSON.parse(fs.readFileSync(proof.file, "utf8")), { source: "fixture" });
    assert.deepEqual(calls.map(([exe, area, operation]) => [exe, area, operation]), [
      ["gh", "run", "list"], ["gh", "run", "view"],
      ["gh", "run", "list"], ["gh", "workflow", "run"],
      ["gh", "run", "list"], ["gh", "workflow", "run"],
      ["gh", "run", "list"], ["gh", "run", "download"],
    ]);
    assert.ok(calls.every((args) => args.includes("--repo") && args.includes("maxd4/CleanMyMap")));
    assert.ok(calls[3].includes("confirmation=BACKUP_PRODUCTION_NOW"));
    assert.ok(calls[5].includes("sql_targets=target"));
  } finally {
    mock.mock.restore();
    syncBuiltinESMExports();
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
