import test from "node:test";
import {
  SUPABASE_START_CATEGORIES,
  appWorkflow,
  assert,
  classifySupabaseStartFailure,
  collectBoundedStartEvidence,
  createProbeCommand,
  mkdir,
  mkdtemp,
  readFileSyncFromFs,
  readProgressSnapshots,
  renderDiagnosticForEvidence,
  renderSupabaseStartDiagnostic,
  resolve,
  restoreWorkflow,
  rm,
  sqlWorkflow,
  startScript,
  tmpdir,
  withTempConfig,
  writeFile,
} from './diagnose-supabase-start.test-support.mjs';

test("prefers a specific sanitized Docker CLI error over later Docker lifecycle events", () => {
  const evidence = collectBoundedStartEvidence({
    log: "Error: no space left on device",
    dockerEvents: JSON.stringify({ Action: "oom", Actor: { Attributes: { name: "supabase_db_web", exitCode: "1", labels: { "com.supabase.cli.project": "web" } } } }),
    exitCode: 1,
    probeCommand: createProbeCommand(),
  });
  assert.equal(evidence.firstErrorSource, "SUPABASE_CLI_LOG");
  assert.equal(evidence.firstErrorSignal, "RESOURCE");
});

test("uses an OOM Docker event when the first CLI error is generic", () => {
  const evidence = collectBoundedStartEvidence({
    log: "Error: start failed",
    dockerEvents: JSON.stringify({ Action: "oom", Actor: { Attributes: { name: "supabase_db_web", exitCode: "1", labels: { "com.supabase.cli.project": "web" } } } }),
    exitCode: 1,
    probeCommand: createProbeCommand(),
  });
  assert.equal(evidence.firstErrorSource, "DOCKER_EVENT");
  assert.equal(evidence.firstErrorSignal, "DOCKER_OOM");
  assert.equal(evidence.firstErrorExcerpt, "event=oom;service=db;exit_code=1");
  assert.equal(evidence.failureService, "db");
  assert.equal(evidence.serviceAttribution, "confirmed");
});

test("separates healthy PostgreSQL from a refused runner TCP connection and redacts debug details", () => {
  const evidence = collectBoundedStartEvidence({
    log: "Error: health check failed for supabase_db_web at 127.0.0.1:54322 token=private-token",
    exitCode: 1,
    startProgressSnapshots: [{
      schemaVersion: 1, elapsedSeconds: 35, observationState: "SERVICES_READY",
      dbDockerHealth: "healthy", dbPostgresInternal: "ready", dbHostTcp: "refused",
    }],
    probeCommand: createProbeCommand(),
  });
  const diagnostic = renderSupabaseStartDiagnostic({ category: SUPABASE_START_CATEGORIES.HEALTHCHECK_FAILURE, exitCode: 1, dockerVersion: "28.0.4", supabaseCliVersion: "2.117.0", dockerDaemonAvailable: true, evidence });

  assert.equal(evidence.dbConnectivity, "host_tcp_refused");
  assert.equal(evidence.confirmedService, null);
  assert.equal(evidence.suspectedService, "db");
  assert.equal(evidence.serviceAttribution, "suspected");
  assert.match(diagnostic, /db_docker_health=healthy/);
  assert.match(diagnostic, /db_postgres_internal=ready/);
  assert.match(diagnostic, /db_host_tcp=refused/);
  assert.match(diagnostic, /confirmed_service=unavailable/);
  assert.match(diagnostic, /suspected_service=db/);
  assert.doesNotMatch(diagnostic, /127\.0\.0\.1|private-token|supabase_db_web/);
  assert.equal(evidence.firstErrorSource, "SUPABASE_CLI_LOG");
});

test("reports Docker health and internal PostgreSQL failures as separate signals", () => {
  const snapshots = [
    { schemaVersion: 1, elapsedSeconds: 10, observationState: "CONTAINERS_OBSERVED", dbDockerHealth: "starting", dbPostgresInternal: "not_ready", dbHostTcp: "refused" },
    { schemaVersion: 1, elapsedSeconds: 15, observationState: "CONTAINERS_OBSERVED", dbDockerHealth: "unhealthy", dbPostgresInternal: "not_ready", dbHostTcp: "refused" },
  ];
  const evidence = collectBoundedStartEvidence({ log: "Error: health check failed", exitCode: 1, startProgressSnapshots: snapshots, probeCommand: createProbeCommand() });

  assert.equal(evidence.dbConnectivity, "docker_unhealthy");
  assert.equal(evidence.confirmedService, null);
  assert.equal(evidence.suspectedService, "db");
  assert.equal(evidence.dbConnectivityTimeline, "10:docker=starting;postgres=not_ready;host_tcp=refused,15:docker=unhealthy;postgres=not_ready;host_tcp=refused");
});

