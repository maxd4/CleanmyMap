#!/usr/bin/env node

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { reviewedMigrationApprovals } from "./supabase-migration-sql.mjs";
import { CANONICAL_PROOF_INPUTS, sqlProofDependencyEvidence } from "./supabase-sql-proof-lifecycle.mjs";

const defaultRepoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

const EXPECTED_REPOSITORY = "maxd4/CleanmyMap";
const EXPECTED_WORKFLOW = "supabase-sql-proof-ephemeral";
const EXPECTED_PROOF_KIND = "cleanmymap-supabase-sql-evidence";
const EXPECTED_REF = "refs/heads/main";
const SHA_PATTERN = /^[0-9a-f]{40}$/i;
const SHA256_PATTERN = /^[0-9a-f]{64}$/i;
const DIGITS_PATTERN = /^\d+$/;

function blocked(reason) {
  return Object.freeze({ mode: "BLOCKED", valid: false, reason });
}

export function verifyGitHubActionsRun({ repository, workflow, ref, runId, candidateSha, runCommand = execFileSync } = {}) {
  if (repository !== EXPECTED_REPOSITORY) {
    return { ok: false, reason: "ephemeral SQL evidence repository is not canonical" };
  }
  if (workflow !== EXPECTED_WORKFLOW) {
    return { ok: false, reason: "ephemeral SQL evidence workflow is not canonical" };
  }
  if (ref !== EXPECTED_REF) {
    return { ok: false, reason: "ephemeral SQL evidence ref is not main" };
  }
  if (!DIGITS_PATTERN.test(String(runId ?? ""))) {
    return { ok: false, reason: "ephemeral SQL evidence GitHub runId is missing or invalid" };
  }
  if (!SHA_PATTERN.test(String(candidateSha ?? ""))) {
    return { ok: false, reason: "ephemeral SQL evidence candidateSha is missing or invalid" };
  }
  try {
    const raw = runCommand(
      "gh",
      ["run", "view", String(runId), "--repo", repository, "--json", "workflowName,headBranch,headSha,status,conclusion"],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    );
    const run = JSON.parse(raw);
    if (run.workflowName !== EXPECTED_WORKFLOW) {
      return { ok: false, reason: "GitHub Actions run workflowName does not match canonical SQL proof" };
    }
    if (run.headBranch !== "main") {
      return { ok: false, reason: "GitHub Actions run did not execute on main" };
    }
    if (String(run.headSha ?? "").toLowerCase() !== candidateSha.toLowerCase()) {
      return { ok: false, reason: "GitHub Actions run headSha does not match evidence candidateSha" };
    }
    if (run.status !== "completed" || run.conclusion !== "success") {
      return { ok: false, reason: `GitHub Actions run is not a completed success (status=${String(run.status)}, conclusion=${String(run.conclusion)})` };
    }
    return { ok: true };
  } catch (error) {
    return {
      ok: false,
      reason: `GitHub Actions provenance could not be verified: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

export function evaluateSupabasePostflight({ eventName, status, exitCode } = {}) {
  if (status === "ALIGNED" && exitCode === 0) {
    return { mode: "ALIGNED", pass: true, reason: "the linked migration queue is aligned" };
  }
  if ((eventName === "schedule" || eventName === "workflow_dispatch") && status === "READY_TO_APPLY" && exitCode === 0) {
    return { mode: "READ_ONLY_PENDING", pass: true, reason: `${eventName} is read-only; pending migrations are reported without application` };
  }
  if (exitCode !== 0) {
    return { ...blocked(`read-only convergence check returned exit code ${String(exitCode)} (status=${String(status ?? "MISSING")})`), pass: false };
  }
  return { ...blocked(`convergence status ${String(status ?? "MISSING")} is not valid for ${String(eventName ?? "unknown event")}`), pass: false };
}

export function validateEphemeralEvidence({
  evidence,
  expectedDigests,
  pendingIds = null,
  expectedDependenciesByTarget = null,
  root = defaultRepoRoot,
  verifyGitHubRun = verifyGitHubActionsRun,
} = {}) {
  if (!expectedDigests || typeof expectedDigests !== "object" || Array.isArray(expectedDigests) || Object.keys(expectedDigests).length === 0) {
    return blocked("expected input digests are required for sensitive proof validation");
  }
  const sources = Array.isArray(evidence) ? evidence : [evidence];
  if (sources.length === 0) return blocked("ephemeral SQL evidence is missing or malformed");
  const requiredStages = ["bootstrap", "dbReset", "migrations", "seed", "schemaSeedValidation", "sqlProofRunner"];
  const sourceFailures = [];
  for (const [index, source] of sources.entries()) {
    const label = `ephemeral SQL evidence ${index + 1}`;
    if (!source || typeof source !== "object" || Array.isArray(source)) {
      sourceFailures.push(`${label}: malformed artifact`);
      continue;
    }
    const failures = [];
    if (source.schemaVersion !== 2) failures.push("schema version is not current");
    if (source.kind !== EXPECTED_PROOF_KIND) failures.push("kind is invalid");
    if (String(source.workflow ?? "") !== EXPECTED_WORKFLOW) failures.push("workflow is invalid");
    if (source.provenance !== "COMMITTED_SNAPSHOT" || source.outcome !== "PASS") {
      failures.push("not a passing committed-snapshot proof");
    }
    if (source.proofMode === "DIAGNOSTIC") failures.push("diagnostic-only; cannot attest convergence");
    else if (source.proofMode && source.proofMode !== "PROOF") failures.push("proof mode is invalid");
    const gh = source.githubActions;
    if (!gh || typeof gh !== "object" || Array.isArray(gh)) {
      failures.push("lacks GitHub Actions origin metadata");
    } else {
      if (gh.repository !== EXPECTED_REPOSITORY || gh.workflow !== EXPECTED_WORKFLOW || gh.ref !== EXPECTED_REF || !DIGITS_PATTERN.test(String(gh.runId ?? ""))) {
        failures.push("GitHub Actions origin metadata is invalid");
      } else {
        const provenanceCheck = verifyGitHubRun({
          repository: gh.repository,
          workflow: gh.workflow,
          ref: gh.ref,
          runId: gh.runId,
          runAttempt: gh.runAttempt,
          candidateSha: source.candidateSha,
        });
        if (!provenanceCheck?.ok) failures.push(provenanceCheck?.reason || "GitHub Actions provenance verification failed");
      }
    }
    if (!Array.isArray(source.workflowStages) || requiredStages.some((stage) => {
      const matching = source.workflowStages.filter((entry) => entry?.stage === stage);
      return matching.length !== 1 || matching[0].status !== "PASS";
    })) failures.push("missing a passing bootstrap, migration, seed, or schema-validation stage");
    if (!Array.isArray(source.records) || source.records.length === 0) failures.push("has no proof records");
    else if (source.records.some((record) => record?.status !== "INTEGRATION_PROOF" || record?.outcome !== "PASS")) failures.push("contains a failed or missing proof");
    if (!Array.isArray(source.migrations)) failures.push("has no exact migration hashes");
    if (failures.length > 0) sourceFailures.push(`${label}: ${failures.join("; ")}`);
  }
  if (sourceFailures.length > 0) {
    return blocked(`ephemeral SQL evidence invalid: ${sourceFailures.join(" | ")}`);
  }

  const activeApprovals = Array.isArray(pendingIds)
    ? reviewedMigrationApprovals.filter((entry) => pendingIds.includes(entry.id))
    : reviewedMigrationApprovals.filter((entry) => Object.prototype.hasOwnProperty.call(expectedDigests, entry.path));
  const migrations = sources.flatMap((source) => source.migrations);
  const records = sources.flatMap((source) => source.records);
  const canonicalInputs = sources.flatMap((source) => Array.isArray(source.canonicalInputs) ? source.canonicalInputs : []);
  const dependencies = sources.flatMap((source) => Array.isArray(source.dependencies) ? source.dependencies : []);
  const missingInputs = [];

  const expectedMigrationInputs = Object.entries(expectedDigests)
    .filter(([targetPath]) => targetPath.startsWith("apps/web/supabase/migrations/"));
  const expectedCanonicalInputs = CANONICAL_PROOF_INPUTS
    .filter((targetPath) => Object.prototype.hasOwnProperty.call(expectedDigests, targetPath))
    .map((targetPath) => [targetPath, expectedDigests[targetPath]]);
  const incompatibleArtifacts = [];

  for (const [index, source] of sources.entries()) {
    if (!source.records.some((record) => record?.status === "INTEGRATION_PROOF" && record?.outcome === "PASS")) continue;
    const artifactLabel = `ephemeral SQL evidence ${index + 1}`;
    for (const [targetPath, expectedSha256] of expectedMigrationInputs) {
      const matches = source.migrations.filter((entry) => entry?.path === targetPath);
      if (matches.length !== 1 || String(matches[0]?.contentSha256 ?? "").toLowerCase() !== String(expectedSha256).toLowerCase()) {
        incompatibleArtifacts.push(`${artifactLabel}: ${targetPath}`);
      }
    }
    for (const [targetPath, expectedSha256] of expectedCanonicalInputs) {
      const entries = Array.isArray(source.canonicalInputs) ? source.canonicalInputs : [];
      const matches = entries.filter((entry) => entry?.path === targetPath);
      if (matches.length !== 1 || String(matches[0]?.contentSha256 ?? "").toLowerCase() !== String(expectedSha256).toLowerCase()) {
        incompatibleArtifacts.push(`${artifactLabel}: ${targetPath}`);
      }
    }
    for (const record of source.records) {
      const expectedSha256 = expectedDigests[record?.path];
      if (expectedSha256 && String(record?.contentSha256 ?? "").toLowerCase() !== String(expectedSha256).toLowerCase()) {
        incompatibleArtifacts.push(`${artifactLabel}: ${record.path}`);
      }
      if (expectedSha256 && record?.path) {
        const sourceDependencies = new Map(
          (Array.isArray(source.dependencies) ? source.dependencies : []).map((dep) => [
            dep?.path,
            String(dep?.contentSha256 ?? "").toLowerCase(),
          ]),
        );
        let requiredForTarget = expectedDependenciesByTarget?.[record.path];
        if (!requiredForTarget) {
          if (fs.existsSync(path.join(root, record.path))) {
            try {
              requiredForTarget = sqlProofDependencyEvidence([record.path], root);
            } catch {
              incompatibleArtifacts.push(`${artifactLabel}: ${record.path}`);
              continue;
            }
          } else if (/\.(?:[cm]?[jt]sx?)$/i.test(record.path)) {
            incompatibleArtifacts.push(`${artifactLabel}: ${record.path}`);
            continue;
          }
        }
        for (const dep of requiredForTarget ?? []) {
          const expectedDepSha = expectedDigests[dep.path] ?? dep.contentSha256;
          if (!expectedDepSha || sourceDependencies.get(dep.path) !== String(expectedDepSha).toLowerCase()) {
            incompatibleArtifacts.push(`${artifactLabel}: ${dep.path}`);
          }
        }
      }
    }
    for (const dep of Array.isArray(source.dependencies) ? source.dependencies : []) {
      const expectedSha256 = expectedDigests[dep?.path];
      if (expectedSha256 && String(dep?.contentSha256 ?? "").toLowerCase() !== String(expectedSha256).toLowerCase()) {
        incompatibleArtifacts.push(`${artifactLabel}: ${dep.path}`);
      }
    }
  }
  if (incompatibleArtifacts.length > 0) {
    const uniqueIncompatibleArtifacts = [...new Set(incompatibleArtifacts)].sort();
    const affectedInputs = [...new Set(uniqueIncompatibleArtifacts.map((entry) => entry.slice(entry.indexOf(": ") + 2)))].sort();
    return {
      ...blocked(`ephemeral SQL evidence artifacts do not attest the current required inputs: ${uniqueIncompatibleArtifacts.join(", ")}`),
      missingInputs: affectedInputs,
    };
  }

  for (const approval of activeApprovals) {
    const migration = migrations.find((entry) => entry?.id === approval.id && entry?.path === approval.path && entry?.contentSha256 === approval.sha256);
    if (!migration) missingInputs.push(approval.path);
    for (const requiredProof of approval.proofs) {
      const proof = records.find((record) => record?.path === requiredProof.path && record?.contentSha256 === requiredProof.sha256);
      if (!proof || proof.status !== "INTEGRATION_PROOF" || proof.outcome !== "PASS") missingInputs.push(requiredProof.path);
    }
  }
  for (const [targetPath, expectedSha256] of Object.entries(expectedDigests)) {
    if (!SHA256_PATTERN.test(String(expectedSha256 ?? ""))) {
      return blocked(`expected digest for ${targetPath} is missing or invalid`);
    }
    const normalizedExpected = String(expectedSha256).toLowerCase();
    const hasExactMigration = migrations.some((entry) => entry?.path === targetPath && String(entry?.contentSha256 ?? "").toLowerCase() === normalizedExpected);
    const hasExactProof = records.some((entry) => entry?.path === targetPath && String(entry?.contentSha256 ?? "").toLowerCase() === normalizedExpected && entry?.status === "INTEGRATION_PROOF" && entry?.outcome === "PASS");
    const hasExactCanonicalInput = canonicalInputs.some((entry) => entry?.path === targetPath && String(entry?.contentSha256 ?? "").toLowerCase() === normalizedExpected);
    const hasExactDependency = dependencies.some((entry) => entry?.path === targetPath && String(entry?.contentSha256 ?? "").toLowerCase() === normalizedExpected);
    if (!hasExactMigration && !hasExactProof && !hasExactCanonicalInput && !hasExactDependency) missingInputs.push(targetPath);
  }
  const uniqueMissingInputs = [...new Set(missingInputs)].sort();
  if (uniqueMissingInputs.length > 0) {
    return { ...blocked(`ephemeral SQL evidence is missing exact passing inputs: ${uniqueMissingInputs.join(", ")}`), missingInputs: uniqueMissingInputs };
  }
  return { mode: "VALID", valid: true, reason: `verified ${sources.length} GitHub Actions SQL evidence artifact(s) with matching input digests`, evidenceCount: sources.length };
}
