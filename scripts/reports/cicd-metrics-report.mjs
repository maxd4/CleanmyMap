#!/usr/bin/env node

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { sqlProofKeyFromLog, sqlProofKeyFromTitle } from "../ci/sql-proof-obligations.mjs";

import {
  runCommand, getGitHubRuns, getGitHubRunJobs, getGitHubArtifactsSummary, getGitHubCacheStats,
  getVercelDeployments, buildVercelRows,
} from "./cicd-metrics-report-sources.mjs";
import {
  formatDateTime, formatDurationMs, markdownTable, summarizeByWorkflow, summarizeCicdReliability,
  detectRedundantRuns, separateQueueAndExecutionTimings, getDerivedRunDurationMs,
  summarizeVercelDeployments,
} from "./cicd-metrics-report-analysis.mjs";

export {
  escapeTableCell, markdownTable, classifyJobStepPhase, separateQueueAndExecutionTimings,
  detectRedundantRuns, classifyRunFailure, summarizeCicdReliability, analyzeCacheLog,
} from "./cicd-metrics-report-analysis.mjs";
export { getGitHubCacheStats } from "./cicd-metrics-report-sources.mjs";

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
