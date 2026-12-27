import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { normalizeServiceName, serviceAliases } from "./supabase-start-diagnostic-signals.mjs";

export const firstErrorSignalPatterns = [
  ["DOCKER_UNAVAILABLE", /(cannot connect to the docker daemon|is the docker daemon running|docker daemon.*(?:not running|unavailable)|docker command not found|error during connect)/i],
  ["AUTHENTICATION", /(password authentication failed|authentication failed|invalid password|no password supplied|role .+ does not exist|sqlstate\s*28[0-9a-z]{3})/i],
  ["SQLSTATE_SYNTAX", /\bsql\s*state\s*[:=]?\s*42601\b/i],
  ["SQLSTATE_DEPENDENCY", /\bsql\s*state\s*[:=]?\s*(?:42p01|42703|42883|2bp01)\b/i],
  ["SQLSTATE_RLS", /\bsql\s*state\s*[:=]?\s*42501\b/i],
  ["SQLSTATE_CONCURRENCY", /\bsql\s*state\s*[:=]?\s*(?:40001|40p01|55p03)\b/i],
  ["SQLSTATE_DATA", /\bsql\s*state\s*[:=]?\s*(?:22[0-9a-z]{3}|23[0-9a-z]{3})\b/i],
  ["SQLSTATE_CONNECTION", /\bsql\s*state\s*[:=]?\s*08[0-9a-z]{3}\b/i],
  ["IMAGE_PULL", /(pull access denied|manifest unknown|failed to (pull|copy)|error response from daemon:.*(get|pull)|image .*not found)/i],
  ["TCP_REFUSED", /\b(econnrefused|connection refused|actively refused)\b/i],
  ["TCP_TIMEOUT", /\b(etimedout|connection timed out|connect timeout)\b/i],
  ["NETWORK", new RegExp(
    String.raw`(failed to (create|connect|resolve).*network|network .*(not found|unavailable|fail|error|timeout|denied|refused|reset|exceeded)|`
      + String.raw`(?:dns|name resolution|no such host|connection reset|connection refused|i/o timeout|`
      + String.raw`context deadline exceeded|tls handshake|proxy|package registry|container registry|`
      + String.raw`docker registry|npm registry).*(?:error|fail|timeout|denied|refused|reset|`
      + String.raw`exceeded|unavailable|not found)|`
      + String.raw`(?:error|failed|unable|cannot|could not).*(?:dns|name resolution|proxy|package registry|container registry|docker registry|npm registry))`,
    "i",
  )],
  ["PORT_BIND", /(port is already allocated|address already in use|bind:.*address|listen tcp.*already)/i],
  ["HEALTHCHECK", new RegExp(
    String.raw`(?:\b(?:container|service)\s+[\w.-]+\s+(?:is\s+)?unhealthy\b|`
      + String.raw`\bhealth checks?\s+(?:failed|timed out)\b|\bhealthcheck\s+(?:failed|timed out)\b|`
      + String.raw`\btimed out waiting for (?:the )?health\b)`,
    "i",
  )],
  ["RESOURCE", /(no space left on device|out of memory|cannot allocate memory|disk quota|insufficient (memory|resources))/i],
  ["CLI_CONFIGURATION", /(unknown option|unknown flag|invalid configuration|could not find.*config|project_id|unsupported .*version|cannot find module|could not determine executable|command not found)/i],
  ["PERMISSION", /(permission denied|access denied|forbidden)/i],
  ["CONTAINER_CREATE", /((failed|error|unable|cannot).*(create|start).*(container|service)|failed to create (container|service))/i],
  ["CONTAINER_EXIT", /(container .* (exited|stopped|terminated)|exit (status|code)|exited with code)/i],
  ["UNKNOWN_ERROR", /\b(error|failed|fatal|panic)\b/i],
];


