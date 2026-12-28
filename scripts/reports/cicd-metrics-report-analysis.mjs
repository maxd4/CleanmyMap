import { sqlProofKeyFromTitle } from "../ci/sql-proof-obligations.mjs";

export function formatDateTime(value) {
  if (!value) {
    return "n/a";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return String(value);
  }

  return date.toISOString().replace(".000Z", "Z");
}

export function formatDurationMs(value) {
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

function addValidStepDurations(job, totals) {
  for (const step of job?.steps ?? []) {
    const stepStart = Date.parse(step?.started_at ?? "");
    const stepEnd = Date.parse(step?.completed_at ?? "");
    if (!Number.isFinite(stepStart) || !Number.isFinite(stepEnd) || stepEnd < stepStart) continue;
    const phase = classifyJobStepPhase(step?.name);
    totals.phaseBreakdownMs ??= { preparation: 0, validation: 0, closure: 0 };
    totals.phaseBreakdownMs[phase] += stepEnd - stepStart;
  }
}

function addJobTiming(job, totals) {
  if (job?.conclusion === "cancelled") totals.cancelledJobs += 1;
  const jobCreated = Date.parse(job?.created_at ?? "");
  const jobStarted = Date.parse(job?.started_at ?? "");
  const jobCompleted = Date.parse(job?.completed_at ?? "");
  if (Number.isFinite(jobCreated)) totals.firstJobCreatedAt = Math.min(totals.firstJobCreatedAt, jobCreated);
  if (Number.isFinite(jobCreated) && Number.isFinite(jobStarted) && jobStarted >= jobCreated) {
    totals.runnerQueueMs = (totals.runnerQueueMs ?? 0) + jobStarted - jobCreated;
  }
  if (Number.isFinite(jobStarted) && Number.isFinite(jobCompleted) && jobCompleted >= jobStarted) {
    totals.executionMs = (totals.executionMs ?? 0) + jobCompleted - jobStarted;
    totals.firstStart = Math.min(totals.firstStart, jobStarted);
    totals.lastEnd = Math.max(totals.lastEnd, jobCompleted);
  }
  addValidStepDurations(job, totals);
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

  const totals = {
    firstJobCreatedAt: Infinity,
    runnerQueueMs: null,
    executionMs: null,
    firstStart: Infinity,
    lastEnd: -Infinity,
    cancelledJobs: 0,
    phaseBreakdownMs: null,
  };
  for (const job of jobList) addJobTiming(job, totals);

  const workflowToFirstJobMs = Number.isFinite(runCreatedAt) && Number.isFinite(totals.firstJobCreatedAt) && totals.firstJobCreatedAt >= runCreatedAt
    ? totals.firstJobCreatedAt - runCreatedAt
    : null;

  return {
    workflowToFirstJobMs,
    concurrencyWaitMs: null,
    runnerQueueMs: totals.runnerQueueMs,
    executionMs: totals.executionMs,
    executionWallMs: Number.isFinite(totals.firstStart) && Number.isFinite(totals.lastEnd) ? totals.lastEnd - totals.firstStart : null,
    phaseBreakdownMs: totals.phaseBreakdownMs,
    cancelledJobs: totals.cancelledJobs,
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

function runScopeKey(entry, index) {
  return `${entry.workflowName ?? "unknown"}::${entry.headSha ?? "unknown"}::${entry.obligationKey ?? sqlProofKeyFromTitle(entry.displayTitle) ?? `run-${entry.databaseId ?? index}`}`;
}

function collectRunOutcomeData(runsWithJobs) {
  const shaConclusions = new Map();
  let retriedRuns = 0;
  let incompleteRuns = 0;
  for (const [index, entry] of runsWithJobs.entries()) {
    if (Number(entry.attempt ?? 1) > 1) retriedRuns += 1;
    if (!entry.conclusion) incompleteRuns += 1;
    const wfSha = runScopeKey(entry, index);
    const list = shaConclusions.get(wfSha) ?? [];
    list.push(entry.conclusion ?? "pending");
    shaConclusions.set(wfSha, list);
  }
  return { shaConclusions, retriedRuns, incompleteRuns };
}

function createFailureBreakdown(runsWithJobs, shaConclusions) {
  const failureBreakdown = { CANCELLED: 0, INFRA_OR_TIMEOUT: 0, FLAKY_OR_INDETERMINATE: 0, REGRESSION_OR_PERSISTENT_FAIL: 0, INCOMPLETE_OR_PENDING: 0 };
  for (const [index, entry] of runsWithJobs.entries()) {
    const wfSha = runScopeKey(entry, index);
    const cls = classifyRunFailure(entry.conclusion, entry.attempt, shaConclusions.get(wfSha) ?? []);
    if (cls !== "PASS") failureBreakdown[cls] = (failureBreakdown[cls] ?? 0) + 1;
  }
  return failureBreakdown;
}

function addJobBucket(byJob, entry, job) {
  const runnerOs = (job.labels ?? []).join(",") || "unknown";
  const key = `${entry.workflowName ?? "unknown"} :: ${job.name ?? "unknown"} :: ${runnerOs}`;
  const start = job.started_at ? Date.parse(job.started_at) : NaN;
  const end = job.completed_at ? Date.parse(job.completed_at) : NaN;
  const durationMs = Number.isFinite(start) && Number.isFinite(end) && end >= start ? end - start : null;
  const bucket = byJob.get(key) ?? {
    workflow: entry.workflowName ?? "unknown", job: job.name ?? "unknown", runnerOs,
    runs: 0, failures: 0, totalDurationMs: 0, measuredDurations: 0, maxDurationMs: 0,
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

function collectJobBuckets(runsWithJobs) {
  const byJob = new Map();
  for (const entry of runsWithJobs) {
    for (const job of entry.jobs ?? []) {
      addJobBucket(byJob, entry, job);
    }
  }
  return [...byJob.values()];
}

function summarizeJobBuckets(buckets) {
  const slowestJobs = buckets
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

  const recurringFailures = buckets
    .filter((b) => b.failures > 0)
    .sort((a, b) => b.failures - a.failures || a.job.localeCompare(b.job))
    .slice(0, 15);

  return { slowestJobs, recurringFailures };
}

export function summarizeCicdReliability(runsWithJobs, { githubLimit = null } = {}) {
  const outcomes = collectRunOutcomeData(runsWithJobs);
  const failureBreakdown = createFailureBreakdown(runsWithJobs, outcomes.shaConclusions);
  const jobSummary = summarizeJobBuckets(collectJobBuckets(runsWithJobs));
  const truncated = githubLimit !== null && runsWithJobs.length >= githubLimit;
  const jobsUnavailable = runsWithJobs.filter((r) => r.jobsAvailable === false || (r.jobs ?? []).length === 0).length;

  return {
    retriedRuns: outcomes.retriedRuns,
    incompleteRuns: outcomes.incompleteRuns,
    failureBreakdown,
    slowestJobs: jobSummary.slowestJobs,
    recurringFailures: jobSummary.recurringFailures,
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


export function getDerivedRunDurationMs(run) {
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


export function summarizeByWorkflow(runs) {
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

export function summarizeVercelDeployments(deployments) {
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
