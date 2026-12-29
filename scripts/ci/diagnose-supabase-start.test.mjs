import test from "node:test";
import {
  SUPABASE_START_CATEGORIES,
  assert,
  classifySupabaseStartFailure,
  collectBoundedStartEvidence,
  collectStartProgressSnapshot,
  createProbeCommand,
  mkdir,
  mkdtemp,
  parseDockerLifecycleEvents,
  parseFirstDockerFailureEvent,
  parseSupabaseBootstrapJobs,
  renderDiagnosticForEvidence,
  renderSupabaseStartDiagnostic,
  resolve,
  rm,
  tmpdir,
  writeFile,
} from './diagnose-supabase-start.test-support.mjs';

test("classifies a failed start without exposing the raw Docker message", () => {
  const secretLog = "Error: pull access denied for private/image token=super-secret-jwt";
  const category = classifySupabaseStartFailure({ log: secretLog, exitCode: 1 });
  const diagnostic = renderSupabaseStartDiagnostic({
    category,
    exitCode: 1,
    dockerVersion: "Docker version 27.0.1, build secret-build",
    supabaseCliVersion: "2.117.0",
    dockerDaemonAvailable: true,
  });

  assert.equal(category, SUPABASE_START_CATEGORIES.IMAGE_UNAVAILABLE);
  assert.match(diagnostic, /category=IMAGE_UNAVAILABLE/);
  assert.match(diagnostic, /docker_version=27\.0\.1/);
  assert.doesNotMatch(diagnostic, /private\/image|super-secret-jwt|secret-build/);
});

test("keeps classification safe when bounded startup evidence is absent", () => {
  const input = { log: "opaque startup failure", exitCode: 1 };

  assert.equal(classifySupabaseStartFailure({ ...input, evidence: null }), SUPABASE_START_CATEGORIES.UNCLASSIFIED);
  assert.equal(classifySupabaseStartFailure(input), SUPABASE_START_CATEGORIES.UNCLASSIFIED);
  assert.equal(
    classifySupabaseStartFailure({
      ...input,
      evidence: { timeoutObserved: true, durationSeconds: 95, dockerContainers: 0, supabaseStatus: "unavailable" },
    }),
    SUPABASE_START_CATEGORIES.START_TIMEOUT,
  );
});

test("classifies Docker, port, healthcheck, resources and CLI failures", () => {
  const cases = [
    ["Cannot connect to the Docker daemon", SUPABASE_START_CATEGORIES.DOCKER_UNAVAILABLE],
    ["failed to resolve registry network: i/o timeout", SUPABASE_START_CATEGORIES.NETWORK_FAILURE],
    ["connect ECONNREFUSED 127.0.0.1:54322", SUPABASE_START_CATEGORIES.NETWORK_FAILURE],
    ["connect ETIMEDOUT 127.0.0.1:54322", SUPABASE_START_CATEGORIES.NETWORK_FAILURE],
    ["Error: port is already allocated", SUPABASE_START_CATEGORIES.PORT_CONFLICT],
    ["password authentication failed for user private_role", SUPABASE_START_CATEGORIES.AUTHENTICATION_FAILURE],
    ["container db is unhealthy", SUPABASE_START_CATEGORIES.HEALTHCHECK_FAILURE],
    ["no space left on device", SUPABASE_START_CATEGORIES.INSUFFICIENT_RESOURCES],
    ["unknown flag: --workdir", SUPABASE_START_CATEGORIES.CLI_CONFIGURATION_INCOMPATIBILITY],
    ["", SUPABASE_START_CATEGORIES.CLI_CONFIGURATION_INCOMPATIBILITY, { supabaseCliAvailable: false }],
    ["unexpected opaque startup failure", SUPABASE_START_CATEGORIES.UNCLASSIFIED],
  ];

  for (const [log, expected, options = {}] of cases) {
    assert.equal(
      classifySupabaseStartFailure({ log, exitCode: 1, ...options }),
      expected,
      `expected ${expected} for ${log}`,
    );
  }
});