export const postgresErrorTypes = new Set([
  "bigint", "boolean", "bytea", "character", "character varying", "date", "double precision", "integer",
  "interval", "json", "jsonb", "numeric", "real", "smallint", "text", "time", "time with time zone",
  "time without time zone", "timestamp", "timestamp with time zone", "timestamp without time zone", "uuid",
]);

export function inferStartStep(log, bootstrapJobs = null) {
  if (bootstrapJobs?.firstFailedJob) return `BOOTSTRAP_${bootstrapJobs.firstFailedJob.service.toUpperCase()}_JOB`;
  const phases = [
    ["DATABASE_HEALTH", /waiting for health checks|waiting for database health/i],
    ["SCHEMA_INITIALIZATION", /initiali[sz]ing schema/i],
    ["MIGRATIONS", /applying (?:database )?migrations?/i],
    ["SEED", /(?:running|applying) (?:the )?seed|seeding data/i],
    ["PERSISTENT_SERVICES", /starting (?:persistent )?services|starting containers/i],
  ];
  let phase = "UNKNOWN";
  for (const line of String(log ?? "").split(/\r?\n/u)) {
    const matched = phases.find(([, pattern]) => pattern.test(line));
    if (matched) phase = matched[0];
  }
  if (phase !== "UNKNOWN") return phase;
  if (bootstrapJobs?.lastStartedJob) return `BOOTSTRAP_${bootstrapJobs.lastStartedJob.toUpperCase()}_JOB`;
  return "UNKNOWN";
}