test("distinguishes a runner TCP timeout from PostgreSQL readiness", () => {
  const evidence = collectBoundedStartEvidence({
    log: "Error: connection timed out",
    exitCode: 1,
    startProgressSnapshots: [{
      schemaVersion: 1, elapsedSeconds: 25, observationState: "SERVICES_READY",
      dbDockerHealth: "healthy", dbPostgresInternal: "ready", dbHostTcp: "timeout",
    }],
    probeCommand: createProbeCommand(),
  });

  assert.equal(evidence.dbConnectivity, "host_tcp_timeout");
  assert.equal(evidence.dbDockerHealth, "healthy");
  assert.equal(evidence.dbPostgresInternal, "ready");
  assert.equal(evidence.dbHostTcp, "timeout");
  assert.equal(evidence.serviceAttribution, "suspected");
});

test("classifies a terminal PostgreSQL authentication error without exposing its message", () => {
  const log = "FATAL: password authentication failed for user private_role token=private-token";
  const evidence = collectBoundedStartEvidence({ log, exitCode: 1, probeCommand: createProbeCommand() });
  const category = classifySupabaseStartFailure({ log, exitCode: 1, evidence });
  const diagnostic = renderSupabaseStartDiagnostic({
    category,
    exitCode: 1,
    dockerVersion: "28.0.4",
    supabaseCliVersion: "2.117.0",
    dockerDaemonAvailable: true,
    evidence,
  });

  assert.equal(evidence.firstErrorSignal, "AUTHENTICATION");
  assert.equal(evidence.firstErrorExcerpt, "class=authentication;service=unavailable");
  assert.match(diagnostic, /category=AUTHENTICATION_FAILURE/);
  assert.doesNotMatch(diagnostic, /private_role|private-token|password authentication/);
});

test("does not attribute an orderly db stop and cleanup as the startup failure", () => {
  const dockerEvents = [
    { Action: "health_status: healthy", Actor: { Attributes: { name: "supabase_db_web", labels: { "com.supabase.cli.project": "web" } } } },
    { Action: "die", Actor: { Attributes: { name: "supabase_db_web", exitCode: "0", labels: { "com.supabase.cli.project": "web" } } } },
    { Action: "destroy", Actor: { Attributes: { name: "supabase_db_web", labels: { "com.supabase.cli.project": "web" } } } },
  ].map(JSON.stringify).join("\n");
  const evidence = collectBoundedStartEvidence({
    log: "Error: CLI health check failed",
    dockerEvents,
    exitCode: 1,
    startProgressSnapshots: [{ schemaVersion: 1, elapsedSeconds: 20, observationState: "SERVICES_READY", dbDockerHealth: "healthy", dbPostgresInternal: "ready", dbHostTcp: "connected" }],
    probeCommand: createProbeCommand(),
  });
  const diagnostic = renderSupabaseStartDiagnostic({ category: SUPABASE_START_CATEGORIES.HEALTHCHECK_FAILURE, exitCode: 1, dockerVersion: "28.0.4", supabaseCliVersion: "2.117.0", dockerDaemonAvailable: true, evidence });

  assert.equal(evidence.confirmedService, null);
  assert.equal(evidence.suspectedService, null);
  assert.equal(evidence.serviceAttribution, "unknown");
  assert.equal(evidence.dbConnectivity, "connected");
  assert.match(diagnostic, /docker_lifecycle_events=.*kind=normal_exit.*kind=cleanup/);
  assert.match(diagnostic, /confirmed_service=unavailable/);
  assert.match(diagnostic, /suspected_service=unavailable/);
});

