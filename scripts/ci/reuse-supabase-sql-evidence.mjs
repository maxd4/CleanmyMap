#!/usr/bin/env node

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { verifyGitHubActionsRun } from "./supabase-convergence-gate.mjs";

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const repository = "maxd4/CleanmyMap";
const workflowFile = "supabase-sql-proof.yml";
const artifactName = "cleanmymap-supabase-sql-evidence";
const requiredStages = ["bootstrap", "dbReset", "migrations", "seed", "schemaSeedValidation", "sqlProofRunner"];

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function listCurrentMigrations(root) {
  const directory = path.join(root, "apps", "web", "supabase", "migrations");
  return readdirSync(directory)
    .filter((name) => /^\d{14}_.+\.sql$/.test(name))
    .sort()
    .map((name) => {
      const file = `apps/web/supabase/migrations/${name}`;
      return { id: name.slice(0, 14), path: file, contentSha256: sha256(readFileSync(path.join(root, file))) };
    });
}

export function validateReusableSqlEvidence({
  evidence,
  candidateSha,
  selectedTargets = [],
  expectedMigrations,
  expectedTargetDigests,
  verifyGitHubRun = verifyGitHubActionsRun,
} = {}) {
  if (!evidence || typeof evidence !== "object" || Array.isArray(evidence)) return { valid: false, reason: "evidence is missing or malformed" };
  if (evidence.schemaVersion !== 2 || evidence.kind !== "cleanmymap-supabase-sql-evidence" || evidence.workflow !== "supabase-sql-proof-ephemeral") {
    return { valid: false, reason: "evidence schema or owner is not canonical" };
  }
  if (evidence.provenance !== "COMMITTED_SNAPSHOT" || evidence.outcome !== "PASS" || evidence.candidateSha !== candidateSha || evidence.headSha !== candidateSha) {
    return { valid: false, reason: "evidence is not a PASS for this exact committed candidate" };
  }
  const provenance = evidence.githubActions;
  if (!provenance || provenance.repository !== repository || provenance.workflow !== "supabase-sql-proof-ephemeral" || provenance.ref !== "refs/heads/main" || !/^\d+$/.test(String(provenance.runId ?? ""))) {
    return { valid: false, reason: "evidence has no canonical GitHub Actions provenance" };
  }
  const runCheck = verifyGitHubRun({
    repository: provenance.repository,
    workflow: provenance.workflow,
    ref: provenance.ref,
    runId: provenance.runId,
    runAttempt: provenance.runAttempt,
    candidateSha: evidence.candidateSha,
  });
  if (!runCheck?.ok) return { valid: false, reason: runCheck?.reason ?? "GitHub Actions provenance did not pass" };
  if (!Array.isArray(evidence.workflowStages) || requiredStages.some((stage) => {
    const matches = evidence.workflowStages.filter((entry) => entry?.stage === stage);
    return matches.length !== 1 || matches[0].status !== "PASS";
  })) return { valid: false, reason: "one or more required replay stages are not PASS" };
  if (!Array.isArray(evidence.records) || evidence.records.length === 0 || evidence.records.some((record) => record?.status !== "INTEGRATION_PROOF" || record?.outcome !== "PASS")) {
    return { valid: false, reason: "evidence contains a missing or non-PASS proof record" };
  }
  if (!Array.isArray(evidence.migrations) || !Array.isArray(expectedMigrations) || evidence.migrations.length !== expectedMigrations.length) {
    return { valid: false, reason: "migration inventory differs from the current candidate" };
  }
  const evidenceMigrations = new Map(evidence.migrations.map((entry) => [entry?.path, entry]));
  if (evidenceMigrations.size !== expectedMigrations.length || expectedMigrations.some((expected) => {
    const actual = evidenceMigrations.get(expected.path);
    return actual?.id !== expected.id || actual?.contentSha256 !== expected.contentSha256;
  })) return { valid: false, reason: "one or more migration hashes differ from the current candidate" };
  if (!Array.isArray(selectedTargets) || selectedTargets.length === 0) {
    if (evidence.selectionMode !== "full") return { valid: false, reason: "a full proof can only reuse a full SQL campaign" };
  } else {
    if (evidence.selectionMode !== "full" && evidence.selectionMode !== "targeted") return { valid: false, reason: "SQL proof selection mode is missing" };
    if (evidence.selectionMode === "targeted" && !Array.isArray(evidence.selectedTargets)) return { valid: false, reason: "targeted evidence has no canonical target list" };
    const evidenceTargets = new Set(evidence.selectionMode === "full" ? evidence.records.map((record) => record.path) : evidence.selectedTargets);
    const records = new Map(evidence.records.map((record) => [record.path, record]));
    const missingTargets = selectedTargets.filter((target) => {
      const record = records.get(target);
      return !evidenceTargets.has(target) || !record || record.status !== "INTEGRATION_PROOF" || record.outcome !== "PASS" || record.contentSha256 !== expectedTargetDigests?.[target];
    });
    if (missingTargets.length > 0) return { valid: false, reason: `requested SQL proof targets are not covered by exact PASS records: ${missingTargets.join(", ")}`, missingTargets };
  }
  return { valid: true, reason: `exact-candidate SQL evidence from run ${provenance.runId} is reusable`, runId: String(provenance.runId), recordCount: evidence.records.length };
}

