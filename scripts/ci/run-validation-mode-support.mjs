import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import process from "node:process";
import { resolveValidationCommand, runCommandWithTimeout } from "./validation-process.mjs";
import { redactDiagnosticSecrets } from "./diagnostic-redaction.mjs";

export function parseArgs(argv) {
  const options = {
    mode: "DEVELOPMENT",
    candidateScope: "WORKTREE",
    changedFiles: [],
    maxParallel: 2,
    baseRef: "",
    deploymentReferenceSha: "",
    deploymentProofPath: "",
    deploymentUrl: "",
    deploymentId: "",
    bootstrapUnverifiedProduction: false,
    validateWebInventory: false,
    autoPublish: false,
    candidateFiles: [],
    candidatePatchFile: "",
    commitMessage: "",
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = argv[index + 1];
    if (arg === "--mode" && next) {
      options.mode = next.toUpperCase();
      index += 1;
    } else if (arg === "--candidate-scope" && next) {
      options.candidateScope = next.toUpperCase();
      index += 1;
    } else if (arg === "--changed-file" && next) {
      options.changedFiles.push(next);
      index += 1;
    } else if (arg === "--max-parallel" && next) {
      options.maxParallel = Number(next);
      index += 1;
    } else if (arg.startsWith("--max-parallel=")) {
      options.maxParallel = Number(arg.slice("--max-parallel=".length));
    } else if (arg === "--base-ref" && next) {
      options.baseRef = next;
      index += 1;
    } else if (arg.startsWith("--base-ref=")) {
      options.baseRef = arg.slice("--base-ref=".length);
    } else if (arg === "--deployment-ref" && next) {
      options.deploymentReferenceSha = next;
      index += 1;
    } else if (arg.startsWith("--deployment-ref=")) {
      options.deploymentReferenceSha = arg.slice("--deployment-ref=".length);
    } else if (arg === "--deployment-proof" && next) {
      options.deploymentProofPath = next;
      index += 1;
    } else if (arg.startsWith("--deployment-proof=")) {
      options.deploymentProofPath = arg.slice("--deployment-proof=".length);
    } else if (arg === "--deployment-url" && next) {
      options.deploymentUrl = next;
      index += 1;
    } else if (arg.startsWith("--deployment-url=")) {
      options.deploymentUrl = arg.slice("--deployment-url=".length);
    } else if (arg === "--deployment-id" && next) {
      options.deploymentId = next;
      index += 1;
    } else if (arg.startsWith("--deployment-id=")) {
      options.deploymentId = arg.slice("--deployment-id=".length);
    } else if (arg === "--auto-publish") {
      options.autoPublish = true;
    } else if (arg === "--bootstrap-unverified-production") {
      options.bootstrapUnverifiedProduction = true;
    } else if (arg === "--validate-web-inventory") {
      options.validateWebInventory = true;
    } else if (arg === "--candidate-file" && next) {
      options.candidateFiles.push(next);
      index += 1;
    } else if (arg.startsWith("--candidate-file=")) {
      options.candidateFiles.push(arg.slice("--candidate-file=".length));
    } else if (arg === "--candidate-patch-file" && next) {
      options.candidatePatchFile = next;
      index += 1;
    } else if (arg.startsWith("--candidate-patch-file=")) {
      options.candidatePatchFile = arg.slice("--candidate-patch-file=".length);
    } else if (arg === "--commit-message" && next) {
      options.commitMessage = next;
      index += 1;
    } else if (arg.startsWith("--commit-message=")) {
      options.commitMessage = arg.slice("--commit-message=".length);
    }
  }
  return options;
}