test("classifies SQLSTATE migration failures without publishing private error text", () => {
  const cases = [
    ["42601", SUPABASE_START_CATEGORIES.MIGRATION_SQL_SYNTAX, "MIGRATION_SQL_SYNTAX"],
    ["42P01", SUPABASE_START_CATEGORIES.MIGRATION_SQL_DEPENDENCY, "MIGRATION_SQL_DEPENDENCY"],
    ["23505", SUPABASE_START_CATEGORIES.MIGRATION_SQL_DATA, "MIGRATION_SQL_DATA"],
    ["42501", SUPABASE_START_CATEGORIES.MIGRATION_RLS_PERMISSION, "MIGRATION_RLS_PERMISSION"],
    ["40001", SUPABASE_START_CATEGORIES.MIGRATION_SQL_CONCURRENCY, "MIGRATION_SQL_CONCURRENCY"],
    ["08006", SUPABASE_START_CATEGORIES.DATABASE_CONNECTION_FAILURE, "MIGRATION_DATABASE_CONNECTION"],
  ];
  for (const [sqlState, category, failedStep] of cases) {
    const log = [
      "Applying database migrations",
      "Applying migration 20261122000014_private_action_attendance_registry.sql...",
      "failed to apply migration 20261122000014_private_action_attendance_registry.sql",
      JSON.stringify({ level: "error", error: { code: sqlState, message: "private table and token=secret" } }),
    ].join("\n");
    const evidence = collectBoundedStartEvidence({ log, exitCode: 1, probeCommand: createProbeCommand() });
    const diagnostic = renderDiagnosticForEvidence(evidence, classifySupabaseStartFailure({ log, exitCode: 1, evidence }));
    assert.equal(classifySupabaseStartFailure({ log, exitCode: 1, evidence }), category);
    assert.equal(evidence.firstFailedStep, failedStep);
    assert.equal(evidence.firstFailedMigrationId, "20261122000014");
    assert.equal(evidence.firstErrorSqlState, sqlState);
    assert.match(diagnostic, new RegExp(`first_error_sqlstate=${sqlState}`));
    assert.doesNotMatch(diagnostic, /private table|token=secret|secret/);
  }
});

test("finds SQLSTATE and an explicitly failed migration ID in structured private CLI logs", () => {
  const log = [
    "Applying database migrations",
    "Applying migration 20261122000014_private_action_attendance_registry.sql...",
    "failed to apply migration 20261122000014_private_action_attendance_registry.sql",
    JSON.stringify({ level: "debug", context: { sqlstate: "22P02", detail: "private table token=secret" } }),
  ].join("\n");
  const evidence = collectBoundedStartEvidence({ log, exitCode: 1, probeCommand: createProbeCommand() });
  const diagnostic = renderDiagnosticForEvidence(evidence, classifySupabaseStartFailure({ log, exitCode: 1, evidence }));

  assert.equal(evidence.firstErrorSignal, "SQLSTATE_DATA");
  assert.equal(evidence.firstErrorSqlState, "22P02");
  assert.equal(evidence.firstFailedStep, "MIGRATION_SQL_DATA");
  assert.equal(evidence.firstFailedMigrationId, "20261122000014");
  assert.match(diagnostic, /category=MIGRATION_SQL_DATA/);
  assert.match(diagnostic, /first_failed_migration_id=20261122000014/);
  assert.doesNotMatch(diagnostic, /private table|token=secret|secret/);
});

test("does not attribute a SQL error to a nearby migration without explicit failure correlation", () => {
  const log = [
    "Applying migration 20261121000002_personal_ai_declarations.sql...",
    JSON.stringify({ level: "debug", context: { sqlstate: "22P02" } }),
  ].join("\n");
  const evidence = collectBoundedStartEvidence({ log, exitCode: 1, probeCommand: createProbeCommand() });
  assert.equal(evidence.firstFailedMigrationId, null);
});

