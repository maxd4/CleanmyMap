#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import { packageManagerInvocation } from "./package-manager-invocation.mjs";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildSensitiveExpectedDigests, readLocalMigrations, runPreflight } from "./supabase-migration-preflight.mjs";
import { validateEphemeralEvidence } from "./supabase-convergence-gate.mjs";
import { flattenEvidenceSources } from "./supabase-sql-proof-lifecycle.mjs";
import { inspectVercelProjectCompatibility } from "./deploy-validation.mjs";
import { sqlProofInputsDigest, sqlProofKeyFromLog, sqlProofKeyFromTitle, sqlProofObligationKey } from "./sql-proof-obligations.mjs";

const REPOSITORY = "maxd4/CleanMyMap";
const PROJECT = "trktzkgujgpgsgkoyndn";
const ISSUE_TITLE = "Supabase production convergence blocked";
const ISSUE_MARKER = "<!-- cleanmymap-supabase-convergence -->";
const BACKUP_MAX_AGE_MS = 24 * 60 * 60 * 1000;

function command(executable, args, options = {}) {
  const result = spawnSync(executable, args, {
    encoding: "utf8", timeout: 120_000, maxBuffer: 8 * 1024 * 1024,
    windowsHide: true, ...options,
  });
  if (result.error || result.status !== 0) throw new Error(`${executable} ${args[0]} failed`);
  return result.stdout.trim();
}

function gh(args) {
  return command("gh", [...args, "--repo", REPOSITORY]);
}

function runs(workflow) {
  return JSON.parse(gh(["run", "list", "--workflow", workflow, "--branch", "main", "--limit", "20",
    "--json", "databaseId,headSha,headBranch,status,conclusion,createdAt,event,displayTitle"]));
}

export function backupDecision(run, steps, now = Date.now()) {
  if (!run) return "REQUIRED";
  if (run.status !== "completed") return "WAITING";
  const age = now - Date.parse(run.createdAt);
  if (run.conclusion !== "success") return age >= 0 && age < BACKUP_MAX_AGE_MS ? "BLOCKED" : "REQUIRED";
  if (!Number.isFinite(age) || age < 0 || age >= BACKUP_MAX_AGE_MS) return "REQUIRED";
  const required = [
    "Verify backup manifest integrity before restore and encryption",
    "Restore-check schema and data on isolated ephemeral PostgreSQL",
    "Publish encrypted backup to private Cloudflare R2 and verify retrieval",
    "Publish encrypted artifact only",
  ];
  return required.every((name) => steps.some((step) => step.name === name && step.conclusion === "success"))
    ? "VERIFIED" : "BLOCKED";
}

export function convergenceDecision(preflight) {
  if (preflight.projectRef !== PROJECT) return "TARGET_BLOCKED";
  if (preflight.status === "ALIGNED" && preflight.pendingCount === 0) return "ALIGNED";
  if (preflight.status === "READY_TO_APPLY" && preflight.pendingCount > 0) return "READY";
  if (preflight.status === "BLOCKED" && preflight.causes?.length
    && preflight.causes.every((cause) => cause.code === "SENSITIVE_PROOF_INVALID")) return "PROOF_REQUIRED";
  return "BLOCKED";
}

function currentMain() {
  return command("gh", ["api", `repos/${REPOSITORY}/git/ref/heads/main`, "--jq", ".object.sha"]);
}

function assertCandidate() {
  const sha = command("git", ["rev-parse", "HEAD"]);
  if (!/^[0-9a-f]{40}$/i.test(sha) || currentMain() !== sha
    || command("git", ["status", "--porcelain", "--untracked-files=no"])) {
    throw new Error("CANDIDATE_CHANGED_OR_DIRTY");
  }
  return sha;
}

