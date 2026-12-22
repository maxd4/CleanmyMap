#!/usr/bin/env node

import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import {
  acquireFullValidationLock,
  cleanupValidationEvidence,
  createCandidateFingerprint,
  createValidationEvidenceKey,
  getCandidateTreeSha,
  getCandidateSha,
  readDevelopmentValidationEvidence,
  writeFullValidationEvidence,
  writeDeployValidationEvidence,
  writeDevelopmentValidationEvidence,
  verifyDynamicCandidateMaterialization,
} from "./validation-evidence.mjs";
import { inspectVercelCandidateDeployment, resolveDeployCandidate } from "./deploy-validation.mjs";
import { acquirePublicationFinalizationLock } from "./publication-finalization-lock.mjs";
import { gitExecutable } from "./git-executable.mjs";
import { prepareHeavyArtifactBudget } from "../dev/artifacts-lifecycle.mjs";
import {
  assertCandidateFilesStable,
  assertWorktreeCandidateStable,
  captureWorktreeCandidate,
  commitCandidate,
  makeCandidateRevalidationError,
  publishMain,
} from "./publish-main.mjs";
import {
  classifyValidationFailure,
  createModeValidationPlan,
  getBudgetDecision,
} from "./validation-modes.mjs";
import {
  resolveValidationCommand,
  runCommandWithTimeout,
} from "./validation-process.mjs";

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

function readDeploymentProof(proofPath) {
  if (!proofPath) return null;
  try {
    return JSON.parse(fs.readFileSync(proofPath, "utf8"));
  } catch (error) {
    throw new Error(`DEPLOY publication proof could not be read: ${error instanceof Error ? error.message : String(error)}`);
  }
}

