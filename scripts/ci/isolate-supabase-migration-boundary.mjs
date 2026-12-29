import { appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ALLOWED_TYPES, classifyPrefixReplayAttempt } from "./isolate-supabase-migration-errors.mjs";

export function findFirstFailedPrefix(length, resetPrefix) {
  if (length < 1) return null;
  if (resetPrefix(length)) return null;
  let low = 0;
  let high = length;
  while (low + 1 < high) {
    const middle = Math.floor((low + high) / 2);
    const success = resetPrefix(middle);
    if (success) low = middle;
    else high = middle;
  }
  return high - 1;
}

export function verifyFailedPrefixBoundary(migrations, firstFailedIndex, replayPrefix) {
  if (!Number.isInteger(firstFailedIndex) || firstFailedIndex < 0 || firstFailedIndex >= migrations.length) {
    return {
      status: "INCONCLUSIVE",
      reason: "NO_CANDIDATE_BOUNDARY",
      migrationVersion: null,
      predecessor: null,
      failing: null,
    };
  }

  const predecessor = replayPrefix(firstFailedIndex, "boundary-predecessor");
  const failing = replayPrefix(firstFailedIndex + 1, "boundary-failure");
  const predecessorPassed = predecessor.outcome === "PASS";
  const failingFailed = failing.outcome === "POSTGRES_FAIL";
  const status = predecessorPassed && failingFailed ? "CONFIRMED" : "INCONCLUSIVE";
  let reason = null;
  if (!predecessorPassed) {
    if (predecessor.outcome === "COMMAND_ERROR") reason = "PREDECESSOR_COMMAND_ERROR";
    else if (predecessor.outcome === "UNPROVEN_FAILURE") reason = "PREDECESSOR_UNPROVEN_FAILURE";
    else reason = "PREDECESSOR_NOT_PASS";
  }
  else if (!failingFailed) {
    if (failing.outcome === "COMMAND_ERROR") reason = "FAILING_PREFIX_COMMAND_ERROR";
    else if (failing.outcome === "UNPROVEN_FAILURE") reason = "FAILING_PREFIX_UNPROVEN_FAILURE";
    else reason = "FAILING_PREFIX_DID_NOT_FAIL";
  }

  return {
    status,
    reason,
    migrationVersion: status === "CONFIRMED" ? migrations[firstFailedIndex].version : null,
    predecessor: {
      prefixLength: firstFailedIndex,
      version: firstFailedIndex > 0 ? migrations[firstFailedIndex - 1].version : null,
      outcome: predecessor.outcome,
      exitCode: predecessor.exitCode,
    },
    failing: {
      prefixLength: firstFailedIndex + 1,
      version: migrations[firstFailedIndex].version,
      outcome: failing.outcome,
      exitCode: failing.exitCode,
    },
    failingAttempt: failing,
  };
}

export function writePrivatePrefixAttempt({ privateDir, attempt, phase, prefixLength, version, result }) {
  const outcome = classifyPrefixReplayAttempt(result);
  const logFile = `prefix-${String(attempt).padStart(3, "0")}-${phase}-${version ?? "empty"}.log`;
  const logPath = join(privateDir, logFile);
  const record = {
    attempt,
    phase,
    prefixLength,
    version,
    outcome,
    exitCode: Number.isInteger(result.status) ? result.status : null,
    logFile,
  };
  writeFileSync(logPath, String(result.output ?? ""), { mode: 0o600 });
  appendFileSync(join(privateDir, "prefix-attempts.jsonl"), `${JSON.stringify(record)}\n`, { mode: 0o600 });
  return { ...record, logPath };
}

