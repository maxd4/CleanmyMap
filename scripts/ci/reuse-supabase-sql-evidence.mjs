#!/usr/bin/env node

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { appendFileSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { verifyGitHubActionsRun } from "./supabase-convergence-gate.mjs";
import { canonicalProofInputEvidence } from "./supabase-sql-proof-lifecycle.mjs";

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
  expectedCanonicalInputs = null,
  expectedDependencyDigests = null,
  allowPartialTargets = false,
  verifyGitHubRun = verifyGitHubActionsRun,
} = {}) {
  if (!evidence || typeof evidence !== "object" || Array.isArray(evidence)) return { valid: false, reason: "evidence is missing or malformed" };
  if (evidence.schemaVersion !== 2 || evidence.kind !== "cleanmymap-supabase-sql-evidence" || evidence.workflow !== "supabase-sql-proof-ephemeral") {
    return { valid: false, reason: "evidence schema or owner is not canonical" };
  }
  if (evidence.proofMode === "DIAGNOSTIC" || (evidence.proofMode && evidence.proofMode !== "PROOF")) {
    return { valid: false, reason: "evidence proofMode cannot attest reusable SQL proof" };
  }
  if (evidence.provenance !== "COMMITTED_SNAPSHOT" || evidence.outcome !== "PASS" || !evidence.candidateSha || evidence.candidateSha !== evidence.headSha) {
    return { valid: false, reason: "evidence is not a PASS for a coherent committed snapshot" };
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
  const matchesOrderedMigrations = expectedMigrations.every((expected, index) => {
    const actual = evidence.migrations[index];
    return actual?.id === expected.id && actual?.path === expected.path && actual?.contentSha256 === expected.contentSha256;
  });
  if (!matchesOrderedMigrations) {
    return { valid: false, reason: "one or more migration hashes or ordering differ from the current candidate" };
  }
  if (Array.isArray(expectedCanonicalInputs) && expectedCanonicalInputs.length > 0) {
    if (!Array.isArray(evidence.canonicalInputs)) {
      return { valid: false, reason: "canonical seed, config, and runner inputs are missing from evidence" };
    }
    const actualInputs = new Map(evidence.canonicalInputs.map((entry) => [entry?.path, entry?.contentSha256]));
    const changedInput = expectedCanonicalInputs.find((expected) => actualInputs.get(expected.path) !== expected.contentSha256);
    if (changedInput) {
      return { valid: false, reason: `canonical proof input changed: ${changedInput.path}` };
    }
  }
  if (expectedDependencyDigests && typeof expectedDependencyDigests === "object") {
    const actualDependencies = new Map(
      (Array.isArray(evidence.dependencies) ? evidence.dependencies : []).map((entry) => [entry?.path, entry?.contentSha256]),
    );
    for (const [depPath, expectedSha] of Object.entries(expectedDependencyDigests)) {
      if (!expectedSha || actualDependencies.get(depPath) !== expectedSha) {
        return { valid: false, reason: `transitive proof dependency changed or unattested: ${depPath}` };
      }
    }
  }
  if (!Array.isArray(selectedTargets) || selectedTargets.length === 0) {
    if (evidence.selectionMode !== "full") return { valid: false, reason: "a full proof can only reuse a full SQL campaign" };
    return {
      valid: true,
      reason: `SQL evidence from run ${provenance.runId} (${evidence.candidateSha}) is reusable`,
      runId: String(provenance.runId),
      sourceCandidateSha: evidence.candidateSha,
      targetCandidateSha: candidateSha ?? evidence.candidateSha,
      recordCount: evidence.records.length,
      coveredTargets: evidence.records.map((record) => record.path),
    };
  }
  if (evidence.selectionMode !== "full" && evidence.selectionMode !== "targeted") return { valid: false, reason: "SQL proof selection mode is missing" };
  if (evidence.selectionMode === "targeted" && !Array.isArray(evidence.selectedTargets)) return { valid: false, reason: "targeted evidence has no canonical target list" };
  const evidenceTargets = new Set(evidence.selectionMode === "full" ? evidence.records.map((record) => record.path) : evidence.selectedTargets);
  const records = new Map(evidence.records.map((record) => [record.path, record]));
  const coveredTargets = [];
  const missingTargets = [];
  for (const target of selectedTargets) {
    const record = records.get(target);
    const matchesTarget = evidenceTargets.has(target)
      && record
      && record.status === "INTEGRATION_PROOF"
      && record.outcome === "PASS"
      && Boolean(expectedTargetDigests?.[target])
      && record.contentSha256 === expectedTargetDigests[target];
    if (matchesTarget) coveredTargets.push(target);
    else missingTargets.push(target);
  }
  if (missingTargets.length > 0 && (!allowPartialTargets || coveredTargets.length === 0)) {
    return { valid: false, reason: `requested SQL proof targets are not covered by exact PASS records: ${missingTargets.join(", ")}`, missingTargets, coveredTargets };
  }
  return {
    valid: true,
    reason: `SQL evidence from run ${provenance.runId} (${evidence.candidateSha}) covers ${coveredTargets.length}/${selectedTargets.length} target(s)`,
    runId: String(provenance.runId),
    sourceCandidateSha: evidence.candidateSha,
    targetCandidateSha: candidateSha ?? evidence.candidateSha,
    recordCount: evidence.records.length,
    coveredTargets,
    missingTargets,
  };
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
  expectedCanonicalInputs = null,
  expectedDependencyDigests = null,
  runCommand = (args, options = {}) => execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...options }),
  verifyGitHubRun = verifyGitHubActionsRun,
} = {}) {
  const uniqueTargets = [...new Set((selectedTargets ?? []).map((target) => String(target).trim()).filter(Boolean))];
  const missingTargetFiles = uniqueTargets.filter((target) => !existsSync(path.join(root, target)));
  if (missingTargetFiles.length > 0) {
    return {
      reused: false,
      partial: false,
      reusedTargets: [],
      uncoveredTargets: uniqueTargets,
      rejections: [{ reason: `requested target file missing: ${missingTargetFiles.join(", ")}` }],
      reason: `requested SQL target file is missing: ${missingTargetFiles.join(", ")}`,
    };
  }
  const currentMigrations = listCurrentMigrations(root);
  const canonicalInputs = expectedCanonicalInputs ?? canonicalProofInputEvidence(root);
  const targetDigests = Object.fromEntries(uniqueTargets.map((target) => [target, sha256(readFileSync(path.join(root, target)))]));
  let runs;
  try {
    runs = JSON.parse(runCommand([
      "run", "list", "--repo", repository, "--workflow", workflowFile, "--branch", "main", "--status", "success", "--limit", "20",
      "--json", "databaseId,headSha,headBranch,status,conclusion",
    ], { env: environment }));
  } catch {
    return { reused: false, partial: false, reusedTargets: [], uncoveredTargets: uniqueTargets, rejections: [], reason: "completed SQL proof runs could not be enumerated" };
  }
  if (!Array.isArray(runs)) {
    return { reused: false, partial: false, reusedTargets: [], uncoveredTargets: uniqueTargets, rejections: [], reason: "completed SQL proof run inventory is malformed" };
  }
  const candidates = runs.filter((run) => String(run.databaseId ?? "") !== String(environment.GITHUB_RUN_ID ?? "")
    && run.headBranch === "main" && run.status === "completed" && run.conclusion === "success");

  const coveredTargets = new Set();
  const reusedEvidences = [];
  const sourceRunIds = [];
  const sourceCandidateShas = [];
  const rejections = [];
  let totalRecordCount = 0;

  for (const candidate of candidates) {
    const runId = String(candidate.databaseId);
    const temporaryRoot = path.join(root, "artifacts", "ci");
    mkdirSync(temporaryRoot, { recursive: true });
    const temporaryDirectory = mkdtempSync(path.join(temporaryRoot, "supabase-evidence-reuse-"));
    try {
      try {
        runCommand(["run", "download", runId, "--repo", repository, "--name", artifactName, "--dir", temporaryDirectory], { env: environment });
      } catch {
        rejections.push({ runId, reason: "artifact download failed" });
        continue;
      }
      const evidenceFile = findEvidenceFile(temporaryDirectory);
      if (!evidenceFile) {
        rejections.push({ runId, reason: "supabase-sql.json not found in artifact" });
        continue;
      }
      let evidence;
      try { evidence = JSON.parse(readFileSync(evidenceFile, "utf8")); }
      catch {
        rejections.push({ runId, reason: "supabase-sql.json is malformed JSON" });
        continue;
      }
      const remainingTargets = uniqueTargets.length > 0
        ? uniqueTargets.filter((target) => !coveredTargets.has(target))
        : [];
      const validation = validateReusableSqlEvidence({
        evidence,
        candidateSha,
        selectedTargets: remainingTargets,
        expectedMigrations: currentMigrations,
        expectedTargetDigests: targetDigests,
        expectedCanonicalInputs: canonicalInputs,
        expectedDependencyDigests,
        allowPartialTargets: uniqueTargets.length > 0,
        verifyGitHubRun,
      });
      if (!validation.valid) {
        rejections.push({ runId, sourceCandidateSha: evidence?.candidateSha ?? null, reason: validation.reason });
        continue;
      }
      if (uniqueTargets.length === 0) {
        const destination = path.join(root, "artifacts", "ci", "supabase-sql-evidence.json");
        const destinationDirectory = path.dirname(destination);
        if (!existsSync(destinationDirectory)) mkdirSync(destinationDirectory, { recursive: true });
        copyFileSync(evidenceFile, destination);
        return {
          reused: true,
          partial: false,
          reusedTargets: validation.coveredTargets,
          uncoveredTargets: [],
          runId: validation.runId,
          sourceRunIds: [validation.runId],
          sourceCandidateShas: [validation.sourceCandidateSha],
          recordCount: validation.recordCount,
          rejections,
          reason: validation.reason,
        };
      }
      const newlyCovered = (validation.coveredTargets ?? []).filter((target) => !coveredTargets.has(target));
      if (newlyCovered.length === 0) continue;
      for (const target of newlyCovered) coveredTargets.add(target);
      reusedEvidences.push(evidence);
      sourceRunIds.push(validation.runId);
      sourceCandidateShas.push(validation.sourceCandidateSha);
      totalRecordCount += validation.recordCount;

      const uncovered = uniqueTargets.filter((target) => !coveredTargets.has(target));
      if (uncovered.length === 0) {
        const destination = path.join(root, "artifacts", "ci", "supabase-sql-evidence.json");
        const destinationDirectory = path.dirname(destination);
        if (!existsSync(destinationDirectory)) mkdirSync(destinationDirectory, { recursive: true });
        writeFileSync(
          destination,
          JSON.stringify(reusedEvidences.length === 1 ? reusedEvidences[0] : reusedEvidences, null, 2),
          "utf8",
        );
        return {
          reused: true,
          partial: false,
          reusedTargets: [...coveredTargets],
          uncoveredTargets: [],
          runId: sourceRunIds.join("+"),
          sourceRunIds,
          sourceCandidateShas: [...new Set(sourceCandidateShas)],
          recordCount: totalRecordCount,
          rejections,
          reason: `reused ${uniqueTargets.length} SQL target(s) from run(s) ${sourceRunIds.join(", ")}`,
        };
      }
    } finally {
      rmSync(temporaryDirectory, { recursive: true, force: true });
    }
  }
  const uncoveredTargets = uniqueTargets.filter((target) => !coveredTargets.has(target));
  return {
    reused: false,
    partial: coveredTargets.size > 0,
    reusedTargets: [...coveredTargets],
    uncoveredTargets,
    sourceRunIds,
    sourceCandidateShas: [...new Set(sourceCandidateShas)],
    rejections,
    reason: candidates.length > 0
      ? `no compatible artifact set covers all requested targets (uncovered: ${uncoveredTargets.join(", ") || "full"})`
      : "no completed successful SQL run exists on main",
  };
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
  if (Array.isArray(result.uncoveredTargets) && result.uncoveredTargets.length > 0) {
    writeOutput("uncovered_targets", result.uncoveredTargets.join(","));
  }
  console.log(`SQL_PROOF_REUSE: ${result.reused ? "PASS_REUSED" : "NO_MATCH"} ${result.reason}`);
  return 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  process.exitCode = main();
}
