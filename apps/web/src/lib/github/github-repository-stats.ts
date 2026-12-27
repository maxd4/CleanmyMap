import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { GitHubRepositoryStats } from "@/lib/domain/github-repository-stats";
import { requestAllowedServerResource } from "@/lib/security/server-outbound-request";

export type { GitHubRepositoryStats } from "@/lib/domain/github-repository-stats";

const execFileAsync = promisify(execFile);

type GitHubRepositoryResponse = {
  full_name: string;
  html_url: string;
  private: boolean;
  default_branch: string | null;
};

type CodeScanningAlertResponse = {
  rule?: {
    severity?: string | null;
  } | null;
};

type WorkflowRunsResponse = {
  total_count: number;
};

export type GitHubRepositoryStatsOptions = {
  revalidateSeconds?: number;
};

const GITHUB_DEFAULT_REVALIDATE_SECONDS = 3600;
const GITHUB_RESPONSE_MAX_BYTES = 2 * 1024 * 1024;
const GITHUB_REQUEST_TIMEOUT_MS = 5_000;

function requestGitHub(url: string, token: string | null): Promise<Response> {
  return requestAllowedServerResource(url, {
    allowedHosts: ["api.github.com"],
    headers: buildHeaders(token),
    maxBytes: GITHUB_RESPONSE_MAX_BYTES,
    timeoutMs: GITHUB_REQUEST_TIMEOUT_MS,
    maxRedirects: 0,
  });
}

function buildHeaders(token: string | null): HeadersInit {
  return {
    Accept: "application/vnd.github+json",
    "X-GitHub-Api-Version": "2022-11-28",
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
  };
}

async function resolveGitHubToken(): Promise<string | null> {
  const envToken =
    process.env["GITHUB_TOKEN"] ??
    process.env["GH_TOKEN"] ??
    process.env["GITHUB_API_TOKEN"] ??
    null;

  if (envToken && envToken.trim().length > 0) {
    return envToken.trim();
  }

  try {
    const { stdout } = await execFileAsync("gh", ["auth", "token"], {
      windowsHide: true,
      timeout: 5000,
      maxBuffer: 1024 * 1024,
    });
    const token = stdout.trim();
    return token.length > 0 ? token : null;
  } catch {
    return null;
  }
}

async function fetchJson<T>(
  path: string,
  token: string | null,
  options: GitHubRepositoryStatsOptions = {},
): Promise<T | null> {
  const response = await fetch(`https://api.github.com${path}`, {
    headers: buildHeaders(token),
    redirect: "error",
    next: { revalidate: options.revalidateSeconds ?? GITHUB_DEFAULT_REVALIDATE_SECONDS },
  });

  if (!response.ok) {
    return null;
  }

  return (await response.json()) as T;
}

function findNextPageUrl(linkHeader: string | null): string | null {
  if (!linkHeader) return null;
  let cursor = 0;
  while (cursor < linkHeader.length) {
    const start = linkHeader.indexOf("<", cursor);
    if (start < 0) break;
    const end = linkHeader.indexOf(">", start + 1);
    if (end < 0) break;
    const relation = linkHeader.slice(end + 1).split(",", 1)[0] ?? "";
    if (/^;\s*rel="next"\s*$/.test(relation)) {
      return linkHeader.slice(start + 1, end);
    }
    cursor = end + 1;
  }
  return null;
}

async function fetchPaginatedArray<T>(
  path: string,
  token: string | null,
  options: GitHubRepositoryStatsOptions = {},
): Promise<T[] | null> {
  const items: T[] = [];
  let nextUrl: string | null = `https://api.github.com${path}${path.includes("?") ? "&" : "?"}per_page=100`;
  let guard = 0;

  while (nextUrl && guard < 10) {
    let response: Response;
    if (guard === 0) {
      response = await fetch(nextUrl, {
        headers: buildHeaders(token),
        redirect: "error",
        next: { revalidate: options.revalidateSeconds ?? GITHUB_DEFAULT_REVALIDATE_SECONDS },
      });
    } else {
      try {
        response = await requestGitHub(nextUrl, token);
      } catch {
        return null;
      }
    }

    if (!response.ok) {
      return null;
    }

    const chunk = (await response.json()) as T[];
    items.push(...chunk);

    nextUrl = findNextPageUrl(response.headers.get("link"));
    guard += 1;
  }

  return items;
}

async function fetchWorkflowRunsCount30d(
  repoFullName: string,
  token: string | null,
  options: GitHubRepositoryStatsOptions = {},
): Promise<number | null> {
  const since = new Date();
  since.setDate(since.getDate() - 30);
  const sinceIso = since.toISOString().slice(0, 10);
  const response = await fetchJson<WorkflowRunsResponse>(
    `/repos/${repoFullName}/actions/runs?status=completed&created=>=${sinceIso}&per_page=1`,
    token,
    options,
  );

  if (!response) {
    return null;
  }

  return response.total_count;
}

export async function loadGitHubRepositoryStats(
  repoFullName: string,
  options: GitHubRepositoryStatsOptions = {},
): Promise<GitHubRepositoryStats> {
  const token = await resolveGitHubToken();
  const repo = await fetchJson<GitHubRepositoryResponse>(
    `/repos/${repoFullName}`,
    token,
    options,
  );
  const workflowRunsCount30d = token
    ? await fetchWorkflowRunsCount30d(repoFullName, token, options)
    : null;
  const dependabotAlerts = token
    ? await fetchPaginatedArray<Record<string, unknown>>(
        `/repos/${repoFullName}/dependabot/alerts?state=open`,
        token,
        options,
      )
    : null;
  const codeScanningAlerts = token
    ? await fetchPaginatedArray<CodeScanningAlertResponse>(
        `/repos/${repoFullName}/code-scanning/alerts?state=open`,
        token,
        options,
      )
    : null;

  const dependabotOpenAlertsCount = dependabotAlerts ? dependabotAlerts.length : null;
  const codeScanningWarningCount = codeScanningAlerts
    ? codeScanningAlerts.filter((alert) => alert.rule?.severity === "warning").length
    : null;
  const isPrivate = repo?.private ?? false;
  const actionsQuotaLabel = isPrivate
    ? "2000 min/mois sur GitHub Free"
    : "Repo public: runners standards gratuits et illimités";

  return {
    fullName: repo?.full_name ?? repoFullName,
    htmlUrl: repo?.html_url ?? `https://github.com/${repoFullName}`,
    isPrivate,
    defaultBranch: repo?.default_branch ?? null,
    workflowRunsCount30d,
    dependabotOpenAlertsCount,
    codeScanningWarningCount,
    actionsQuotaLabel,
    actionsNotes: isPrivate
      ? [
          "GitHub Free: 2000 min/mois, 500 MB d’artefacts et 10 GB de cache.",
          "Les alertes Dependabot sont bien disponibles sur les dépôts utilisateur.",
          workflowRunsCount30d === null
            ? "Runs GitHub Actions sur 30 jours: NA"
            : `Runs GitHub Actions sur 30 jours: ${workflowRunsCount30d}`,
        ]
      : [
          "Dépôt public: les runners GitHub standard sont gratuits et illimités.",
          "Les quotas minute Actions s’appliquent surtout aux dépôts privés.",
          workflowRunsCount30d === null
            ? "Runs GitHub Actions sur 30 jours: NA"
            : `Runs GitHub Actions sur 30 jours: ${workflowRunsCount30d}`,
        ],
    source: repo ? "api" : "fallback",
  };
}
