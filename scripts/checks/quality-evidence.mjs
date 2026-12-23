#!/usr/bin/env node

import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { gitExecutable } from "../ci/git-executable.mjs";
import { reserveArtifactFamily } from "../ci/candidate-lifecycle.mjs";
import { isQualityAuditSkippedByPolicy } from "../audits/quality-audit-policy.mjs";

export const QUALITY_EVIDENCE_SCHEMA_VERSION = 1;
export const QUALITY_EVIDENCE_RELATIVE_ROOT = "artifacts/ci/quality-evidence";
export const SECURITY_EVIDENCE_RELATIVE_ROOT = "artifacts/ci/security-evidence";
const LEGACY_QUALITY_EVIDENCE_ROOT = "artifacts/quality-evidence";
const LEGACY_SECURITY_EVIDENCE_ROOT = "artifacts/security-evidence";
const MAX_QUALITY_EVIDENCE_BYTES = 256 * 1024;
export const QUALITY_EVIDENCE_STATUSES = Object.freeze(["PASS", "PASS_WITH_WARNINGS", "PASS_WITH_GRACE", "FAIL", "BLOCKED", "SKIPPED_BY_SCOPE", "SKIPPED_BY_POLICY", "NOT_RUN"]);
const QUALITY_EVIDENCE_ACCEPTED_STATUSES = Object.freeze(["PASS", "PASS_WITH_WARNINGS", "PASS_WITH_GRACE"]);

export function expectedGateIdentity(key) {
  if (key?.startsWith("duplication-")) return { gate: "duplication", scope: key.slice(12).replace("fixtures-data", "fixtures/data") };
  return { gate: key };
}

export function qualityGateMeasurementProblems(evidence) {
  if (!QUALITY_EVIDENCE_ACCEPTED_STATUSES.includes(evidence?.status)) return [];
  const required = {
    "dead-code": ["currentFindings", "historicalActionable"],
    complexity: ["measuredFunctions", "violations", "baselineStale"],
    duplication: ["files", "lines", "tokens", "clones", "duplicatedLines", "duplicatedTokens", "percentage", "percentageTokens"],
    cycles: ["currentCycles", "newCycles", "baselineStale", "unresolvedInternalImports"],
  }[evidence.gate];
  if (!required) return [`unknown quality gate ${evidence.gate ?? "<missing>"}`];
  return required.filter((key) => !Number.isFinite(evidence.metrics?.[key]) || evidence.metrics[key] < 0)
    .map((key) => `measurement ${key} is missing or invalid`);
}

function assertCandidateSha(candidateSha) {
  if (!/^[0-9a-f]{40}$/i.test(candidateSha ?? "")) {
    throw new Error(`Quality evidence requires a complete candidate SHA, received: ${candidateSha ?? "<missing>"}.`);
  }
}

function normalizeFileKey(fileKey) {
  const normalized = String(fileKey ?? "").trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9-]{0,54}$/.test(normalized)) {
    throw new Error(`Quality evidence file key is invalid: ${fileKey}.`);
  }
  return normalized;
}

function evidenceType(evidenceRoot) {
  return path.basename(path.resolve(evidenceRoot));
}

export function resolveCandidateSha(repositoryRoot = process.cwd(), environment = process.env) {
  const configured = environment.CANDIDATE_SHA?.trim();
  if (configured) {
    assertCandidateSha(configured);
    return configured;
  }
  const head = execFileSync(gitExecutable(), ["rev-parse", "HEAD"], { cwd: repositoryRoot, encoding: "utf8" }).trim();
  assertCandidateSha(head);
  return head;
}

export function resolveCandidateShaFromRef(repositoryRoot = process.cwd(), candidateRef = null, environment = process.env) {
  const configured = candidateRef?.trim();
  if (!configured) return resolveCandidateSha(repositoryRoot, environment);
  const resolved = execFileSync(gitExecutable(), ["rev-parse", configured], { cwd: repositoryRoot, encoding: "utf8" }).trim();
  assertCandidateSha(resolved);
  return resolved;
}