export function findProof(
  preflight,
  directory,
  {
    readMigrations = readLocalMigrations,
    buildDigests = buildSensitiveExpectedDigests,
    listRuns = () => runs("supabase-sql-proof.yml"),
    downloadRun = (runId, destination) => {
      gh(["run", "download", String(runId), "--name", "cleanmymap-supabase-sql-evidence", "--dir", destination]);
      return path.join(destination, "evidence", "supabase-sql.json");
    },
    validate = validateEphemeralEvidence,
  } = {},
) {
  const analyses = readMigrations();
  const sensitive = analyses.filter((entry) => preflight.pending.includes(entry.id) && entry.riskClass === "SENSITIVE");
  const expected = buildDigests(sensitive, { allAnalyses: analyses, pendingIds: preflight.pending });
  if (expected.missingFiles.length || expected.missingProofDeclarations.length) {
    console.error(
      `PROOF_INPUTS_MISSING: missingFiles=[${expected.missingFiles.join(",")}] missingProofDeclarations=[${expected.missingProofDeclarations.join(",")}]`,
    );
    throw new Error("PROOF_INPUTS_MISSING");
  }
  const compatibleSources = [];
  const compatibleFiles = [];
  const compatibleRunIds = [];
  const rejections = [];
  const completedRuns = listRuns().filter((entry) => entry.status === "completed" && entry.conclusion === "success");
  for (const run of completedRuns) {
    const runId = String(run.databaseId);
    const destination = path.join(directory, runId);
    fs.mkdirSync(destination, { recursive: true });
    let file;
    let sourceEntries;
    try {
      file = downloadRun(run.databaseId, destination);
      sourceEntries = flattenEvidenceSources(JSON.parse(fs.readFileSync(file, "utf8")));
    } catch {
      rejections.push({ runId, reason: "artifact missing or malformed" });
      continue;
    }
    if (sourceEntries.length === 0) {
      rejections.push({ runId, reason: "artifact contains no evidence sources" });
      continue;
    }
    const candidateSources = [...compatibleSources, ...sourceEntries];
    const validation = validate({ evidence: candidateSources, expectedDigests: expected.digests, pendingIds: preflight.pending });
    if (validation.valid) {
      compatibleSources.push(...sourceEntries);
      compatibleFiles.push(file);
      compatibleRunIds.push(runId);
      const outputFile = compatibleSources.length === 1
        ? file
        : path.join(directory, "aggregated-supabase-sql.json");
      if (compatibleSources.length > 1) {
        fs.writeFileSync(outputFile, JSON.stringify(compatibleSources, null, 2), "utf8");
      }
      return {
        file: outputFile,
        files: compatibleFiles,
        runId: compatibleRunIds.join("+"),
        runIds: compatibleRunIds,
        rejections,
        missingInputs: [],
      };
    }
    const singleValidation = validate({ evidence: sourceEntries, expectedDigests: expected.digests, pendingIds: preflight.pending });
    const hasMissingOnly = Array.isArray(singleValidation.missingInputs)
      && singleValidation.missingInputs.length > 0
      && String(singleValidation.reason ?? "").startsWith("ephemeral SQL evidence is missing exact passing inputs:");
    if (!hasMissingOnly) {
      rejections.push({ runId, reason: singleValidation.reason ?? validation.reason ?? "evidence incompatible" });
      continue;
    }
    const previousMissing = compatibleSources.length > 0
      ? new Set(validate({ evidence: compatibleSources, expectedDigests: expected.digests, pendingIds: preflight.pending }).missingInputs ?? [])
      : new Set(Object.keys(expected.digests));
    const nextMissing = new Set(validation.missingInputs ?? []);
    const reducesMissing = [...previousMissing].some((item) => !nextMissing.has(item));
    if (reducesMissing) {
      compatibleSources.push(...sourceEntries);
      compatibleFiles.push(file);
      compatibleRunIds.push(runId);
    } else {
      rejections.push({ runId, reason: `does not cover remaining missing inputs: ${[...previousMissing].join(", ")}` });
    }
  }
  const finalValidation = compatibleSources.length > 0
    ? validate({ evidence: compatibleSources, expectedDigests: expected.digests, pendingIds: preflight.pending })
    : null;
  const missingInputs = finalValidation?.missingInputs ?? Object.keys(expected.digests).sort();
  if (rejections.length > 0 || missingInputs.length > 0) {
    console.error(
      `SQL_PROOF_DIAGNOSTIC: missingInputs=[${missingInputs.join(",")}] rejections=${JSON.stringify(rejections)}`,
    );
  }
  return null;
}

