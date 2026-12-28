import { execFileSync } from "node:child_process";
import { analyzeCacheLog, formatDateTime, formatDurationMs } from "./cicd-metrics-report-analysis.mjs";

export function runCommand(command, args, { allowFailure = false } = {}) {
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


function parseJsonCommand(command, args) {
  const output = runCommand(command, args);
  return JSON.parse(output);
}

export function getGitHubRuns(repoFullName, workflowFile, limit) {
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

export function getGitHubRunJobs(repoFullName, runId) {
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


export function getGitHubArtifactsSummary(repoFullName, runs) {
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

export async function getVercelDeployments({ token, projectId, teamId, limit, since }) {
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


export function buildVercelRows(deployments) {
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