test("reports only the data error type for invalid text representations", () => {
  const log = [
    "Applying database migrations",
    "Applying migration 20261121000002_personal_ai_declarations.sql...",
    "failed to apply migration 20261121000002_personal_ai_declarations.sql",
    JSON.stringify({ level: "debug", context: { sqlstate: "22P02" } }),
    JSON.stringify({ level: "debug", context: { message: 'invalid input syntax for type timestamp with time zone: "private-value"' } }),
  ].join("\n");
  const evidence = collectBoundedStartEvidence({ log, exitCode: 1, probeCommand: createProbeCommand() });
  const diagnostic = renderDiagnosticForEvidence(evidence, classifySupabaseStartFailure({ log, exitCode: 1, evidence }));

  assert.equal(evidence.firstFailedMigrationId, "20261121000002");
  assert.equal(evidence.firstErrorDetail, "INVALID_TEXT_REPRESENTATION;type=timestamp_with_time_zone");
  assert.match(diagnostic, /first_error_detail=INVALID_TEXT_REPRESENTATION;type=timestamp_with_time_zone/);
  assert.doesNotMatch(diagnostic, /private-value/);
});

test("extracts allowlisted PostgreSQL type and numeric instruction location without exposing database log text", () => {
  const postgresLog = [
    'ERROR: invalid input syntax for type timestamp with time zone: "private-user-value" SQLSTATE 22P02 at character 129',
    'STATEMENT: insert into private_table(value) values (\'private-user-value\')',
  ].join("\n");
  const evidence = collectBoundedStartEvidence({
    log: "migration execution failed SQLSTATE 22P02",
    postgresLog,
    exitCode: 1,
    probeCommand: createProbeCommand(),
  });
  const diagnostic = renderDiagnosticForEvidence(evidence, classifySupabaseStartFailure({ log: "migration execution failed SQLSTATE 22P02", exitCode: 1, evidence }));

  assert.equal(evidence.firstErrorSqlState, "22P02");
  assert.equal(evidence.postgresLogObserved, true);
  assert.equal(evidence.firstErrorDetail, "INVALID_TEXT_REPRESENTATION;type=timestamp_with_time_zone");
  assert.equal(evidence.firstErrorInstructionLocation, "character_129");
  assert.match(diagnostic, /type=timestamp_with_time_zone/);
  assert.match(diagnostic, /first_error_instruction_location=character_129/);
  assert.match(diagnostic, /postgres_log_observed=true/);
  assert.doesNotMatch(diagnostic, /private-user-value|private_table|insert into/);
});

test("reads nested PostgreSQL JSON SQLSTATE, type and statement position without exposing values", () => {
  const postgresLog = JSON.stringify({
    record: {
      error_severity: "ERROR",
      sql_state_code: "22P02",
      message: 'invalid input syntax for type uuid: "private-identity"',
      detail: "private detail value",
      statement_position: "87",
      statement: "select private column from private table",
    },
  });
  const evidence = collectBoundedStartEvidence({ log: "start failed", postgresLog, postgresServerLog: postgresLog, exitCode: 1, probeCommand: createProbeCommand() });
  const diagnostic = renderDiagnosticForEvidence(evidence, classifySupabaseStartFailure({ log: "start failed", exitCode: 1, evidence }));

  assert.equal(evidence.firstErrorSqlState, "22P02");
  assert.equal(evidence.firstErrorDetail, "INVALID_TEXT_REPRESENTATION;type=uuid");
  assert.equal(evidence.firstErrorInstructionLocation, "character_87");
  assert.equal(evidence.firstErrorSource, "POSTGRES_LOG");
  assert.equal(evidence.postgresServerLogObserved, true);
  assert.match(diagnostic, /postgres_log_observed=true/);
  assert.doesNotMatch(diagnostic, /private-identity|private detail value|select private column|private table/);
});