export function buildSafeIsolationDiagnostic({ candidateSha, bootstrap, replay, migrationCount, boundary, canonicalError, psqlDiagnostic, migrationComparison }) {
  const confirmed = hasConfirmedBoundary(boundary);
  const canonical = canonicalError ?? { sqlstate: "unavailable", expectedType: "unavailable", statementPosition: null };
  const psql = psqlDiagnostic ?? { status: "NOT_RUN", exitCode: null, error: null };
  const safeVersion = confirmed && /^\d{14}$/u.test(String(boundary.migrationVersion ?? ""))
    ? boundary.migrationVersion
    : null;
  const safePsqlStatus = ["NOT_RUN", "NOT_RUN_NO_DATABASE", "NOT_RUN_PREDECESSOR_REPLAY_FAILED", "PASS", "FAIL", "COMMAND_ERROR"].includes(psql.status)
    ? psql.status
    : "NOT_RUN";
  const safeBootstrap = ["NOT_RUN", "NOT_RUN_INFRASTRUCTURE_FAILURE", "FAIL", "PASS"].includes(bootstrap) ? bootstrap : "NOT_RUN";
  const safeReplay = ["NOT_RUN", "NOT_RUN_BOOTSTRAP_FAILED", "FAIL", "PASS"].includes(replay) ? replay : "NOT_RUN";
  return {
    candidateSha: /^[0-9a-f]{40}$/iu.test(String(candidateSha ?? "")) ? candidateSha : "unavailable",
    bootstrap: safeBootstrap,
    replay: safeReplay,
    migrationCount: Number.isSafeInteger(migrationCount) && migrationCount >= 0 ? migrationCount : null,
    attribution: {
      status: safeBoundaryStatus(boundary, confirmed),
      reason: safeBoundaryReason(boundary, confirmed),
      migrationVersion: safeVersion,
      predecessor: safeAttempt(boundary?.predecessor),
      failing: safeFailingAttempt(boundary?.failing, confirmed),
    },
    canonicalReplayError: {
      source: "SUPABASE_CLI_PREFIX_REPLAY",
      migrationVersion: safeVersion,
      ...safeDiagnostic(canonical),
      reproducibility: safeBoundaryStatus(boundary, confirmed),
    },
    isolatedPsqlDiagnostic: {
      source: "ISOLATED_PSQL_ONLY",
      status: safePsqlStatus,
      exitCode: Number.isInteger(psql.exitCode) ? psql.exitCode : null,
      error: psql.error ? { ...safeDiagnostic(psql.error), failureClass: safeFailureClass(psql.failureClass) } : null,
    },
    migrationComparison: safeMigrationComparison(migrationComparison),
  };
}

const ALLOWED_BOUNDARY_REASONS = new Set([
  "NO_CANDIDATE_BOUNDARY", "PREDECESSOR_COMMAND_ERROR", "PREDECESSOR_NOT_PASS", "PREDECESSOR_UNPROVEN_FAILURE",
  "FAILING_PREFIX_COMMAND_ERROR", "FAILING_PREFIX_UNPROVEN_FAILURE", "FAILING_PREFIX_DID_NOT_FAIL",
  "FULL_PREFIX_SUCCEEDED", "NO_BOUNDARY_RESULT",
]);

function hasConfirmedBoundary(boundary) {
  if (!boundary || boundary.status !== "CONFIRMED") return false;
  const predecessor = boundary.predecessor;
  const failing = boundary.failing;
  if (predecessor?.outcome !== "PASS" || failing?.outcome !== "POSTGRES_FAIL") return false;
  if (failing.version !== boundary.migrationVersion) return false;
  return failing.prefixLength === predecessor.prefixLength + 1;
}

function safeAttempt(attempt) {
  if (!attempt) return null;
  return {
    prefixLength: Number.isInteger(attempt.prefixLength) ? attempt.prefixLength : null,
    version: /^\d{14}$/u.test(String(attempt.version ?? "")) ? attempt.version : null,
    outcome: ["PASS", "POSTGRES_FAIL", "COMMAND_ERROR", "UNPROVEN_FAILURE"].includes(attempt.outcome) ? attempt.outcome : "UNKNOWN",
    exitCode: Number.isInteger(attempt.exitCode) ? attempt.exitCode : null,
  };
}

