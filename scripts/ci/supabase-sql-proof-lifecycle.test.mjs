import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path, { resolve } from "node:path";
import { test } from "node:test";
import {
  WORKFLOW_STAGES,
  classifyDbResetFailure,
  createEvidenceReport,
  finalizeWorkflowEvidence,
  flattenEvidenceSources,
  initializeWorkflowEvidence,
  runCanonicalReset,
  sqlProofDependencyEvidence,
  verifyCanonicalSchemaSeed,
} from "./supabase-sql-proof-lifecycle.mjs";

const candidate = "b".repeat(40);

function makeTempReport(context, report) {
  const root = resolve("artifacts/ci");
  mkdirSync(root, { recursive: true });
  const directory = mkdtempSync(resolve(root, "sql-proof-lifecycle-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const evidencePath = resolve(directory, "evidence.json");
  writeFileSync(evidencePath, JSON.stringify(report));
  return {
    evidencePath,
    read: () => JSON.parse(readFileSync(evidencePath, "utf8")),
    write: (value) => writeFileSync(evidencePath, JSON.stringify(value)),
  };
}

function baseReport() {
  return {
    kind: "cleanmymap-supabase-sql-evidence",
    candidateSha: candidate,
    headSha: candidate,
    outcome: "NOT_RUN",
    migrations: [{ id: "20261123000005", path: "apps/web/supabase/migrations/20261123000005_example.sql" }],
    records: [],
    workflowStages: WORKFLOW_STAGES.map((stage) => ({ stage, status: "NOT_RUN", origin: "UNPROVEN" })),
  };
}

test("initial lifecycle evidence contains one NOT_RUN record per upstream stage", () => {
  const report = createEvidenceReport(candidate, {
    inventorySqlProofs: () => ({ pgtap: ["test.pgtap.sql"], contracts: ["contract.sql"], multisession: ["concurrency.mjs"], unregistered: ["unknown.sql"] }),
    prioritizePaths: (paths) => paths,
    baseRecord: (path, category) => ({ path, category, status: "NOT_RUN", outcome: "NOT_RUN" }),
    migrationEvidence: () => [],
    env: {},
  });
  assert.deepEqual(report.workflowStages.map(({ stage, status }) => [stage, status]), WORKFLOW_STAGES.map((stage) => [stage, "NOT_RUN"]));
  assert.equal(report.proofMode, "PROOF");
  assert.ok(report.canonicalInputs.some(({ path }) => path === "apps/web/supabase/seed.sql"));
  assert.ok(report.canonicalInputs.some(({ path }) => path === "apps/web/supabase/config.toml"));
  assert.ok(report.records.some(({ category }) => category === "UNREGISTERED_SQL_PROOF"));
});

test("canonical reset records pass without changing the reset command contract", async (context) => {
  const temp = makeTempReport(context, baseReport());
  let invocation;
  const result = await runCanonicalReset({
    assertEphemeralSupabaseTestEnvironment: () => true,
    candidateSha: () => candidate,
    evidencePath: temp.evidencePath,
    commandName: () => "supabase",
    runCommand: async (command, args, options) => { invocation = { command, args, options }; return { code: 0, output: "" }; },
    writeReport: temp.write,
  });
  assert.equal(result, 0);
  assert.deepEqual(invocation.args.slice(0, 5), ["db", "reset", "--local", "--workdir", "apps/web"]);
  assert.ok(invocation.args.includes("--yes"));
  assert.deepEqual(temp.read().workflowStages.filter(({ stage }) => ["dbReset", "migrations", "seed"].includes(stage)).map(({ status }) => status), ["PASS", "PASS", "PASS"]);
});

test("canonical reset classifies the failed phase without guessing an ambiguous migration ID", async (context) => {
  const migrationReport = makeTempReport(context, baseReport());
  await runCanonicalReset({
    assertEphemeralSupabaseTestEnvironment: () => true,
    candidateSha: () => candidate,
    evidencePath: migrationReport.evidencePath,
    commandName: () => "supabase",
    runCommand: async () => ({ code: 1, output: "Applying migration 20261123000005\nERROR: invalid input SQLSTATE 22P02\nsecret=must-not-publish" }),
    writeReport: migrationReport.write,
  });
  const migrationEvidence = migrationReport.read();
  assert.equal(migrationEvidence.firstFailure.file, "apps/web/supabase/migrations/20261123000005_example.sql");
  assert.equal(migrationEvidence.firstFailure.sqlstate, "22P02");
  assert.equal(migrationEvidence.workflowStages.find(({ stage }) => stage === "seed").status, "NOT_RUN");
  assert.doesNotMatch(JSON.stringify(migrationEvidence), /must-not-publish/);

  const seedReport = makeTempReport(context, baseReport());
  await runCanonicalReset({
    assertEphemeralSupabaseTestEnvironment: () => true,
    candidateSha: () => candidate,
    evidencePath: seedReport.evidencePath,
    commandName: () => "supabase",
    runCommand: async () => ({ code: 1, output: "Seeding data from seed.sql\nERROR: duplicate SQLSTATE 23505" }),
    writeReport: seedReport.write,
  });
  assert.deepEqual(seedReport.read().workflowStages.filter(({ stage }) => ["migrations", "seed"].includes(stage)).map(({ status }) => status), ["PASS", "FAIL"]);

  const ambiguousReport = makeTempReport(context, baseReport());
  await runCanonicalReset({
    assertEphemeralSupabaseTestEnvironment: () => true,
    candidateSha: () => candidate,
    evidencePath: ambiguousReport.evidencePath,
    commandName: () => "supabase",
    runCommand: async () => ({ code: 1, output: "Applying migration 20261123000005\nApplying migration 20261123000006\nERROR: invalid input SQLSTATE 22P02" }),
    writeReport: ambiguousReport.write,
  });
  assert.equal(ambiguousReport.read().firstFailure.origin, "MIGRATION_REPLAY");
  assert.equal(ambiguousReport.read().firstFailure.migrationId, null);
  assert.equal(ambiguousReport.read().firstFailure.file, undefined);
  assert.deepEqual(ambiguousReport.read().workflowStages.filter(({ stage }) => ["migrations", "seed"].includes(stage)).map(({ status }) => status), ["FAIL", "NOT_RUN"]);
});

test("schema and seed verification stays local, bounded, and publishes no raw CLI output", async (context) => {
  const temp = makeTempReport(context, baseReport());
  const calls = [];
  const result = await verifyCanonicalSchemaSeed({
    assertEphemeralSupabaseTestEnvironment: () => true,
    candidateSha: () => candidate,
    evidencePath: temp.evidencePath,
    commandName: () => "supabase",
    networkArgs: () => ["--network-id=test-network"],
    runCommand: async (command, args, options) => {
      calls.push({ command, args, options });
      return args[0] === "status"
        ? { code: 0, output: `Supabase status follows:\n${JSON.stringify({ DB_URL: "postgresql://localhost:5432/postgres" })}\nCLI status complete.` }
        : { code: 0, output: "PASS" };
    },
    writeReport: temp.write,
  });
  assert.equal(result, 0);
  assert.ok(calls[0].args.includes("--output"));
  assert.ok(calls[1].args.includes("--local"));
  assert.ok(calls.every(({ args }) => args.includes("--network-id=test-network")));
  assert.equal(temp.read().workflowStages.find(({ stage }) => stage === "schemaSeedValidation").status, "PASS");

  const privateReport = makeTempReport(context, baseReport());
  const callsOnNonLocal = [];
  await verifyCanonicalSchemaSeed({
    assertEphemeralSupabaseTestEnvironment: () => true,
    candidateSha: () => candidate,
    evidencePath: privateReport.evidencePath,
    commandName: () => "supabase",
    networkArgs: () => [],
    runCommand: async (_command, args) => {
      callsOnNonLocal.push(args);
      return { code: 0, output: JSON.stringify({ DB_URL: "postgresql://remote.example:5432/postgres" }) };
    },
    writeReport: privateReport.write,
  });
  assert.equal(callsOnNonLocal.length, 1, "remote target must be rejected before db query");
  assert.equal(privateReport.read().firstFailure.category, "NON_LOCAL_DATABASE_URL");
  assert.doesNotMatch(JSON.stringify(privateReport.read()), /remote\.example/);

  for (const [output, expectedCategory] of [
    ["status output without a JSON object", "SCHEMA_STATUS_JSON_INVALID"],
    ['{"API_URL":"http://127.0.0.1:54321"}', "SCHEMA_STATUS_DB_URL_MISSING"],
    ['{"DB_URL":"not a URL"}', "SCHEMA_STATUS_DB_URL_INVALID"],
  ]) {
    const invalidReport = makeTempReport(context, baseReport());
    await verifyCanonicalSchemaSeed({
      assertEphemeralSupabaseTestEnvironment: () => true,
      candidateSha: () => candidate,
      evidencePath: invalidReport.evidencePath,
      commandName: () => "supabase",
      networkArgs: () => [],
      runCommand: async () => ({ code: 0, output }),
      writeReport: invalidReport.write,
    });
    assert.equal(invalidReport.read().firstFailure.category, expectedCategory);
    assert.doesNotMatch(JSON.stringify(invalidReport.read()), /not a URL/);
  }
});

test("a timed out reset and skipped schema validation remain non-passing", async (context) => {
  const temp = makeTempReport(context, baseReport());
  await runCanonicalReset({
    assertEphemeralSupabaseTestEnvironment: () => true,
    candidateSha: () => candidate,
    evidencePath: temp.evidencePath,
    commandName: () => "supabase",
    runCommand: async () => ({ code: 124, timedOut: true, output: "private" }),
    writeReport: temp.write,
  });
  const report = temp.read();
  assert.equal(report.workflowStages.find(({ stage }) => stage === "dbReset").failure.category, "RESET_TIMEOUT");
  const environment = {
    CMM_STEP_BOOTSTRAP: process.env.CMM_STEP_BOOTSTRAP,
    CMM_STEP_DB_RESET: process.env.CMM_STEP_DB_RESET,
    CMM_STEP_SCHEMA_SEED: process.env.CMM_STEP_SCHEMA_SEED,
  };
  process.env.CMM_STEP_BOOTSTRAP = "success";
  process.env.CMM_STEP_DB_RESET = "failure";
  process.env.CMM_STEP_SCHEMA_SEED = "skipped";
  try {
    const status = finalizeWorkflowEvidence({
      candidateSha: () => candidate,
      evidencePath: temp.evidencePath,
      readFileSync,
      writeReport: temp.write,
      createEvidenceReport: () => baseReport(),
      repositoryRoot: process.cwd(),
    });
    assert.equal(status, 1);
    assert.notEqual(temp.read().workflowStages.find(({ stage }) => stage === "schemaSeedValidation").status, "PASS");
  } finally {
    for (const [key, value] of Object.entries(environment)) value === undefined ? delete process.env[key] : process.env[key] = value;
  }
});

test("sqlProofDependencyEvidence and flattenEvidenceSources handle SQL includes, dynamic errors, and bounds", () => {
  const root = mkdtempSync(path.join(tmpdir(), "cleanmymap-lifecycle-deps-"));
  try {
    mkdirSync(path.join(root, "apps/web/supabase/tests/helpers"), { recursive: true });
    writeFileSync(path.join(root, "apps/web/supabase/tests/helpers/h.sql"), "select 1;\n", "utf8");
    writeFileSync(path.join(root, "apps/web/supabase/tests/main.pgtap.sql"), "\\ir helpers/h.sql\nselect ok(true);\n", "utf8");
    writeFileSync(path.join(root, "apps/web/supabase/tests/dyn.pgtap.sql"), "\\i :dynamic_path\n", "utf8");
    writeFileSync(path.join(root, "apps/web/supabase/tests/dyn.mjs"), "const x = './a'; await import(x);\n", "utf8");

    const deps = sqlProofDependencyEvidence(["apps/web/supabase/tests/main.pgtap.sql"], root);
    assert.equal(deps.length, 1);
    assert.equal(deps[0].path, "apps/web/supabase/tests/helpers/h.sql");
    assert.throws(() => sqlProofDependencyEvidence(["apps/web/supabase/tests/dyn.pgtap.sql"], root), /Dynamic psql include/);
    assert.throws(() => sqlProofDependencyEvidence(["apps/web/supabase/tests/dyn.mjs"], root), /Dynamic local SQL proof dependency/);
    assert.throws(() => flattenEvidenceSources([1, 2, 3], 2), /SQL_EVIDENCE_FLATTEN_LIMIT_EXCEEDED/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("SQL proof dependencies follow local JavaScript imports and reject unresolved paths", (context) => {
  const root = mkdtempSync(path.join(tmpdir(), "cleanmymap-lifecycle-imports-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(path.join(root, "nested"));
  writeFileSync(path.join(root, "entry.mjs"), 'import "./nested/helper";\nexport { value } from "./value.mjs";\n');
  writeFileSync(path.join(root, "nested/helper.mjs"), 'import "../value.mjs";\n');
  writeFileSync(path.join(root, "value.mjs"), 'export const value = 1;\n');
  const dependencies = sqlProofDependencyEvidence(["entry.mjs", "entry.mjs", "missing.sql"], root);
  assert.deepEqual(dependencies.map(({ path: file }) => file), ["nested/helper.mjs", "value.mjs"]);
  assert.ok(dependencies.every(({ contentSha256 }) => /^[a-f0-9]{64}$/.test(contentSha256)));
  const selectedDependencies = sqlProofDependencyEvidence(["entry.mjs", "nested/helper.mjs"], root);
  assert.deepEqual(selectedDependencies.map(({ path: file }) => file), ["nested/helper.mjs", "value.mjs"]);
  assert.deepEqual(selectedDependencies, dependencies);
  writeFileSync(path.join(root, "broken.mjs"), 'import "./absent.mjs";\n');
  assert.throws(() => sqlProofDependencyEvidence(["broken.mjs"], root), /Unresolved local SQL proof dependency/);
});

test("flattenEvidenceSources preserves nested order and rejects expansion beyond the bound", () => {
  const first = { outcome: "PASS", id: 1 };
  const second = { outcome: "PASS", id: 2 };
  assert.deepEqual(flattenEvidenceSources([undefined, [first, [second]], []], 5), [first, second]);
  assert.deepEqual(flattenEvidenceSources(undefined), []);
  assert.deepEqual(flattenEvidenceSources(first, 1), [first]);
  assert.throws(() => flattenEvidenceSources([[first, second], first], 2), /SQL_EVIDENCE_FLATTEN_LIMIT_EXCEEDED/);
});

test("reset classification distinguishes infrastructure, unclassified errors and process startup", async (context) => {
  assert.equal(classifyDbResetFailure("connection refused SQLSTATE 08006", 1).origin, "INFRASTRUCTURE");
  assert.equal(classifyDbResetFailure("unexpected exit", 2).category, "RESET_FAILURE_UNCLASSIFIED");
  const temp = makeTempReport(context, baseReport());
  await assert.rejects(runCanonicalReset({
    assertEphemeralSupabaseTestEnvironment: () => true,
    candidateSha: () => candidate,
    evidencePath: temp.evidencePath,
    commandName: () => "supabase",
    runCommand: async () => { throw new Error("private process error"); },
    writeReport: temp.write,
  }), /could not be started/);
  assert.equal(temp.read().firstFailure.category, "RESET_PROCESS_START_FAILED");
  assert.doesNotMatch(JSON.stringify(temp.read()), /private process error/);
});

test("schema validation records query errors without exposing raw output", async (context) => {
  for (const [query, category] of [
    [async () => { throw new Error("private process error"); }, "SCHEMA_QUERY_START_FAILED"],
    [async () => ({ code: 124, timedOut: true, output: "private SQL" }), "SCHEMA_QUERY_TIMEOUT"],
    [async () => ({ code: 1, output: "SQLSTATE 42501 private SQL" }), "SCHEMA_SEED_CHECK_FAILED"],
  ]) {
    const temp = makeTempReport(context, baseReport());
    const result = await verifyCanonicalSchemaSeed({
      assertEphemeralSupabaseTestEnvironment: () => true,
      candidateSha: () => candidate,
      evidencePath: temp.evidencePath,
      commandName: () => "supabase",
      networkArgs: () => [],
      runCommand: async (_command, args) => args[0] === "status"
        ? { code: 0, output: '{"DB_URL":"postgresql://localhost:5432/postgres"}' }
        : query(),
      writeReport: temp.write,
    });
    assert.equal(result, 1);
    assert.equal(temp.read().firstFailure.category, category);
    assert.doesNotMatch(JSON.stringify(temp.read()), /private process error|private SQL/);
  }
});

test("bootstrap failure imports only allowlisted diagnostic fields and leaves reset stages unrun", (context) => {
  const temp = makeTempReport(context, baseReport());
  const repositoryRoot = resolve(temp.evidencePath, "..", "private-repo");
  const diagnosticPath = resolve(repositoryRoot, "artifacts/ci/supabase-start-diagnostic.txt");
  mkdirSync(resolve(diagnosticPath, ".."), { recursive: true });
  writeFileSync(diagnosticPath, "category=MIGRATION_SQL_DATA\ndiagnostic_code=SUPABASE_START_MIGRATION_SQL_DATA\nfirst_error_sqlstate=22P02\nfirst_error_detail=private SQL and secret");
  context.after(() => rmSync(repositoryRoot, { recursive: true, force: true }));
  const environment = {
    CMM_STEP_BOOTSTRAP: process.env.CMM_STEP_BOOTSTRAP,
    CMM_STEP_DB_RESET: process.env.CMM_STEP_DB_RESET,
    CMM_STEP_SCHEMA_SEED: process.env.CMM_STEP_SCHEMA_SEED,
  };
  process.env.CMM_STEP_BOOTSTRAP = "failure";
  process.env.CMM_STEP_DB_RESET = "skipped";
  process.env.CMM_STEP_SCHEMA_SEED = "skipped";
  try {
    finalizeWorkflowEvidence({
      candidateSha: () => candidate,
      evidencePath: temp.evidencePath,
      readFileSync,
      writeReport: temp.write,
      createEvidenceReport: () => baseReport(),
      repositoryRoot,
    });
    const report = temp.read();
    assert.equal(report.firstFailure.stage, "bootstrap");
    assert.equal(report.firstFailure.sqlstate, "22P02");
    assert.equal(report.workflowStages.find(({ stage }) => stage === "migrations").status, "NOT_RUN");
    assert.equal(report.workflowStages.find(({ stage }) => stage === "seed").status, "NOT_RUN");
    assert.equal(report.workflowStages.find(({ stage }) => stage === "dbReset").status, "NOT_RUN");
    assert.doesNotMatch(JSON.stringify(report), /private SQL|secret/);
  } finally {
    for (const [key, value] of Object.entries(environment)) value === undefined ? delete process.env[key] : process.env[key] = value;
  }
});


test("workflow cancellation is recorded as an interruption and never as a pass", (context) => {
  const temp = makeTempReport(context, baseReport());
  const names = ["BOOTSTRAP", "DB_RESET", "SCHEMA_SEED", "SQL_PROOF"];
  const environment = Object.fromEntries(names.map((name) => [`CMM_STEP_${name}`, process.env[`CMM_STEP_${name}`]]));
  process.env.CMM_STEP_BOOTSTRAP = "success";
  for (const name of names.slice(1)) process.env[`CMM_STEP_${name}`] = "cancelled";
  try {
    finalizeWorkflowEvidence({
      candidateSha: () => candidate,
      evidencePath: temp.evidencePath,
      readFileSync,
      writeReport: temp.write,
      createEvidenceReport: () => baseReport(),
      repositoryRoot: process.cwd(),
    });
    const report = temp.read();
    assert.deepEqual(report.workflowStages.map(({ status }) => status), ["PASS", "INCONCLUSIVE", "INCONCLUSIVE", "INCONCLUSIVE", "INCONCLUSIVE", "INCONCLUSIVE"]);
    assert.ok(report.workflowStages.every(({ failure }) => failure?.category === "PROCESS_INTERRUPTED" || failure?.category === undefined));
    assert.equal(report.outcome, "FAIL");
  } finally {
    for (const [key, value] of Object.entries(environment)) value === undefined ? delete process.env[key] : process.env[key] = value;
  }
});


test("finalizeWorkflowEvidence handles missing report, malformed partial file, and sqlProof failure", async (context) => {
  const temp = makeTempReport(context, baseReport());
  const root = mkdtempSync(path.join(tmpdir(), "cleanmymap-lifecycle-fin-"));
  context.after(() => rmSync(root, { recursive: true, force: true }));
  const partialFile = path.join(root, "artifacts/ci/supabase-sql-reused-partial.json");
  mkdirSync(path.dirname(partialFile), { recursive: true });
  writeFileSync(partialFile, "{not-valid-json", "utf8");

  const envKeys = ["CMM_STEP_BOOTSTRAP", "CMM_STEP_DB_RESET", "CMM_STEP_SCHEMA_SEED", "CMM_STEP_SQL_PROOF", "CMM_SUPABASE_INITIAL_SQL_TARGETS", "GITHUB_ACTIONS", "GITHUB_RUN_ID", "GITHUB_WORKFLOW", "GITHUB_REPOSITORY", "GITHUB_REF"];
  const saved = Object.fromEntries(envKeys.map((k) => [k, process.env[k]]));
  process.env.CMM_STEP_BOOTSTRAP = "success";
  process.env.CMM_STEP_DB_RESET = "success";
  process.env.CMM_STEP_SCHEMA_SEED = "success";
  process.env.CMM_STEP_SQL_PROOF = "failure";
  delete process.env.CMM_SUPABASE_INITIAL_SQL_TARGETS;
  process.env.GITHUB_ACTIONS = "true";
  process.env.GITHUB_RUN_ID = "999";
  process.env.GITHUB_WORKFLOW = "supabase-sql-proof-ephemeral";
  process.env.GITHUB_REPOSITORY = "maxd4/CleanmyMap";
  process.env.GITHUB_REF = "refs/heads/main";
  try {
    const missingPath = path.join(root, "absent-evidence.json");
    const status = finalizeWorkflowEvidence({
      candidateSha: () => candidate,
      evidencePath: missingPath,
      readFileSync,
      writeReport: temp.write,
      createEvidenceReport: () => baseReport(),
      repositoryRoot: root,
    });
    assert.equal(status, 1);
    const finalized = temp.read();
    assert.equal(finalized.outcome, "FAIL");
    assert.equal(finalized.workflowStages.find(({ stage }) => stage === "sqlProofRunner").status, "FAIL");

    // initializeWorkflowEvidence initializes the report cleanly
    const initPath = path.join(root, "artifacts/ci/init-evidence.json");
    let initWritten;
    initializeWorkflowEvidence({
      candidateSha: () => candidate,
      evidencePath: initPath,
      writeReport: (r) => { initWritten = r; },
      createEvidenceReport: () => baseReport(),
    });
    assert.equal(initWritten.outcome, "NOT_RUN");

    // Empty/non-matching initial targets and valid partial file with empty sources
    writeFileSync(partialFile, JSON.stringify({ sources: [] }), "utf8");
    const status2 = finalizeWorkflowEvidence({
      candidateSha: () => candidate,
      evidencePath: missingPath,
      readFileSync,
      writeReport: temp.write,
      createEvidenceReport: () => baseReport(),
      repositoryRoot: root,
    });
    assert.equal(status2, 1);

    // Passing finalization when target file exists on disk and all stages succeed
    const okRoot = mkdtempSync(path.join(tmpdir(), "cleanmymap-lifecycle-ok-"));
    context.after(() => rmSync(okRoot, { recursive: true, force: true }));
    const okTarget = "apps/web/supabase/tests/ok.pgtap.sql";
    mkdirSync(path.join(okRoot, "apps/web/supabase/tests"), { recursive: true });
    const { createHash } = await import("node:crypto");
    const okContent = "select 1;\n";
    writeFileSync(path.join(okRoot, okTarget), okContent, "utf8");
    const okHash = createHash("sha256").update(okContent).digest("hex");
    const okEvPath = path.join(okRoot, "artifacts/ci/supabase-sql-evidence.json");
    mkdirSync(path.dirname(okEvPath), { recursive: true });
    writeFileSync(okEvPath, JSON.stringify({
      ...baseReport(),
      outcome: "PASS",
      workflowStages: ["bootstrap", "dbReset", "migrations", "seed", "schemaSeedValidation", "sqlProofRunner"].map((stage) => ({ stage, status: "PASS" })),
      records: [{ path: okTarget, status: "INTEGRATION_PROOF", outcome: "PASS", contentSha256: okHash }],
    }), "utf8");
    process.env.CMM_STEP_SQL_PROOF = "success";
    process.env.CMM_SUPABASE_INITIAL_SQL_TARGETS = okTarget;
    let okWritten;
    const status3 = finalizeWorkflowEvidence({
      candidateSha: () => candidate,
      evidencePath: okEvPath,
      readFileSync,
      writeReport: (r) => { okWritten = r; },
      createEvidenceReport: () => baseReport(),
      repositoryRoot: okRoot,
    });
    assert.equal(status3, 0);
    assert.equal(okWritten.outcome, "PASS");

    // Malformed/non-PASS partial reuse file throws fail-closed
    const partialOkPath = path.join(okRoot, "artifacts/ci/supabase-sql-reused-partial.json");
    writeFileSync(partialOkPath, JSON.stringify({
      sources: [{
        candidateSha: "c".repeat(40),
        outcome: "PASS",
        records: [{ path: okTarget, status: "INTEGRATION_PROOF", outcome: "PASS", contentSha256: okHash }],
      }],
    }), "utf8");
    assert.throws(() => finalizeWorkflowEvidence({
      candidateSha: () => candidate,
      evidencePath: okEvPath,
      readFileSync,
      writeReport: () => {},
      createEvidenceReport: () => baseReport(),
      repositoryRoot: okRoot,
    }), /Partial reused SQL evidence is malformed or non-PASS/);
  } finally {
    for (const [k, v] of Object.entries(saved)) v === undefined ? delete process.env[k] : process.env[k] = v;
  }
});