function createQualityEvidence({
  gate,
  scope = null,
  candidateSha,
  candidateRef = null,
  status,
  metrics = {},
  findings = null,
  newFindings = null,
  resolvedFindings = null,
  historicalFindings = null,
  baseline = null,
  details = null,
}) {
  if (!gate || typeof gate !== "string") throw new Error("Quality evidence requires a gate name.");
  if (!QUALITY_EVIDENCE_STATUSES.includes(status)) throw new Error(`Quality evidence status is invalid: ${status}.`);
  assertCandidateSha(candidateSha);
  for (const [name, value] of Object.entries({ findings, newFindings, resolvedFindings, historicalFindings })) {
    if (value !== null && (!Number.isInteger(value) || value < 0)) throw new Error(`Quality evidence ${name} must be a non-negative integer or null.`);
  }
  return {
    schemaVersion: QUALITY_EVIDENCE_SCHEMA_VERSION,
    gate,
    ...(scope ? { scope } : {}),
    candidateSha,
    ...(candidateRef ? { candidateRef } : {}),
    executed: status !== "NOT_RUN" && status !== "BLOCKED" && status !== "SKIPPED_BY_SCOPE" && status !== "SKIPPED_BY_POLICY",
    status,
    metrics,
    findings,
    newFindings,
    resolvedFindings,
    historicalFindings,
    baseline,
    details,
  };
}

function qualityEvidencePath({ repositoryRoot = process.cwd(), evidenceRoot = QUALITY_EVIDENCE_RELATIVE_ROOT, fileKey }) {
  return path.resolve(repositoryRoot, evidenceRoot, normalizeFileKey(fileKey), "evidence.json");
}

export function writeQualityEvidence({ repositoryRoot = process.cwd(), evidenceRoot = process.env.QUALITY_EVIDENCE_ROOT ?? QUALITY_EVIDENCE_RELATIVE_ROOT, fileKey = null, ...input }) {
  const evidence = createQualityEvidence(input);
  const normalizedKey = normalizeFileKey(fileKey ?? `${input.gate}${input.scope ? `-${input.scope}` : ""}`.replaceAll("/", "-"));
  const target = qualityEvidencePath({ repositoryRoot, evidenceRoot, fileKey: normalizedKey });
  const runRoot = path.dirname(target);
  const serialized = `${JSON.stringify(evidence)}\n`;
  if (Buffer.byteLength(serialized) > MAX_QUALITY_EVIDENCE_BYTES) {
    throw new Error(`QUALITY_EVIDENCE_SIZE_LIMIT_EXCEEDED:${Buffer.byteLength(serialized)}:${MAX_QUALITY_EVIDENCE_BYTES}`);
  }
  const repository = path.resolve(repositoryRoot);
  const evidenceRootAbsolute = path.resolve(repository, evidenceRoot);
  const ciRoot = path.join(repository, "artifacts", "ci");
  const relativeCiRoot = path.relative(ciRoot, evidenceRootAbsolute);
  const insideCi = relativeCiRoot === "" || (!relativeCiRoot.startsWith(`..${path.sep}`) && !path.isAbsolute(relativeCiRoot));
  const insideArtifacts = path.relative(path.join(repository, "artifacts"), evidenceRootAbsolute);
  const reservation = insideCi
    ? reserveArtifactFamily({ repositoryRoot: repository, family: "ci", type: evidenceType(evidenceRootAbsolute), runId: normalizedKey,
      outputPath: runRoot, maximumBytes: Buffer.byteLength(serialized) + 4096 })
    : insideArtifacts === "" || (!insideArtifacts.startsWith(`..${path.sep}`) && !path.isAbsolute(insideArtifacts))
      ? (() => { throw new Error("QUALITY_EVIDENCE_OUTPUT_ROOT_NOT_CANONICAL"); })()
      : null;
  const temporary = `${target}.${process.pid}.${randomUUID()}.tmp`;
  try {
    fs.mkdirSync(runRoot, { recursive: true });
    fs.writeFileSync(temporary, serialized, { encoding: "utf8", flag: "wx" });
    fs.renameSync(temporary, target);
    reservation?.check();
    return target;
  } finally {
    fs.rmSync(temporary, { force: true });
    reservation?.release();
  }
}