export function requestProof(
  sha,
  targets,
  {
    listRuns = () => runs("supabase-sql-proof.yml"),
    dispatchWorkflow = (workflowArgs) => gh(workflowArgs),
    inputsDigest,
    describeRun = (run) => {
      try {
        const jobId = gh(["api", `repos/${REPOSITORY}/actions/runs/${run.databaseId}/jobs`,
          "--jq", '.jobs[] | select(.name == "Plan proportionate SQL proof" and .conclusion == "success") | .id']);
        if (!/^\d+$/.test(jobId)) return null;
        const log = gh(["api", `repos/${REPOSITORY}/actions/jobs/${jobId}/logs`]);
        return sqlProofKeyFromLog(log);
      } catch {
        return null;
      }
    },
  } = {},
) {
  if (!targets?.length) throw new Error("SQL_PROOF_TARGETS_MISSING");
  const key = sqlProofObligationKey({ targets, inputsDigest: inputsDigest ?? sqlProofInputsDigest(sha, targets) });
  const history = listRuns();
  const identical = history.filter((run) => {
    const declared = sqlProofKeyFromTitle(run.displayTitle);
    if (declared) return declared === key;
    return run.headSha === sha && describeRun(run) === key;
  });
  if (identical.some((run) => run.status !== "completed")) return "WAITING_SQL_PROOF";
  // findProof has already checked completed artifacts against the actual required inputs.
  const previous = identical[0]?.status === "completed"
    && ["failure", "timed_out", "startup_failure", "action_required"].includes(identical[0].conclusion)
    ? identical[0] : null;
  if (previous) throw new Error(`SQL_PROOF_CAUSAL_CORRECTION_REQUIRED_${previous.databaseId}`);
  dispatchWorkflow(["workflow", "run", "supabase-sql-proof.yml", "--ref", "main", "-f", "mode=complete-proof",
    "-f", "validation_mode=DEVELOPMENT", "-f", `sql_targets=${targets.join(",")}`, "-f", `obligation_key=${key}`]);
  return "REQUESTED_SQL_PROOF";
}

export function ensureBackup({ listRuns = () => runs("supabase-backup.yml"), viewRun = (id) => JSON.parse(gh(["run", "view", String(id), "--json", "jobs"])), requestBackup = () => gh(["workflow", "run", "supabase-backup.yml", "--ref", "main", "-f", "confirmation=BACKUP_PRODUCTION_NOW"]) } = {}) {
  const latest = listRuns()[0];
  const details = latest?.status === "completed"
    ? viewRun(latest.databaseId).jobs : [];
  const job = details.find((entry) => entry.name === "Export, encrypt, verify, and retain Supabase backup");
  const decision = backupDecision(latest, job?.conclusion === "success" ? job.steps : []);
  if (decision === "BLOCKED") throw new Error("BACKUP_FAILED_OR_UNVERIFIED");
  if (decision === "REQUIRED") {
    requestBackup();
    return "REQUESTED_BACKUP";
  }
  return decision === "VERIFIED" ? "VERIFIED" : "WAITING_BACKUP";
}

export function shouldReportConvergenceIssue(env = process.env) {
  return env.GITHUB_ACTIONS === "true" && typeof env.GITHUB_RUN_ID === "string"
    && /^\d+$/.test(env.GITHUB_RUN_ID) && /[1-9]/.test(env.GITHUB_RUN_ID);
}

