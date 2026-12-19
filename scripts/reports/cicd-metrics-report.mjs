#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { sqlProofKeyFromLog, sqlProofKeyFromTitle } from "../ci/sql-proof-obligations.mjs";

const DEFAULT_WINDOW_DAYS = 30;
const DEFAULT_GITHUB_LIMIT = 10;
const DEFAULT_CACHE_LOG_LIMIT = 8;
const DEFAULT_VERCEL_LIMIT = 10;
const DEFAULT_ENV_FILES = [".env", ".env.local"];
const INITIAL_ENV_KEYS = new Set(Object.keys(process.env));

function parseEnvValue(rawValue) {
  const value = rawValue.trim();
  if (!value) {
    return "";
  }

  const first = value[0];
  const last = value[value.length - 1];
  if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
    const inner = value.slice(1, -1);
    if (first === '"') {
      return inner
        .replace(/\\n/g, "\n")
        .replace(/\\r/g, "\r")
        .replace(/\\t/g, "\t")
        .replace(/\\"/g, '"')
        .replace(/\\\\/g, "\\");
    }
    return inner;
  }

  const hashIndex = value.indexOf(" #");
  return hashIndex >= 0 ? value.slice(0, hashIndex).trimEnd() : value;
}

function loadEnvFile(filePath) {
  if (!existsSync(filePath)) {
    return false;
  }

  const raw = readFileSync(filePath, "utf8");
  const lines = raw.split(/\r?\n/);

  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }

    const normalized = trimmed.startsWith("export ") ? trimmed.slice(7).trim() : trimmed;
    const equalsIndex = normalized.indexOf("=");
    if (equalsIndex <= 0) {
      continue;
    }

    const key = normalized.slice(0, equalsIndex).trim();
    if (!key || INITIAL_ENV_KEYS.has(key)) {
      continue;
    }

    const value = parseEnvValue(normalized.slice(equalsIndex + 1));
    process.env[key] = value;
  }

  return true;
}

function loadLocalEnvFiles() {
  const cwd = process.cwd();
  for (const fileName of DEFAULT_ENV_FILES) {
    loadEnvFile(path.join(cwd, fileName));
  }
}

loadLocalEnvFiles();

function parseArgs(argv) {
  const options = {
    windowDays: DEFAULT_WINDOW_DAYS,
    githubLimit: DEFAULT_GITHUB_LIMIT,
    cacheLogLimit: DEFAULT_CACHE_LOG_LIMIT,
    vercelLimit: DEFAULT_VERCEL_LIMIT,
    format: "markdown",
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = argv[index + 1];

    if (arg === "--days" && next) {
      options.windowDays = Number(next);
      index += 1;
      continue;
    }
    if (arg === "--github-limit" && next) {
      options.githubLimit = Number(next);
      index += 1;
      continue;
    }
    if (arg === "--cache-log-limit" && next) {
      options.cacheLogLimit = Number(next);
      index += 1;
      continue;
    }
    if (arg === "--vercel-limit" && next) {
      options.vercelLimit = Number(next);
      index += 1;
      continue;
    }
    if (arg === "--format" && next) {
      options.format = next;
      index += 1;
      continue;
    }
    if (arg === "--json") {
      options.format = "json";
    }
  }

  return options;
}