function readLines(executable, args, cwd = process.cwd()) {
  try {
    return execFileSync(executable, args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    })
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

export function readDeploymentProof(proofPath) {
  if (!proofPath) return null;
  try {
    return JSON.parse(fs.readFileSync(proofPath, "utf8"));
  } catch (error) {
    throw new Error(`DEPLOY publication proof could not be read: ${error instanceof Error ? error.message : String(error)}`);
  }
}

export function runPendingReleaseGate({ repositoryRoot, candidateSha, publicationBaseSha, target = "production" }) {
  const result = spawnSync(process.execPath, [
    "scripts/ci/release-gate.mjs",
    `--sha=${candidateSha}`,
    `--target=${target}`,
    "--profile=deploy",
    "--pending-publish",
    `--base-sha=${publicationBaseSha}`,
  ], {
    cwd: repositoryRoot,
    env: process.env,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  if ((result.status ?? 1) !== 0) {
    throw new Error(`DEPLOY release gate blocked publication: ${(result.stderr || result.stdout || "unknown failure").trim()}`);
  }
  return `${result.stdout ?? ""}${result.stderr ?? ""}`;
}

export function getCandidateFiles(scope, cwd = process.cwd()) {
  if (scope === "STAGED") {
    return [...new Set(readLines("git", ["diff", "--cached", "--name-only", "--"], cwd))];
  }
  return [
    ...new Set([
      ...readLines("git", ["diff", "--name-only", "HEAD", "--"], cwd),
      ...readLines("git", ["diff", "--cached", "--name-only", "--"], cwd),
      ...readLines("git", ["ls-files", "--others", "--exclude-standard"], cwd),
    ]),
  ];
}

function commandFor(check) {
  return resolveValidationCommand(check.command, process.platform, process.execPath);
}

export function runCheck(check, remainingSeconds, cwd = process.cwd(), callbacks = {}) {
  const command = commandFor(check);
  const timeoutMs = Number.isFinite(remainingSeconds)
    ? Math.max(1000, Math.floor(remainingSeconds * 1000))
    : undefined;
  console.log(`\n==> ${check.label}`);
  return runCommandWithTimeout({
    command,
    cwd,
    timeoutMs,
    heartbeatMs: callbacks.heartbeatMs ?? 15_000,
    env: callbacks.env ?? process.env,
    onHeartbeat: callbacks.onHeartbeat,
  });
}

function formatDuration(seconds) {
  const value = Number(seconds);
  if (!Number.isFinite(value)) return "n/a";
  if (value < 60) return `${value.toFixed(1)}s`;
  const roundedSeconds = Math.round(value);
  const minutes = Math.floor(roundedSeconds / 60);
  return `${String(minutes).padStart(2, "0")}:${String(roundedSeconds % 60).padStart(2, "0")}`;
}

function isTerminalState(state) {
  return ["PASS", "FAIL", "BLOCKED", "REUSED", "NOT_RUN"].includes(state);
}

const CONTROL_STATUS_PATTERN = /CONTROL_STATUS:\s+(BLOCKED_ACCESS|BLOCKED_ENVIRONMENT|BLOCKED_DECISION|NOT_RUN)/;
const MAX_CONTROL_DIAGNOSTIC_CHARS = 4_000;
const DIAGNOSTIC_TRUNCATION_MARKER = "…[TRUNCATED]";

export function boundValidationDiagnostic(value, maximum = MAX_CONTROL_DIAGNOSTIC_CHARS) {
  const text = String(value ?? "");
  if (text.length <= maximum) return text;
  if (maximum <= DIAGNOSTIC_TRUNCATION_MARKER.length) return DIAGNOSTIC_TRUNCATION_MARKER.slice(0, maximum);
  return `${text.slice(0, maximum - DIAGNOSTIC_TRUNCATION_MARKER.length)}${DIAGNOSTIC_TRUNCATION_MARKER}`;
}

export function summarizeValidationDiagnostic(result = {}) {
  const raw = [result.error?.message, result.stderr, result.stdout, result.output]
    .filter((value) => typeof value === "string" && value.trim())
    .join("\n");
  const sanitized = redactDiagnosticSecrets(raw)
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[REDACTED_EMAIL]")
    .replace(/[\r\n\t]+/g, " ")
    .trim();
  return boundValidationDiagnostic(sanitized);
}

export function classifyValidationFailureKind(result = {}, controlStatus) {
  if (result.failureKind === "ATTESTATION_INVALIDATED") return "ATTESTATION_INVALIDATED";
  if (controlStatus === "BLOCKED_ACCESS") return "ACCESS_BLOCKED";
  if (controlStatus === "BLOCKED_ENVIRONMENT" || /(?:HOST_ENVIRONMENT|ECONNREFUSED|ECONNRESET|ENOTFOUND|ETIMEDOUT|ENOENT|EACCES)/i.test(String(result.output ?? result.error?.message ?? ""))) return "ENVIRONMENT_FAILURE";
  if (result.status === "INTERRUPTED") return "INTERRUPTED";
  if (result.status === "TIME_BUDGET_EXCEEDED") return "TIMEOUT";
  if (result.status === "FAIL" && result.exitCode === null) return "EXECUTION_FAILURE";
  return "CONTROL_FAILURE";
}

export function classifyValidationResult(result = {}) {
  const controlStatus = result.output?.match(CONTROL_STATUS_PATTERN)?.[1];
  const state = controlStatus || result.status === "BLOCKED"
    ? "BLOCKED"
    : result.status === "PASS"
      ? "PASS"
      : result.status === "NOT_RUN"
        ? "NOT_RUN"
        : "FAIL";
  return { state, controlStatus, failureKind: state === "FAIL" || state === "BLOCKED"
    ? classifyValidationFailureKind(result, controlStatus)
    : null };
}

export function createProgressReporter({
  plan,
  candidateSha,
  maxParallel,
  log = console.log,
  write = (value) => process.stdout.write(value),
  interactive = Boolean(process.stdout.isTTY && process.env.CI !== "true"),
} = {}) {
  const records = new Map(plan.checks.map((check) => [check.id, {
    id: check.id,
    label: check.label,
    category: check.category,
    state: "PENDING",
    durationSeconds: 0,
    diagnostic: "",
    failureKind: null,
    candidateScope: plan.candidateScope,
    configurationFingerprint: "",
  }]));
  let lastInteractiveLength = 0;

  const snapshot = () => {
    const values = [...records.values()];
    const completed = values.filter((entry) => isTerminalState(entry.state)).length;
    return {
      completed,
      total: values.length,
      percentage: values.length === 0 ? 100 : (completed / values.length) * 100,
      success: values.filter((entry) => ["PASS", "REUSED"].includes(entry.state)).length,
      fail: values.filter((entry) => entry.state === "FAIL").length,
      blocked: values.filter((entry) => entry.state === "BLOCKED").length,
      running: values.filter((entry) => entry.state === "RUNNING").length,
      pending: values.filter((entry) => entry.state === "PENDING").length,
    };
  };

  const lineFor = (record, details = {}) => {
    const counts = snapshot();
    const requestedElapsed = details.elapsedSeconds ?? record.durationSeconds;
    const elapsed = Number.isFinite(Number(requestedElapsed))
      ? Math.max(record.durationSeconds, Number(requestedElapsed), 0)
      : record.durationSeconds;
    const duration = record.durationSeconds;
    const suffix = record.state === "RUNNING"
      ? `elapsed=${formatDuration(elapsed)}`
      : `duration=${formatDuration(duration)}`;
    return `[${plan.mode}] ${record.id} [${record.category}] ${record.state} ${suffix} | ${counts.completed}/${counts.total} (${counts.percentage.toFixed(0)}%)`
      + ` | success=${counts.success} fail=${counts.fail} blocked=${counts.blocked} running=${counts.running} pending=${counts.pending}`;
  };

  const emit = (record, details = {}) => {
    const line = lineFor(record, details);
    if (interactive) {
      const padded = line.padEnd(lastInteractiveLength, " ");
      lastInteractiveLength = line.length;
      write(`\r${padded}`);
    } else {
      log(`[${new Date().toISOString()}] ${line}`);
    }
  };

  log(`[${plan.mode}] START candidate=${candidateSha} scope=${plan.candidateScope} controls=${records.size} maxParallel=${maxParallel}`);
  for (const record of records.values()) emit(record);

  return {
    records,
    snapshot,
    update(check, state, details = {}) {
      const record = records.get(check.id);
      if (!record) return;
      record.state = state;
      for (const value of [details.elapsedSeconds, details.durationSeconds]) {
        if (Number.isFinite(Number(value))) {
          record.durationSeconds = Math.max(record.durationSeconds, Number(value), 0);
        }
      }
      if (typeof details.diagnostic === "string") record.diagnostic = details.diagnostic;
      if (typeof details.failureKind === "string") record.failureKind = details.failureKind;
      if (typeof details.candidateScope === "string") record.candidateScope = details.candidateScope;
      if (typeof details.configurationFingerprint === "string") record.configurationFingerprint = details.configurationFingerprint;
      emit(record, details);
    },
    heartbeat(check, elapsedSeconds) {
      const record = records.get(check.id);
      if (!record || record.state !== "RUNNING") return;
      const monotoneElapsed = Number.isFinite(Number(elapsedSeconds))
        ? Math.max(record.durationSeconds, Number(elapsedSeconds), 0)
        : record.durationSeconds;
      record.durationSeconds = monotoneElapsed;
      if (interactive) emit(record, { elapsedSeconds: monotoneElapsed });
      else log(`[${new Date().toISOString()}] [${plan.mode}] Toujours actif — ${record.label} — ${formatDuration(monotoneElapsed)} écoulées`);
    },
    finishInteractive() {
      if (interactive) write("\n");
    },
  };
}

function resourcesConflict(left, right) {
  const leftResources = new Set(left.resources ?? []);
  return (right.resources ?? []).some((resource) => leftResources.has(resource));
}

function canStartCheck(check, activeChecks) {
  if (activeChecks.length === 0) return true;
  if (check.parallelizable === false) return false;
  return activeChecks.every((active) => active.parallelizable !== false && !resourcesConflict(active, check));
}

function getDependencyState(check, states) {
  const dependencies = check.dependencies ?? [];
  if (dependencies.some((id) => ["FAIL", "BLOCKED", "NOT_RUN"].includes(states.get(id)))) return "BLOCKED";
  if (dependencies.some((id) => !isTerminalState(states.get(id)))) return "PENDING";
  return "READY";
}

async function settleScheduledCheck({ check, result, shouldNormalize, normalizeResult, results, states, onResult }) {
  const effectiveResult = shouldNormalize && normalizeResult ? await normalizeResult(check, result) : result;
  const classification = classifyValidationResult(effectiveResult);
  const normalizedResult = {
    ...effectiveResult,
    state: classification.state,
    controlStatus: classification.controlStatus,
    failureKind: classification.failureKind ?? effectiveResult.failureKind ?? null,
  };
  results.set(check.id, normalizedResult);
  states.set(check.id, classification.state);
  onResult?.(check, normalizedResult, classification.state);
}

async function startPendingChecks({ checks, states, active, maxParallel, timedOut, getDecision, onStart,
  executeCheck, results, onResult }) {
  for (const check of checks) {
    if (states.get(check.id) !== "PENDING" || active.size >= maxParallel || timedOut) continue;
    const dependency = getDependencyState(check, states);
    if (dependency === "BLOCKED") {
      await settleScheduledCheck({ check, result: { status: "BLOCKED", reason: "dépendance non réussie" }, results, states, onResult });
      continue;
    }
    if (dependency !== "READY" || !canStartCheck(check, [...active.values()].map((entry) => entry.check))) continue;
    const decision = getDecision(check);
    if (decision.decision === "skip") {
      await settleScheduledCheck({ check, result: { status: "NOT_RUN", reason: decision.status }, results, states, onResult });
      continue;
    }
    states.set(check.id, "RUNNING");
    const checkStartedAt = performance.now();
    onStart?.(check, { startedAt: checkStartedAt, elapsedSeconds: 0 });
    const promise = Promise.resolve()
      .then(() => executeCheck(check, decision.remainingSeconds))
      .then((result) => ({ check, result }))
      .catch((error) => ({ check, result: { status: "FAIL", exitCode: null, error, output: String(error) } }));
    active.set(check.id, { check, promise });
  }
}

export async function runChecksWithScheduler({
  checks,
  maxParallel = 2,
  initialStates = new Map(),
  executeCheck,
  getDecision,
  onStart,
  onResult,
  normalizeResult,
} = {}) {
  if (!Number.isInteger(maxParallel) || maxParallel < 1) {
    throw new Error(`--max-parallel doit être un entier positif (reçu: ${maxParallel})`);
  }
  const states = new Map(initialStates);
  for (const check of checks) {
    if (!states.has(check.id)) states.set(check.id, "PENDING");
  }
  const results = new Map();
  const active = new Map();
  let timedOut = false;

  while (active.size > 0 || [...states.values()].some((state) => state === "PENDING")) {
    await startPendingChecks({ checks, states, active, maxParallel, timedOut, getDecision, onStart,
      executeCheck, results, onResult });

    if (active.size === 0) {
      const pending = checks.filter((check) => states.get(check.id) === "PENDING");
      for (const check of pending) {
        await settleScheduledCheck({
          check,
          result: { status: "BLOCKED", reason: "dépendances cycliques ou ordonnanceur bloqué" },
          results,
          states,
          onResult,
        });
      }
      break;
    }

    const settled = await Promise.race([...active.values()].map((entry) => entry.promise));
    active.delete(settled.check.id);
    await settleScheduledCheck({
      check: settled.check, result: settled.result, shouldNormalize: true, normalizeResult, results, states, onResult,
    });
    if (settled.result.status === "TIME_BUDGET_EXCEEDED") {
      timedOut = true;
      for (const check of checks) {
        if (states.get(check.id) === "PENDING") {
          await settleScheduledCheck({ check, result: { status: "NOT_RUN", reason: "NOT_RUN_TIME_BUDGET" }, results, states, onResult });
        }
      }
    }
  }

  while (active.size > 0) {
    const settled = await Promise.race([...active.values()].map((entry) => entry.promise));
    active.delete(settled.check.id);
    await settleScheduledCheck({
      check: settled.check, result: settled.result, shouldNormalize: true, normalizeResult, results, states, onResult,
    });
  }
  return { states, results, timedOut };
}

export function printReport({
  plan,
  elapsedSeconds,
  candidateFingerprint,
  passed,
  failed,
  blocked,
  notRun,
  timedOut,
  reused,
  preexisting,
  cleanupError,
  records = [],
  log = console.log,
}) {
  log(`\nVALIDATION_MODE: ${plan.mode}`);
  log(`CANDIDATE_SCOPE: ${plan.candidateScope}`);
  log(`ELAPSED_SECONDS: ${elapsedSeconds.toFixed(1)}`);
  log(`TIME_BUDGET_SECONDS: ${plan.budgetSeconds ?? "none"}`);
  log("CHECKS_PASSED:");
  for (const value of passed) log(`- ${value}`);
  log("CHECKS_REUSED:");
  for (const value of reused) {
    log(`- ${value.id}: ALREADY_PROVEN (${value.reason})`);
    log(`  REUSED_EVIDENCE_SOURCE: validation-evidence/${candidateFingerprint}`);
  }
  log("CHECKS_PREEXISTING_PARALLEL_FAILURE:");
  for (const value of preexisting) log(`- ${value}`);
  log("CHECKS_FAILED:");
  for (const value of failed) log(`- ${value}`);
  log("CHECKS_BLOCKED:");
  for (const value of blocked) log(`- ${value}`);
  log("CHECKS_NOT_RUN:");
  for (const value of notRun) log(`- ${value.id}\n  reason: ${value.reason}`);
  log("CHECKS_DEDUPLICATED:");
  for (const value of plan.deduplicated) log(`- ${value.id}: ${value.status} (${value.reason})`);
  log("CHECK_DURATIONS_DESC:");
  for (const record of [...records].sort((left, right) => right.durationSeconds - left.durationSeconds)) {
    log(`- ${record.id} [${record.category}] ${record.state} ${record.durationSeconds.toFixed(1)}s`);
  }
  log(`TOTAL_DURATION_SECONDS: ${elapsedSeconds.toFixed(1)}`);
  if (timedOut) log("TIME_BUDGET_EXCEEDED: yes");
  if (cleanupError) log(`CLEANUP_FAILED: ${cleanupError.message}`);
  const verdict = timedOut || failed.length > 0 || blocked.length > 0 || preexisting.length > 0 || cleanupError
    ? "FAIL"
    : notRun.length > 0
      ? "INCOMPLETE"
      : "PASS";
  log(`VERDICT: ${verdict}`);
  return verdict;
}