export function readQualityEvidence({ repositoryRoot = process.cwd(), evidenceRoot = process.env.QUALITY_EVIDENCE_ROOT ?? QUALITY_EVIDENCE_RELATIVE_ROOT, fileKey }) {
  const key = normalizeFileKey(fileKey);
  const target = qualityEvidencePath({ repositoryRoot, evidenceRoot, fileKey: key });
  const legacyRoots = [
    path.resolve(repositoryRoot, LEGACY_QUALITY_EVIDENCE_ROOT),
    path.resolve(repositoryRoot, LEGACY_SECURITY_EVIDENCE_ROOT),
    path.resolve(repositoryRoot, evidenceRoot),
  ];
  const candidates = [target, ...legacyRoots.map((legacyRoot) => path.join(legacyRoot, `${key}.json`))];
  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue;
    try { return JSON.parse(fs.readFileSync(candidate, "utf8")); }
    catch { return null; }
  }
  return null;
}

export function validateQualityEvidenceForGate({
  evidence,
  candidateSha,
  expectedKey = null,
  repositoryRoot = process.cwd(),
  gitRunner = (args, cwd) => execFileSync(gitExecutable(), args, { cwd, stdio: "ignore" }),
  isPolicySkipped = isQualityAuditSkippedByPolicy,
}) {
  const failures = [];
  try {
    assertCandidateSha(candidateSha);
  } catch (error) {
    failures.push(error instanceof Error ? error.message : String(error));
    return failures;
  }
  if (!evidence || typeof evidence !== "object") {
    return ["evidence is missing, malformed, or attached to another candidate"];
  }
  if (evidence.schemaVersion !== QUALITY_EVIDENCE_SCHEMA_VERSION) {
    failures.push(`evidence schema version is invalid: ${evidence.schemaVersion ?? "<missing>"}`);
  }
  if (expectedKey) {
    const identity = expectedGateIdentity(expectedKey);
    const declaredScope = evidence.scope ?? evidence.details?.scope;
    const scopesConflict = Boolean(evidence.scope && evidence.details?.scope && evidence.scope !== evidence.details.scope);
    if (evidence.gate !== identity.gate || (identity.scope && evidence.scope !== identity.scope)
      || scopesConflict
      || (["dead-code", "complexity", "cycles"].includes(identity.gate) && declaredScope && declaredScope !== "all")) {
      failures.push(`evidence identity does not match ${expectedKey}`);
    }
  }
  if (evidence.candidateSha !== candidateSha || (evidence.executed !== true && !["BLOCKED", "SKIPPED_BY_POLICY"].includes(evidence.status))) {
    failures.push("evidence is missing, malformed, or attached to another candidate");
  }
  if (!QUALITY_EVIDENCE_STATUSES.includes(evidence.status)) {
    failures.push(`evidence status is invalid: ${evidence.status ?? "<missing>"}`);
  } else if (evidence.status === "SKIPPED_BY_POLICY") {
    if (!isPolicySkipped(evidence.gate)) {
      failures.push(`SKIPPED_BY_POLICY is not authorized for gate ${evidence.gate ?? "<missing>"}`);
    }
    return failures;
  } else if (!QUALITY_EVIDENCE_ACCEPTED_STATUSES.includes(evidence.status)) {
    failures.push(`ratchet status is ${evidence.status}`);
  } else if (evidence.gate === "cycles") {
    if (evidence.details?.completeness !== "COMPLETE") {
      failures.push(`cycles evidence completeness is not COMPLETE (${evidence.details?.completeness ?? "<missing>"})`);
    }
    if (!Number.isInteger(evidence.metrics?.unresolvedInternalImports) || evidence.metrics.unresolvedInternalImports > 0) {
      failures.push(`cycles evidence has unresolved or unmeasured internal imports (${evidence.metrics?.unresolvedInternalImports ?? "<missing>"})`);
    }
  }
  failures.push(...qualityGateMeasurementProblems(evidence));

  const sourceCommit = evidence.baseline?.sourceCommit;
  if (!/^[0-9a-f]{40}$/i.test(sourceCommit ?? "")) {
    failures.push("baseline sourceCommit is missing or malformed");
  } else {
    try {
      gitRunner(["cat-file", "-e", `${sourceCommit}^{commit}`], repositoryRoot);
      gitRunner(["merge-base", "--is-ancestor", sourceCommit, candidateSha], repositoryRoot);
    } catch {
      failures.push(`baseline ${sourceCommit} is not an ancestor of candidate ${candidateSha}`);
    }
  }
  return failures;
}