function readTargets() {
  const raw = String(process.env.CMM_SUPABASE_SQL_TARGETS ?? "").trim();
  return raw ? [...new Set(raw.split(",").map((target) => target.trim()).filter(Boolean))] : [];
}

function findEvidenceFile(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const candidate = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      const nested = findEvidenceFile(candidate);
      if (nested) return nested;
    } else if (entry.name === "supabase-sql.json") return candidate;
  }
  return null;
}

function writeOutput(name, value) {
  const output = process.env.GITHUB_OUTPUT;
  if (output) appendFileSync(output, `${name}=${String(value)}\n`, "utf8");
}

export function tryReuseSqlEvidence({
  candidateSha = process.env.GITHUB_SHA,
  repositoryRoot: root = repositoryRoot,
  selectedTargets = readTargets(),
  environment = process.env,
  runCommand = (args, options = {}) => execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...options }),
  verifyGitHubRun = verifyGitHubActionsRun,
} = {}) {
  const currentMigrations = listCurrentMigrations(root);
  const targetDigests = Object.fromEntries(selectedTargets.map((target) => [target, sha256(readFileSync(path.join(root, target)))]));
  let runs;
  try {
    runs = JSON.parse(runCommand([
      "run", "list", "--repo", repository, "--workflow", workflowFile, "--branch", "main", "--status", "success", "--limit", "20",
      "--json", "databaseId,headSha,headBranch,status,conclusion",
    ], { env: environment }));
  } catch {
    return { reused: false, reason: "completed SQL proof runs could not be enumerated" };
  }
  if (!Array.isArray(runs)) return { reused: false, reason: "completed SQL proof run inventory is malformed" };
  const candidates = runs.filter((run) => String(run.databaseId ?? "") !== String(environment.GITHUB_RUN_ID ?? "")
    && String(run.headSha ?? "").toLowerCase() === String(candidateSha).toLowerCase()
    && run.headBranch === "main" && run.status === "completed" && run.conclusion === "success");
  for (const candidate of candidates) {
    const temporaryRoot = path.join(root, "artifacts", "ci");
    mkdirSync(temporaryRoot, { recursive: true });
    const temporaryDirectory = mkdtempSync(path.join(temporaryRoot, "supabase-evidence-reuse-"));
    try {
      try {
        runCommand(["run", "download", String(candidate.databaseId), "--repo", repository, "--name", artifactName, "--dir", temporaryDirectory], { env: environment });
      } catch {
        continue;
      }
      const evidenceFile = findEvidenceFile(temporaryDirectory);
      if (!evidenceFile) continue;
      let evidence;
      try { evidence = JSON.parse(readFileSync(evidenceFile, "utf8")); }
      catch { continue; }
      const validation = validateReusableSqlEvidence({
        evidence,
        candidateSha,
        selectedTargets,
        expectedMigrations: currentMigrations,
        expectedTargetDigests: targetDigests,
        verifyGitHubRun,
      });
      if (!validation.valid) continue;
      const destination = path.join(root, "artifacts", "ci", "supabase-sql-evidence.json");
      const destinationDirectory = path.dirname(destination);
      if (!existsSync(destinationDirectory)) mkdirSync(destinationDirectory, { recursive: true });
      copyFileSync(evidenceFile, destination);
      return { reused: true, reason: validation.reason, runId: validation.runId, recordCount: validation.recordCount };
    } finally {
      rmSync(temporaryDirectory, { recursive: true, force: true });
    }
  }
  return { reused: false, reason: candidates.length > 0 ? "no exact-candidate artifact covers the requested targets and migrations" : "no completed successful SQL run exists for this exact candidate" };
}

export function main() {
  const dispatch = String(process.env.GITHUB_EVENT_NAME ?? "") === "workflow_dispatch";
  const mode = String(process.env.INPUT_VALIDATION_MODE ?? "DEVELOPMENT").toUpperCase();
  if (!dispatch && String(process.env.GITHUB_EVENT_NAME ?? "") === "schedule") {
    writeOutput("reused", "false");
    console.log("SQL_PROOF_REUSE: skipped schedule requires FULL campaign");
    return 0;
  }
  if (mode !== "DEVELOPMENT") {
    writeOutput("reused", "false");
    console.log("SQL_PROOF_REUSE: skipped FULL/RELEASE campaigns are never reused");
    return 0;
  }
  const result = tryReuseSqlEvidence();
  writeOutput("reused", result.reused ? "true" : "false");
  if (result.reused) writeOutput("source_run_id", result.runId);
  console.log(`SQL_PROOF_REUSE: ${result.reused ? "PASS_REUSED" : "NO_MATCH"} ${result.reason}`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  process.exitCode = main();
}