test("uses the first Docker failure event when the CLI log contains no classifiable error", () => {
  const evidence = collectBoundedStartEvidence({
    log: "starting local Supabase",
    dockerEvents: JSON.stringify({ Action: "oom", Actor: { Attributes: { name: "supabase_rest_web", exitCode: "137", image: "private/image", labels: { "com.supabase.cli.project": "web" } } } }),
    exitCode: 1,
    probeCommand: createProbeCommand(),
  });
  const diagnostic = renderDiagnosticForEvidence(evidence, SUPABASE_START_CATEGORIES.UNCLASSIFIED);
  assert.equal(evidence.firstErrorSource, "DOCKER_EVENT");
  assert.equal(evidence.firstErrorSignal, "DOCKER_OOM");
  assert.equal(evidence.firstErrorExcerpt, "event=oom;service=rest;exit_code=137");
  assert.ok(evidence.evidenceCodes.includes("DOCKER_FAILURE_EVENT_OBSERVED"));
  assert.doesNotMatch(diagnostic, /private\/image|supabase_rest/);
});

test("publishes only allowlisted error categories for adversarial log formats", async () => {
  const cases = [
    {
      log: "Error: failed to connect postgres://user:synthetic-password@host/db",
      forbidden: ["postgres://", "synthetic-password"],
      expectedService: "db",
    },
    {
      log: 'Error: {"password":"synthetic-pwd-value"}',
      forbidden: ["synthetic-pwd-value", '"password"'],
      expectedService: "unavailable",
    },
    {
      log: "Error: Authorization: Bearer synthetic-auth-token",
      forbidden: ["synthetic-auth-token", "Bearer"],
      expectedService: "unavailable",
    },
    {
      log: "Error: token=synthetic-token-value",
      forbidden: ["synthetic-token-value", "token="],
      expectedService: "unavailable",
    },
    {
      log: "Error: failed to read C:\\Users\\runner\\secrets\\supabase.env",
      forbidden: ["C:\\Users\\runner", "supabase.env"],
      expectedService: "unavailable",
    },
    {
      log: "Error: synthetic unknown diagnostic with private-data-value",
      forbidden: ["private-data-value", "synthetic unknown diagnostic"],
      expectedService: "unavailable",
    },
  ];
  const root = await mkdtemp(resolve(tmpdir(), "diagnose-supabase-start-artifact-"));
  try {
    for (const [index, testCase] of cases.entries()) {
      const evidence = collectBoundedStartEvidence({
        log: testCase.log,
        exitCode: 1,
        probeCommand: createProbeCommand(),
      });
      const diagnostic = renderDiagnosticForEvidence(evidence, SUPABASE_START_CATEGORIES.UNCLASSIFIED);
      const artifactPath = resolve(root, `diagnostic-${index}.txt`);
      await writeFile(artifactPath, diagnostic, "utf8");
      const artifact = readFileSyncFromFs(artifactPath, "utf8");

      assert.match(artifact, /first_error_excerpt=class=unknown_error;service=/);
      assert.match(artifact, new RegExp(`service=${testCase.expectedService}`));
      for (const forbidden of testCase.forbidden) {
        assert.doesNotMatch(artifact, new RegExp(forbidden.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
      }
    }
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("records an observed migration phase without inferring a network failure", () => {
  const evidence = collectBoundedStartEvidence({
    log: "Applying migration 20261101000004_scientific_projection_volume_proxy_v2.sql...",
    exitCode: 1,
    probeCommand: createProbeCommand(),
  });

  assert.equal(evidence.firstErrorSignal, "NONE");
  assert.equal(evidence.firstErrorExcerpt, "none");
  assert.equal(evidence.startPhase, "MIGRATIONS");
});

test("renders the bounded startup observation timeline without publishing raw snapshots", () => {
  const evidence = collectBoundedStartEvidence({
    log: "opaque startup failure private-token",
    exitCode: 1,
    durationSeconds: 12,
    startProgressSnapshots: [
      { schemaVersion: 1, elapsedSeconds: 0, observationState: "DOCKER_READY", dockerDaemon: "available", dockerImages: 0, dockerContainers: 0, requiredServicesState: "missing", networkState: "missing" },
      { schemaVersion: 1, elapsedSeconds: 5, observationState: "NETWORK_OBSERVED", dockerDaemon: "available", dockerImages: 2, dockerContainers: 0, requiredServicesState: "missing", networkState: "observed" },
    ],
    probeCommand: createProbeCommand(),
  });
  const diagnostic = renderDiagnosticForEvidence(evidence, SUPABASE_START_CATEGORIES.UNCLASSIFIED);

  assert.equal(evidence.startObservationCount, 2);
  assert.equal(evidence.startObservationTimeline, "0:DOCKER_READY,5:NETWORK_OBSERVED");
  assert.match(diagnostic, /start_observation_count=2/);
  assert.match(diagnostic, /start_observation_timeline=0:DOCKER_READY,5:NETWORK_OBSERVED/);
  assert.doesNotMatch(diagnostic, /private-token|DockerRootDir|supabase_db_web/);
});

test("reads a complete NDJSON progress file without changing observation order", async () => {
  const root = await mkdtemp(resolve(tmpdir(), "diagnose-supabase-start-progress-valid-"));
  const progressFile = resolve(root, "progress.ndjson");
  const snapshots = [
    { schemaVersion: 1, elapsedSeconds: 0, observationState: "DOCKER_READY" },
    { schemaVersion: 1, elapsedSeconds: 5, observationState: "CONTAINERS_OBSERVED" },
  ];
  try {
    await writeFile(progressFile, `${snapshots.map((snapshot) => JSON.stringify(snapshot)).join("\n")}\n`);
    assert.deepEqual(readProgressSnapshots(progressFile), { snapshots, partial: false });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("keeps valid observations when the final NDJSON line is truncated", async () => {
  const root = await mkdtemp(resolve(tmpdir(), "diagnose-supabase-start-progress-partial-"));
  const progressFile = resolve(root, "progress.ndjson");
  const snapshots = [
    { schemaVersion: 1, elapsedSeconds: 0, observationState: "DOCKER_READY" },
    { schemaVersion: 1, elapsedSeconds: 5, observationState: "CONTAINERS_OBSERVED" },
  ];
  const truncatedLine = '{"schemaVersion":1,"elapsedSeconds":10,"observationState":"CONTAINERS_OBSERVED","privateToken":"private-token","container":"supabase_db_web"';
  try {
    await writeFile(progressFile, `${snapshots.map((snapshot) => JSON.stringify(snapshot)).join("\n")}\n${truncatedLine}`);
    const progress = readProgressSnapshots(progressFile);
    assert.deepEqual(progress.snapshots, snapshots);
    assert.equal(progress.partial, true);

    const evidence = collectBoundedStartEvidence({
      log: "opaque startup failure",
      exitCode: 1,
      durationSeconds: 75,
      startProgressSnapshots: progress.snapshots,
      startProgressPartial: progress.partial,
      probeCommand: createProbeCommand(),
    });
    const diagnostic = renderDiagnosticForEvidence(evidence, SUPABASE_START_CATEGORIES.UNCLASSIFIED);

    assert.equal(evidence.startObservationCount, 2);
    assert.equal(evidence.startObservationTimeline, "0:DOCKER_READY,5:CONTAINERS_OBSERVED");
    assert.ok(evidence.evidenceCodes.includes("START_PROGRESS_PARTIAL"));
    assert.match(diagnostic, /evidence_codes=.*START_PROGRESS_PARTIAL/);
    assert.doesNotMatch(diagnostic, /private-token|supabase_db_web|truncated/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("ignores an invalid first NDJSON line while retaining later valid observations", async () => {
  const root = await mkdtemp(resolve(tmpdir(), "diagnose-supabase-start-progress-invalid-"));
  const progressFile = resolve(root, "progress.ndjson");
  const snapshot = { schemaVersion: 1, elapsedSeconds: 5, observationState: "NETWORK_OBSERVED" };
  try {
    await writeFile(progressFile, `not-json\n${JSON.stringify(snapshot)}\n`);
    assert.deepEqual(readProgressSnapshots(progressFile), { snapshots: [snapshot], partial: false });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("returns an empty non-partial result for absent or unreadable progress files", async () => {
  const root = await mkdtemp(resolve(tmpdir(), "diagnose-supabase-start-progress-unavailable-"));
  try {
    assert.deepEqual(readProgressSnapshots(resolve(root, "missing.ndjson")), { snapshots: [], partial: false });
    const directoryPath = resolve(root, "directory");
    await mkdir(directoryPath);
    assert.deepEqual(readProgressSnapshots(directoryPath), { snapshots: [], partial: false });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("confirms zero containers only when docker ps succeeds", () => {
  const evidence = collectBoundedStartEvidence({
    log: "opaque startup failure",
    exitCode: 1,
    probeCommand: createProbeCommand(),
  });

  assert.equal(evidence.dockerContainers, 0);
  assert.deepEqual(evidence.dockerContainerStates, { running: 0, exited: 0, created: 0, restarting: 0, other: 0 });
  assert.ok(evidence.evidenceCodes.includes("NO_SUPABASE_CONTAINERS"));
  assert.ok(!evidence.evidenceCodes.includes("SUPABASE_CONTAINERS_UNOBSERVED"));
});

test("marks container evidence unavailable when docker ps fails", () => {
  const evidence = collectBoundedStartEvidence({
    log: "opaque startup failure",
    exitCode: 1,
    probeCommand: createProbeCommand({ dockerContainers: { available: false, output: "" } }),
  });

  assert.equal(evidence.dockerContainers, null);
  assert.deepEqual(evidence.dockerContainerStates, {
    running: "unavailable",
    exited: "unavailable",
    created: "unavailable",
    restarting: "unavailable",
    other: "unavailable",
  });
  assert.ok(evidence.evidenceCodes.includes("SUPABASE_CONTAINERS_UNOBSERVED"));
  assert.ok(!evidence.evidenceCodes.includes("NO_SUPABASE_CONTAINERS"));
});

test("does not disclose docker ps stderr when container inspection fails", () => {
  const secret = "docker-secret-jwt";
  const evidence = collectBoundedStartEvidence({
    log: "opaque startup failure",
    exitCode: 1,
    probeCommand: createProbeCommand({ dockerContainers: { available: false, output: `permission denied token=${secret}` } }),
  });
  const diagnostic = renderDiagnosticForEvidence(evidence, SUPABASE_START_CATEGORIES.UNCLASSIFIED);

  assert.equal(evidence.dockerContainers, null);
  assert.match(diagnostic, /docker_containers=unavailable/);
  assert.doesNotMatch(diagnostic, new RegExp(secret));
});

test("startup success requires a favorable exit and healthy operational services", () => {
  const evidence = collectBoundedStartEvidence({
    log: "",
    exitCode: 0,
    probeCommand: createProbeCommand({ dockerContainers: { available: true, output: "" } }),
  });

  assert.equal(classifySupabaseStartFailure({ log: "", exitCode: 0, evidence }), SUPABASE_START_CATEGORIES.START_INCOMPLETE);
  assert.equal(classifySupabaseStartFailure({ log: "", exitCode: 124, evidence }), SUPABASE_START_CATEGORIES.START_TIMEOUT);
  assert.equal(classifySupabaseStartFailure({ log: "", exitCode: 143, evidence }), SUPABASE_START_CATEGORIES.START_CANCELLED);
  const healthy = { ...evidence, requiredServicesState: "ready", healthState: "healthy", supabaseStatus: "available" };
  assert.equal(classifySupabaseStartFailure({ log: "", exitCode: 0, evidence: healthy }), SUPABASE_START_CATEGORIES.START_SUCCEEDED);
});

test("preserves failure classification when supabase start fails", () => {
  const evidence = collectBoundedStartEvidence({
    log: "failed to pull image from registry",
    exitCode: 1,
    probeCommand: createProbeCommand(),
  });

  assert.equal(
    classifySupabaseStartFailure({ log: "failed to pull image from registry", exitCode: 1 }),
    SUPABASE_START_CATEGORIES.IMAGE_UNAVAILABLE,
  );
  assert.ok(evidence.evidenceCodes.includes("LOG_SIGNAL_IMAGE_UNAVAILABLE"));
  assert.ok(!evidence.evidenceCodes.includes("START_SUCCEEDED"));
});

test("identifies the configured E2E services and port conflict without publishing names or logs", () => {
  const evidence = collectBoundedStartEvidence({
    log: "failed to bind service kong: address already in use",
    exitCode: 1,
    probeCommand: createProbeCommand({
      dockerContainers: {
        available: true,
        output: [
          "supabase_db_web\tpostgres\tUp 10 seconds\t",
          "supabase_kong_web\tkong\tUp 10 seconds\t0.0.0.0:54321->8000/tcp",
          "supabase_rest_web\tpostgrest\tUp 10 seconds\t",
          "supabase_storage_api_web\tstorage\tUp 10 seconds\t",
        ].join("\n"),
      },
      listeningPorts: { available: true, output: "LISTEN 0 128 127.0.0.1:54321 0.0.0.0:*" },
    }),
  });
  const diagnostic = renderDiagnosticForEvidence(evidence, classifySupabaseStartFailure({ log: "failed to bind service kong: address already in use", exitCode: 1, evidence }));

  assert.equal(evidence.requiredServicesState, "ready");
  assert.equal(evidence.portState, "conflict");
  assert.equal(evidence.failureService, "kong");
  assert.match(diagnostic, /category=PORT_CONFLICT/);
  assert.match(diagnostic, /failure_service=kong/);
  assert.match(diagnostic, /port_conflicts=54321/);
  assert.doesNotMatch(diagnostic, /postgres:|private|token|docker-secret|supabase_db_web/);
});

test("classifies explicit probe failures before log heuristics", () => {
  assert.equal(
    classifySupabaseStartFailure({ log: "opaque", exitCode: 1, dockerCommandAvailable: false }),
    SUPABASE_START_CATEGORIES.DOCKER_UNAVAILABLE,
  );
  assert.equal(
    classifySupabaseStartFailure({ log: "opaque", exitCode: 1, dockerDaemonAvailable: false }),
    SUPABASE_START_CATEGORIES.DOCKER_UNAVAILABLE,
  );
  assert.equal(
    classifySupabaseStartFailure({ log: "opaque", exitCode: 1, supabaseCliAvailable: false }),
    SUPABASE_START_CATEGORIES.CLI_CONFIGURATION_INCOMPATIBILITY,
  );
  assert.equal(
    classifySupabaseStartFailure({ log: "opaque", exitCode: 0, dockerCommandAvailable: false }),
    SUPABASE_START_CATEGORIES.START_INCOMPLETE,
  );
});

test("collects unavailable Docker, CLI, status, network and host-port probes as bounded evidence", () => {
  const evidence = collectBoundedStartEvidence({
    log: "DNS resolution failed through proxy",
    exitCode: 1,
    probeCommand: createProbeCommand({
      dockerVersion: { available: false, output: "docker command not found" },
      dockerDaemon: { available: false, output: "Cannot connect to the Docker daemon" },
      dockerInfo: { available: false, output: "DockerRootDir=/sensitive" },
      dockerContainers: { available: false, output: "permission denied" },
      dockerImages: { available: false, output: "manifest unknown" },
      dockerNetworks: { available: false, output: "network secret" },
      listeningPorts: { available: false, output: "ss unavailable" },
      supabaseCli: { available: false, output: "supabase CLI missing" },
      supabaseStatus: { available: false, output: "status secret" },
    }),
  });

  assert.equal(evidence.dockerCommandAvailable, false);
  assert.equal(evidence.dockerDaemonAvailable, false);
  assert.equal(evidence.supabaseCliAvailable, false);
  assert.equal(evidence.dockerContainers, null);
  assert.equal(evidence.dockerImages, null);
  assert.equal(evidence.networkState, "unobserved");
  assert.equal(evidence.portState, "unobserved");
  assert.equal(evidence.requiredServicesState, "unobserved");
  assert.equal(evidence.healthState, "unavailable");
  assert.ok(evidence.evidenceCodes.includes("DOCKER_COMMAND_UNAVAILABLE"));
  assert.ok(evidence.evidenceCodes.includes("DOCKER_DAEMON_UNAVAILABLE"));
  assert.ok(evidence.evidenceCodes.includes("SUPABASE_CLI_UNAVAILABLE"));
  assert.ok(evidence.evidenceCodes.includes("SUPABASE_CONTAINERS_UNOBSERVED"));
  assert.ok(evidence.evidenceCodes.includes("HOST_PORTS_UNOBSERVED"));
  assert.equal(evidence.dockerServerVersion, "unavailable");
  assert.equal(evidence.supabaseCliVersion, "unavailable");
});

test("records missing images, absent networks, invalid versions and invalid configuration", async () => {
  const config = [
    'project_id = "wrong"',
    "major_version = 18",
    'health_timeout = "30s"',
    "[api]", "port = 0",
    "[db]", "port = 54321",
    "[studio]", "port = 54321",
  ].join("\n");

  await withTempConfig(config, async (root) => {
    const evidence = collectBoundedStartEvidence({
      root,
      log: "manifest unknown for image",
      exitCode: 1,
      probeCommand: createProbeCommand({
        dockerVersion: { available: true, output: "Docker version invalid" },
        dockerDaemon: { available: true, output: "server-version=bad" },
        dockerImages: { available: true, output: "" },
        dockerNetworks: { available: true, output: "bridge\tbridge" },
      }),
    });
    assert.equal(evidence.configContract, "invalid");
    assert.deepEqual(evidence.configuredPorts, { api: 0, db: 54321, studio: 54321 });
    assert.equal(evidence.dockerImages, 0);
    assert.equal(evidence.networkState, "missing");
    assert.equal(evidence.dockerServerVersion, "unavailable");
    assert.equal(evidence.portState, "clear");
    assert.ok(evidence.evidenceCodes.includes("SUPABASE_CONFIG_CONTRACT_INVALID"));
    assert.ok(evidence.evidenceCodes.includes("NO_DOCKER_IMAGES"));
    assert.ok(evidence.evidenceCodes.includes("SUPABASE_NETWORK_MISSING"));
    assert.equal(
      classifySupabaseStartFailure({ log: "manifest unknown for image", exitCode: 1, evidence }),
      SUPABASE_START_CATEGORIES.IMAGE_UNAVAILABLE,
    );
  });
});

test("marks a missing TOML configuration unavailable without throwing", async () => {
  const root = await mkdtemp(resolve(tmpdir(), "diagnose-supabase-start-missing-"));
  try {
    const evidence = collectBoundedStartEvidence({ root, log: "opaque", exitCode: 1, probeCommand: createProbeCommand() });
    assert.equal(evidence.configContract, "unavailable");
    assert.deepEqual(evidence.configuredPorts, {});
    assert.ok(evidence.evidenceCodes.includes("SUPABASE_CONFIG_UNAVAILABLE"));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("distinguishes partial, unhealthy, ready and unknown container states", () => {
  const output = [
    "supabase_db_web\tpostgres\tUp 10 seconds\t",
    "supabase_kong_web\tkong\tRestarting (1) 2 seconds ago\t",
    "supabase_rest_web\tpostgrest\tExited (1) 1 second ago\t",
    "supabase_storage_api_web\tstorage\tCreated\t",
    "supabase_studio_web\tstudio\tPaused\t",
  ].join("\n");
  const evidence = collectBoundedStartEvidence({
    log: "container db is unhealthy",
    exitCode: 1,
    probeCommand: createProbeCommand({ dockerContainers: { available: true, output } }),
  });

  assert.deepEqual(evidence.dockerContainerStates, { running: 1, exited: 1, created: 1, restarting: 1, other: 1 });
  assert.deepEqual(evidence.dockerContainerServices, { db: "running", kong: "restarting", rest: "exited", storage: "created", studio: "other" });
  assert.equal(evidence.requiredServicesState, "unhealthy");
  assert.equal(evidence.healthState, "failed");
  assert.ok(evidence.requiredServicesMissing.length === 0);
  assert.ok(evidence.evidenceCodes.includes("SERVICE_HEALTH_FAILURE"));
  assert.ok(evidence.evidenceCodes.includes("LOG_SIGNAL_HEALTHCHECK_FAILURE"));
});

test("emits combined proof codes for ready services, clear ports and available status", () => {
  const evidence = collectBoundedStartEvidence({
    log: "startup complete",
    exitCode: 0,
    durationSeconds: 80,
    probeCommand: createProbeCommand({
      dockerContainers: {
        available: true,
        output: [
          "supabase_db_web\tpostgres\tUp 10 seconds\t",
          "supabase_kong_web\tkong\tUp 10 seconds\t",
          "supabase_rest_web\tpostgrest\tUp 10 seconds\t",
          "supabase_storage_api_web\tstorage\tUp 10 seconds\t",
        ].join("\n"),
      },
      dockerNetworks: { available: true, output: "supabase_network\tbridge" },
      listeningPorts: { available: true, output: "LISTEN 0 128 127.0.0.1:1 0.0.0.0:*" },
      supabaseStatus: { available: true, output: '{"DB": "ready"}' },
    }),
  });
  assert.equal(evidence.requiredServicesState, "ready");
  assert.equal(evidence.healthState, "healthy");
  assert.equal(evidence.supabaseStatus, "available");
  assert.equal(evidence.portState, "clear");
  assert.ok(evidence.evidenceCodes.includes("REQUIRED_SERVICES_READY"));
  assert.ok(evidence.evidenceCodes.includes("SERVICES_HEALTHY"));
  assert.ok(evidence.evidenceCodes.includes("SUPABASE_NETWORK_OBSERVED"));
  assert.ok(evidence.evidenceCodes.includes("HOST_PORTS_CLEAR"));
  assert.ok(evidence.evidenceCodes.includes("START_SUCCEEDED"));
  assert.ok(evidence.evidenceCodes.includes("START_PHASE_UNOBSERVED"));
  assert.ok(!evidence.evidenceCodes.includes("NONZERO_START_EXIT"));
});

test("renders all evidence fields while withholding raw logs and sensitive container names", () => {
  const evidence = {
    schemaVersion: 2,
    evidenceCodes: ["CODE_A", "CODE_B"],
    startPhase: "UNKNOWN",
    failureService: "db",
    firstErrorSignal: "NONE",
    firstErrorExcerpt: "none",
    dockerContainers: null,
    dockerContainerStates: { running: "unavailable", exited: "unavailable", created: "unavailable", restarting: "unavailable", other: "unavailable" },
    dockerImages: null,
    networkState: "unobserved",
    portState: "unobserved",
    portConflicts: [],
    requiredServicesState: "unobserved",
    requiredServicesMissing: ["db", "kong"],
    healthState: "unavailable",
    dockerCpuCount: null,
    dockerMemoryBytes: null,
    supabaseStatus: "unavailable",
    configContract: "unavailable",
    configuredPorts: {},
    durationSeconds: null,
  };
  const diagnostic = renderSupabaseStartDiagnostic({
    category: SUPABASE_START_CATEGORIES.UNCLASSIFIED,
    exitCode: 1,
    dockerVersion: "Docker version 28.0.4 DockerRootDir=/secret",
    supabaseCliVersion: "2.117.0 token=secret",
    dockerDaemonAvailable: false,
    evidence,
  });
  assert.match(diagnostic, /result=failure exit_code=1/);
  assert.match(diagnostic, /docker_container_states=running:unavailable/);
  assert.match(diagnostic, /required_services_missing=db,kong/);
  assert.doesNotMatch(diagnostic, /DockerRootDir|\/secret|token=secret|supabase_db_web/);
});

test("the workflow keeps startup failure blocking and never prints the raw log", () => {
  for (const source of [sqlWorkflow, appWorkflow, restoreWorkflow]) {
    assert.match(source, /bash scripts\/ci\/start-supabase-ephemeral\.sh/);
    assert.doesNotMatch(source, /--ignore-health-check/);
  }
  assert.match(startScript, /set -euo pipefail/);
  assert.match(startScript, /start_exit_code=\$\?/);
  assert.match(startScript, /--watch-pid="\$start_pid"/);
  assert.match(startScript, /--progress-file="\$progress_file"/);
  assert.match(startScript, /--watch-pid="\$start_pid" --progress-file="\$progress_file" --expected-network="\$network" --root="\$root"/);
  assert.match(startScript, /--docker-events-file="\$events_file" \\\s+--expected-network="\$network" \\\s+--root="\$root" \\\s+--exit-code="\$start_exit_code"/);
  assert.match(startScript, /docker events --since "\$1" --filter type=container/);
  assert.match(startScript, /events_pid=\$!/);
  assert.match(startScript, /setsid bash -c 'docker logs --follow --timestamps "\$1" 2>\/dev\/null \| node "\$2\/scripts\/ci\/capture-bounded-log\.mjs" "\$3" 8388608'/);
  assert.match(startScript, /setsid bash -c 'docker exec "\$1" sh -c .*capture-bounded-log\.mjs.*\$3.*8388608'/);
  assert.match(startScript, /timeout --signal=TERM --kill-after=15s "\$start_timeout_seconds"/);
  assert.match(startScript, /capture-bounded-log\.mjs/);
  assert.match(startScript, /--postgres-log-file="\$postgres_log"/);
  assert.match(startScript, /--postgres-server-log-file="\$postgres_server_log"/);
  assert.match(startScript, /rm -f "\$start_log" "\$start_fifo" "\$progress_file" "\$events_file" "\$postgres_log" "\$postgres_server_log"/);
  assert.match(startScript, /stop_pid_or_group/);
  assert.match(startScript, /kill -KILL -- "-\$pid"/);
  assert.match(startScript, /--docker-events-file="\$events_file"/);
  assert.match(startScript, /if \[\[ "\$start_exit_code" -ne 0 \]\]; then\s+exit "\$start_exit_code"/);
  assert.match(startScript, /cat "\$diagnostic_output"/);
  assert.doesNotMatch(startScript, /cat "\$start_log"|cat "\$events_file"/);
});