function safeFailingAttempt(attempt, confirmed) {
  if (confirmed) return safeAttempt(attempt);
  if (!attempt) return null;
  return { prefixLength: Number.isInteger(attempt.prefixLength) ? attempt.prefixLength : null, version: null,
    outcome: ["PASS", "POSTGRES_FAIL", "COMMAND_ERROR", "UNPROVEN_FAILURE"].includes(attempt.outcome) ? attempt.outcome : "UNKNOWN",
    exitCode: Number.isInteger(attempt.exitCode) ? attempt.exitCode : null };
}

function safeBoundaryStatus(boundary, confirmed) {
  if (confirmed) return "CONFIRMED";
  return boundary?.status === "NOT_APPLICABLE" ? "NOT_APPLICABLE" : "INCONCLUSIVE";
}

function safeBoundaryReason(boundary, confirmed) {
  if (confirmed) return null;
  return ALLOWED_BOUNDARY_REASONS.has(boundary?.reason) ? boundary.reason : "NO_BOUNDARY_RESULT";
}

function safeDiagnostic(error) {
  return {
    sqlstate: /^[0-9A-Z]{5}$/u.test(String(error?.sqlstate ?? "")) ? error.sqlstate : "unavailable",
    expectedType: ALLOWED_TYPES.has(String(error?.expectedType ?? "")) ? error.expectedType : "unavailable",
    statementPosition: Number.isSafeInteger(error?.statementPosition) && error.statementPosition > 0 ? error.statementPosition : null,
    migrationSourceLine: Number.isSafeInteger(error?.migrationSourceLine) && error.migrationSourceLine > 0 ? error.migrationSourceLine : null,
  };
}

function safeMigrationComparison(value) {
  const safeVersion = (version) => /^\d{14}$/u.test(String(version ?? "")) ? version : null;
  const statuses = {
    cli: ["NOT_RUN", "PASS", "FAIL", "COMMAND_ERROR", "UNPROVEN_FAILURE"],
    psql: ["NOT_RUN", "NOT_RUN_NO_DATABASE", "NOT_RUN_PREDECESSOR_REPLAY_FAILED", "PASS", "FAIL", "COMMAND_ERROR"],
    result: ["MATCH", "DIVERGED", "INCONCLUSIVE"],
    divergence: ["CLI_FAILS_PSQL_PASSES", "CLI_PASSES_PSQL_FAILS", "DIFFERENT_POSTGRES_FAILURES"],
  };
  return {
    migrationVersion: safeVersion(value?.migrationVersion),
    predecessorVersion: safeVersion(value?.predecessorVersion),
    cliStatus: sanitizePolicyEnum(value?.cliStatus, statuses.cli, "NOT_RUN"),
    cliError: value?.cliError ? safeDiagnostic(value.cliError) : null,
    psqlStatus: sanitizePolicyEnum(value?.psqlStatus, statuses.psql, "NOT_RUN"),
    psqlError: value?.psqlError ? safeDiagnostic(value.psqlError) : null,
    result: sanitizePolicyEnum(value?.result, statuses.result, "NOT_RUN"),
    divergence: sanitizePolicyEnum(value?.divergence, statuses.divergence, null),
  };
}

function sanitizePolicyEnum(value, allowedValues, fallback) {
  if (typeof value !== "string") return fallback;
  for (const allowedValue of allowedValues) {
    if (value === allowedValue) return allowedValue;
  }
  return fallback;
}

function safeFailureClass(value) {
  const failures = ["POSTGRES_INVALID_TEXT_REPRESENTATION", "POSTGRES_SQL_DEPENDENCY_OR_SYNTAX", "POSTGRES_CHECK_CONSTRAINT_SUBQUERY",
    "POSTGRES_FEATURE_NOT_SUPPORTED", "LOCAL_DATABASE_CONNECTION", "SUPABASE_CLI_USAGE", "LOCAL_DATABASE_PERMISSION",
    "UNCLASSIFIED_COMMAND_FAILURE", "NO_ERROR_TEXT_OBSERVED"];
  return failures.includes(value) ? value : null;
}