export function inferFailureService(log) {
  const text = String(log ?? "");
  const servicePattern = "(?:db|postgres(?:ql)?|auth|gotrue|rest|postgrest|storage(?:-api)?|realtime|kong|studio|mailpit|inbucket|edge-runtime|logflare|vector|supavisor|imgproxy)";
  const containerNameMatch = text.match(new RegExp(`(?:^|\\b)supabase_(${servicePattern})(?:_|\\b)`, "i"));
  if (containerNameMatch) return normalizeServiceName(containerNameMatch[1]);
  const explicitMatch = text.match(new RegExp(`\\b(?:service|container|component|process)\\s+(${servicePattern})\\b`, "i"));
  if (explicitMatch) return normalizeServiceName(explicitMatch[1]);
  if (/\bpostgres(?:ql)?:\/\//i.test(text)) return "db";
  const stateMatch = text.match(new RegExp(`\\b(${servicePattern})\\s+(?:is|was|has|exited|stopped|failed|unhealthy|restarting)\\b`, "i"));
  return normalizeServiceName(stateMatch?.[1]);
}

export const firstErrorDiagnosticLabels = Object.freeze({
  NETWORK: "network",
  IMAGE_PULL: "image_pull",
  PORT_BIND: "port_bind",
  HEALTHCHECK: "healthcheck",
  AUTHENTICATION: "authentication",
  TCP_REFUSED: "tcp_refused",
  TCP_TIMEOUT: "tcp_timeout",
  RESOURCE: "resource",
  CLI_CONFIGURATION: "cli_configuration",
  PERMISSION: "permission",
  CONTAINER_CREATE: "container_create",
  CONTAINER_EXIT: "container_exit",
  UNKNOWN_ERROR: "unknown_error",
  SQLSTATE_SYNTAX: "sql_syntax",
  SQLSTATE_DEPENDENCY: "sql_dependency",
  SQLSTATE_DATA: "sql_data",
  SQLSTATE_RLS: "rls_permission",
  SQLSTATE_CONCURRENCY: "sql_concurrency",
  SQLSTATE_CONNECTION: "database_connection",
});

export function sqlStateFromText(text) {
  return String(text ?? "").match(/\bsql\s*state\s*[:=]?\s*([0-9A-Z]{5})\b/i)?.[1]?.toUpperCase() ?? null;
}

export function sqlStateFromLogLine(line) {
  const text = String(line ?? "");
  const fromText = sqlStateFromText(text);
  if (fromText) return fromText;
  try {
    const parsed = JSON.parse(text);
    const visit = (value) => {
      if (!value || typeof value !== "object") return null;
      for (const [key, nested] of Object.entries(value)) {
        if (/^(?:sqlstate|sql_state|sql_state_code|sqlState)$/i.test(key) && /^[0-9A-Z]{5}$/i.test(String(nested ?? ""))) return String(nested).toUpperCase();
        if (typeof nested === "object") {
          const found = visit(nested);
          if (found) return found;
        }
      }
      return null;
    };
    return visit(parsed);
  } catch {
    return null;
  }
}

export function signalForSqlState(sqlState) {
  if (sqlState === "42601") return "SQLSTATE_SYNTAX";
  if (sqlState === "42501") return "SQLSTATE_RLS";
  if (/^(?:22|23)[0-9A-Z]{3}$/.test(sqlState ?? "")) return "SQLSTATE_DATA";
  if (/^(?:40001|40P01|55P03)$/.test(sqlState ?? "")) return "SQLSTATE_CONCURRENCY";
  if (/^08[0-9A-Z]{3}$/.test(sqlState ?? "")) return "SQLSTATE_CONNECTION";
  if (/^42[0-9A-Z]{3}$/.test(sqlState ?? "")) return "SQLSTATE_DEPENDENCY";
  return null;
}

export function sanitizeErrorExcerpt(signal, service, sqlState = null) {
  const label = firstErrorDiagnosticLabels[signal] ?? "unknown";
  const safeService = service ?? "unavailable";
  return `class=${label};service=${safeService}${sqlState ? `;sqlstate=${sqlState}` : ""}`;
}

export function sanitizeBootstrapJobError(job) {
  if (!job) return null;
  return `class=bootstrap_job_exit;service=${job.service};exit_code=${job.exitCode}`;
}

export function terminalLogMessage(line) {
  const normalized = String(line ?? "").replace(/\x1b\[[0-?]*[ -\/]*[@-~]/g, "").trim();
  if (!normalized) return null;
  if (normalized.startsWith("{")) {
    try {
      const entry = JSON.parse(normalized);
      if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
      const level = String(entry.level ?? entry.severity ?? "").toLowerCase();
      const error = entry.error ?? entry.Error;
      if (!/(error|fatal|panic)/.test(level) && error === undefined && !sqlStateFromLogLine(normalized)) return null;
      const messages = [];
      const collectMessages = (value, depth = 0) => {
        if (!value || typeof value !== "object" || depth > 6 || messages.length >= 5) return;
        for (const [key, nested] of Object.entries(value)) {
          if (/^(?:message|msg|detail|hint)$/i.test(key) && typeof nested === "string") messages.push(nested.slice(0, 500));
          else if (nested && typeof nested === "object") collectMessages(nested, depth + 1);
          if (messages.length >= 5) break;
        }
      };
      collectMessages(entry);
      const message = messages.join(" ") || "structured terminal error";
      const errorObject = error && typeof error === "object" ? error : {};
      const sqlState = [entry.sqlstate, entry.sqlState, entry.code, errorObject.sqlstate, errorObject.sqlState, errorObject.code]
        .find((value) => /^[0-9A-Z]{5}$/i.test(String(value ?? "")));
      return `Error: ${message}${sqlState ? ` SQLSTATE ${String(sqlState).toUpperCase()}` : ""}`;
    } catch {
      return null;
    }
  }
  return normalized;
}

export function inferFirstErrorEvidence(log) {
  let genericError = null;
  const lines = String(log ?? "").split(/\r?\n/);
  for (const [index, line] of lines.entries()) {
    const normalized = terminalLogMessage(line);
    const sqlState = sqlStateFromLogLine(line) ?? sqlStateFromText(normalized);
    const signal = firstErrorSignalPatterns.find(([candidate, pattern]) => candidate !== "UNKNOWN_ERROR" && normalized && pattern.test(normalized))?.[0]
      ?? signalForSqlState(sqlState);
    const isTerminalError = normalized && /^\s*(?:error\b|fatal\b|panic:|failed\b|unable\b|cannot\b|could not\b)/i.test(normalized);
    const hasErrorSignal = normalized && firstErrorSignalPatterns.some(([candidate, pattern]) => candidate !== "UNKNOWN_ERROR" && pattern.test(normalized));
    if (!signal && !isTerminalError && !hasErrorSignal) continue;
    const resolvedSignal = signal ?? "UNKNOWN_ERROR";
    const result = {
      signal: resolvedSignal,
      sqlState,
      detail: safeSqlErrorDetail(lines.slice(index, index + 12).join(" "), sqlState),
      excerpt: sanitizeErrorExcerpt(resolvedSignal, inferFailureService(normalized), sqlState),
    };
    if (resolvedSignal !== "UNKNOWN_ERROR") return result;
    genericError ??= result;
  }
  return genericError ?? { signal: "NONE", excerpt: "none" };
}

export function safeSqlErrorDetail(message, sqlState) {
  if (!sqlState) return null;
  if (sqlState === "22P02") {
    const candidate = String(message ?? "").match(/invalid input syntax for type\s+([a-z][a-z0-9_ ]{0,48}?)(?::|\s*$)/i)?.[1]?.trim().toLowerCase();
    const type = candidate && postgresErrorTypes.has(candidate) ? candidate.replace(/\s+/g, "_") : null;
    return type ? `INVALID_TEXT_REPRESENTATION;type=${type}` : "INVALID_TEXT_REPRESENTATION";
  }
  if (sqlState.startsWith("22")) return `DATA_EXCEPTION;sqlstate=${sqlState}`;
  if (sqlState.startsWith("23")) return `INTEGRITY_CONSTRAINT;sqlstate=${sqlState}`;
  return `SQL_ERROR;sqlstate=${sqlState}`;
}

export function inferMigrationId(log, postgresLog = "", root = process.cwd()) {
  const explicitFailure = String(log ?? "").match(/\bfailed to apply migration\s+["']?(20\d{12})(?:_[a-z0-9_-]+\.sql)?\b/i)
    ?? String(log ?? "").match(/\bmigration\s+["']?(20\d{12})(?:_[a-z0-9_-]+\.sql)?["']?\s+(?:failed|failed to apply)\b/i);
  if (explicitFailure) return explicitFailure[1];
  const statement = postgresFailingStatement(postgresLog);
  if (!statement || statement.length < 24) return null;
  try {
    const migrationsDirectory = path.join(root, "apps/web/supabase/migrations");
    const matchingIds = readdirSync(migrationsDirectory)
      .filter((fileName) => /^20\d{12}_[a-z0-9_-]+\.sql$/i.test(fileName))
      .filter((fileName) => readFileSync(path.join(migrationsDirectory, fileName), "utf8").includes(statement))
      .map((fileName) => fileName.slice(0, 14));
    return matchingIds.length === 1 ? matchingIds[0] : null;
  } catch {
    return null;
  }
}

export function postgresFailingStatement(log) {
  const lines = String(log ?? "").split(/\r?\n/u);
  const errorIndex = lines.findIndex((line) => sqlStateFromLogLine(line) || /invalid input syntax for type/i.test(line));
  if (errorIndex < 0) return null;
  const context = lines.slice(Math.max(0, errorIndex - 2), errorIndex + 6);
  for (const line of context) {
    const statement = line.match(/\bSTATEMENT:\s*(.+)$/i)?.[1];
    if (statement) return statement.trim();
    try {
      const parsed = JSON.parse(line);
      const findStatement = (value, depth = 0) => {
        if (!value || typeof value !== "object" || depth > 6) return null;
        for (const [key, nested] of Object.entries(value)) {
          if (/^(?:statement|query)$/i.test(key) && typeof nested === "string") return nested.trim();
          if (nested && typeof nested === "object") {
            const found = findStatement(nested, depth + 1);
            if (found) return found;
          }
        }
        return null;
      };
      const statementValue = findStatement(parsed);
      if (statementValue) return statementValue;
    } catch {
      // Plain PostgreSQL text log lines are expected alongside JSON log records.
    }
  }
  return null;
}

export function postgresInstructionLocation(log) {
  const text = String(log ?? "");
  const character = text.match(/\bat character\s+(\d+)\b/i) ?? text.match(/\bat position\s+(\d+)\b/i);
  if (character) return `character_${character[1]}`;
  const jsonPosition = text.match(/"(?:statement_position|internal_position)"\s*:\s*"?(\d+)"?/i);
  if (jsonPosition) return `character_${jsonPosition[1]}`;
  const line = text.match(/\bline\s+(\d+)\s+at\s+(?:SQL statement|assignment|RETURN)/i);
  return line ? `line_${line[1]}` : null;
}

export function postgresSqlErrorEvidence(log) {
  const text = String(log ?? "");
  const lines = text.split(/\r?\n/u);
  const stateIndex = lines.findIndex((line) => sqlStateFromLogLine(line));
  const invalidTextIndex = lines.findIndex((line) => /invalid input syntax for type/i.test(line));
  const textState = sqlStateFromText(text);
  const sqlState = stateIndex >= 0 ? sqlStateFromLogLine(lines[stateIndex]) : textState;
  const errorIndex = stateIndex >= 0 ? stateIndex : invalidTextIndex;
  if (!sqlState && invalidTextIndex < 0) return { sqlState: null, detail: null, instructionLocation: null };
  const errorContext = errorIndex >= 0 ? lines.slice(Math.max(0, errorIndex - 2), errorIndex + 6) : lines.slice(0, 8);
  const context = errorContext.join(" ");
  const detail = safeSqlErrorDetail(context, sqlState ?? "22P02");
  return { sqlState, detail, instructionLocation: postgresInstructionLocation(context) };
}

export function inferFirstFailedStep(log, bootstrapJob, firstError, startPhase) {
  if (bootstrapJob) return `BOOTSTRAP_${bootstrapJob.service.toUpperCase()}_JOB`;
  if (startPhase === "MIGRATIONS") {
    const migrationSteps = {
      SQLSTATE_SYNTAX: "MIGRATION_SQL_SYNTAX",
      SQLSTATE_DEPENDENCY: "MIGRATION_SQL_DEPENDENCY",
      SQLSTATE_DATA: "MIGRATION_SQL_DATA",
      SQLSTATE_RLS: "MIGRATION_RLS_PERMISSION",
      SQLSTATE_CONCURRENCY: "MIGRATION_SQL_CONCURRENCY",
      SQLSTATE_CONNECTION: "MIGRATION_DATABASE_CONNECTION",
    };
    return migrationSteps[firstError?.signal] ?? "MIGRATION_EXECUTION_CAUSE_UNCLASSIFIED";
  }
  if (startPhase === "SCHEMA_INITIALIZATION") return "SCHEMA_INITIALIZATION_CAUSE_UNCLASSIFIED";
  if (["DOCKER_UNAVAILABLE", "IMAGE_PULL", "NETWORK", "PORT_BIND", "RESOURCE", "CONTAINER_CREATE", "CONTAINER_EXIT"].includes(firstError?.signal)) {
    return "DOCKER_INFRASTRUCTURE_FAILURE";
  }
  const lines = String(log ?? "").split(/\r?\n/u).map(terminalLogMessage).filter(Boolean);
  for (const line of lines) {
    if (/\b(?:migration|migrations)\b.*\b(?:failed|failure|error|unable|exited)\b|\bfailed to apply (?:database )?migration\b/i.test(line)) return "MIGRATIONS";
    if (/\bseed\b.*\b(?:failed|failure|error|unable|exited)\b|\bfailed to seed\b/i.test(line)) return "SEED";
    if (/\bschema\b.*\b(?:failed|failure|error|unable|exited)\b|\bfailed to initialize schema\b|\bfailed to initialise schema\b/i.test(line)) return "SCHEMA_INITIALIZATION";
    if (/\bhealth checks?\b.*\b(?:failed|failure|timeout|timed out)\b|\bhealthcheck\b.*\b(?:failed|failure|timeout|timed out)\b/i.test(line)) return "DATABASE_HEALTH";
    if (/\b(?:service|container)\b.*\b(?:failed to start|failed|failure|error|exited)\b/i.test(line)) return "PERSISTENT_SERVICES";
  }
  return "UNPROVEN";
}

function dockerEventMatchesProject(attributes, projectId) {
  if (projectId === undefined || projectId === null) return true;
  const labels = attributes.labels ?? attributes.Labels ?? attributes;
  return labels["com.supabase.cli.project"] === projectId;
}

export function dockerEventService(attributes) {
  const value = String(attributes.name ?? attributes["com.docker.compose.service"] ?? attributes["com.docker.swarm.service.name"] ?? "");
  const service = inferFailureService(value);
  if (service) return service;
  const normalized = value.toLowerCase().replace(/_/g, "-");
  return serviceAliases.find(([alias]) => normalized === alias)?.[1] ?? null;
}

export function parseFirstDockerFailureEvent(rawEvents, projectId) {
  for (const line of String(rawEvents ?? "").split(/\r?\n/u)) {
    if (!line.trim()) continue;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    const action = String(event.Action ?? event.status ?? "").toLowerCase();
    const attributes = event.Actor?.Attributes ?? event.actor?.attributes ?? {};
    if (!dockerEventMatchesProject(attributes, projectId)) continue;
    const service = dockerEventService(attributes);
    if (!service) continue;
    if (action === "destroy") continue;
    const rawExitCode = attributes.exitCode ?? attributes.exitcode;
    const exitCode = /^\d{1,3}$/.test(String(rawExitCode ?? "")) ? String(rawExitCode) : "unknown";
    if (action === "oom" || action === "health_status: unhealthy" || (action === "die" && exitCode !== "unknown" && exitCode !== "0")) {
      const signal = action === "health_status: unhealthy" ? "DOCKER_HEALTH_UNHEALTHY" : action === "oom" ? "DOCKER_OOM" : "DOCKER_CONTAINER_EXIT";
      return { signal, excerpt: `event=${action};service=${service};exit_code=${exitCode}` };
    }
  }
  return { signal: "NONE", excerpt: "none" };
}

export function parseDockerLifecycleEvents(rawEvents, projectId) {
  const summaries = [];
  for (const line of String(rawEvents ?? "").split(/\r?\n/u)) {
    if (!line.trim()) continue;
    let event;
    try {
      event = JSON.parse(line);
    } catch {
      continue;
    }
    const action = String(event.Action ?? event.status ?? "").toLowerCase();
    if (!["create", "start", "health_status: healthy", "health_status: unhealthy", "die", "destroy"].includes(action)) continue;
    const attributes = event.Actor?.Attributes ?? event.actor?.attributes ?? {};
    if (!dockerEventMatchesProject(attributes, projectId)) continue;
    const service = dockerEventService(attributes);
    if (!service) continue;
    const rawExitCode = attributes.exitCode ?? attributes.exitcode;
    const exitCode = /^\d{1,3}$/.test(String(rawExitCode ?? "")) ? String(rawExitCode) : "unknown";
    const kind = action === "destroy" ? "cleanup" : action === "die" ? (exitCode === "0" ? "normal_exit" : "failure") : action.startsWith("health_status:") ? "health" : "transition";
    summaries.push(`event=${action};service=${service};exit_code=${exitCode};kind=${kind}`);
    if (summaries.length === 10) break;
  }
  return summaries;
}
