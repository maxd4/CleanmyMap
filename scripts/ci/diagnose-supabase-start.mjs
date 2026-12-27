import { appendFileSync, existsSync, readFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { parseSupabaseBootstrapJobs } from "./supabase-start-bootstrap.mjs";
import {
  SUPABASE_START_CATEGORIES, SUPABASE_START_REQUIRED_SERVICES, classifyContainerStates, collectDbRuntimeChecks,
  dockerContainersCommand, dockerImagesCommand, dockerNetworksCommand, parseContainerServices,
  parseJsonObject, parseListeningPorts, probe, readConfigContract, sanitizeVersion, unavailableContainerStates,
} from "./supabase-start-diagnostic-signals.mjs";
import {
  firstErrorSignalPatterns, inferFailureService, inferFirstErrorEvidence, inferFirstFailedStep, inferMigrationId,
  inferStartStep, parseDockerLifecycleEvents, parseFirstDockerFailureEvent, postgresFailingStatement,
  postgresInstructionLocation, postgresSqlErrorEvidence, safeSqlErrorDetail, sanitizeBootstrapJobError,
  sanitizeErrorExcerpt, signalForSqlState, sqlStateFromLogLine,
} from "./supabase-start-diagnostic-errors.mjs";
import {
  collectStartProgressSnapshot, dbConnectivityDiagnosis, healthState, inferConfirmedFailureService,
  networkStateFromOutput, normalizeProgressSnapshots, readProgressSnapshots, requiredServiceState,
} from "./supabase-start-diagnostic-progress.mjs";

export { SUPABASE_START_CATEGORIES, collectStartProgressSnapshot, parseFirstDockerFailureEvent, parseDockerLifecycleEvents, readProgressSnapshots };

export function classifySupabaseStartFailure({
  log,
  exitCode,
  dockerCommandAvailable = true,
  dockerDaemonAvailable = true,
  supabaseCliAvailable = true,
  evidence = null,
}) {
  if (exitCode === 124) return SUPABASE_START_CATEGORIES.START_TIMEOUT;
  if ([130, 137, 143].includes(exitCode)) return SUPABASE_START_CATEGORIES.START_CANCELLED;
  if (exitCode === 0) {
    if (evidence?.requiredServicesState === "ready" && evidence?.healthState === "healthy" && evidence?.supabaseStatus === "available") return SUPABASE_START_CATEGORIES.START_SUCCEEDED;
    if (evidence?.requiredServicesState === "unhealthy" || evidence?.healthState === "failed") return SUPABASE_START_CATEGORIES.HEALTHCHECK_FAILURE;
    return SUPABASE_START_CATEGORIES.START_INCOMPLETE;
  }
  if (!dockerCommandAvailable || !dockerDaemonAvailable) return SUPABASE_START_CATEGORIES.DOCKER_UNAVAILABLE;
  if (!supabaseCliAvailable) return SUPABASE_START_CATEGORIES.CLI_CONFIGURATION_INCOMPATIBILITY;
  if (evidence?.firstFailedBootstrapJob) return SUPABASE_START_CATEGORIES.BOOTSTRAP_JOB_FAILURE;
  const error = inferFirstErrorEvidence(log);
  const signalCategories = {
    DOCKER_UNAVAILABLE: SUPABASE_START_CATEGORIES.DOCKER_UNAVAILABLE,
    AUTHENTICATION: SUPABASE_START_CATEGORIES.AUTHENTICATION_FAILURE,
    TCP_REFUSED: SUPABASE_START_CATEGORIES.NETWORK_FAILURE,
    TCP_TIMEOUT: SUPABASE_START_CATEGORIES.NETWORK_FAILURE,
    NETWORK: SUPABASE_START_CATEGORIES.NETWORK_FAILURE,
    IMAGE_PULL: SUPABASE_START_CATEGORIES.IMAGE_UNAVAILABLE,
    PORT_BIND: SUPABASE_START_CATEGORIES.PORT_CONFLICT,
    HEALTHCHECK: SUPABASE_START_CATEGORIES.HEALTHCHECK_FAILURE,
    RESOURCE: SUPABASE_START_CATEGORIES.INSUFFICIENT_RESOURCES,
    CLI_CONFIGURATION: SUPABASE_START_CATEGORIES.CLI_CONFIGURATION_INCOMPATIBILITY,
    SQLSTATE_SYNTAX: SUPABASE_START_CATEGORIES.MIGRATION_SQL_SYNTAX,
    SQLSTATE_DEPENDENCY: SUPABASE_START_CATEGORIES.MIGRATION_SQL_DEPENDENCY,
    SQLSTATE_DATA: SUPABASE_START_CATEGORIES.MIGRATION_SQL_DATA,
    SQLSTATE_RLS: SUPABASE_START_CATEGORIES.MIGRATION_RLS_PERMISSION,
    SQLSTATE_CONCURRENCY: SUPABASE_START_CATEGORIES.MIGRATION_SQL_CONCURRENCY,
    SQLSTATE_CONNECTION: SUPABASE_START_CATEGORIES.DATABASE_CONNECTION_FAILURE,
  };
  if (signalCategories[error.signal]) return signalCategories[error.signal];
  if (evidence && typeof evidence === "object") {
    if (evidence.portState === "conflict") return SUPABASE_START_CATEGORIES.PORT_CONFLICT;
    if (evidence.timeoutObserved === true) return SUPABASE_START_CATEGORIES.START_TIMEOUT;
  }
  return SUPABASE_START_CATEGORIES.UNCLASSIFIED;
}

export function collectBoundedStartEvidence({
  log,
  postgresLog = "",
  postgresServerLog = "",
  dockerEvents = "",
  exitCode,
  durationSeconds = null,
  expectedNetwork,
  root = process.cwd(),
  probeCommand = probe,
  startProgressSnapshots = [],
  startProgressPartial = false,
}) {
  const dockerVersion = probeCommand("docker", ["--version"]);
  const dockerDaemon = probeCommand("docker", ["info", "--format", "{{.ServerVersion}}"]);
  const dockerInfo = probeCommand("docker", ["info", "--format", "{{json .}}"]);
  const dockerContainers = probeCommand("docker", ["ps", "-a", "--filter", "name=supabase_", "--format", "{{.Names}}\t{{.Image}}\t{{.Status}}\t{{.Ports}}"]);
  const dockerImages = probeCommand("docker", ["images", "--format", "{{.Repository}}\t{{.Tag}}"]);
  const dockerNetworks = probeCommand("docker", ["network", "ls", "--format", "{{.Name}}\t{{.Driver}}"]);
  const listeningPorts = probeCommand("ss", ["-ltnH"]);
  const supabaseCli = probeCommand("npx", ["--no-install", "supabase", "--version"]);
  const supabaseStatus = probeCommand("npx", ["--no-install", "supabase", "status", "--workdir", "apps/web", "--output", "json"]);
  const configContract = readConfigContract(root);
  const parsedDockerInfo = parseJsonObject(dockerInfo.output);
  const containerInspectionAvailable = dockerContainers.available;
  const containerServices = containerInspectionAvailable ? parseContainerServices(dockerContainers.output) : {};
  const containerStates = containerInspectionAvailable ? classifyContainerStates(dockerContainers.output) : unavailableContainerStates();
  const containerCount = containerInspectionAvailable ? Object.values(containerStates).reduce((total, count) => total + count, 0) : null;
  const requiredState = requiredServiceState(containerServices, containerCount);
  const occupiedPorts = listeningPorts.available ? parseListeningPorts(listeningPorts.output) : null;
  const configuredPorts = Object.values(configContract.ports);
  const portConflicts = occupiedPorts === null ? [] : configuredPorts.filter((port) => occupiedPorts.includes(port));
  const imageCount = dockerImages.available ? String(dockerImages.output).split(/\r?\n/).filter(Boolean).length : null;
  const networkState = dockerNetworks.available ? networkStateFromOutput(dockerNetworks.output, expectedNetwork) : "unobserved";
  const progressSnapshots = normalizeProgressSnapshots(startProgressSnapshots);
  const bootstrapJobs = parseSupabaseBootstrapJobs(dockerEvents, configContract.projectId);
  const firstLogError = inferFirstErrorEvidence(log);
  const postgresError = postgresSqlErrorEvidence(postgresLog);
  const firstDockerError = parseFirstDockerFailureEvent(dockerEvents, configContract.projectId);
  const firstBootstrapJob = bootstrapJobs.firstFailedJob;
  const dockerEventIsMoreSpecific = firstLogError.signal === "UNKNOWN_ERROR" && firstDockerError.signal !== "NONE";
  const firstError = firstBootstrapJob
    ? { signal: firstBootstrapJob.signal === "DOCKER_OOM" ? "DOCKER_OOM" : "BOOTSTRAP_JOB_EXIT", excerpt: sanitizeBootstrapJobError(firstBootstrapJob), source: "DOCKER_EVENT" }
    : dockerEventIsMoreSpecific
    ? { ...firstDockerError, source: "DOCKER_EVENT" }
      : firstLogError.signal !== "NONE" && firstLogError.signal !== "UNKNOWN_ERROR"
      ? { ...firstLogError, detail: postgresError.detail ?? firstLogError.detail, sqlState: firstLogError.sqlState ?? postgresError.sqlState, source: postgresError.sqlState ? "POSTGRES_LOG" : "SUPABASE_CLI_LOG" }
      : postgresError.sqlState
        ? { signal: signalForSqlState(postgresError.sqlState) ?? "UNKNOWN_ERROR", sqlState: postgresError.sqlState, detail: postgresError.detail, source: "POSTGRES_LOG" }
      : firstLogError.signal !== "NONE"
        ? { ...firstLogError, source: "SUPABASE_CLI_LOG" }
      : { ...firstDockerError, source: firstDockerError.signal === "NONE" ? "UNAVAILABLE" : "DOCKER_EVENT" };
  const startPhase = inferStartStep(log, bootstrapJobs);
  const dbConnectivity = dbConnectivityDiagnosis(progressSnapshots);
  const lastDbObservation = [...progressSnapshots].reverse().find((snapshot) => snapshot.dbDockerHealth !== "unobserved"
    || snapshot.dbPostgresInternal !== "unobserved"
    || snapshot.dbHostTcp !== "unobserved");
  const confirmedService = firstBootstrapJob?.service ?? inferConfirmedFailureService(log, firstDockerError, firstLogError);
  const logService = inferFailureService(log);
  const suspectedService = confirmedService
    ? null
    : dbConnectivity === "connected"
      ? null
      : logService && (firstError.signal === "HEALTHCHECK" || firstError.signal === "CONTAINER_EXIT")
        ? logService
        : dbConnectivity.startsWith("host_tcp_") || dbConnectivity === "postgres_not_ready" || dbConnectivity === "docker_unhealthy"
          ? "db"
          : null;
  const evidence = {
    schemaVersion: 8,
    evidenceCodes: [],
    dockerCommandAvailable: dockerVersion.available,
    dockerDaemonAvailable: dockerDaemon.available,
    supabaseCliAvailable: supabaseCli.available,
    dockerServerVersion: sanitizeVersion(dockerDaemon.output),
    supabaseCliVersion: sanitizeVersion(supabaseCli.output),
    dockerContainers: containerCount,
    dockerContainerStates: containerStates,
    dockerContainerServices: containerServices,
    dockerCpuCount: Number.isSafeInteger(parsedDockerInfo?.NCPU) ? parsedDockerInfo.NCPU : null,
    dockerMemoryBytes: Number.isSafeInteger(parsedDockerInfo?.MemTotal) ? parsedDockerInfo.MemTotal : null,
    dockerImages: imageCount,
    networkState,
    portState: occupiedPorts === null ? "unobserved" : portConflicts.length > 0 ? "conflict" : "clear",
    portConflicts,
    requiredServicesState: requiredState,
    requiredServicesMissing: SUPABASE_START_REQUIRED_SERVICES.filter((service) => !containerServices[service]),
    healthState: healthState(containerStates, requiredState),
    supabaseStatus: supabaseStatus.available ? "available" : "unavailable",
    configContract: configContract.valid ? "valid" : configContract.available ? "invalid" : "unavailable",
    configuredPorts: configContract.ports,
    startPhase,
    firstFailedStep: inferFirstFailedStep(log, firstBootstrapJob, firstError, startPhase),
    firstFailedMigrationId: startPhase === "MIGRATIONS" ? inferMigrationId(log, postgresLog, root) : null,
    firstErrorSqlState: firstError.sqlState ?? String(log ?? "").split(/\r?\n/u).map(sqlStateFromLogLine).find(Boolean) ?? null,
    failureService: confirmedService,
    confirmedService,
    suspectedService,
    serviceAttribution: confirmedService ? "confirmed" : suspectedService ? "suspected" : "unknown",
    dbConnectivity,
    dbDockerHealth: lastDbObservation?.dbDockerHealth ?? "unobserved",
    dbPostgresInternal: lastDbObservation?.dbPostgresInternal ?? "unobserved",
    dbHostTcp: lastDbObservation?.dbHostTcp ?? "unobserved",
    dbConnectivityTimeline: progressSnapshots
      .map((snapshot) => `${snapshot.elapsedSeconds ?? "unknown"}:docker=${snapshot.dbDockerHealth};postgres=${snapshot.dbPostgresInternal};host_tcp=${snapshot.dbHostTcp}`)
      .join(","),
    firstErrorSignal: firstError.signal,
    firstErrorDetail: firstError.detail ?? null,
    firstErrorInstructionLocation: postgresError.instructionLocation,
    postgresLogObserved: String(postgresLog ?? "").trim().length > 0,
    postgresServerLogObserved: String(postgresServerLog ?? "").trim().length > 0,
    firstErrorExcerpt: firstError.excerpt,
    firstErrorSource: firstError.source,
    dockerLifecycleEvents: parseDockerLifecycleEvents(dockerEvents, configContract.projectId),
    bootstrapLastStartedJob: bootstrapJobs.lastStartedJob,
    bootstrapLastStartedJobExitCode: bootstrapJobs.lastStartedJobExitCode,
    firstFailedBootstrapJob: firstBootstrapJob,
    bootstrapJobTimeline: bootstrapJobs.jobs.join(","),
    durationSeconds: Number.isFinite(durationSeconds) ? durationSeconds : null,
    startObservationCount: progressSnapshots.length,
    startObservationTimeline: progressSnapshots
      .map((snapshot) => `${snapshot.elapsedSeconds ?? "unknown"}:${Object.entries(snapshot.dockerContainerServices).map(([service, state]) => `${service}=${state}`).join("/") || snapshot.observationState}`)
      .join(","),
  };
  const evidenceCodes = [
    dockerVersion.available ? "DOCKER_COMMAND_AVAILABLE" : "DOCKER_COMMAND_UNAVAILABLE",
    dockerDaemon.available ? "DOCKER_DAEMON_AVAILABLE" : "DOCKER_DAEMON_UNAVAILABLE",
    supabaseCli.available ? "SUPABASE_CLI_AVAILABLE" : "SUPABASE_CLI_UNAVAILABLE",
    configContract.valid ? "SUPABASE_CONFIG_CONTRACT_VALID" : configContract.available ? "SUPABASE_CONFIG_CONTRACT_INVALID" : "SUPABASE_CONFIG_UNAVAILABLE",
    supabaseStatus.available ? "SUPABASE_STATUS_AVAILABLE" : "SUPABASE_STATUS_UNAVAILABLE",
    containerCount === null ? "SUPABASE_CONTAINERS_UNOBSERVED" : containerCount === 0 ? "NO_SUPABASE_CONTAINERS" : "SUPABASE_CONTAINERS_PRESENT",
    parsedDockerInfo ? "DOCKER_RESOURCES_OBSERVED" : "DOCKER_RESOURCES_UNAVAILABLE",
    imageCount === null ? "SUPABASE_IMAGES_UNOBSERVED" : imageCount === 0 ? "NO_DOCKER_IMAGES" : "DOCKER_IMAGES_OBSERVED",
    networkState === "unobserved" ? "SUPABASE_NETWORK_UNOBSERVED" : networkState === "missing" ? "SUPABASE_NETWORK_MISSING" : "SUPABASE_NETWORK_OBSERVED",
    evidence.portState === "unobserved" ? "HOST_PORTS_UNOBSERVED" : evidence.portState === "conflict" ? "HOST_PORT_CONFLICT" : "HOST_PORTS_CLEAR",
    requiredState === "unobserved" ? "REQUIRED_SERVICES_UNOBSERVED" : requiredState === "missing" ? "REQUIRED_SERVICES_MISSING" : requiredState === "ready" ? "REQUIRED_SERVICES_READY" : "REQUIRED_SERVICES_INCOMPLETE",
    evidence.healthState === "healthy" ? "SERVICES_HEALTHY" : evidence.healthState === "failed" ? "SERVICE_HEALTH_FAILURE" : "SERVICE_HEALTH_UNOBSERVED",
  ];
  if (exitCode !== 0) evidenceCodes.push("NONZERO_START_EXIT");
  if (Number.isFinite(durationSeconds) && durationSeconds >= 80) evidenceCodes.push("START_DURATION_OVER_80_SECONDS");
  if (evidence.startPhase === "UNKNOWN") evidenceCodes.push("START_PHASE_UNOBSERVED");
  evidenceCodes.push(progressSnapshots.length > 0 ? "START_PROGRESS_OBSERVED" : "START_PROGRESS_UNOBSERVED");
  if (startProgressPartial) evidenceCodes.push("START_PROGRESS_PARTIAL");
  if (evidence.confirmedService) evidenceCodes.push("FAILED_SERVICE_CONFIRMED");
  else if (evidence.suspectedService) evidenceCodes.push("FAILED_SERVICE_SUSPECTED");
  if (evidence.dbConnectivity !== "unobserved") evidenceCodes.push(`DB_CONNECTIVITY_${evidence.dbConnectivity.toUpperCase()}`);
  if (firstDockerError.signal !== "NONE") evidenceCodes.push("DOCKER_FAILURE_EVENT_OBSERVED");
  if (bootstrapJobs.observed) evidenceCodes.push("BOOTSTRAP_JOBS_OBSERVED");
  if (firstBootstrapJob) evidenceCodes.push("BOOTSTRAP_JOB_FAILURE_CONFIRMED");
  if (evidence.dockerLifecycleEvents.length > 0) evidenceCodes.push("DOCKER_LIFECYCLE_EVENTS_OBSERVED");
  const category = classifySupabaseStartFailure({ log, exitCode, evidence });
  evidenceCodes.push(category === SUPABASE_START_CATEGORIES.UNCLASSIFIED ? "NO_CLASSIFIABLE_START_LOG_SIGNAL" : category === SUPABASE_START_CATEGORIES.START_SUCCEEDED ? "START_SUCCEEDED" : `LOG_SIGNAL_${category}`);
  evidence.evidenceCodes = [...new Set(evidenceCodes)].sort((left, right) => left.localeCompare(right, "en"));
  return evidence;
}

export function renderSupabaseStartDiagnostic({ category, exitCode, dockerVersion, supabaseCliVersion, dockerDaemonAvailable, evidence }) {
  const result = category === SUPABASE_START_CATEGORIES.START_SUCCEEDED ? "success" : "failure";
  const daemon = dockerDaemonAvailable ? "available" : "unavailable";
  const lines = [
    "Supabase start diagnostic (bounded; raw log withheld):",
    `result=${result} exit_code=${exitCode}`,
    `category=${category}`,
    `diagnostic_code=SUPABASE_START_${category}`,
    `docker_version=${sanitizeVersion(dockerVersion)}`,
    `supabase_cli_version=${sanitizeVersion(supabaseCliVersion)}`,
    `docker_daemon=${daemon}`,
  ];
  if (evidence) {
    lines.push(`evidence_schema_version=${evidence.schemaVersion}`);
    lines.push(`evidence_codes=${evidence.evidenceCodes.join(",")}`);
    lines.push(`start_phase=${evidence.startPhase}`);
    lines.push(`first_failed_step=${evidence.firstFailedStep ?? "UNPROVEN"}`);
    lines.push(`first_failed_migration_id=${evidence.firstFailedMigrationId ?? "unavailable"}`);
    lines.push(`first_error_sqlstate=${evidence.firstErrorSqlState ?? "unavailable"}`);
    lines.push(`service_attribution=${evidence.serviceAttribution ?? "unknown"}`);
    lines.push(`confirmed_service=${evidence.confirmedService ?? "unavailable"}`);
    lines.push(`suspected_service=${evidence.suspectedService ?? "unavailable"}`);
    lines.push(`failure_service=${evidence.confirmedService ?? "unavailable"}`);
    lines.push(`first_error_signal=${evidence.firstErrorSignal ?? "unavailable"}`);
    lines.push(`first_error_detail=${evidence.firstErrorDetail ?? "unavailable"}`);
    lines.push(`first_error_instruction_location=${evidence.firstErrorInstructionLocation ?? "unavailable"}`);
    lines.push(`postgres_log_observed=${evidence.postgresLogObserved ? "true" : "false"}`);
    lines.push(`postgres_server_log_observed=${evidence.postgresServerLogObserved ? "true" : "false"}`);
    lines.push(`first_error_excerpt=${evidence.firstErrorExcerpt ?? "unavailable"}`);
    lines.push(`first_error_source=${evidence.firstErrorSource ?? "unavailable"}`);
    lines.push(`bootstrap_last_started_job=${evidence.bootstrapLastStartedJob ?? "unavailable"}`);
    lines.push(`bootstrap_last_started_job_exit_code=${evidence.bootstrapLastStartedJobExitCode ?? "unavailable"}`);
    lines.push(`bootstrap_first_failed_job=${evidence.firstFailedBootstrapJob ? `${evidence.firstFailedBootstrapJob.service};exit_code=${evidence.firstFailedBootstrapJob.exitCode}` : "none"}`);
    lines.push(`bootstrap_job_timeline=${evidence.bootstrapJobTimeline || "none"}`);
    lines.push(`docker_lifecycle_events=${evidence.dockerLifecycleEvents?.join(",") || "none"}`);
    lines.push(`startup_service_timeline=${evidence.startObservationTimeline || "none"}`);
    lines.push(`docker_containers=${evidence.dockerContainers ?? "unavailable"}`);
    lines.push(`docker_container_states=${Object.entries(evidence.dockerContainerStates).map(([state, count]) => `${state}:${count}`).join(",")}`);
    lines.push(`docker_images=${evidence.dockerImages ?? "unavailable"}`);
    lines.push(`network_state=${evidence.networkState}`);
    lines.push(`port_state=${evidence.portState}`);
    lines.push(`port_conflicts=${evidence.portConflicts.join(",") || "none"}`);
    lines.push(`required_services_state=${evidence.requiredServicesState}`);
    lines.push(`required_services_missing=${evidence.requiredServicesMissing.join(",") || "none"}`);
    lines.push(`health_state=${evidence.healthState}`);
    lines.push(`docker_cpu_count=${evidence.dockerCpuCount ?? "unavailable"}`);
    lines.push(`docker_memory_bytes=${evidence.dockerMemoryBytes ?? "unavailable"}`);
    lines.push(`supabase_status=${evidence.supabaseStatus}`);
    lines.push(`config_contract=${evidence.configContract}`);
    lines.push(`configured_ports=${Object.entries(evidence.configuredPorts).map(([name, port]) => `${name}:${port}`).join(",") || "unavailable"}`);
    lines.push(`duration_seconds=${evidence.durationSeconds ?? "unavailable"}`);
    lines.push(`start_observation_count=${evidence.startObservationCount ?? 0}`);
    lines.push(`start_observation_timeline=${evidence.startObservationTimeline || "unavailable"}`);
    lines.push(`db_docker_health=${evidence.dbDockerHealth ?? "unobserved"}`);
    lines.push(`db_postgres_internal=${evidence.dbPostgresInternal ?? "unobserved"}`);
    lines.push(`db_host_tcp=${evidence.dbHostTcp ?? "unobserved"}`);
    lines.push(`db_connectivity=${evidence.dbConnectivity ?? "unobserved"}`);
    lines.push(`db_connectivity_timeline=${evidence.dbConnectivityTimeline || "unavailable"}`);
  }
  return lines.join("\n");
}


function sleepSync(milliseconds) {
  const signal = new Int32Array(new SharedArrayBuffer(4));
  Atomics.wait(signal, 0, 0, milliseconds);
}

function isProcessAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

function readArgument(name) {
  const prefix = `${name}=`;
  const argument = process.argv.find((value) => value.startsWith(prefix));
  return argument?.slice(prefix.length);
}

function main() {
  const logFile = readArgument("--log-file");
  const progressFile = readArgument("--progress-file");
  const dockerEventsFile = readArgument("--docker-events-file");
  const postgresLogFile = readArgument("--postgres-log-file");
  const postgresServerLogFile = readArgument("--postgres-server-log-file");
  const watchPidValue = readArgument("--watch-pid");
  const exitCodeValue = readArgument("--exit-code");
  const durationValue = readArgument("--duration-seconds");
  const expectedNetwork = readArgument("--expected-network");
  const root = readArgument("--root") ?? process.cwd();
  if (watchPidValue !== undefined) {
    const watchPid = Number.parseInt(watchPidValue, 10);
    if (!progressFile || !Number.isInteger(watchPid) || watchPid <= 0) throw new Error("Supabase start progress monitor requires --progress-file and a positive --watch-pid.");
    const startedAt = Date.now();
    do {
      appendFileSync(progressFile, `${JSON.stringify(collectStartProgressSnapshot({ elapsedSeconds: Math.floor((Date.now() - startedAt) / 1000), expectedNetwork, root }))}\n`);
      if (!isProcessAlive(watchPid)) break;
      sleepSync(5_000);
    } while (isProcessAlive(watchPid));
    return;
  }
  const exitCode = Number.parseInt(exitCodeValue ?? "", 10);
  const durationSeconds = durationValue === undefined ? null : Number.parseInt(durationValue, 10);
  if (
    !logFile
    || !Number.isInteger(exitCode)
    || exitCode < 0
    || (durationValue !== undefined && (!Number.isInteger(durationSeconds) || durationSeconds < 0))
  ) {
    throw new Error("Supabase start diagnostic requires --log-file and a non-negative --exit-code.");
  }
  const log = readFileSync(logFile, "utf8");
  const postgresContainerLog = postgresLogFile && existsSync(postgresLogFile) ? readFileSync(postgresLogFile, "utf8") : "";
  const postgresServerLog = postgresServerLogFile && existsSync(postgresServerLogFile) ? readFileSync(postgresServerLogFile, "utf8") : "";
  const postgresLog = [postgresContainerLog, postgresServerLog].filter(Boolean).join("\n");
  const dockerEvents = dockerEventsFile ? readFileSync(dockerEventsFile, "utf8") : "";
  const progress = readProgressSnapshots(progressFile);
  const evidence = collectBoundedStartEvidence({
    log,
    postgresLog,
    postgresServerLog,
    dockerEvents,
    exitCode,
    durationSeconds,
    expectedNetwork,
    root,
    startProgressSnapshots: progress.snapshots,
    startProgressPartial: progress.partial,
  });
  const category = classifySupabaseStartFailure({
    log,
    exitCode,
    dockerCommandAvailable: evidence.dockerCommandAvailable,
    dockerDaemonAvailable: evidence.dockerDaemonAvailable,
    supabaseCliAvailable: evidence.supabaseCliAvailable,
    evidence,
  });
  const diagnostic = renderSupabaseStartDiagnostic({
    category,
    exitCode,
    dockerVersion: evidence.dockerServerVersion,
    supabaseCliVersion: evidence.supabaseCliVersion,
    dockerDaemonAvailable: evidence.dockerDaemonAvailable,
    evidence,
  });
  process.stdout.write(diagnostic + "\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    process.stderr.write(`Supabase start diagnostic unavailable: ${error instanceof Error ? error.message : "unknown error"}\n`);
    process.exitCode = 1;
  }
}
