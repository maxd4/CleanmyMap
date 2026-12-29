import { test } from "node:test";
import {
  assert,
  assertEphemeralSupabaseTestEnvironment,
  attestProofResult,
  captureProcessText,
  classifyDbResetFailure,
  classifyProofFailure,
  extractPlan,
  formatSqlProofFailureSummary,
  main,
  parsePgTapOutput,
  parsePgtapRuntimeSchema,
  pgtapCliPath,
  pgtapDiagnosticArgs,
  pgtapDiagnosticArgsForSchema,
  pgtapInstallArgs,
  pgtapRuntimeSchemaQueryArgs,
  prioritizePaths,
  readFileSync,
  reportMainRejection,
  resolve,
  rmSync,
  runCommand,
  runSupabaseSqlProof,
  sanitizeProofFailureExcerpt,
  sanitizePublicEvidenceText,
  supabaseNetworkArgs,
  validateSqlContractMarkerPlacement,
} from './run-supabase-sql-proof.test-support.mjs';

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
  const routine = sanitizeProofFailureExcerpt(
    "PROOF_PHASE=spogomi.grant SQLSTATE=23514 PROOF_CONSTRAINT=none PROOF_ERROR_CODE=unclassified_postgres_error PROOF_ROUTINE=spogomi_set_event_access\nDETAIL: clerk_id=private",
  );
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
    commandRunner: async () => ({
      code: 1,
      signal: null,
      timedOut: false,
      output: [
        "PROOF_PHASE=spogomi.grant",
        "SQLSTATE=23514 PROOF_CONSTRAINT=spogomi_event_reviewers_role_check PROOF_ERROR_CODE=invalid_event_access_arguments PROOF_ROUTINE=spogomi_set_event_access",
        "ERROR: 23514: private fixture detail",
        "POSITION: 41",
        "LINE 2: private query values",
        "CONTEXT: PL/pgSQL function public.spogomi_set_event_access(uuid) line 8 at SQL statement",
      ].join("\n"),
    }),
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
