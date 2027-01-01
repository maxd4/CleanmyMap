#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const COVERAGE_SCOPES = new Set(["web", "node"]);

export async function findReusableCoverageArtifact({ repository, apiUrl = "https://api.github.com", token, candidateSha, scope, fetchImpl = fetch } = {}) {
  if (!/^[\da-f]{40}$/i.test(String(candidateSha ?? ""))) throw new Error("Reusable coverage requires an exact 40-character candidate SHA.");
  if (!COVERAGE_SCOPES.has(scope)) throw new Error(`Unsupported reusable coverage scope: ${scope}`);
  if (!/^[^/]+\/[^/]+$/.test(String(repository ?? ""))) throw new Error("Reusable coverage requires owner/repository identity.");
  if (!token) throw new Error("Reusable coverage requires a read-only GitHub token.");
  const headers = { accept: "application/vnd.github+json", authorization: `Bearer ${token}`, "x-github-api-version": "2022-11-28" };
  const apiRoot = String(apiUrl).replace(/\/$/u, "");
  const request = async (url) => {
    const response = await fetchImpl(url, { headers, signal: AbortSignal.timeout(10_000) });
    if (!response.ok) throw new Error(`GitHub Actions API returned ${response.status} for reusable coverage lookup.`);
    return response.json();
  };
  const [owner, repo] = repository.split("/");
  const sha = candidateSha.toLowerCase();
  const runsUrl = `${apiRoot}/repos/${owner}/${repo}/actions/workflows/ci.yml/runs?head_sha=${sha}&status=success&per_page=100`;
  const runs = await request(runsUrl);
  const expectedArtifact = `${scope}-coverage-evidence-${sha}`;
  const matchingRuns = (Array.isArray(runs.workflow_runs) ? runs.workflow_runs : [])
    .filter((run) => run.head_sha?.toLowerCase() === sha && run.status === "completed" && run.conclusion === "success")
    .sort((left, right) => String(right.run_started_at ?? "").localeCompare(String(left.run_started_at ?? "")));
  for (const run of matchingRuns) {
    const artifacts = await request(`${apiRoot}/repos/${owner}/${repo}/actions/runs/${encodeURIComponent(run.id)}/artifacts?per_page=100`);
    const artifact = (Array.isArray(artifacts.artifacts) ? artifacts.artifacts : [])
      .find((candidate) => candidate.name === expectedArtifact && candidate.expired !== true);
    if (artifact) return { found: true, runId: String(run.id), artifactName: artifact.name, candidateSha: sha };
  }
  return { found: false, runId: null, artifactName: expectedArtifact, candidateSha: sha };
}

function cliArgs(argv) {
  return Object.fromEntries(argv.filter((argument) => argument.startsWith("--")).map((argument) => {
    const [key, ...value] = argument.slice(2).split("=");
    return [key, value.join("=") || true];
  }));
}

async function main() {
  const args = cliArgs(process.argv.slice(2));
  try {
    const result = await findReusableCoverageArtifact({
      repository: process.env.GITHUB_REPOSITORY,
      apiUrl: process.env.GITHUB_API_URL,
      token: process.env.GITHUB_TOKEN,
      candidateSha: process.env.CANDIDATE_SHA,
      scope: args.scope,
    });
    console.log(`SONAR_CI_COVERAGE_REUSE: ${result.found ? "FOUND" : "NOT_FOUND"} scope=${args.scope} candidate=${result.candidateSha}`);
    if (result.found && process.env.GITHUB_OUTPUT) {
      fs.appendFileSync(process.env.GITHUB_OUTPUT, `found=true\nrun_id=${result.runId}\nartifact_name=${result.artifactName}\n`);
    } else if (process.env.GITHUB_OUTPUT) {
      fs.appendFileSync(process.env.GITHUB_OUTPUT, `found=false\nrun_id=\nartifact_name=${result.artifactName}\n`);
    }
  } catch (error) {
    console.warn(`SONAR_CI_COVERAGE_REUSE: LOOKUP_FAILED scope=${args.scope} reason=${error instanceof Error ? error.message : String(error)}`);
    if (process.env.GITHUB_OUTPUT) {
      fs.appendFileSync(process.env.GITHUB_OUTPUT, "found=false\nrun_id=\nartifact_name=\n");
    }
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url).toLowerCase() === path.resolve(process.argv[1]).toLowerCase()) await main();