function runCommand(command, args, { allowFailure = false } = {}) {
  try {
    return execFileSync(command, args, {
      encoding: "utf8",
      maxBuffer: 80 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (error) {
    if (allowFailure) {
      return null;
    }
    const stderr = error?.stderr ? String(error.stderr) : "";
    throw new Error(
      `${command} ${args.join(" ")} failed${stderr ? `\n${stderr}` : ""}`,
    );
  }
}

function readRepoInfo() {
  const remote = runCommand("git", ["remote", "get-url", "origin"]).trim();
  const marker = Math.max(remote.toLowerCase().lastIndexOf("github.com:"), remote.toLowerCase().lastIndexOf("github.com/"));
  if (marker < 0) {
    throw new Error(`Unable to parse GitHub remote: ${remote}`);
  }
  let repositoryPath = remote.slice(marker + "github.com".length + 1);
  if (repositoryPath.toLowerCase().endsWith(".git")) repositoryPath = repositoryPath.slice(0, -4);
  const separator = repositoryPath.indexOf("/");
  if (separator < 1 || separator === repositoryPath.length - 1) throw new Error(`Unable to parse GitHub remote: ${remote}`);
  const owner = repositoryPath.slice(0, separator);
  const repo = repositoryPath.slice(separator + 1);
  return { owner, repo, fullName: `${owner}/${repo}` };
}

function readVercelProjectInfo() {
  const raw = readFileSync(path.join(process.cwd(), ".vercel", "project.json"), "utf8");
  const parsed = JSON.parse(raw);
  return {
    projectId: parsed.projectId,
    teamId: parsed.orgId,
  };
}

function formatDateTime(value) {
  if (!value) {
    return "n/a";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return String(value);
  }

  return date.toISOString().replace(".000Z", "Z");
}

function formatDurationMs(value) {
  if (value === null || value === undefined) {
    return "n/a";
  }

  const seconds = value / 1000;
  if (!Number.isFinite(seconds)) {
    return "n/a";
  }

  if (seconds < 60) {
    return `${seconds.toFixed(1)}s`;
  }

  const minutes = Math.floor(seconds / 60);
  const remainingSeconds = Math.round(seconds % 60);
  return `${minutes}m${String(remainingSeconds).padStart(2, "0")}s`;
}

export function escapeTableCell(value) {
  const normalized = value === null || value === undefined ? "n/a" : String(value);
  return normalized
    .replace(/\\/g, "\\\\")
    .replace(/\|/g, "\\|")
    .replace(/`/g, "\\`")
    .replace(/\r?\n/g, " ");
}

export function markdownTable(headers, rows) {
  const headerRow = `| ${headers.map(escapeTableCell).join(" | ")} |`;
  const separatorRow = `| ${headers.map(() => "---").join(" | ")} |`;
  const bodyRows = rows.map((row) => `| ${row.map(escapeTableCell).join(" | ")} |`);
  return [headerRow, separatorRow, ...bodyRows].join("\n");
}

function parseJsonCommand(command, args) {
  const output = runCommand(command, args);
  return JSON.parse(output);
}

function getGitHubRuns(repoFullName, workflowFile, limit) {
  const data = parseJsonCommand("gh", [
    "run",
    "list",
    "--repo",
    repoFullName,
    "--workflow",
    workflowFile,
    "--limit",
    String(limit),
    "--json",
    "databaseId,workflowName,conclusion,attempt,displayTitle,headBranch,createdAt,startedAt,updatedAt,status,url,headSha,event",
  ]);

  return Array.isArray(data) ? data : [];
}

function getGitHubRunJobs(repoFullName, runId) {
  const output = runCommand("gh", [
    "api",
    `repos/${repoFullName}/actions/runs/${runId}/jobs`,
    "--paginate", "--slurp",
  ], { allowFailure: true });
  if (!output) return null;
  try {
    const parsed = JSON.parse(output);
    return Array.isArray(parsed) && parsed.every((page) => Array.isArray(page?.jobs))
      ? parsed.flatMap((page) => page.jobs) : null;
  } catch {
    return null;
  }
}

export function classifyJobStepPhase(stepName) {
  const name = String(stepName ?? "");
  if (/(?:checkout|set up node|setup-node|cache|install|npm ci|verify node|docker network|start ephemeral|prepare)/i.test(name)) {
    return "preparation";
  }
  if (/(?:upload|stage|finalize|stop ephemeral|report|artifact|clean|summary)/i.test(name)) {
    return "closure";
  }
  return "validation";
}

export function separateQueueAndExecutionTimings(run, jobs = []) {
  const runCreatedAt = Date.parse(run?.createdAt ?? run?.created_at ?? "");
  const jobList = Array.isArray(jobs) ? jobs : [];
  if (jobList.length === 0) {
    return {
      workflowToFirstJobMs: null,
      concurrencyWaitMs: null,
      runnerQueueMs: null,
      executionMs: null,
      executionWallMs: null,
      phaseBreakdownMs: null,
      cancelledJobs: null,
    };
  }

  let firstJobCreatedAt = Infinity;
  let runnerQueueMs = null;
  let executionMs = null;
  let firstStart = Infinity;
  let lastEnd = -Infinity;
  let cancelledJobs = 0;
  let phaseBreakdownMs = null;

  for (const job of jobList) {
    if (job?.conclusion === "cancelled") cancelledJobs += 1;
    const jobCreated = Date.parse(job?.created_at ?? "");
    const jobStarted = Date.parse(job?.started_at ?? "");
    const jobCompleted = Date.parse(job?.completed_at ?? "");

    if (Number.isFinite(jobCreated)) {
      firstJobCreatedAt = Math.min(firstJobCreatedAt, jobCreated);
    }
    if (Number.isFinite(jobCreated) && Number.isFinite(jobStarted) && jobStarted >= jobCreated) {
      runnerQueueMs = (runnerQueueMs ?? 0) + jobStarted - jobCreated;
    }
    if (Number.isFinite(jobStarted) && Number.isFinite(jobCompleted) && jobCompleted >= jobStarted) {
      executionMs = (executionMs ?? 0) + jobCompleted - jobStarted;
      firstStart = Math.min(firstStart, jobStarted);
      lastEnd = Math.max(lastEnd, jobCompleted);
    }
    for (const step of job?.steps ?? []) {
      const stepStart = Date.parse(step?.started_at ?? "");
      const stepEnd = Date.parse(step?.completed_at ?? "");
      if (Number.isFinite(stepStart) && Number.isFinite(stepEnd) && stepEnd >= stepStart) {
        const phase = classifyJobStepPhase(step?.name);
        phaseBreakdownMs ??= { preparation: 0, validation: 0, closure: 0 };
        phaseBreakdownMs[phase] += stepEnd - stepStart;
      }
    }
  }

  const workflowToFirstJobMs = Number.isFinite(runCreatedAt) && Number.isFinite(firstJobCreatedAt) && firstJobCreatedAt >= runCreatedAt
    ? firstJobCreatedAt - runCreatedAt
    : null;

  return {
    workflowToFirstJobMs,
    concurrencyWaitMs: null,
    runnerQueueMs,
    executionMs,
    executionWallMs: Number.isFinite(firstStart) && Number.isFinite(lastEnd) ? lastEnd - firstStart : null,
    phaseBreakdownMs,
    cancelledJobs,
  };
}

export function detectRedundantRuns(runs = []) {
  const byWorkflowSha = new Map();
  for (const run of runs) {
    if (!run?.headSha) continue;
    const obligationKey = run.obligationKey ?? sqlProofKeyFromTitle(run.displayTitle);
    if (!obligationKey) continue;
    const key = `${run.workflowName ?? "unknown"}::${run.headSha}::${obligationKey}`;
    const list = byWorkflowSha.get(key) ?? [];
    list.push(run);
    byWorkflowSha.set(key, list);
  }
  const redundant = [];
  for (const group of byWorkflowSha.values()) {
    if (group.length <= 1) continue;
    const sorted = [...group].sort((a, b) => Date.parse(a.createdAt ?? 0) - Date.parse(b.createdAt ?? 0));
    const duplicateDurations = sorted.slice(1).map((r) => getDerivedRunDurationMs(r));
    redundant.push({
      workflow: sorted[0].workflowName ?? "unknown",
      headSha: sorted[0].headSha,
      count: sorted.length,
      events: sorted.map((r) => r.event ?? "unknown"),
      runIds: sorted.map((r) => String(r.databaseId ?? "")),
      conclusions: sorted.map((r) => r.conclusion ?? "pending"),
      duplicateDurationMs: duplicateDurations.every((duration) => duration !== null)
        ? duplicateDurations.reduce((sum, v) => sum + v, 0) : null,
    });
  }
  return redundant.sort((a, b) => b.count - a.count || b.duplicateDurationMs - a.duplicateDurationMs);
}

export function classifyRunFailure(conclusion, attempt = 1, sameWorkflowShaConclusions = []) {
  if (!conclusion) return "INCOMPLETE_OR_PENDING";
  if (conclusion === "success" || conclusion === "skipped" || conclusion === "neutral") return "PASS";
  if (conclusion === "cancelled") return "CANCELLED";
  if (conclusion === "timed_out" || conclusion === "startup_failure" || conclusion === "action_required") return "INFRA_OR_TIMEOUT";
  if (Number(attempt) > 1 || sameWorkflowShaConclusions.includes("success")) return "FLAKY_OR_INDETERMINATE";
  return "REGRESSION_OR_PERSISTENT_FAIL";
}

export function summarizeCicdReliability(runsWithJobs, { githubLimit = null } = {}) {
  const byJob = new Map();
  const shaConclusions = new Map();
  let retriedRuns = 0;
  let incompleteRuns = 0;

  const scopeKey = (entry, index) => `${entry.workflowName ?? "unknown"}::${entry.headSha ?? "unknown"}::${entry.obligationKey ?? sqlProofKeyFromTitle(entry.displayTitle) ?? `run-${entry.databaseId ?? index}`}`;
  for (const [index, entry] of runsWithJobs.entries()) {
    if (Number(entry.attempt ?? 1) > 1) retriedRuns += 1;
    if (!entry.conclusion) incompleteRuns += 1;
    const wfSha = scopeKey(entry, index);
    const list = shaConclusions.get(wfSha) ?? [];
    list.push(entry.conclusion ?? "pending");
    shaConclusions.set(wfSha, list);
  }

  const failureBreakdown = { CANCELLED: 0, INFRA_OR_TIMEOUT: 0, FLAKY_OR_INDETERMINATE: 0, REGRESSION_OR_PERSISTENT_FAIL: 0, INCOMPLETE_OR_PENDING: 0 };
  for (const [index, entry] of runsWithJobs.entries()) {
    const wfSha = scopeKey(entry, index);
    const cls = classifyRunFailure(entry.conclusion, entry.attempt, shaConclusions.get(wfSha) ?? []);
    if (cls !== "PASS") failureBreakdown[cls] = (failureBreakdown[cls] ?? 0) + 1;

    for (const job of entry.jobs ?? []) {
      const runnerOs = (job.labels ?? []).join(",") || "unknown";
      const key = `${entry.workflowName ?? "unknown"} :: ${job.name ?? "unknown"} :: ${runnerOs}`;
      const start = job.started_at ? Date.parse(job.started_at) : NaN;
      const end = job.completed_at ? Date.parse(job.completed_at) : NaN;
      const durationMs = Number.isFinite(start) && Number.isFinite(end) && end >= start ? end - start : null;
      const bucket = byJob.get(key) ?? {
        workflow: entry.workflowName ?? "unknown",
        job: job.name ?? "unknown",
        runnerOs,
        runs: 0,
        failures: 0,
        totalDurationMs: 0,
        measuredDurations: 0,
        maxDurationMs: 0,
      };
      bucket.runs += 1;
      if (job.conclusion && !["success", "skipped", "neutral"].includes(job.conclusion)) bucket.failures += 1;
      if (durationMs !== null) {
        bucket.totalDurationMs += durationMs;
        bucket.measuredDurations += 1;
        bucket.maxDurationMs = Math.max(bucket.maxDurationMs, durationMs);
      }
      byJob.set(key, bucket);
    }
  }

  const slowestJobs = [...byJob.values()]
    .filter((b) => b.measuredDurations > 0)
    .map((b) => ({
      workflow: b.workflow,
      job: b.job,
      runnerOs: b.runnerOs,
      runs: b.runs,
      avgDurationMs: Math.round(b.totalDurationMs / b.measuredDurations),
      maxDurationMs: b.maxDurationMs,
    }))
    .sort((a, b) => b.avgDurationMs - a.avgDurationMs)
    .slice(0, 15);

  const recurringFailures = [...byJob.values()]
    .filter((b) => b.failures > 0)
    .sort((a, b) => b.failures - a.failures || a.job.localeCompare(b.job))
    .slice(0, 15);

  const truncated = githubLimit !== null && runsWithJobs.length >= githubLimit;
  const jobsUnavailable = runsWithJobs.filter((r) => r.jobsAvailable === false || (r.jobs ?? []).length === 0).length;

  return {
    retriedRuns,
    incompleteRuns,
    failureBreakdown,
    slowestJobs,
    recurringFailures,
    apiCompleteness: {
      truncated,
      jobsUnavailableRuns: jobsUnavailable,
      note: truncated || jobsUnavailable > 0 ? "GitHub API response may be truncated/paginated or missing job details." : "complete within window",
    },
    comparabilityNote: "Durations and failure rates are only comparable across identical workflow, runner OS labels, and triggered scope.",
  };
}

export function analyzeCacheLog(stdout) {
  const lines = stdout.split(/\r?\n/);
  let hitCount = 0;
  let missCount = 0;
  let npmInstallCount = 0;
  let fullGitFetchCount = 0;

  for (const line of lines) {
    if (/Found in cache\s*@|Cache hit|Cache restored from key|Restored from key/i.test(line)) {
      hitCount += 1;
    }
    if (/Cache not found|not found for input keys|npm cache is not found|No cache found/i.test(line)) {
      missCount += 1;
    }
    if (/added \d+ packages in|npm ci --ignore-scripts/i.test(line)) {
      npmInstallCount += 1;
    }
    if (/fetch-depth:\s*0|--unshallow/i.test(line)) {
      fullGitFetchCount += 1;
    }
  }

  return {
    hitCount,
    missCount,
    npmInstallCount,
    fullGitFetchCount,
  };
}

function getGitHubArtifactsSummary(repoFullName, runs) {
  let artifactCount = 0;
  let totalBytes = 0;
  let measuredRuns = 0;
  for (const run of runs) {
    const output = runCommand("gh", [
      "api",
      `repos/${repoFullName}/actions/runs/${run.databaseId}/artifacts`,
      "--jq",
      "{count: (.artifacts | length), bytes: ([.artifacts[].size_in_bytes] | add // 0)}",
    ], { allowFailure: true });
    if (!output) continue;
    try {
      const parsed = JSON.parse(output);
      if (!Number.isFinite(parsed.count) || !Number.isFinite(parsed.bytes)) continue;
      measuredRuns += 1;
      artifactCount += Number(parsed.count ?? 0);
      totalBytes += Number(parsed.bytes ?? 0);
    } catch {
      // Ignore malformed API response for individual run
    }
  }
  return { measuredRuns, unavailableRuns: runs.length - measuredRuns,
    artifactCount: measuredRuns ? artifactCount : null, totalBytes: measuredRuns ? totalBytes : null,
    totalMib: measuredRuns ? Number((totalBytes / (1024 * 1024)).toFixed(2)) : null };
}

export function getGitHubCacheStats(repoFullName, runs, command = runCommand) {
  const rows = [];
  let totalHits = 0;
  let totalMisses = 0;
  let totalNpmInstalls = 0;
  let totalFullGitFetches = 0;
  let measuredRuns = 0;

  for (const run of runs) {
    const logOutput = command(
      "gh",
      [
        "run",
        "view",
        String(run.databaseId),
        "--repo",
        repoFullName,
        "--log",
        "--attempt",
        String(run.attempt ?? 1),
      ],
      { allowFailure: true },
    );

    if (!logOutput) {
      rows.push([
        run.workflowName,
        String(run.number ?? run.databaseId),
        "n/a",
        "n/a",
        "n/a",
        "n/a",
        "log unavailable",
      ]);
      continue;
    }

    const { hitCount, missCount, npmInstallCount, fullGitFetchCount } = analyzeCacheLog(logOutput);
    measuredRuns += 1;
    totalHits += hitCount;
    totalMisses += missCount;
    totalNpmInstalls += npmInstallCount;
    totalFullGitFetches += fullGitFetchCount;
    const result =
      hitCount > 0 && missCount > 0
        ? "mixed"
        : hitCount > 0
          ? "hit"
          : missCount > 0
            ? "miss"
            : "none";

    rows.push([
      run.workflowName,
      String(run.number ?? run.databaseId),
      String(hitCount),
      String(missCount),
      String(npmInstallCount),
      String(fullGitFetchCount),
      result,
    ]);
  }

  return {
    rows,
    measuredRuns,
    totalHits: measuredRuns ? totalHits : null,
    totalMisses: measuredRuns ? totalMisses : null,
    totalNpmInstalls: measuredRuns ? totalNpmInstalls : null,
    totalFullGitFetches: measuredRuns ? totalFullGitFetches : null,
  };
}

function getDerivedRunDurationMs(run) {
  if (!run.startedAt || !run.updatedAt) {
    return null;
  }

  const start = Date.parse(run.startedAt);
  const end = Date.parse(run.updatedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) {
    return null;
  }

  return end - start;
}

async function fetchJson(url, token) {
  const response = await fetch(url, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json",
    },
  });

  if (!response.ok) {
    throw new Error(`Vercel API ${response.status} ${response.statusText} for ${url}`);
  }

  return response.json();
}

function pickDeploymentMeta(deployment, keys) {
  for (const key of keys) {
    const directValue = deployment?.[key];
    if (directValue !== undefined && directValue !== null && directValue !== "") {
      return String(directValue);
    }
  }

  const meta = deployment?.meta;
  if (meta && typeof meta === "object") {
    for (const key of keys) {
      const metaValue = meta[key];
      if (metaValue !== undefined && metaValue !== null && metaValue !== "") {
        return String(metaValue);
      }
    }
  }

  return "n/a";
}

async function getVercelDeployments({ token, projectId, teamId, limit, since }) {
  const deployments = [];
  let cursorSince = since;

  while (deployments.length < limit) {
    const url = new URL("https://api.vercel.com/v6/deployments");
    url.searchParams.set("projectId", projectId);
    if (teamId) {
      url.searchParams.set("teamId", teamId);
    }
    url.searchParams.set("limit", String(Math.min(100, limit - deployments.length)));
    url.searchParams.set("since", String(cursorSince));

    const payload = await fetchJson(url, token);
    const batch = Array.isArray(payload.deployments) ? payload.deployments : [];
    deployments.push(...batch);

    const next = payload.pagination?.next;
    if (!next || next === cursorSince || batch.length === 0) {
      break;
    }

    cursorSince = next;
  }

  return deployments;
}

function buildVercelRows(deployments) {
  return deployments.map((deployment) => {
    const durationMs =
      deployment.ready && deployment.ready > 0
        ? deployment.ready - (deployment.buildingAt ?? deployment.createdAt ?? deployment.ready)
        : null;

    const gitBranch = pickDeploymentMeta(deployment, [
      "gitBranch",
      "githubCommitBranch",
      "branch",
      "ref",
    ]);
    const gitCommitRef = pickDeploymentMeta(deployment, [
      "gitCommitRef",
      "githubCommitRef",
      "commitRef",
      "sha",
    ]);

    return [
      formatDateTime(deployment.createdAt),
      deployment.readyState ?? deployment.state ?? "n/a",
      formatDurationMs(durationMs),
      gitBranch,
      gitCommitRef,
      deployment.url ?? "n/a",
    ];
  });
}

function summarizeByWorkflow(runs) {
  const groups = new Map();
  for (const run of runs) {
    const key = run.workflowName ?? "unknown";
    const bucket = groups.get(key) ?? {
      count: 0,
      durationMs: 0, measuredDurations: 0,
    };
    bucket.count += 1;
    const durationMs = getDerivedRunDurationMs(run);
    if (durationMs !== null) {
      bucket.durationMs += durationMs;
      bucket.measuredDurations += 1;
    }
    groups.set(key, bucket);
  }

  return Array.from(groups.entries()).map(([workflowName, bucket]) => [
    workflowName,
    String(bucket.count),
    formatDurationMs(bucket.measuredDurations ? bucket.durationMs : null),
    formatDurationMs(bucket.measuredDurations ? bucket.durationMs / bucket.measuredDurations : null),
  ]);
}

function summarizeVercelDeployments(deployments) {
  const readyDeployments = deployments.filter((deployment) => deployment.ready && deployment.ready > 0);
  const totalDuration = readyDeployments.reduce((sum, deployment) => {
    const durationMs = deployment.ready - (deployment.buildingAt ?? deployment.createdAt ?? deployment.ready);
    return sum + Math.max(durationMs, 0);
  }, 0);

  return [
    ["deployments", String(deployments.length)],
    ["ready deployments", String(readyDeployments.length)],
    ["total build duration", formatDurationMs(totalDuration)],
    [
      "average build duration",
      readyDeployments.length > 0
        ? formatDurationMs(totalDuration / readyDeployments.length)
        : "n/a",
    ],
  ];
}

export async function main({ argv = process.argv.slice(2), write = (value) => process.stdout.write(value), projectInfo = readVercelProjectInfo } = {}) {
  const options = parseArgs(argv);
  const repo = readRepoInfo();
  const windowStart = new Date(Date.now() - options.windowDays * 24 * 60 * 60 * 1000);

  const ciRuns = getGitHubRuns(repo.fullName, "ci.yml", options.githubLimit).filter((run) => {
    const createdAt = Date.parse(run.createdAt);
    return Number.isFinite(createdAt) && createdAt >= windowStart.getTime();
  });

  const codeqlRuns = getGitHubRuns(repo.fullName, "codeql.yml", options.githubLimit).filter((run) => {
    const createdAt = Date.parse(run.createdAt);
    return Number.isFinite(createdAt) && createdAt >= windowStart.getTime();
  });

  const sqlProofRuns = getGitHubRuns(repo.fullName, "supabase-sql-proof.yml", options.githubLimit).filter((run) => {
    const createdAt = Date.parse(run.createdAt);
    return Number.isFinite(createdAt) && createdAt >= windowStart.getTime();
  });

  const sqlConvergenceRuns = getGitHubRuns(repo.fullName, "supabase-convergence.yml", options.githubLimit).filter((run) => {
    const createdAt = Date.parse(run.createdAt);
    return Number.isFinite(createdAt) && createdAt >= windowStart.getTime();
  });

  const githubRuns = [...ciRuns, ...codeqlRuns, ...sqlProofRuns, ...sqlConvergenceRuns];
  const githubSummary = summarizeByWorkflow(githubRuns);
  const runsWithJobs = githubRuns.map((run) => {
    const collectedJobs = getGitHubRunJobs(repo.fullName, run.databaseId);
    const jobs = collectedJobs ?? [];
    const plan = jobs.find((job) => job.name === "Plan proportionate SQL proof" && job.conclusion === "success");
    const planLog = plan?.id ? runCommand("gh", ["api", `repos/${repo.fullName}/actions/jobs/${plan.id}/logs`], { allowFailure: true }) : null;
    return {
      ...run,
      jobsAvailable: collectedJobs !== null,
      obligationKey: sqlProofKeyFromLog(planLog) ?? sqlProofKeyFromTitle(run.displayTitle),
      jobs,
      timings: separateQueueAndExecutionTimings(run, jobs),
    };
  });
  const redundantRuns = detectRedundantRuns(runsWithJobs);
  const artifactsSummary = getGitHubArtifactsSummary(repo.fullName, githubRuns.slice(0, options.cacheLogLimit));
  const processMemoryMb = Math.round(process.memoryUsage().rss / (1024 * 1024));
  const reliability = summarizeCicdReliability(runsWithJobs, { githubLimit: options.githubLimit });
  const githubRows = runsWithJobs.map((run) => {
    const jobsCount = run.jobs.length;
    const durationMs = getDerivedRunDurationMs(run);
    return [
      run.workflowName,
      String(run.number ?? run.databaseId),
      String(run.attempt ?? 1),
      run.conclusion ?? "n/a",
      String(jobsCount),
      formatDurationMs(durationMs),
      formatDurationMs(run.timings.workflowToFirstJobMs),
      formatDurationMs(run.timings.runnerQueueMs),
      formatDurationMs(run.timings.executionMs),
      formatDurationMs(run.timings.executionWallMs),
      formatDurationMs(run.timings.phaseBreakdownMs?.preparation),
      formatDurationMs(run.timings.phaseBreakdownMs?.validation),
      formatDurationMs(run.timings.phaseBreakdownMs?.closure),
      run.timings.cancelledJobs,
      formatDateTime(run.startedAt),
      formatDateTime(run.updatedAt),
      run.headBranch ?? "n/a",
      run.headSha ? run.headSha.slice(0, 7) : "n/a",
    ];
  });

  const cacheRuns = [ciRuns, codeqlRuns, sqlProofRuns, sqlConvergenceRuns]
    .flatMap((runs) => runs.slice(0, options.cacheLogLimit));
  const cacheStats = getGitHubCacheStats(repo.fullName, cacheRuns);

  const vercelProject = projectInfo();
  const vercelToken = process.env.VERCEL_TOKEN?.trim() || "";
  let vercelDeployments = [];
  let vercelError = null;
  if (vercelToken) {
    try {
      vercelDeployments = await getVercelDeployments({
        token: vercelToken,
        projectId: process.env.VERCEL_PROJECT_ID?.trim() || vercelProject.projectId,
        teamId: process.env.VERCEL_ORG_ID?.trim() || vercelProject.teamId,
        limit: options.vercelLimit,
        since: windowStart.getTime(),
      });
    } catch (error) {
      vercelError = error instanceof Error ? error.message : String(error);
    }
  } else {
    vercelError = "VERCEL_TOKEN absent";
  }

  const vercelRows = buildVercelRows(vercelDeployments);
  const vercelSummary = summarizeVercelDeployments(vercelDeployments);

  if (options.format === "json") {
    const payload = {
      windowDays: options.windowDays,
      repository: repo.fullName,
      github: {
        summaryByWorkflow: githubSummary,
        runs: githubRows,
        runDetails: runsWithJobs.map(({ jobs, ...run }) => ({ ...run, jobsCount: jobs.length })),
        reliability,
        redundantRuns,
        artifacts: artifactsSummary,
        processMemoryMb,
        cache: {
          runs: cacheStats.rows,
          measuredRuns: cacheStats.measuredRuns,
          totalHits: cacheStats.totalHits,
          totalMisses: cacheStats.totalMisses,
          totalNpmInstalls: cacheStats.totalNpmInstalls,
          totalFullGitFetches: cacheStats.totalFullGitFetches,
        },
      },
      vercel: {
        projectId: vercelProject.projectId,
        teamId: vercelProject.teamId,
        error: vercelError,
        summary: vercelSummary,
        deployments: vercelRows,
      },
    };

    write(`${JSON.stringify(payload, null, 2)}\n`);
    return;
  }

  const lines = [];
  lines.push(`# CI/CD Metrics Report`);
  lines.push(`- Repository: ${repo.fullName}`);
  lines.push(`- Window: last ${options.windowDays} days`);
  lines.push(`- Generated at: ${new Date().toISOString()}`);
  lines.push("");

  lines.push(`## GitHub Actions Summary`);
  lines.push(markdownTable(["workflow", "builds", "total duration", "average duration"], githubSummary));
  lines.push("");

  lines.push(`## GitHub Actions Runs`);
  lines.push(
    markdownTable(
      [
        "workflow",
        "run",
        "attempt",
        "conclusion",
        "jobs",
        "duration_ms (derived)",
        "workflow to first job",
        "runner queue (sum)",
        "execution (sum)",
        "execution wall",
        "preparation (sum)",
        "validation (sum)",
        "closure (sum)",
        "cancelled jobs",
        "started_at",
        "updated_at",
        "branch",
        "sha",
      ],
      githubRows,
    ),
  );
  lines.push("");

  lines.push(`## Redundant Runs & Artifacts`);
  lines.push(`- Repeated declared obligation groups: ${redundantRuns.length}`);
  lines.push("- Workflow to first job is observed elapsed time; its cause is unknown. Job and phase sums may overlap.");
  lines.push(`- Artifacts scanned: count=${artifactsSummary.artifactCount}, size=${artifactsSummary.totalMib} MiB`);
  lines.push(`- Collector RSS memory: ${processMemoryMb} MiB`);
  lines.push(`- Cache/install signals: hits=${cacheStats.totalHits}, misses=${cacheStats.totalMisses}, npm_installs=${cacheStats.totalNpmInstalls}, full_git_fetches=${cacheStats.totalFullGitFetches}`);
  if (redundantRuns.length > 0) {
    lines.push("");
    lines.push(markdownTable(
      ["workflow", "sha", "runs", "events", "conclusions", "duplicate duration"],
      redundantRuns.map((r) => [r.workflow, r.headSha.slice(0, 7), String(r.count), r.events.join(","), r.conclusions.join(","), formatDurationMs(r.duplicateDurationMs)]),
    ));
  }
  lines.push("");

  lines.push(`## GitHub Cache Logs`);
  lines.push(
    markdownTable(
      ["workflow", "run", "hit lines", "miss lines", "npm install signals", "full git fetch signals", "result"],
      cacheStats.rows,
    ),
  );
  lines.push("");
  lines.push(`Cache lines scanned: hits=${cacheStats.totalHits}, misses=${cacheStats.totalMisses}`);
  lines.push("");

  lines.push(`## Test Reliability & Slowest Jobs`);
  lines.push(`- Retried runs (attempt > 1): ${reliability.retriedRuns}`);
  lines.push(`- Failure breakdown: CANCELLED=${reliability.failureBreakdown.CANCELLED}, INFRA_OR_TIMEOUT=${reliability.failureBreakdown.INFRA_OR_TIMEOUT}, FLAKY_OR_INDETERMINATE=${reliability.failureBreakdown.FLAKY_OR_INDETERMINATE}, REGRESSION_OR_PERSISTENT_FAIL=${reliability.failureBreakdown.REGRESSION_OR_PERSISTENT_FAIL}`);
  lines.push(`- Comparability: ${reliability.comparabilityNote}`);
  if (reliability.slowestJobs.length > 0) {
    lines.push("");
    lines.push(markdownTable(
      ["workflow", "job", "runner", "runs", "avg duration", "max duration"],
      reliability.slowestJobs.map((j) => [j.workflow, j.job, j.runnerOs, String(j.runs), formatDurationMs(j.avgDurationMs), formatDurationMs(j.maxDurationMs)]),
    ));
  }
  lines.push("");

  lines.push(`## Vercel Deployments`);
  lines.push(`Project ID: ${vercelProject.projectId}`);
  lines.push(`Team ID: ${vercelProject.teamId}`);
  if (vercelError) {
    lines.push(`Status: ${vercelError}`);
  } else {
    lines.push(markdownTable(["created_at", "readyState", "duration_ms (derived)", "gitBranch", "gitCommitRef", "url"], vercelRows));
    lines.push("");
    lines.push(markdownTable(["metric", "value"], vercelSummary));
  }

  write(`${lines.join("\n")}\n`);
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);

if (isDirectExecution) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.stack || error.message : String(error));
    process.exitCode = 1;
  });
}
