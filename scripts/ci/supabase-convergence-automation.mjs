#!/usr/bin/env node

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildSensitiveExpectedDigests, readLocalMigrations, runPreflight } from "./supabase-migration-preflight.mjs";
import { validateEphemeralEvidence } from "./supabase-convergence-gate.mjs";
import { inspectVercelProjectCompatibility } from "./deploy-validation.mjs";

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
    "--json", "databaseId,headSha,headBranch,status,conclusion,createdAt,event"]));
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

function findProof(preflight, directory) {
  const analyses = readLocalMigrations();
  const sensitive = analyses.filter((entry) => preflight.pending.includes(entry.id) && entry.riskClass === "SENSITIVE");
  const expected = buildSensitiveExpectedDigests(sensitive, { allAnalyses: analyses, pendingIds: preflight.pending });
  if (expected.missingFiles.length || expected.missingProofDeclarations.length) throw new Error("PROOF_INPUTS_MISSING");
  for (const run of runs("supabase-sql-proof.yml").filter((entry) => entry.status === "completed" && entry.conclusion === "success")) {
    const destination = path.join(directory, String(run.databaseId));
    fs.mkdirSync(destination);
    try {
      gh(["run", "download", String(run.databaseId), "--name", "cleanmymap-supabase-sql-evidence", "--dir", destination]);
      const file = path.join(destination, "evidence", "supabase-sql.json");
      const evidence = JSON.parse(fs.readFileSync(file, "utf8"));
      const validation = validateEphemeralEvidence({ evidence, expectedDigests: expected.digests, pendingIds: preflight.pending });
      if (validation.valid) return { file, runId: run.databaseId };
    } catch {
      // An expired or incompatible artifact cannot authorize application.
    }
  }
  return null;
}

function requestProof(sha, targets) {
  const history = runs("supabase-sql-proof.yml");
  if (history.some((run) => run.headSha === sha && run.status !== "completed")) return "WAITING_SQL_PROOF";
  const previous = history.find((run) => run.headSha === sha && run.event === "workflow_dispatch" && run.status === "completed");
  if (previous) throw new Error(`SQL_PROOF_FAILED_OR_INCOMPATIBLE_${previous.databaseId}`);
  if (!targets?.length) throw new Error("SQL_PROOF_TARGETS_MISSING");
  gh(["workflow", "run", "supabase-sql-proof.yml", "--ref", "main", "-f", "mode=complete-proof",
    "-f", "validation_mode=DEVELOPMENT", "-f", `sql_targets=${targets.join(",")}`]);
  return "REQUESTED_SQL_PROOF";
}

function ensureBackup() {
  const latest = runs("supabase-backup.yml")[0];
  const details = latest?.status === "completed"
    ? JSON.parse(gh(["run", "view", String(latest.databaseId), "--json", "jobs"])).jobs : [];
  const job = details.find((entry) => entry.name === "Export, encrypt, verify, and retain Supabase backup");
  const decision = backupDecision(latest, job?.conclusion === "success" ? job.steps : []);
  if (decision === "BLOCKED") throw new Error("BACKUP_FAILED_OR_UNVERIFIED");
  if (decision === "REQUIRED") {
    gh(["workflow", "run", "supabase-backup.yml", "--ref", "main", "-f", "confirmation=BACKUP_PRODUCTION_NOW"]);
    return "REQUESTED_BACKUP";
  }
  return decision === "VERIFIED" ? "VERIFIED" : "WAITING_BACKUP";
}

function reportIssue(code, pending = []) {
  const issues = JSON.parse(gh(["issue", "list", "--state", "open", "--search", `"${ISSUE_TITLE}" in:title`,
    "--limit", "100", "--json", "number,title,body,assignees"]));
  const existing = issues.find((issue) => issue.title === ISSUE_TITLE && issue.body?.includes(ISSUE_MARKER));
  const body = `${ISSUE_MARKER}\n\nLa convergence Supabase de production est bloquée.\n\n- Diagnostic : \`${code}\`\n- Migrations : ${pending.length ? pending.join(", ") : "non déterminées"}\n- Exécution : ${process.env.GITHUB_SERVER_URL ?? "https://github.com"}/${REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID ?? "unknown"}\n\nCorriger la cause et relancer la convergence canonique. Aucun contournement des preuves ou de l'historique n'est autorisé.`;
  if (existing && existing.body?.includes(`Diagnostic : \`${code}\``)
    && existing.body?.includes(`Migrations : ${pending.length ? pending.join(",") : "non déterminées"}`)
    && existing.assignees?.some((assignee) => assignee.login === "maxd4")) return;
  if (existing) gh(["issue", "edit", String(existing.number), "--body", body, "--add-assignee", "maxd4"]);
  else gh(["issue", "create", "--title", ISSUE_TITLE, "--body", body, "--assignee", "maxd4"]);
}