function runPendingReleaseGate({ repositoryRoot, candidateSha, publicationBaseSha, target = "production" }) {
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

export function classifyValidationResult(result = {}) {
  const controlStatus = result.output?.match(CONTROL_STATUS_PATTERN)?.[1];
  const state = controlStatus || result.status === "BLOCKED"
    ? "BLOCKED"
    : result.status === "PASS"
      ? "PASS"
      : result.status === "NOT_RUN"
        ? "NOT_RUN"
        : "FAIL";
  return { state, controlStatus };
}

function createProgressReporter({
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
    return `[${plan.mode}] ${record.id} [${record.category}] ${record.state} ${suffix} | ${counts.completed}/${counts.total} (${counts.percentage.toFixed(0)}%) | success=${counts.success} fail=${counts.fail} blocked=${counts.blocked} running=${counts.running} pending=${counts.pending}`;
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

export async function runChecksWithScheduler({
  checks,
  maxParallel = 2,
  initialStates = new Map(),
  executeCheck,
  getDecision,
  onStart,
  onResult,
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

  const dependencyState = (check) => {
    const dependencies = check.dependencies ?? [];
    if (dependencies.some((id) => states.get(id) === "FAIL" || states.get(id) === "BLOCKED" || states.get(id) === "NOT_RUN")) {
      return "BLOCKED";
    }
    if (dependencies.some((id) => !isTerminalState(states.get(id)))) return "PENDING";
    return "READY";
  };

  const settle = (check, result) => {
    const classification = classifyValidationResult(result);
    const normalizedResult = {
      ...result,
      state: classification.state,
      controlStatus: classification.controlStatus,
    };
    results.set(check.id, normalizedResult);
    states.set(check.id, classification.state);
    onResult?.(check, normalizedResult, classification.state);
  };

  while (active.size > 0 || [...states.values()].some((state) => state === "PENDING")) {
    for (const check of checks) {
      if (states.get(check.id) !== "PENDING" || active.size >= maxParallel || timedOut) continue;
      const dependency = dependencyState(check);
      if (dependency === "BLOCKED") {
        settle(check, { status: "BLOCKED", reason: "dépendance non réussie" });
        continue;
      }
      if (dependency !== "READY" || !canStartCheck(check, [...active.values()].map((entry) => entry.check))) continue;
      const decision = getDecision(check);
      if (decision.decision === "skip") {
        settle(check, { status: "NOT_RUN", reason: decision.status });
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

    if (active.size === 0) {
      const pending = checks.filter((check) => states.get(check.id) === "PENDING");
      for (const check of pending) settle(check, { status: "BLOCKED", reason: "dépendances cycliques ou ordonnanceur bloqué" });
      break;
    }

    const settled = await Promise.race([...active.values()].map((entry) => entry.promise));
    active.delete(settled.check.id);
    settle(settled.check, settled.result);
    if (settled.result.status === "TIME_BUDGET_EXCEEDED") {
      timedOut = true;
      for (const check of checks) {
        if (states.get(check.id) === "PENDING") settle(check, { status: "NOT_RUN", reason: "NOT_RUN_TIME_BUDGET" });
      }
    }
  }

  while (active.size > 0) {
    const settled = await Promise.race([...active.values()].map((entry) => entry.promise));
    active.delete(settled.check.id);
    settle(settled.check, settled.result);
  }
  return { states, results, timedOut };
}

function printReport({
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

async function runValidationModeAttempt(
  options = parseArgs(process.argv.slice(2)),
  runtime = {},
) {
  const repositoryRoot = runtime.repositoryRoot ?? process.cwd();
  if (String(options.mode).toUpperCase() === "DEPLOY" && process.env.CMM_ARTIFACT_BUDGET_PREFLIGHTED !== "1") {
    prepareHeavyArtifactBudget({ root: repositoryRoot, logger: runtime.log ?? console.log });
  }
  if (String(options.mode).toUpperCase() === "FULL") {
    const requestedBase = options.baseRef || "origin/main";
    try {
      const baseSha = execFileSync(gitExecutable(), ["rev-parse", "--verify", `${requestedBase}^{commit}`], {
        cwd: repositoryRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
      }).trim();
      execFileSync(gitExecutable(), ["merge-base", "--is-ancestor", baseSha, "HEAD"], { cwd: repositoryRoot, stdio: "ignore" });
      options = { ...options, baseRef: baseSha };
    } catch {
      throw new Error(`FULL validation requires a resolvable Git base reference: ${requestedBase}.`);
    }
  }
  if (options.autoPublish && options.mode !== "DEPLOY") {
    throw new Error("--auto-publish is only supported with --mode DEPLOY.");
  }
  let publicationCandidate = null;
  let previousIndexFile;
  let publicationIndexRestored = true;
  let releaseFullValidationLock = () => {};
  let releaseFinalizationLock = () => {};
  const previousArtifactBudgetPreflighted = process.env.CMM_ARTIFACT_BUDGET_PREFLIGHTED;
  let previousFinalizationToken;
  const restorePublicationIndex = () => {
    if (publicationIndexRestored) return;
    if (previousIndexFile === undefined) delete process.env.GIT_INDEX_FILE;
    else process.env.GIT_INDEX_FILE = previousIndexFile;
    publicationIndexRestored = true;
  };

  try {
    if (options.autoPublish) {
      previousIndexFile = process.env.GIT_INDEX_FILE;
      publicationCandidate = (runtime.captureCandidate ?? captureWorktreeCandidate)({
        repositoryRoot,
        candidateFiles: options.candidateFiles,
        candidatePatch: options.candidatePatchFile ? fs.readFileSync(path.resolve(repositoryRoot, options.candidatePatchFile), "utf8") : undefined,
        scope: options.commitMessage || "DEPLOY validated worktree candidate",
      });
      process.env.GIT_INDEX_FILE = publicationCandidate.indexPath;
      publicationIndexRestored = false;
    }
    const dynamicRequested = options.candidateScope === "DYNAMIC_CANDIDATE" || process.env.CMM_DYNAMIC_CANDIDATE_ROOT;
    const effectiveOptions = options.autoPublish
      ? { ...options, candidateScope: "STAGED" }
      : process.env.CMM_DYNAMIC_CANDIDATE_ROOT && options.candidateScope === "WORKTREE"
        ? { ...options, candidateScope: "DYNAMIC_CANDIDATE" }
        : options;
    if (dynamicRequested && (!process.env.CMM_DYNAMIC_CANDIDATE_ROOT || !process.env.CMM_CANONICAL_REPO_ROOT
      || process.env.CMM_VALIDATION_SCOPE !== "DYNAMIC_CANDIDATE" || !process.env.CMM_DYNAMIC_CANDIDATE_SHA)) {
      throw new Error("DYNAMIC_CANDIDATE_REQUIRES_VERIFIED_MATERIALIZATION");
    }
    const candidateContentRoot = effectiveOptions.candidateScope === "DYNAMIC_CANDIDATE"
      ? path.resolve(process.env.CMM_DYNAMIC_CANDIDATE_ROOT)
      : repositoryRoot;
    const provenanceRoot = effectiveOptions.candidateScope === "DYNAMIC_CANDIDATE"
      ? (process.env.CMM_CANONICAL_REPO_ROOT || repositoryRoot)
      : repositoryRoot;
    const candidateSha = getCandidateSha(candidateContentRoot);
    const dynamicCandidate = effectiveOptions.candidateScope === "DYNAMIC_CANDIDATE"
      ? verifyDynamicCandidateMaterialization({
        repositoryRoot: provenanceRoot,
        candidateRoot: candidateContentRoot,
        candidateSha,
      })
      : null;
    if (effectiveOptions.candidateScope === "DYNAMIC_CANDIDATE"
      && (!dynamicCandidate?.verified || process.env.CMM_DYNAMIC_CANDIDATE_SHA !== candidateSha)) {
      throw new Error(dynamicCandidate?.reason ?? "DYNAMIC_CANDIDATE_SHA_MISMATCH");
    }
    const deploymentProof = effectiveOptions.mode === "DEPLOY"
      ? readDeploymentProof(options.deploymentProofPath)
      : null;
    const deployScope = effectiveOptions.mode === "DEPLOY"
      ? await resolveDeployCandidate({
        repositoryRoot: provenanceRoot,
        candidateSha,
        baseRef: options.baseRef,
        deploymentReference: options.deploymentReferenceSha ? { sha: options.deploymentReferenceSha } : null,
        deploymentProof,
        bootstrapUnverifiedProduction: options.bootstrapUnverifiedProduction,
        validateWebInventory: options.validateWebInventory,
        candidateTreeSha: publicationCandidate?.candidateTreeSha ?? dynamicCandidate?.candidateTreeSha,
        candidateScope: effectiveOptions.candidateScope,
        allowDirtyCandidate: Boolean(publicationCandidate),
        allowUnpublishedCandidate: Boolean(publicationCandidate),
        allowedDirtyFiles: [options.deploymentProofPath, options.candidatePatchFile].filter(Boolean),
        vercelClient: runtime.vercelClient,
      })
      : null;
    const changedFiles = effectiveOptions.mode === "DEPLOY"
      ? deployScope?.changedFiles ?? []
      : effectiveOptions.changedFiles.length > 0
        ? effectiveOptions.changedFiles
        : getCandidateFiles(effectiveOptions.candidateScope, candidateContentRoot);
    const validationFiles = effectiveOptions.mode === "DEPLOY"
      ? deployScope?.validationFiles ?? changedFiles
      : changedFiles;
    const plan = createModeValidationPlan({
      ...effectiveOptions,
      candidateSha,
      changedFiles: validationFiles,
      baseRef: deployScope?.baseRef || options.baseRef || options.deploymentReferenceSha || "origin/main",
      publicationReference: deployScope?.publicationReference
        ?? (options.deploymentReferenceSha ? { sha: options.deploymentReferenceSha } : null),
      bootstrapUnverifiedProduction: deployScope?.bootstrapProductionReference === true,
      validateWebInventory: deployScope?.validationScope === "WEB_INVENTORY",
      deploymentUrl: options.deploymentUrl,
      deploymentId: options.deploymentId,
      publicationProofPath: options.deploymentProofPath,
      dependencyGraphChanged: deployScope?.dependencyGraphChanged,
      candidateTreeSha: publicationCandidate?.candidateTreeSha ?? dynamicCandidate?.candidateTreeSha,
      allowDirtyCandidate: Boolean(publicationCandidate),
    });
    const candidateFingerprint = createCandidateFingerprint({
      repositoryRoot: candidateContentRoot,
      candidateScope: plan.candidateScope,
      changedFiles: validationFiles,
      candidateSha,
      freezeCandidateFiles: plan.mode === "FULL",
    });
    releaseFullValidationLock = plan.mode === "FULL"
      ? acquireFullValidationLock({ repositoryRoot, candidateSha })
      : () => {};
    if (plan.mode === "FULL" && process.env.CMM_ARTIFACT_BUDGET_PREFLIGHTED !== "1") {
      prepareHeavyArtifactBudget({ root: repositoryRoot, logger: runtime.log ?? console.log });
      process.env.CMM_ARTIFACT_BUDGET_PREFLIGHTED = "1";
    }
    const developmentEvidence = plan.mode === "FULL"
      ? readDevelopmentValidationEvidence({ repositoryRoot, candidateFingerprint })
      : new Map();
    const developmentEvidenceEntries = plan.mode === "DEVELOPMENT"
      ? readDevelopmentValidationEvidence({ repositoryRoot, candidateFingerprint })
      : new Map();
    const startedAt = performance.now();
    const maxParallel = options.maxParallel ?? 2;
    if (!Number.isInteger(maxParallel) || maxParallel < 1) {
      throw new Error(`--max-parallel doit être un entier positif (reçu: ${maxParallel})`);
    }
    const log = runtime.log ?? console.log;
    const progress = createProgressReporter({
      plan,
      candidateSha,
      maxParallel,
      log,
      write: runtime.write,
      interactive: runtime.interactive,
    });
    const passed = [];
    const failed = [];
    const blocked = [];
    const notRun = [];
    const reused = [];
    const preexisting = [];
    let timedOut = false;
    let cleanupError;
    const executeCheck = runtime.runCheck ?? runCheck;

    try {
      const evidenceKeys = new Map();
      for (const check of plan.checks) {
        const evidenceKey = createValidationEvidenceKey({
          candidateFingerprint,
          check,
          candidateScope: plan.candidateScope,
          configuration: check.evidenceConfiguration,
        });
        evidenceKeys.set(check.id, evidenceKey);
        if (plan.mode === "FULL" && developmentEvidence.has(evidenceKey)) {
          reused.push({ id: check.id, reason: "preuve DEVELOPMENT du même candidat et de la même commande" });
          progress.update(check, "REUSED", { durationSeconds: 0 });
        }
      }

      const schedulerChecks = plan.checks.filter((check) => !reused.some((entry) => entry.id === check.id));
      const schedulerResult = await runChecksWithScheduler({
        checks: schedulerChecks,
        maxParallel,
        initialStates: new Map(reused.map((entry) => [entry.id, "REUSED"])),
        getDecision: (check) => getBudgetDecision({
          elapsedSeconds: (performance.now() - startedAt) / 1000,
          estimatedSeconds: check.estimatedSeconds,
          budgetSeconds: plan.budgetSeconds,
        }),
        onStart: (check, timing) => progress.update(check, "RUNNING", { elapsedSeconds: timing.elapsedSeconds }),
        executeCheck: (check, remainingSeconds) => executeCheck(
          check,
          remainingSeconds,
          repositoryRoot,
          {
            heartbeatMs: runtime.heartbeatMs ?? 15_000,
            env: process.env,
            onHeartbeat: (elapsedSeconds) => progress.heartbeat(check, elapsedSeconds),
          },
        ),
        onResult: (check, result, state) => {
          const durationSeconds = Number(result.elapsedSeconds ?? 0);
          progress.update(check, state, { durationSeconds });
          if (state === "PASS") {
            passed.push(check.id);
            if (plan.mode === "DEVELOPMENT") {
              developmentEvidenceEntries.set(evidenceKeys.get(check.id), {
                checkId: check.id,
                command: check.command,
                passedAt: new Date().toISOString(),
              });
              writeDevelopmentValidationEvidence({
                repositoryRoot,
                candidateFingerprint,
                entries: developmentEvidenceEntries,
              });
            }
            return;
          }
          if (result.status === "TIME_BUDGET_EXCEEDED") {
            timedOut = true;
            failed.push(`${check.id}: TIME_BUDGET_EXCEEDED`);
            return;
          }
          if (result.status === "NOT_RUN") {
            notRun.push({ id: check.id, reason: result.reason ?? "NOT_RUN" });
            return;
          }
          if (state === "BLOCKED") {
            blocked.push(`${check.id}: ${result.controlStatus ?? result.reason ?? "BLOCKED_DECISION"}`);
            return;
          }
          const classification = classifyValidationFailure({
            candidateChangedFiles: changedFiles,
            failureFiles: result.failureFiles ?? [],
            preexistingProof: result.preexistingProof ?? check.preexistingProof,
          });
          if (classification === "PREEXISTING_PARALLEL_FAILURE") {
            preexisting.push(`${check.id}: ${classification}`);
          } else {
            failed.push(`${check.id}: exit ${result.exitCode ?? 1}`);
          }
        },
      });
      timedOut ||= schedulerResult.timedOut;
    } finally {
      if (plan.mode === "FULL") {
        try {
          cleanupValidationEvidence({ repositoryRoot, candidateFingerprint });
        } catch (error) {
          cleanupError = error instanceof Error ? error : new Error(String(error));
        }
      }
    }

    const elapsedSeconds = (performance.now() - startedAt) / 1000;
    const completionSha = getCandidateSha(candidateContentRoot);
    if (plan.mode === "DEPLOY" && options.autoPublish && publicationCandidate && completionSha !== publicationCandidate.baseSha) {
      assertCandidateFilesStable(publicationCandidate);
      throw makeCandidateRevalidationError(
        repositoryRoot,
        publicationCandidate.baseSha,
        completionSha,
        publicationCandidate.candidateFiles,
        "during deployment validation",
      );
    }
    const completionDynamicCandidate = effectiveOptions.candidateScope === "DYNAMIC_CANDIDATE"
      ? verifyDynamicCandidateMaterialization({
        repositoryRoot: provenanceRoot,
        candidateRoot: candidateContentRoot,
        candidateSha: completionSha,
      })
      : null;
    const completionDeployScope = plan.mode === "DEPLOY"
      ? await resolveDeployCandidate({
        repositoryRoot: provenanceRoot,
        candidateSha: completionSha,
        baseRef: options.baseRef,
        deploymentReference: options.deploymentReferenceSha ? { sha: options.deploymentReferenceSha } : null,
        deploymentProof,
        validateWebInventory: options.validateWebInventory,
        candidateTreeSha: publicationCandidate?.candidateTreeSha ?? dynamicCandidate?.candidateTreeSha,
        candidateScope: effectiveOptions.candidateScope,
        allowDirtyCandidate: Boolean(publicationCandidate),
        allowUnpublishedCandidate: Boolean(publicationCandidate),
        allowedDirtyFiles: [options.deploymentProofPath, options.candidatePatchFile].filter(Boolean),
        vercelClient: runtime.vercelClient,
      })
      : null;
    const completionChangedFiles = plan.mode === "FULL"
      ? changedFiles
      : plan.mode === "DEPLOY"
        ? completionDeployScope?.changedFiles ?? []
        : [];
    const completionFingerprint = plan.mode === "FULL" || plan.mode === "DEPLOY"
      ? createCandidateFingerprint({
        repositoryRoot: candidateContentRoot,
        candidateScope: plan.candidateScope,
        changedFiles: plan.mode === "DEPLOY"
          ? completionDeployScope?.validationFiles ?? completionChangedFiles
          : completionChangedFiles,
        candidateSha,
        freezeCandidateFiles: plan.mode === "FULL",
      })
      : undefined;
    const worktreeStable = publicationCandidate
      ? (() => {
        try {
          return assertWorktreeCandidateStable(publicationCandidate);
        } catch {
          return false;
        }
      })()
      : true;
    const dynamicStable = effectiveOptions.candidateScope !== "DYNAMIC_CANDIDATE"
      || (completionDynamicCandidate?.verified === true
        && completionDynamicCandidate.candidateSha === dynamicCandidate?.candidateSha
        && completionDynamicCandidate.candidateTreeSha === dynamicCandidate?.candidateTreeSha);
    const checkoutStable = plan.mode === "FULL"
      ? completionSha === candidateSha && completionFingerprint === candidateFingerprint && dynamicStable
      : plan.mode === "DEPLOY"
        ? Boolean(
          deployScope?.valid
            && completionDeployScope?.valid
            && completionDeployScope.baseSha === deployScope.baseSha
            && completionDeployScope.productionBaseSha === deployScope.productionBaseSha
            && completionDeployScope.publicationBaseSha === deployScope.publicationBaseSha
            && completionDeployScope.publicationReference?.sha === deployScope.publicationReference?.sha
            && completionDeployScope.validationScope === deployScope.validationScope
            && JSON.stringify(completionDeployScope.validationFiles) === JSON.stringify(deployScope.validationFiles)
            && completionSha === candidateSha
            && completionFingerprint === candidateFingerprint
            && dynamicStable
            && worktreeStable,
        )
        : true;
    if (plan.mode === "DEPLOY" && !deployScope?.valid) {
      failed.push(`deploy-candidate: ${deployScope?.reason ?? "DEPLOY_SCOPE_NOT_ESTABLISHED"}`);
    }
    let vercelDeploymentInspection = null;
    if (plan.mode === "DEPLOY" && options.deploymentId) {
      const deploymentResult = await inspectVercelCandidateDeployment({
        repositoryRoot: provenanceRoot,
        deploymentId: options.deploymentId,
        candidateSha: completionSha,
        expectedTarget: "production",
      });
      vercelDeploymentInspection = deploymentResult.inspection ?? null;
      if (!deploymentResult.valid) failed.push(`vercel-deployment-provenance: ${deploymentResult.reason}`);
    }
    if (effectiveOptions.candidateScope === "DYNAMIC_CANDIDATE" && !dynamicStable) {
      failed.push("candidate: DYNAMIC_CANDIDATE_CHANGED_DURING_VALIDATION");
    }
    if (plan.mode === "DEPLOY" && !checkoutStable) failed.push("candidate: CHECKOUT_CHANGED");
    if (plan.mode === "FULL" && !checkoutStable) failed.push("candidate: CHECKOUT_CHANGED");
    const verdict = printReport({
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
      records: [...progress.records.values()],
      log,
    });
    progress.finishInteractive();
    if (plan.mode === "DEPLOY" && options.autoPublish) {
      log(`CANDIDATE_SHA: ${candidateSha}`);
      log(`DEPLOY_ATTESTATION: ${checkoutStable ? "ATTESTED_WORKTREE_CANDIDATE" : "NOT_ATTESTED_CHECKOUT_CHANGED"}`);
      log(`RELEASE_READY: ${verdict === "PASS" ? "PENDING_PUBLICATION" : "NO"}`);
      if (verdict !== "PASS") return verdict === "INCOMPLETE" ? 2 : 1;

      publicationCandidate.evidence = [{
        kind: "validation-run",
        mode: plan.mode,
        verdict,
        candidateSha: completionSha,
        candidateTreeSha: publicationCandidate.candidateTreeSha,
        completedAt: new Date().toISOString(),
      }];

      previousFinalizationToken = process.env.CMM_FINALIZATION_LOCK_TOKEN;
      const finalizationLock = acquirePublicationFinalizationLock({ repositoryRoot, candidateSha });
      process.env.CMM_FINALIZATION_LOCK_TOKEN = finalizationLock.token;
      releaseFinalizationLock = () => {
        try {
          if (!finalizationLock.nested) finalizationLock.release();
        } finally {
          if (previousFinalizationToken === undefined) delete process.env.CMM_FINALIZATION_LOCK_TOKEN;
          else process.env.CMM_FINALIZATION_LOCK_TOKEN = previousFinalizationToken;
        }
      };
      restorePublicationIndex();
      try {
        const committed = await (runtime.commitCandidate ?? commitCandidate)({
          repositoryRoot,
          candidate: publicationCandidate,
          commitMessage: options.commitMessage,
          runPreCommit: runtime.runPreCommit ?? true,
        });
        const finalScope = await resolveDeployCandidate({
          repositoryRoot,
          candidateSha: committed.commitSha,
          baseRef: deployScope.baseRef,
          deploymentReference: options.deploymentReferenceSha ? { sha: options.deploymentReferenceSha } : null,
          deploymentProof,
          allowDirtyCandidate: true,
          allowUnpublishedCandidate: true,
          allowedDirtyFiles: [options.deploymentProofPath, options.candidatePatchFile].filter(Boolean),
          vercelClient: runtime.vercelClient,
        });
        const finalTreeSha = getCandidateTreeSha(repositoryRoot, committed.commitSha);
        if (!finalScope.valid
          || finalScope.productionBaseSha !== deployScope.productionBaseSha
          || finalScope.publicationBaseSha !== deployScope.publicationBaseSha
          || finalTreeSha !== publicationCandidate.candidateTreeSha) {
          throw new Error(
            `DEPLOY_PUBLICATION_FINAL_CANDIDATE_INVALID: scope=${finalScope.reason}; tree=${finalTreeSha}.`,
          );
        }
        const finalPlan = { ...plan, candidateScope: "WORKTREE" };
        const finalFingerprint = createCandidateFingerprint({
          repositoryRoot,
          candidateScope: "WORKTREE",
          changedFiles: finalScope.changedFiles,
          validationFiles: finalScope.validationFiles,
          validationScope: finalScope.validationScope,
          candidateSha: committed.commitSha,
        });
        writeDeployValidationEvidence({
          repositoryRoot,
          candidateSha: committed.commitSha,
          completionSha: committed.commitSha,
          candidateTreeSha: finalTreeSha,
          completionTreeSha: finalTreeSha,
          completionFingerprint: finalFingerprint,
          candidateFingerprint: finalFingerprint,
          plan: finalPlan,
          baseRef: finalScope.baseRef,
          baseSha: finalScope.baseSha,
          productionBaseSha: finalScope.productionBaseSha,
          publicationBaseSha: finalScope.publicationBaseSha,
          publicationReference: finalScope.publicationReference,
          dependencyGraphChanged: Boolean(finalScope.dependencyGraphChanged),
          changedFiles: finalScope.changedFiles,
          validationFiles: finalScope.validationFiles,
          validationScope: finalScope.validationScope,
          scopeEstablished: true,
          passed,
          failed: [],
          blocked: [],
          notRun: [],
          reused,
          preexisting: [],
          verdict: "PASS",
        });
        const releaseGate = runtime.releaseGate ?? runPendingReleaseGate;
        await releaseGate({
          repositoryRoot,
          candidateSha: committed.commitSha,
          publicationBaseSha: finalScope.publicationBaseSha,
          target: "production",
        });
        const publishedSha = await (runtime.publishMain ?? publishMain)({
          expectedRemoteSha: finalScope.publicationBaseSha,
          expectedCandidateSha: committed.commitSha,
          attributedCandidateSha: committed.commitSha,
          attributedCommitShas: [committed.commitSha],
        });
        if (publishedSha !== committed.commitSha) {
          throw new Error(`DEPLOY_PUBLICATION_CANDIDATE_MISMATCH: expected ${committed.commitSha}, received ${publishedSha}.`);
        }
        log(`PUBLISHED_MAIN_SHA: ${publishedSha}`);
        log(`PUBLISHED_TREE_SHA: ${finalTreeSha}`);
        return 0;
      } catch (error) {
        if (error?.code === "DEPLOY_PUBLICATION_PARENT_ADVANCED_REVALIDATE") throw error;
        log(`DEPLOY_PUBLICATION_BLOCKED: ${error instanceof Error ? error.message : String(error)}`);
        return 1;
      }
    }
    if (plan.mode === "FULL") {
      writeFullValidationEvidence({
        repositoryRoot: provenanceRoot,
        candidateSha,
        completionSha,
        completionFingerprint,
        candidateFingerprint,
        plan,
        baseSha: options.baseRef,
        passed,
        failed,
        blocked,
        notRun,
        reused,
        preexisting,
        verdict,
      });
      log(`CANDIDATE_SHA: ${candidateSha}`);
      if (completionSha !== candidateSha) log(`HEAD_AT_COMPLETION: ${completionSha}`);
      if (completionFingerprint !== candidateFingerprint) log("CHECKOUT_AT_COMPLETION: CHANGED");
      log(`FULL_ATTESTATION: ${checkoutStable ? "ATTESTED_CANDIDATE" : "NOT_ATTESTED_CHECKOUT_CHANGED"}`);
      log(`RELEASE_READY: ${verdict === "PASS" && candidateSha !== "NO_GIT_HEAD" && checkoutStable ? "YES" : "NO"}`);
    } else if (plan.mode === "DEPLOY") {
      writeDeployValidationEvidence({
        repositoryRoot: provenanceRoot,
        candidateSha,
        completionSha,
        candidateTreeSha: getCandidateTreeSha(provenanceRoot, candidateSha),
        completionTreeSha: getCandidateTreeSha(provenanceRoot, completionSha),
        completionFingerprint,
        candidateFingerprint,
        plan,
        baseRef: deployScope?.baseRef ?? options.baseRef,
        baseSha: deployScope?.baseSha ?? "",
        productionBaseSha: deployScope?.productionBaseSha ?? deployScope?.baseSha ?? "",
        publicationBaseSha: deployScope?.publicationBaseSha ?? "",
        publicationReference: deployScope?.publicationReference ?? null,
        baselineMode: deployScope?.bootstrapProductionReference ? "BOOTSTRAP_UNVERIFIED_PRODUCTION" : "VERIFIED_PRODUCTION",
        dependencyGraphChanged: Boolean(deployScope?.dependencyGraphChanged),
        changedFiles,
        validationFiles: deployScope?.validationFiles ?? changedFiles,
        validationScope: deployScope?.validationScope ?? "DIFF",
        scopeEstablished: Boolean(deployScope?.valid),
        passed,
        failed,
        blocked,
        notRun,
        reused,
        preexisting,
        verdict,
        dynamicCandidate: dynamicStable ? dynamicCandidate : null,
        deploymentUrl: options.deploymentUrl,
        deploymentId: options.deploymentId,
        vercelDeploymentInspection,
      });
      log(`CANDIDATE_SHA: ${candidateSha}`);
      log(`DEPLOY_ATTESTATION: ${checkoutStable ? "ATTESTED_CANDIDATE" : "NOT_ATTESTED_CHECKOUT_CHANGED"}`);
      log(`RELEASE_READY: ${verdict === "PASS" && candidateSha !== "NO_GIT_HEAD" && checkoutStable ? "YES" : "NO"}`);
    }
    return verdict === "PASS" ? 0 : verdict === "INCOMPLETE" ? 2 : 1;
  } finally {
    releaseFinalizationLock();
    releaseFullValidationLock();
    if (previousArtifactBudgetPreflighted === undefined) delete process.env.CMM_ARTIFACT_BUDGET_PREFLIGHTED;
    else process.env.CMM_ARTIFACT_BUDGET_PREFLIGHTED = previousArtifactBudgetPreflighted;
    restorePublicationIndex();
    publicationCandidate?.cleanup?.();
  }
}

export async function runValidationMode(options = parseArgs(process.argv.slice(2)), runtime = {}) {
  const maximumCandidateRebuilds = 2;
  for (let rebuild = 0; ; rebuild += 1) {
    try {
      return await runValidationModeAttempt(options, runtime);
    } catch (error) {
      if (error?.code !== "DEPLOY_PUBLICATION_PARENT_ADVANCED_REVALIDATE") throw error;
      if (rebuild >= maximumCandidateRebuilds) {
        (runtime.log ?? console.log)(`DEPLOY_PUBLICATION_REVALIDATION_EXHAUSTED: ${error.message}`);
        return 1;
      }
      (runtime.log ?? console.log)(`DEPLOY_PUBLICATION_REVALIDATING: ${error.message}`);
    }
  }
}

if (process.argv[1] && process.argv[1].endsWith("run-validation-mode.mjs")) {
  process.exitCode = await runValidationMode();
}