export function reportIssue(code, pending = [], { env = process.env, runGh = gh, log = console.log } = {}) {
  if (!shouldReportConvergenceIssue(env)) {
    log(`CONVERGENCE_ISSUE_SKIPPED_NON_CI: ${code}`);
    return "SKIPPED_NON_CI";
  }
  const issues = JSON.parse(runGh(["issue", "list", "--state", "open",
    "--limit", "100", "--json", "number,title,body,assignees"]));
  const existing = issues.filter((issue) => issue.body?.includes(ISSUE_MARKER))
    .sort((a, b) => a.number - b.number)[0];
  const migrationText = pending.length ? pending.join(", ") : "non déterminées";
  const body = `${ISSUE_MARKER}\n\nLa convergence Supabase de production est bloquée.\n\n- Diagnostic : \`${code}\`\n- Migrations : ${migrationText}\n- Exécution : ${env.GITHUB_SERVER_URL ?? "https://github.com"}/${REPOSITORY}/actions/runs/${env.GITHUB_RUN_ID}\n\nCorriger la cause et relancer la convergence canonique. Aucun contournement des preuves ou de l'historique n'est autorisé.`;
  if (existing && existing.body?.includes(`Diagnostic : \`${code}\``)
    && existing.body?.includes(`Migrations : ${migrationText}\n`)
    && existing.assignees?.some((assignee) => assignee.login === "maxd4")) return "UNCHANGED";
  if (existing) {
    runGh(["issue", "edit", String(existing.number), "--body", body, "--add-assignee", "maxd4"]);
    return "UPDATED";
  }
  runGh(["issue", "create", "--title", ISSUE_TITLE, "--body", body, "--assignee", "maxd4"]);
  return "CREATED";
}

// Each entry binds a guarded migration to its deployed Web callers and tests.
// The SQL proof separately attests the exact current migration inputs.
const WEB_CONTRACTS = {
  "20261225000001": {
    sources: [["lib/http/api-errors.ts"]],
    tests: ["lib/http/api-errors.test.ts"],
  },
  "20261226000007": {
    sources: [["app/api/organizations/route.ts", "request_organization_directory_claim"]],
    tests: ["app/api/organizations/route.test.ts"],
  },
  "20261226000009": {
    sources: [["app/api/actions/[actionId]/participation-structure/route.ts", "action_participation_structure_choice"],
      ["app/api/actions/[actionId]/collection-contributors/route.ts", "set_action_collection_contributors"]],
    tests: ["app/api/actions/[actionId]/collection-and-participation-routes.test.ts"],
  },
  "20261226000011": {
    sources: [["lib/actions/participation/collection-distribution.server.ts", "set_collection_part_decision"]],
    tests: ["lib/actions/participation/collection-distribution.test.ts"],
  },
  "20261226000012": {
    sources: [["lib/environmental-impact-estimator/environmental-goals.server.ts", "sync_environmental_goal_balance"]],
    tests: ["lib/environmental-impact-estimator/environmental-goals.server.test.ts"],
  },
};

export function selectWebContracts(migrations) {
  const selected = [];
  for (const { id, sql } of migrations) {
    if (!/^[\t ]*-- WEB_COMPATIBILITY_REQUIRED:/m.test(sql)) continue;
    if (!/^[\t ]*-- WEB_COMPATIBILITY_REQUIRED: pt409-v1[\t ]*$/m.test(sql)) {
      throw new Error("WEB_CONTRACT_UNKNOWN");
    }
    const contract = WEB_CONTRACTS[id];
    if (!contract) throw new Error("WEB_CONTRACT_REVIEW_REQUIRED");
    selected.push(contract);
  }
  return selected;
}

export function verifyContractSources(contracts, readSource) {
  for (const contract of contracts) {
    for (const [file, rpc] of contract.sources) {
      const source = readSource(file);
      if (typeof source !== "string" || !source.includes('"PT409"') ||
        (rpc && !source.includes(`.rpc("${rpc}"`))) throw new Error("WEB_CONTRACT_INCOMPATIBLE");
    }
  }
}

const RPC_ARGUMENTS = {
  request_organization_directory_claim: ["p_entry", "p_actor"],
  action_participation_structure_choice: ["p_action_id", "p_actor", "p_set", "p_key", "p_expected_revision"],
  set_action_collection_contributors: ["p_action_id", "p_actor", "p_request_id", "p_keys", "p_expected"],
  set_collection_part_decision: ["p_action", "p_actor", "p_participant", "p_request", "p_source", "p_expected", "p_decision", "p_org", "p_reason"],
  sync_environmental_goal_balance: ["k", "owner_id", "actor", "sources", "command"],
};