async function verifyWebCompatibility(pending) {
  const guarded = pending.map((id) => fs.readdirSync("apps/web/supabase/migrations")
    .find((file) => file.startsWith(`${id}_`))).filter((file) => file &&
      fs.readFileSync(path.join("apps/web/supabase/migrations", file), "utf8").includes("-- WEB_COMPATIBILITY_REQUIRED: pt409-v1"));
  if (!guarded.length) return;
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
  if (!projectId) throw new Error("WEB_COMPATIBILITY_PROJECT_UNVERIFIED");
  const project = await inspectVercelProjectCompatibility({ repositoryRoot: process.cwd(), token, projectId, teamId });
  if (!project.valid) throw new Error("WEB_COMPATIBILITY_PROJECT_UNVERIFIED");
  if (alias.projectId !== projectId || !alias.deploymentId || alias.deletedAt) throw new Error("WEB_COMPATIBILITY_ALIAS_UNVERIFIED");
  const deployment = await get(`/v13/deployments/${encodeURIComponent(alias.deploymentId)}`);
  const meta = deployment.meta ?? {};
  const cliSha = meta.cleanmymapProvenanceVersion === "1" && /^[0-9a-f]{40}$/i.test(meta.cleanmymapGitSha ?? "")
    && /^[0-9a-f]{64}$/i.test(meta.cleanmymapValidationFingerprint ?? "")
    && /^[0-9a-f]{40}$/i.test(meta.cleanmymapTreeSha ?? "")
    && spawnSync("git", ["rev-parse", "--verify", `${meta.cleanmymapGitSha}^{tree}`], { encoding: "utf8" }).stdout?.trim() === meta.cleanmymapTreeSha
    ? meta.cleanmymapGitSha : null;
  const sha = deployment.gitSource?.sha ?? meta.githubCommitSha ?? meta.gitCommitSha ?? cliSha;
  if (deployment.projectId !== projectId || deployment.target !== "production" || deployment.readyState !== "READY" ||
      !/^[0-9a-f]{40}$/i.test(sha ?? "")) throw new Error("WEB_COMPATIBILITY_DEPLOYMENT_UNVERIFIED");
  for (const file of guarded) {
    const introduced = command("git", ["log", "--diff-filter=A", "-n", "1", "--format=%H", "--", `apps/web/supabase/migrations/${file}`]);
    if (!introduced || spawnSync("git", ["merge-base", "--is-ancestor", introduced, sha]).status !== 0 ||
      spawnSync("git", ["diff", "--quiet", sha, "HEAD", "--", "apps/web/src"]).status !== 0)
      throw new Error("WEB_COMPATIBILITY_NOT_DEPLOYED");
  }
}

export async function runConvergence() {
  let pending = [];
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-supabase-convergence-"));
  try {
    if (process.env.SUPABASE_PROJECT_REF !== PROJECT) throw new Error("TARGET_BLOCKED");
    const sha = assertCandidate();
    const noEvidence = path.join(directory, "absent.json");
    const initial = runPreflight({ argv: ["--dry-run", `--evidence=${noEvidence}`] });
    pending = initial.pending;
    const decision = convergenceDecision(initial);
    if (decision === "ALIGNED") return "ALIGNED";
    if (decision !== "READY" && decision !== "PROOF_REQUIRED") {
      throw new Error(`PREFLIGHT_${decision}_${(initial.causes ?? []).map((cause) => cause.code).join("_")}`);
    }
    let proof = null;
    if (initial.sensitivePendingCount > 0) {
      proof = findProof(initial, directory);
      if (!proof) return requestProof(sha, initial.requiredProofTargets);
      const backup = ensureBackup();
      if (backup !== "VERIFIED") return backup;
    }
    await verifyWebCompatibility(pending);
    const args = ["--dry-run", `--evidence=${proof?.file ?? noEvidence}`];
    const final = runPreflight({ argv: args });
    if (convergenceDecision(final) !== "READY" || JSON.stringify(final.pending) !== JSON.stringify(pending)) {
      throw new Error("PREFLIGHT_CHANGED");
    }
    if (assertCandidate() !== sha) throw new Error("CANDIDATE_CHANGED");
    console.log(`APPLYING: project=${PROJECT} candidate=${sha} migrations=${pending.join(",")} proof=${proof?.runId ?? "NOT_REQUIRED"}`);
    const apply = spawnSync("npx", ["supabase", "db", "push", "--linked", "--yes"], {
      cwd: path.resolve("apps/web"), encoding: "utf8", timeout: 15 * 60_000, maxBuffer: 8 * 1024 * 1024,
    });
    const post = runPreflight({ argv: args });
    if (post.status !== "ALIGNED" || post.pendingCount !== 0) {
      const sqlstate = String(apply.stderr ?? "").match(/\bSQLSTATE\s*[:=]?\s*([0-9A-Z]{5})\b/i)?.[1]?.toUpperCase();
      throw new Error(apply.status === 0 ? "POSTFLIGHT_NOT_ALIGNED"
        : sqlstate ? `CLI_APPLY_FAILED_SQLSTATE_${sqlstate}` : "CLI_APPLY_FAILED_OR_TIMED_OUT");
    }
    return "ALIGNED";
  } catch (error) {
    const code = error instanceof Error && /^[A-Z0-9_]+$/.test(error.message) ? error.message : "CONVERGENCE_EXECUTION_FAILED";
    console.error(`BLOCKED: ${code} migrations=${pending.join(",") || "UNKNOWN"}`);
    reportIssue(code, pending);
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