test("extracts a type without SQLSTATE and correlates a logged statement to one migration privately", async () => {
  const root = await mkdtemp(resolve(tmpdir(), "diagnose-supabase-statement-correlation-"));
  try {
    const migrations = resolve(root, "apps", "web", "supabase", "migrations");
    await mkdir(migrations, { recursive: true });
    await writeFile(resolve(migrations, "20261121000002_private_fixture.sql"), "select gen_random_uuid()::uuid;\n", "utf8");
    const postgresLog = [
      'ERROR: invalid input syntax for type uuid: "private-value"',
      "STATEMENT: select gen_random_uuid()::uuid;",
      "LOCATION: exec_simple_query, postgres.c:1234",
    ].join("\n");
    const evidence = collectBoundedStartEvidence({
      log: "Applying database migrations\nSQLSTATE 22P02",
      postgresLog,
      exitCode: 1,
      root,
      probeCommand: createProbeCommand(),
    });
    const diagnostic = renderDiagnosticForEvidence(evidence, classifySupabaseStartFailure({ log: "Applying database migrations\nSQLSTATE 22P02", exitCode: 1, evidence }));

    assert.equal(evidence.firstErrorDetail, "INVALID_TEXT_REPRESENTATION;type=uuid");
    assert.equal(evidence.firstFailedMigrationId, "20261121000002");
    assert.doesNotMatch(diagnostic, /private-value|select gen_random_uuid/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("rejects unallowlisted PostgreSQL type names in safe diagnostics", () => {
  const evidence = collectBoundedStartEvidence({
    log: "invalid input syntax for type custom_sensitive_type: private-value SQLSTATE 22P02",
    exitCode: 1,
    probeCommand: createProbeCommand(),
  });
  assert.equal(evidence.firstErrorDetail, "INVALID_TEXT_REPRESENTATION");
  assert.doesNotMatch(JSON.stringify(evidence), /custom_sensitive_type|private-value/);
});

test("turns a long failed start with no containers into an actionable bounded code", () => {
  const evidence = collectBoundedStartEvidence({
    log: "opaque startup failure",
    exitCode: 1,
    durationSeconds: 95,
    probeCommand: createProbeCommand(),
  });

  assert.equal(evidence.schemaVersion, 8);
  assert.equal(
    classifySupabaseStartFailure({ log: "opaque startup failure", exitCode: 1, evidence }),
    SUPABASE_START_CATEGORIES.UNCLASSIFIED,
  );
  assert.ok(evidence.evidenceCodes.includes("REQUIRED_SERVICES_MISSING"));
  assert.ok(evidence.evidenceCodes.includes("SUPABASE_NETWORK_MISSING"));
  assert.equal(evidence.startPhase, "UNKNOWN");
});

test("collects a public-safe startup progress snapshot without raw Docker output", () => {
  const snapshot = collectStartProgressSnapshot({
    elapsedSeconds: 10,
    probeCommand: createProbeCommand({
      dockerDaemon: { available: true, output: "28.0.4 DockerRootDir=/secret" },
      dockerImages: { available: true, output: "private/image\tlatest\nsecond/image\tstable" },
      dockerNetworks: { available: true, output: "cleanmymap-sql-123\tbridge" },
      dockerContainers: { available: true, output: "supabase_db_web\tprivate/image\tUp 1 second\t" },
    }),
    expectedNetwork: "cleanmymap-sql-123",
  });

  assert.deepEqual(snapshot, {
    schemaVersion: 1,
    elapsedSeconds: 10,
    dockerDaemon: "available",
    dockerImages: 2,
    dockerContainers: 1,
    dockerContainerStates: { running: 1, exited: 0, created: 0, restarting: 0, other: 0 },
    dockerContainerServices: { db: "running" },
    dbDockerHealth: "healthy",
    dbPostgresInternal: "ready",
    dbHostTcp: "connected",
    requiredServicesState: "incomplete",
    networkState: "observed",
    observationState: "CONTAINERS_OBSERVED",
  });
  assert.doesNotMatch(JSON.stringify(snapshot), /private\/image|DockerRootDir|supabase_db_web/);
});

test("does not infer timeout from elapsed duration alone", () => {
  const evidence = collectBoundedStartEvidence({
    log: "opaque startup failure",
    exitCode: 1,
    durationSeconds: 88,
    probeCommand: createProbeCommand(),
  });

  assert.equal(
    classifySupabaseStartFailure({ log: "opaque startup failure", exitCode: 1, evidence }),
    SUPABASE_START_CATEGORIES.UNCLASSIFIED,
  );
});

test("never reports success for a non-zero Supabase start result", () => {
  assert.notEqual(
    classifySupabaseStartFailure({ log: "", exitCode: 1 }),
    SUPABASE_START_CATEGORIES.START_INCOMPLETE,
  );
  assert.equal(
    classifySupabaseStartFailure({ log: "", exitCode: 0 }),
    SUPABASE_START_CATEGORIES.START_INCOMPLETE,
  );
});

test("emits bounded machine evidence without returning Docker or Supabase output", () => {
  const evidence = collectBoundedStartEvidence({
    log: "opaque startup failure private-token",
    exitCode: 1,
    durationSeconds: 91,
    probeCommand: createProbeCommand({ dockerContainers: { available: true, output: "supabase_db\tpostgres\tExited (1)\t" } }),
  });
  const diagnostic = renderDiagnosticForEvidence(evidence, SUPABASE_START_CATEGORIES.UNCLASSIFIED);

  assert.equal(evidence.configContract, "valid");
  assert.equal(evidence.dockerContainers, 1);
  assert.deepEqual(evidence.dockerContainerStates, { running: 0, exited: 1, created: 0, restarting: 0, other: 0 });
  assert.ok(evidence.evidenceCodes.includes("START_DURATION_OVER_80_SECONDS"));
  assert.ok(evidence.evidenceCodes.includes("NO_CLASSIFIABLE_START_LOG_SIGNAL"));
  assert.equal(evidence.requiredServicesState, "incomplete");
  assert.equal(evidence.healthState, "failed");
  assert.equal(evidence.firstErrorSignal, "NONE");
  assert.equal(evidence.firstErrorExcerpt, "none");
  assert.match(diagnostic, /evidence_codes=/);
  assert.doesNotMatch(diagnostic, /private-token|DockerRootDir|supabase_db/);
});

test("publishes only the first bounded startup error signal", () => {
  const evidence = collectBoundedStartEvidence({
    log: [
      "supabase start: preparing services",
      "Error: failed to create container db: password=do-not-publish",
      "Error: container db exited with code 1",
    ].join("\n"),
    exitCode: 1,
    probeCommand: createProbeCommand(),
  });
  const diagnostic = renderDiagnosticForEvidence(evidence, SUPABASE_START_CATEGORIES.UNCLASSIFIED);

  assert.equal(evidence.firstErrorSignal, "CONTAINER_CREATE");
  assert.equal(evidence.firstErrorExcerpt, "class=container_create;service=db");
  assert.match(diagnostic, /first_error_signal=CONTAINER_CREATE/);
  assert.match(diagnostic, /first_error_excerpt=class=container_create;service=db/);
  assert.doesNotMatch(diagnostic, /password=do-not-publish|<redacted-secret>|Error:/);
});

test("classifies only allowlisted service and exit details from the first Docker failure event", () => {
  const event = parseFirstDockerFailureEvent([
    JSON.stringify({ Action: "start", Actor: { Attributes: { name: "supabase_db_web", image: "private/image" } } }),
    JSON.stringify({ Action: "oom", Actor: { Attributes: { name: "supabase_db_web", exitCode: "1", image: "private/image", token: "secret" } } }),
    JSON.stringify({ Action: "oom", Actor: { Attributes: { name: "supabase_rest_web", exitCode: "2" } } }),
  ].join("\n"));
  assert.deepEqual(event, { signal: "DOCKER_OOM", excerpt: "event=oom;service=db;exit_code=1" });
  assert.doesNotMatch(JSON.stringify(event), /private\/image|secret/);
});

test("does not mistake a clean container stop or destroy cleanup for the startup failure", () => {
  const events = [
    JSON.stringify({ Action: "die", Actor: { Attributes: { name: "supabase_db_web", exitCode: "0" } } }),
    JSON.stringify({ Action: "destroy", Actor: { Attributes: { name: "supabase_db_web" } } }),
  ].join("\n");

  assert.deepEqual(parseFirstDockerFailureEvent(events), { signal: "NONE", excerpt: "none" });
  assert.deepEqual(parseDockerLifecycleEvents(events), [
    "event=die;service=db;exit_code=0;kind=normal_exit",
    "event=destroy;service=db;exit_code=unknown;kind=cleanup",
  ]);
  assert.deepEqual(parseFirstDockerFailureEvent(JSON.stringify({ Action: "die", Actor: { Attributes: { "com.docker.compose.service": "db", exitCode: "137", id: "private-id" } } })), {
    signal: "DOCKER_CONTAINER_EXIT",
    excerpt: "event=die;service=db;exit_code=137",
  });
});

test("ignores Realtime health_check calls and normal health progress as failure evidence", () => {
  const log = [
    "Waiting for health checks...",
    '{:ok, _} = Realtime.Tenants.health_check("realtime-dev")',
    "Initializing schema...",
  ].join("\n");

  assert.equal(classifySupabaseStartFailure({ log, exitCode: 1 }), SUPABASE_START_CATEGORIES.UNCLASSIFIED);
  const evidence = collectBoundedStartEvidence({ log, exitCode: 1, probeCommand: createProbeCommand() });
  assert.equal(evidence.firstErrorSignal, "NONE");
  assert.equal(evidence.startPhase, "SCHEMA_INITIALIZATION");
  assert.equal(evidence.failureService, null);
});

test("identifies only a failed allowlisted bootstrap job for the exact Supabase project", () => {
  const label = { "com.supabase.cli.project": "web" };
  const events = [
    { Action: "start", Actor: { ID: "private-job-id", Attributes: { name: "/random_name", image: "public.ecr.aws/supabase/realtime:v2", labels: label } } },
    { Action: "die", Actor: { ID: "private-job-id", Attributes: { exitCode: "1", token: "private-token" } } },
    { Action: "start", Actor: { ID: "foreign-job-id", Attributes: { name: "/other_job", image: "supabase/storage-api:v1", labels: { "com.supabase.cli.project": "another-project" } } } },
    { Action: "die", Actor: { ID: "foreign-job-id", Attributes: { name: "/other_job", image: "supabase/storage-api:v1", exitCode: "7", labels: { "com.supabase.cli.project": "another-project" } } } },
  ].map(JSON.stringify).join("\n");
  const jobs = parseSupabaseBootstrapJobs(events, "web");
  const evidence = collectBoundedStartEvidence({ log: "Initialising schema...", dockerEvents: events, exitCode: 1, probeCommand: createProbeCommand() });
  const category = classifySupabaseStartFailure({ log: "Initialising schema...", exitCode: 1, evidence });
  const diagnostic = renderSupabaseStartDiagnostic({ category, exitCode: 1, dockerVersion: "28.0.4", supabaseCliVersion: "2.117.0", dockerDaemonAvailable: true, evidence });

  assert.deepEqual(jobs, {
    lastStartedJob: "realtime",
    lastStartedJobExitCode: "1",
    firstFailedJob: { service: "realtime", exitCode: "1", signal: "JOB_EXIT" },
    jobs: ["realtime:failed:exit_1"],
    observed: true,
  });
  assert.equal(category, SUPABASE_START_CATEGORIES.BOOTSTRAP_JOB_FAILURE);
  assert.equal(evidence.startPhase, "BOOTSTRAP_REALTIME_JOB");
  assert.equal(evidence.firstFailedStep, "BOOTSTRAP_REALTIME_JOB");
  assert.equal(evidence.confirmedService, "realtime");
  assert.equal(evidence.firstErrorSignal, "BOOTSTRAP_JOB_EXIT");
  assert.match(diagnostic, /bootstrap_first_failed_job=realtime;exit_code=1/);
  assert.match(diagnostic, /bootstrap_last_started_job_exit_code=1/);
  assert.doesNotMatch(diagnostic, /private-job-id|foreign-job-id|random_name|private-token|another-project|public\.ecr\.aws|token=/);
});

test("keeps an unknown start error unclassified when no allowlisted bootstrap job failed", () => {
  const evidence = collectBoundedStartEvidence({
    log: "Error: opaque bootstrap failure private-token",
    dockerEvents: JSON.stringify({
      Action: "die",
      Actor: { ID: "unknown-job-id", Attributes: { name: "/unknown", image: "supabase/custom-job:v1", exitCode: "9", labels: { "com.supabase.cli.project": "web" } } },
    }),
    exitCode: 1,
    probeCommand: createProbeCommand(),
  });
  assert.equal(evidence.firstFailedBootstrapJob, null);
  assert.equal(evidence.firstFailedStep, "UNPROVEN");
  assert.equal(classifySupabaseStartFailure({ log: "Error: opaque bootstrap failure private-token", exitCode: 1, evidence }), SUPABASE_START_CATEGORIES.UNCLASSIFIED);
  assert.equal(evidence.firstErrorSignal, "UNKNOWN_ERROR");
  assert.doesNotMatch(evidence.firstErrorExcerpt, /private-token|unknown-job-id|custom-job/);
});

test("follows the CLI bootstrap order through Realtime, Storage and Auth jobs", () => {
  const labels = { "com.supabase.cli.project": "web" };
  const definitions = [["realtime", "realtime", "0"], ["storage-api", "storage", "0"], ["gotrue", "auth", "4"]];
  const events = definitions.flatMap(([image, , exitCode], index) => {
    const attributes = { name: `/temporary-${index}`, image: `supabase/${image}:v1`, labels };
    return [
      { Action: "start", Actor: { ID: `job-${index}`, Attributes: attributes } },
      { Action: "die", Actor: { ID: `job-${index}`, Attributes: { exitCode } } },
    ];
  });
  events.unshift({ Action: "die", Actor: { ID: "persistent-realtime", Attributes: { name: "supabase_realtime_web", image: "supabase/realtime:v1", exitCode: "9", labels } } });

  assert.deepEqual(parseSupabaseBootstrapJobs(events.map(JSON.stringify).join("\n"), "web"), {
    lastStartedJob: "auth",
    lastStartedJobExitCode: "4",
    firstFailedJob: { service: "auth", exitCode: "4", signal: "JOB_EXIT" },
    jobs: ["realtime:succeeded:exit_0", "storage:succeeded:exit_0", "auth:failed:exit_4"],
    observed: true,
  });
});

test("extracts an allowlisted failure step from structured debug errors without publishing its message", () => {
  const secretMigrationName = "20261122000002_private_migration.sql";
  const log = [
    JSON.stringify({ level: "debug", msg: "Waiting for health checks" }),
    JSON.stringify({ level: "debug", msg: "Realtime.Tenants.health_check returned ok" }),
    JSON.stringify({ level: "error", msg: `failed to apply migration ${secretMigrationName} token=private-token` }),
  ].join("\n");
  const evidence = collectBoundedStartEvidence({ log, exitCode: 1, probeCommand: createProbeCommand() });
  const category = classifySupabaseStartFailure({ log, exitCode: 1, evidence });
  const diagnostic = renderSupabaseStartDiagnostic({ category, exitCode: 1, dockerVersion: "28.0.4", supabaseCliVersion: "2.117.0", dockerDaemonAvailable: true, evidence });

  assert.equal(evidence.firstErrorSignal, "UNKNOWN_ERROR");
  assert.equal(evidence.firstFailedStep, "MIGRATIONS");
  assert.equal(category, SUPABASE_START_CATEGORIES.UNCLASSIFIED);
  assert.match(diagnostic, /first_failed_step=MIGRATIONS/);
  assert.doesNotMatch(diagnostic, new RegExp(`${secretMigrationName}|private-token|Realtime\\.Tenants`));
});

test("captures allowlisted health and lifecycle transitions without private Docker fields", () => {
  const raw = [
    { Action: "start", Actor: { Attributes: { name: "supabase_db_web", image: "private/image", token: "private-token" } } },
    { Action: "health_status: unhealthy", Actor: { Attributes: { name: "supabase_db_web", health: "password=private" } } },
  ].map(JSON.stringify).join("\n");
  const summaries = parseDockerLifecycleEvents(raw);
  assert.deepEqual(summaries, [
    "event=start;service=db;exit_code=unknown;kind=transition",
    "event=health_status: unhealthy;service=db;exit_code=unknown;kind=health",
  ]);
  assert.doesNotMatch(JSON.stringify(summaries), /private|password|image|token/);
});

test("reports container die events separately from the sanitized initial error", () => {
  const evidence = collectBoundedStartEvidence({
    log: "Error: startup failed private-token",
    dockerEvents: JSON.stringify({ Action: "die", Actor: { Attributes: { name: "supabase_db_web", exitCode: "0", token: "private-token", labels: { "com.supabase.cli.project": "web" } } } }),
    exitCode: 1,
    probeCommand: createProbeCommand(),
  });
  const diagnostic = renderDiagnosticForEvidence(evidence, SUPABASE_START_CATEGORIES.UNCLASSIFIED);

  assert.equal(evidence.firstErrorSignal, "UNKNOWN_ERROR");
  assert.equal(evidence.firstErrorSource, "SUPABASE_CLI_LOG");
  assert.deepEqual(evidence.dockerLifecycleEvents, ["event=die;service=db;exit_code=0;kind=normal_exit"]);
  assert.match(diagnostic, /docker_lifecycle_events=event=die;service=db;exit_code=0;kind=normal_exit/);
  assert.doesNotMatch(diagnostic, /private-token|supabase_db_web|token=/);
});

test("keeps a later specific CLI failure instead of an earlier generic error", () => {
  const evidence = collectBoundedStartEvidence({
    log: "Error: Supabase start failed\nError: no space left on device",
    exitCode: 1,
    probeCommand: createProbeCommand(),
  });

  assert.equal(evidence.firstErrorSource, "SUPABASE_CLI_LOG");
  assert.equal(evidence.firstErrorSignal, "RESOURCE");
  assert.equal(evidence.confirmedService, null);
  assert.equal(evidence.firstErrorExcerpt, "class=resource;service=unavailable");
  assert.equal(evidence.dockerMemoryBytes, 8_000_000_000);
});

test("observes the exact isolated runner network without disclosing its name", () => {
  const expectedNetwork = "cleanmymap-sql-run-42";
  const evidence = collectBoundedStartEvidence({
    log: "Error: start failed",
    exitCode: 1,
    durationSeconds: 88,
    expectedNetwork,
    probeCommand: createProbeCommand({
      dockerNetworks: { available: true, output: "bridge\tbridge\ncleanmymap-sql-run-42\tbridge" },
    }),
  });
  const diagnostic = renderDiagnosticForEvidence(evidence, classifySupabaseStartFailure({ log: "Error: start failed", exitCode: 1, evidence }));

  assert.equal(evidence.networkState, "observed");
  assert.ok(!evidence.evidenceCodes.includes("SUPABASE_NETWORK_MISSING"));
  assert.equal(classifySupabaseStartFailure({ log: "Error: start failed", exitCode: 1, evidence }), SUPABASE_START_CATEGORIES.UNCLASSIFIED);
  assert.doesNotMatch(diagnostic, new RegExp(expectedNetwork));
});