export function verifyRpcSignatures(contracts, migrations) {
  const names = new Set(contracts.flatMap((contract) => contract.sources.map(([, rpc]) => rpc).filter(Boolean)));
  for (const name of names) {
    const expected = RPC_ARGUMENTS[name];
    if (!expected) throw new Error("WEB_RPC_CONTRACT_UNKNOWN");
    let signature = null;
    const declaration = new RegExp(`\\bcreate\\s+(?:or\\s+replace\\s+)?function\\s+public\\.${name}\\s*\\(([^)]*)\\)`, "gi");
    const removal = new RegExp(`\\b(?:drop\\s+function(?:\\s+if\\s+exists)?|alter\\s+function)\\s+public\\.${name}\\s*\\(`, "i");
    for (const { sql } of migrations) {
      // A later alteration needs review unless a new declaration follows it.
      const events = [...sql.matchAll(declaration)].map((match) => ({ index: match.index, args: match[1] }));
      const removed = removal.exec(sql);
      if (removed) events.push({ index: removed.index, args: null });
      for (const event of events.sort((a, b) => a.index - b.index)) signature = event.args;
    }
    const args = signature?.split(",").map((arg) => arg.trim().match(/^([a-z_][a-z0-9_]*)\s+.+$/i)?.[1]?.toLowerCase());
    if (!args || args.some((arg) => !arg) || args.length !== expected.length ||
      expected.some((arg) => !args.includes(arg))) throw new Error("WEB_RPC_CONTRACT_INCOMPATIBLE");
  }
}

export function verifyDeployment({ alias, deployment, projectId, cliSha = null }) {
  const meta = deployment?.meta ?? {};
  const sha = deployment?.gitSource?.sha ?? meta.githubCommitSha ?? meta.gitCommitSha ?? cliSha;
  if (!projectId || alias?.projectId !== projectId || !alias.deploymentId || alias.deletedAt ||
    deployment?.id !== alias.deploymentId || deployment.projectId !== projectId ||
    deployment.target !== "production" || deployment.readyState !== "READY" ||
    !/^[0-9a-f]{40}$/i.test(sha ?? "")) throw new Error("WEB_COMPATIBILITY_DEPLOYMENT_UNVERIFIED");
  return { sha, deploymentId: alias.deploymentId };
}

async function deployedWeb() {
  const token = process.env.VERCEL_TOKEN?.trim();
  const teamId = process.env.VERCEL_ORG_ID?.trim() || "";
  if (!token) throw new Error("WEB_COMPATIBILITY_AUTH_UNAVAILABLE");
  const get = async (endpoint) => {
    const url = new URL(endpoint, "https://api.vercel.com");
    if (teamId) url.searchParams.set("teamId", teamId);
    const response = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error("WEB_COMPATIBILITY_API_UNAVAILABLE");
    return response.json();
  };
  const alias = await get("/v4/aliases/cleanmymap.fr");
  const projectId = process.env.VERCEL_PROJECT_ID?.trim() || alias.projectId;
  if (!projectId || !alias.deploymentId || alias.deletedAt) throw new Error("WEB_COMPATIBILITY_ALIAS_UNVERIFIED");
  const project = await inspectVercelProjectCompatibility({ repositoryRoot: process.cwd(), token, projectId, teamId });
  if (!project.valid) throw new Error("WEB_COMPATIBILITY_PROJECT_UNVERIFIED");
  const deployment = await get(`/v13/deployments/${encodeURIComponent(alias.deploymentId)}`);
  const meta = deployment.meta ?? {};
  const cliSha = meta.cleanmymapProvenanceVersion === "1" && /^[0-9a-f]{40}$/i.test(meta.cleanmymapGitSha ?? "")
    && /^[0-9a-f]{64}$/i.test(meta.cleanmymapValidationFingerprint ?? "")
    && /^[0-9a-f]{40}$/i.test(meta.cleanmymapTreeSha ?? "")
    && spawnSync("git", ["rev-parse", "--verify", `${meta.cleanmymapGitSha}^{tree}`], { encoding: "utf8" }).stdout?.trim() === meta.cleanmymapTreeSha
    ? meta.cleanmymapGitSha : null;
  const result = verifyDeployment({ alias, deployment, projectId, cliSha });
  if (spawnSync("git", ["cat-file", "-e", `${result.sha}^{commit}`]).status !== 0 ||
    spawnSync("git", ["merge-base", "--is-ancestor", result.sha, "HEAD"]).status !== 0) {
    throw new Error("WEB_COMPATIBILITY_SOURCE_UNVERIFIED");
  }
  return result;
}

// These probes exercise the deployed RPC adapters with PostgreSQL conflict and
// authorization errors. They run only in the disposable source snapshot.
const WEB_PROBES = {
  "app/api/organizations/route.test.ts": `
import { test, expect, vi } from "vitest";
const mocks = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: async () => ({ ok: true, userId: "actor" }) }));
vi.mock("@/lib/rate-limit/server", () => ({ enforceServerRateLimitForAuthenticatedUser: async () => null }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: () => ({ rpc: mocks.rpc }) }));
vi.mock("@/lib/organizations/service", () => ({}));
import { POST } from "./app/api/organizations/route";
test.each([["PT409", 409], ["42501", 403]])("directory RPC %s", async (code, status) => {
  mocks.rpc.mockResolvedValue({ error: { code } });
  const response = await POST(new Request("https://example.test", { method: "POST",
    body: JSON.stringify({ operation: "claim_directory", entryId: "entry" }) }));
  expect(response.status).toBe(status);
  expect(mocks.rpc).toHaveBeenCalledWith("request_organization_directory_claim", { p_entry: "entry", p_actor: "actor" });
});
`,
  "lib/actions/participation/collection-distribution.test.ts": `
import { test, expect, vi } from "vitest";
const mocks = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: () => ({ rpc: mocks.rpc }) }));
import { readCollectionDistribution } from "./lib/actions/participation/collection-distribution.server";
test.each([["PT409", 409], ["42501", 403]])("distribution RPC %s", async (code, status) => {
  mocks.rpc.mockResolvedValue({ error: { code } });
  await expect(readCollectionDistribution("action", "actor")).rejects.toMatchObject({ status });
  expect(mocks.rpc).toHaveBeenCalledWith("read_collection_distribution",
    { p_action: "action", p_actor: "actor", p_org: null, p_summary: false });
});
`,
  "lib/environmental-impact-estimator/environmental-goals.server.test.ts": `
import { test, expect, vi } from "vitest";
const mocks = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: () => ({ rpc: mocks.rpc }) }));
import { syncGoalBalance } from "./lib/environmental-impact-estimator/environmental-goals.server";
test.each([["PT409", 409], ["42501", 403]])("goal RPC %s", async (code, status) => {
  mocks.rpc.mockResolvedValueOnce({ data: [], error: null }).mockResolvedValueOnce({ error: { code } });
  await expect(syncGoalBalance({ kind: "personal" }, "actor")).rejects.toMatchObject({ status });
  expect(mocks.rpc).toHaveBeenLastCalledWith("sync_environmental_goal_balance",
    { k: "personal", owner_id: "actor", actor: "actor", sources: [], command: null });
});
`,
};

export function verifyWebSnapshot(deployment, contracts, directory) {
  const sha = deployment.sha;
  // The installed test toolchain must match the deployed snapshot's inputs.
  if (spawnSync("git", ["diff", "--quiet", sha, "HEAD", "--", "package-lock.json", "package.json",
    "apps/web/package.json", "apps/web/vitest.config.mts", "apps/web/tsconfig.json"]).status !== 0) {
    throw new Error("WEB_CONTRACT_PROOF_UNAVAILABLE");
  }
  const snapshot = path.join(directory, "web-snapshot");
  fs.mkdirSync(snapshot);
  const archive = path.join(directory, "web.tar");
  const fd = fs.openSync(archive, "w");
  try {
    const result = spawnSync("git", ["archive", "--format=tar", sha, "apps/web/src", "apps/web/vitest.config.mts",
      "apps/web/tsconfig.json", "apps/web/package.json"], { stdio: ["ignore", fd, "pipe"], timeout: 120000 });
    if (result.status !== 0 || fs.fstatSync(fd).size > 256 * 1024 * 1024) throw new Error("WEB_CONTRACT_PROOF_UNAVAILABLE");
  } finally { fs.closeSync(fd); }
  const unpack = spawnSync("tar", ["-xf", archive, "-C", snapshot], { timeout: 120000, windowsHide: true });
  if (unpack.status !== 0) throw new Error("WEB_CONTRACT_PROOF_UNAVAILABLE");
  const webRoot = path.join(snapshot, "apps/web");
  fs.symlinkSync(path.resolve("node_modules"), path.join(snapshot, "node_modules"), process.platform === "win32" ? "junction" : "dir");
  if (fs.existsSync("apps/web/node_modules")) {
    fs.symlinkSync(path.resolve("apps/web/node_modules"), path.join(webRoot, "node_modules"), process.platform === "win32" ? "junction" : "dir");
  }
  verifyContractSources(contracts, (file) => {
    try { return fs.readFileSync(path.join(webRoot, "src", file), "utf8"); } catch { return null; }
  });
  const tests = [...new Set(contracts.flatMap((contract) => contract.tests))];
  for (const [index, test] of [...tests].entries()) {
    if (!WEB_PROBES[test]) continue;
    const probe = `compatibility-convergence-${index}.test.ts`;
    const probePath = path.join(webRoot, "src", probe);
    fs.writeFileSync(probePath, WEB_PROBES[test], { flag: "wx" });
    tests.push(probe);
  }
  const report = path.join(directory, "web-contract-results.json");
  const vitest = path.resolve("node_modules/vitest/vitest.mjs");
  const result = spawnSync(process.execPath, [vitest, "run", "--maxWorkers=2", "--reporter=json", `--outputFile=${report}`,
    ...tests.map((file) => `src/${file}`)], { cwd: webRoot, encoding: "utf8", timeout: 180000, maxBuffer: 8 * 1024 * 1024, windowsHide: true });
  let evidence;
  try { evidence = JSON.parse(fs.readFileSync(report, "utf8")); } catch { throw new Error("WEB_CONTRACT_PROOF_UNAVAILABLE"); }
  if (result.status !== 0 || evidence.success !== true || !tests.every((file) =>
    evidence.testResults?.some((suite) => path.relative(webRoot, suite.name).replaceAll("\\", "/") === `src/${file}`
      && suite.status === "passed" && suite.assertionResults?.some((test) => test.status === "passed")
      && suite.assertionResults.every((test) => test.status === "passed")))) {
    throw new Error("WEB_CONTRACT_INCOMPATIBLE");
  }
  console.log(`WEB_CONTRACTS_PASS: deployment=${deployment.deploymentId} sha=${sha} tests=${tests.join(",")}`);
}

async function verifyWebCompatibility(pending, directory, proof) {
  const root = "apps/web/supabase/migrations";
  const files = fs.readdirSync(root);
  const migrations = pending.map((id) => {
    const matches = files.filter((file) => file.startsWith(`${id}_`));
    if (matches.length !== 1) throw new Error("MIGRATION_FILE_UNVERIFIED");
    return { id, sql: fs.readFileSync(path.join(root, matches[0]), "utf8") };
  });
  const contracts = selectWebContracts(migrations);
  if (!contracts.length) return null;
  // Guarded SQL must be covered by the same validated, exact-input SQL proof.
  const sensitive = new Set(readLocalMigrations().filter((entry) => entry.riskClass === "SENSITIVE").map((entry) => entry.id));
  if (!proof || migrations.some(({ id, sql }) => sql.includes("-- WEB_COMPATIBILITY_REQUIRED:") && !sensitive.has(id))) {
    throw new Error("WEB_CONTRACT_SQL_PROOF_REQUIRED");
  }
  verifyRpcSignatures(contracts, files.filter((file) => file.endsWith(".sql")).sort()
    .map((file) => ({ sql: fs.readFileSync(path.join(root, file), "utf8") })));
  const deployment = await deployedWeb();
  verifyWebSnapshot(deployment, contracts, directory);
  return deployment;
}

export function assertPreflightStable(initial, final) {
  if (convergenceDecision(final) !== "READY" || JSON.stringify(final.pending) !== JSON.stringify(initial.pending)) {
    throw new Error("PREFLIGHT_CHANGED");
  }
}

export function assertMainStable(expected, observed) {
  if (expected !== observed) throw new Error("CANDIDATE_CHANGED");
}

export async function runConvergence({
  candidate = assertCandidate, preflight = runPreflight, locateProof = findProof,
  askProof = requestProof, backup = ensureBackup, verifyWeb = verifyWebCompatibility,
  currentWeb = deployedWeb, applyMigrations = () => {
    const command = packageManagerInvocation({
      name: "npx", platform: process.platform, executable: process.platform === "win32" ? "npx.cmd" : "npx",
    });
    return spawnSync(command.executable, [...command.prefixArgs, "supabase", "db", "push", "--linked", "--yes"], {
      cwd: path.resolve("apps/web"), encoding: "utf8", timeout: 15 * 60_000, maxBuffer: 8 * 1024 * 1024,
      shell: false, windowsHide: true,
    });
  },
  notify = reportIssue,
} = {}) {
  let pending = [];
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-supabase-convergence-"));
  try {
    if (process.env.SUPABASE_PROJECT_REF !== PROJECT) throw new Error("TARGET_BLOCKED");
    const sha = candidate();
    const noEvidence = path.join(directory, "absent.json");
    const initial = preflight({ argv: ["--dry-run", `--evidence=${noEvidence}`] });
    pending = initial.pending;
    const decision = convergenceDecision(initial);
    if (decision === "ALIGNED") return "ALIGNED";
    if (decision !== "READY" && decision !== "PROOF_REQUIRED") {
      throw new Error(`PREFLIGHT_${decision}_${(initial.causes ?? []).map((cause) => cause.code).join("_")}`);
    }
    let proof = null;
    if (initial.sensitivePendingCount > 0) {
      proof = locateProof(initial, directory);
      if (!proof) return askProof(sha, initial.requiredProofTargets);
      const backupStatus = backup();
      if (backupStatus !== "VERIFIED") return backupStatus;
    }
    const webDeployment = await verifyWeb(pending, directory, proof);
    const args = ["--dry-run", `--evidence=${proof?.file ?? noEvidence}`];
    const final = preflight({ argv: args });
    assertPreflightStable(initial, final);
    if (webDeployment && JSON.stringify(await currentWeb()) !== JSON.stringify(webDeployment)) throw new Error("WEB_DEPLOYMENT_CHANGED");
    assertMainStable(sha, candidate());
    console.log(`APPLYING: project=${PROJECT} candidate=${sha} migrations=${pending.join(",")} proof=${proof?.runId ?? "NOT_REQUIRED"}`);
    const apply = applyMigrations();
    const post = preflight({ argv: args });
    if (post.status !== "ALIGNED" || post.pendingCount !== 0) {
      const sqlstate = String(apply.stderr ?? "").match(/\bSQLSTATE\s*[:=]?\s*([0-9A-Z]{5})\b/i)?.[1]?.toUpperCase();
      throw new Error(apply.status === 0 ? "POSTFLIGHT_NOT_ALIGNED"
        : sqlstate ? `CLI_APPLY_FAILED_SQLSTATE_${sqlstate}` : "CLI_APPLY_FAILED_OR_TIMED_OUT");
    }
    return "ALIGNED";
  } catch (error) {
    const code = error instanceof Error && /^[A-Z0-9_]+$/.test(error.message) ? error.message : "CONVERGENCE_EXECUTION_FAILED";
    console.error(`BLOCKED: ${code} migrations=${pending.join(",") || "UNKNOWN"}`);
    notify(code, pending);
    return "BLOCKED";
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes("--report-link-failure")) {
    reportIssue("PROJECT_LINK_FAILED");
  } else {
    const result = await runConvergence();
    console.log(`SUPABASE_CONVERGENCE: ${result}`);
    if (result === "BLOCKED") process.exitCode = 1;
  }
}
