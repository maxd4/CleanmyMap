import { createHash, randomUUID } from "node:crypto";
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as safePathTools from "./safe-paths.mjs";
import * as redactionTools from "./diagnostic-redaction.mjs";
import * as validationEvidence from "./validation-evidence.mjs";
import { verifyCiCheckoutCandidate } from "./validation-evidence.mjs";

const resolvePathWithinRoot = safePathTools.resolvePathWithinRoot
  ?? safePathTools.default?.resolvePathWithinRoot;
const redactDiagnosticSecrets = redactionTools.redactDiagnosticSecrets ?? redactionTools.default?.redactDiagnosticSecrets;
const verifyDynamicCandidateMaterialization = validationEvidence.verifyDynamicCandidateMaterialization
  ?? validationEvidence.default?.verifyDynamicCandidateMaterialization;
if (typeof resolvePathWithinRoot !== "function") {
  throw new Error("HOST_ENVIRONMENT: safe-paths.mjs exposes no compatible bounded path resolver.");
}

export const VALIDATION_INVESTIGATION_RELATIVE_PATH = "artifacts/validation/investigation-state.json";
const MAX_EVENTS = 200;
const MAX_FILES = 100;
const MAX_STATE_BYTES = 256 * 1024;
const STATE_LOCK_TIMEOUT_MS = 10_000;
const STALE_LOCK_AGE_MS = 60_000;
function sanitizedText(value, limit = 500) {
  return redactDiagnosticSecrets(value)
    .replace(/\b[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\b/gi, "[REDACTED_ID]")
    .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, "[REDACTED_EMAIL]")
    .replace(/[\r\n\t]+/g, " ")
    .slice(0, limit);
}

function normalizedRelativeFile(file) {
  const value = String(file ?? "").trim().replaceAll("\\", "/").replace(/^\.\//, "");
  if (!value || path.isAbsolute(value) || path.posix.isAbsolute(value) || path.win32.isAbsolute(value) || value.split("/").some((part) => part === "..")) return null;
  return value;
}

function statePath(repositoryRoot, requestedPath) {
  const relative = normalizedRelativeFile(requestedPath ?? VALIDATION_INVESTIGATION_RELATIVE_PATH);
  if (!relative) throw new Error("Investigation state path must be relative to the repository.");
  return resolvePathWithinRoot(repositoryRoot, relative, { label: "validation investigation state" });
}

function readState(repositoryRoot, requestedPath) {
  const file = statePath(repositoryRoot, requestedPath);
  if (!existsSync(file)) return { schemaVersion: 1, attempts: [], diagnoses: [] };
  let state;
  try { state = JSON.parse(readFileSync(file, "utf8")); }
  catch (error) { throw new Error(`Validation investigation state is invalid: ${error instanceof Error ? error.message : String(error)}`); }
  if (state?.schemaVersion !== 1 || !Array.isArray(state.attempts) || !Array.isArray(state.diagnoses)) {
    throw new Error("Validation investigation state has an unsupported schema.");
  }
  return state;
}

function writeStateFile(file, state) {
  mkdirSync(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`;
  const bounded = { ...state, attempts: state.attempts.slice(-MAX_EVENTS), diagnoses: state.diagnoses.slice(-MAX_EVENTS) };
  let serialized = `${JSON.stringify(bounded, null, 2)}\n`;
  while (Buffer.byteLength(serialized) > MAX_STATE_BYTES && (bounded.attempts.length || bounded.diagnoses.length)) {
    const oldestAttempt = bounded.attempts[0]?.timestamp ?? "9999";
    const oldestDiagnosis = bounded.diagnoses[0]?.timestamp ?? "9999";
    if (oldestAttempt <= oldestDiagnosis) bounded.attempts.shift(); else bounded.diagnoses.shift();
    serialized = `${JSON.stringify(bounded, null, 2)}\n`;
  }
  if (Buffer.byteLength(serialized) > MAX_STATE_BYTES) throw new Error("Validation investigation state exceeds its local size limit.");
  let fd;
  let failure;
  try {
    fd = openSync(temporary, "wx", 0o600);
    writeFileSync(fd, serialized, "utf8");
    fsyncSync(fd);
    closeSync(fd);
    fd = undefined;
    renameSync(temporary, file);
    try { const dirFd = openSync(path.dirname(file), "r"); try { fsyncSync(dirFd); } finally { closeSync(dirFd); } } catch { /* directory fsync is not available on every platform */ }
  } catch (error) { failure = { error }; }
  try {
    if (fd !== undefined) closeSync(fd);
    try { unlinkSync(temporary); } catch (error) { if (error?.code !== "ENOENT") throw error; }
  } catch (error) {
    if (failure) throw new AggregateError([failure.error, error], "State write and cleanup failed");
    throw error;
  }
  if (failure) throw failure.error;
}

function lockOwnerAlive(lockFile) {
  try {
    const owner = JSON.parse(readFileSync(lockFile, "utf8"));
    if (!Number.isInteger(owner.pid) || owner.pid <= 0) return false;
    try { process.kill(owner.pid, 0); return true; }
    catch (error) { return error?.code === "EPERM"; }
  } catch { return false; }
}

export function isStateLockContention(error, lockFile) {
  if (error?.code === "EEXIST") return true;
  if (error?.code !== "EPERM") return false;
  return existsSync(lockFile);
}

function acquireStateLock(lockFile) {
  const deadline = Date.now() + STATE_LOCK_TIMEOUT_MS;
  const token = randomUUID();
  while (Date.now() < deadline) {
    let fd;
    let created = false;
    try {
      fd = openSync(lockFile, "wx", 0o600);
      created = true;
      writeFileSync(fd, JSON.stringify({ pid: process.pid, token, createdAt: new Date().toISOString() }), "utf8");
      fsyncSync(fd);
      return () => {
        closeSync(fd);
        try {
          const current = JSON.parse(readFileSync(lockFile, "utf8"));
          if (current.token === token) unlinkSync(lockFile);
        } catch (error) { if (error?.code !== "ENOENT") throw error; }
      };
    } catch (error) {
      if (fd !== undefined) closeSync(fd);
      if (created) { try { unlinkSync(lockFile); } catch { /* best effort cleanup of our incomplete lock */ } }
      if (!isStateLockContention(error, lockFile)) throw error;
      try {
        if (Date.now() - statSync(lockFile).mtimeMs > STALE_LOCK_AGE_MS && !lockOwnerAlive(lockFile)) {
          const stale = `${lockFile}.${randomUUID()}.stale`;
          try { renameSync(lockFile, stale); unlinkSync(stale); } catch { /* another writer may have recovered it */ }
        }
      } catch { /* the lock changed while it was inspected */ }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
  throw new Error("Timed out waiting for the validation investigation registry lock.");
}

function mutateState(repositoryRoot, requestedPath, mutate) {
  const file = statePath(repositoryRoot, requestedPath);
  mkdirSync(path.dirname(file), { recursive: true });
  const release = acquireStateLock(`${file}.lock`);
  try {
    const state = readState(repositoryRoot, requestedPath);
    const result = mutate(state);
    if (result?.write) writeStateFile(file, state);
    return result?.value;
  } finally { release(); }
}

export function resolveInvestigationCandidateIdentity({ repositoryRoot = process.cwd(), candidateSha, candidateScope } = {}) {
  const root = path.resolve(repositoryRoot);
  const dynamicRoot = String(process.env.CMM_DYNAMIC_CANDIDATE_ROOT ?? "").trim();
  const isGitHubActions = process.env.GITHUB_ACTIONS === "true";
  const sha = String(candidateSha ?? process.env.CMM_DYNAMIC_CANDIDATE_SHA ?? process.env.CMM_VALIDATION_CANDIDATE_SHA
    ?? (isGitHubActions ? process.env.GITHUB_SHA : "") ?? "").trim();
  const requestedScope = String(candidateScope ?? process.env.CMM_VALIDATION_SCOPE ?? process.env.CMM_CANDIDATE_SCOPE
    ?? (dynamicRoot ? "DYNAMIC_CANDIDATE" : isGitHubActions ? "CI_CHECKOUT" : "WORKTREE_LIVE")).trim().toUpperCase();
  if (requestedScope === "DYNAMIC_CANDIDATE" && dynamicRoot && /^[0-9a-f]{40}$/i.test(sha)) {
    const canonicalRoot = path.resolve(process.env.CMM_CANONICAL_REPO_ROOT ?? root);
    const proof = verifyDynamicCandidateMaterialization({ repositoryRoot: canonicalRoot, candidateRoot: dynamicRoot, candidateSha: sha });
    if (proof.verified) return {
      sha,
      treeSha: proof.candidateTreeSha,
      scope: "DYNAMIC_CANDIDATE",
      attestable: true,
      sourceRoot: path.resolve(dynamicRoot),
      attestationMethod: proof.method,
    };
    return { sha: "UNVERIFIED", treeSha: "UNVERIFIED", scope: "WORKTREE_LIVE", attestable: false, sourceRoot: root, attestationReason: proof.reason };
  }
  if (requestedScope === "CI_CHECKOUT" && /^[0-9a-f]{40}$/i.test(sha)) {
    const proof = verifyCiCheckoutCandidate({ repositoryRoot: root, candidateSha: sha, expectedSha: process.env.GITHUB_SHA });
    if (proof.verified) return {
      sha,
      treeSha: proof.candidateTreeSha,
      scope: "CI_CHECKOUT",
      attestable: true,
      sourceRoot: root,
      attestationMethod: proof.method,
      attestationSha: proof.proofSha,
    };
    return { sha: "UNVERIFIED", treeSha: "UNVERIFIED", scope: "WORKTREE_LIVE", attestable: false, sourceRoot: root, attestationReason: proof.reason };
  }
  return {
    sha: "UNVERIFIED",
    treeSha: "UNVERIFIED",
    scope: "WORKTREE_LIVE",
    attestable: false,
    sourceRoot: root,
    attestationReason: requestedScope === "WORKTREE_LIVE" ? "MUTABLE_WORKTREE" : "IMMUTABLE_SOURCE_NOT_VERIFIED",
  };
}

export function fingerprintRelevantFiles({ repositoryRoot = process.cwd(), sourceRoot = repositoryRoot, files = [] } = {}) {
  const rawFiles = files.map((file) => String(file ?? "").trim()).filter(Boolean);
  const normalizedFiles = rawFiles.map(normalizedRelativeFile);
  if (normalizedFiles.some((file) => !file)) throw new Error("Investigation inputs must be repository-relative paths without traversal.");
  const unique = [...new Set(normalizedFiles)].sort((a, b) => a.localeCompare(b, "en")).slice(0, MAX_FILES);
  const entries = unique.map((relative) => {
    const absolute = resolvePathWithinRoot(sourceRoot, relative, { label: "validation investigation input" });
    if (!existsSync(absolute)) return { path: relative, sha256: "MISSING" };
    const bytes = readFileSync(absolute);
    return { path: relative, sha256: createHash("sha256").update(bytes).digest("hex") };
  });
  return {
    files: entries,
    fingerprint: createHash("sha256").update(JSON.stringify(entries)).digest("hex"),
  };
}

export function createInvestigationSignatureId(signature) {
  const sortObject = (value) => Array.isArray(value)
    ? value.map(sortObject)
    : value && typeof value === "object"
      ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, sortObject(value[key])]))
      : value;
  const stable = JSON.stringify(sortObject(signature));
  return createHash("sha256").update(stable).digest("hex");
}

function safeSignature(signature = {}) {
  if (typeof signature === "string") return sanitizedText(signature);
  return Object.fromEntries(Object.entries(signature).slice(0, 24).map(([key, value]) => [
    sanitizedText(key, 80),
    /authorization|cookie|token|session|password|secret|email|user/i.test(key)
      ? "[REDACTED]"
      : typeof value === "string" ? sanitizedText(value) : value === null || typeof value === "number" || typeof value === "boolean" ? value : sanitizedText(JSON.stringify(value), 240),
  ]));
}

function stateCandidateIdentity(identity) {
  return {
    sha: identity?.attestable === true ? identity.sha : "UNVERIFIED",
    treeSha: identity?.attestable === true ? identity.treeSha : "UNVERIFIED",
    scope: identity?.attestable === true ? identity.scope : "WORKTREE_LIVE",
    attestable: identity?.attestable === true,
    ...(identity?.attestable === true && identity.attestationMethod ? { attestationMethod: identity.attestationMethod } : {}),
  };
}

export function recordInvestigationAttempts({
  repositoryRoot = process.cwd(), sourceRoot, stateFile, candidateIdentity, failures = [], relevantFiles = [], result = "FAIL", nextAction = "Read the compact diagnostic and reproduce the minimal failing scenario.",
} = {}) {
  const requestedScope = String(candidateIdentity?.scope ?? "").toUpperCase();
  const canAttestDynamic = candidateIdentity?.attestable === true && requestedScope === "DYNAMIC_CANDIDATE"
    && /^[0-9a-f]{40}$/i.test(String(candidateIdentity?.sha ?? "")) && sourceRoot;
  const canAttestCiCheckout = candidateIdentity?.attestable === true && requestedScope === "CI_CHECKOUT"
    && /^[0-9a-f]{40}$/i.test(String(candidateIdentity?.sha ?? ""));
  const proof = canAttestDynamic
    ? verifyDynamicCandidateMaterialization({ repositoryRoot, candidateRoot: sourceRoot, candidateSha: candidateIdentity.sha })
    : canAttestCiCheckout
      ? verifyCiCheckoutCandidate({ repositoryRoot, candidateSha: candidateIdentity.sha, expectedSha: process.env.GITHUB_SHA })
      : { verified: false, reason: "MUTABLE_OR_UNVERIFIED_SOURCE" };
  const proofMatches = proof.verified && proof.candidateTreeSha === candidateIdentity?.treeSha;
  const safeScope = proofMatches ? requestedScope : "WORKTREE_LIVE";
  const safeIdentity = {
    sha: proofMatches ? candidateIdentity.sha : "UNVERIFIED",
    treeSha: proofMatches ? candidateIdentity.treeSha : "UNVERIFIED",
    scope: safeScope,
    attestable: proofMatches,
    ...(proofMatches && candidateIdentity.attestationMethod ? { attestationMethod: candidateIdentity.attestationMethod } : {}),
  };
  const selectedFailures = failures.length > 0 ? failures : [{ signature: { category: "unknown", code: "INCOMPLETE_DIAGNOSTIC" }, signatureId: createInvestigationSignatureId({ category: "unknown", code: "INCOMPLETE_DIAGNOSTIC" }) }];
  const attested = safeIdentity.attestable;
  const fingerprintRoot = attested ? sourceRoot : repositoryRoot;
  const { files, fingerprint } = fingerprintRelevantFiles({ repositoryRoot, sourceRoot: fingerprintRoot, files: relevantFiles });
  const added = selectedFailures.map((failure) => {
    const signature = safeSignature(failure.signature ?? failure);
    const signatureId = /^[0-9a-f]{64}$/i.test(String(failure.signatureId ?? ""))
      ? failure.signatureId
      : createInvestigationSignatureId(signature);
    return {
      kind: "attempt",
      timestamp: new Date().toISOString(),
      signatureId,
      signature,
      candidate: safeIdentity,
      relevantFingerprint: fingerprint,
      fingerprintScope: attested ? safeIdentity.scope : "WORKTREE_LIVE_UNATTESTED",
      relevantFiles: files,
      hypothesisVerified: [],
      corrections: [],
      result: sanitizedText(result, 80),
      nextAction: sanitizedText(nextAction),
    };
  });
  mutateState(repositoryRoot, stateFile, (state) => { state.attempts.push(...added); return { write: true, value: undefined }; });
  return { recorded: added.length, stateFile: statePath(repositoryRoot, stateFile) };
}

export function assessInvestigationRetry({
  repositoryRoot = process.cwd(), sourceRoot = repositoryRoot, stateFile, signatureId, relevantFiles = [], hypothesis = "", evidence = "", correction = "", result = "", nextAction = "",
} = {}) {
  if (!/^[0-9a-f]{64}$/i.test(String(signatureId ?? ""))) throw new Error("A compact diagnostic signatureId is required.");
  const { files, fingerprint } = fingerprintRelevantFiles({ repositoryRoot, sourceRoot, files: relevantFiles });
  const distinctHypothesis = sanitizedText(hypothesis, 500).trim();
  const hasEvidence = sanitizedText(evidence, 500).trim().length > 0;
  return mutateState(repositoryRoot, stateFile, (state) => {
    const priorAttempts = state.attempts.filter((entry) => entry.kind === "attempt" && entry.signatureId === signatureId);
    const sameInputs = priorAttempts.filter((entry) => entry.relevantFingerprint === fingerprint).length;
    const priorDiagnoses = state.diagnoses.filter((entry) => entry.signatureId === signatureId && entry.relevantFingerprint === fingerprint);
    const hypothesisAlreadyUsed = priorDiagnoses.some((entry) => entry.hypothesis.toLowerCase() === distinctHypothesis.toLowerCase());
    if (priorAttempts.length >= 2 && (!distinctHypothesis || !hasEvidence || hypothesisAlreadyUsed)) return { value: {
      outcome: "DIAGNOSIS_REQUIRED", priorFailures: priorAttempts.length, sameInputFailures: sameInputs, identicalRelaunch: sameInputs > 0,
      message: "Record a different causal hypothesis and the evidence that supports or rejects it before relaunching this signature.",
    } };
    const hasInvestigationNote = Boolean(distinctHypothesis || evidence || correction || result || nextAction);
    if (priorAttempts.length >= 2 || hasInvestigationNote) {
      state.diagnoses.push({ kind: priorAttempts.length >= 2 ? "causal-diagnosis" : "investigation-note", timestamp: new Date().toISOString(), signatureId,
        candidate: stateCandidateIdentity(resolveInvestigationCandidateIdentity({ repositoryRoot })), relevantFingerprint: fingerprint, relevantFiles: files, hypothesis: distinctHypothesis,
        evidence: sanitizedText(evidence), correction: sanitizedText(correction), result: sanitizedText(result || "HYPOTHESIS_UNRESOLVED", 80), nextAction: sanitizedText(nextAction) });
      if (distinctHypothesis) state.attempts = state.attempts.map((entry) => entry.kind === "attempt" && entry.signatureId === signatureId && entry.relevantFingerprint === fingerprint && !entry.hypothesisVerified.includes(distinctHypothesis)
        ? { ...entry, hypothesisVerified: [...entry.hypothesisVerified, distinctHypothesis] } : entry);
      return { write: true, value: {
        outcome: sameInputs > 0 ? "REPEAT_REPRODUCTION_ALLOWED" : "RETRY_ALLOWED", priorFailures: priorAttempts.length,
        sameInputFailures: sameInputs, identicalRelaunch: sameInputs > 0, diagnosisRecorded: priorAttempts.length >= 2,
        investigationNoteRecorded: priorAttempts.length < 2,
      } };
    }
    return { value: { outcome: sameInputs > 0 ? "REPEAT_REPRODUCTION_ALLOWED" : "RETRY_ALLOWED", priorFailures: priorAttempts.length,
      sameInputFailures: sameInputs, identicalRelaunch: sameInputs > 0, diagnosisRecorded: false,
      investigationNoteRecorded: false } };
  });
}

// Reserve under the same lock as diagnostic attempts so separate publisher
// invocations cannot each spend the full budget for an unchanged candidate.
export function resolvePublicationSession({ repositoryRoot = process.cwd(), stateFile, technicalCandidateSha }) {
  const entries = readState(repositoryRoot, stateFile).attempts.filter((entry) => entry.kind === "attempt"
    && entry.signature?.operation === "reconcile" && entry.technicalCandidateSha === technicalCandidateSha);
  const latest = entries.at(-1);
  return latest ? { candidateSha: latest.candidate.sha, commitShas: latest.attributedCommitShas ?? [] } : null;
}

export function reservePublicationAttempt({ repositoryRoot = process.cwd(), stateFile, candidateSha, baseSha, maxAttempts, operation = "push", technicalCandidateSha, attributedCommitShas = [] }) {
  if (!candidateSha || !baseSha || !Number.isInteger(maxAttempts) || maxAttempts < 1) {
    throw new Error("PUBLISH_ATTEMPT_IDENTITY_INVALID: candidate, base and a positive limit are required.");
  }
  if (!["push", "reconcile"].includes(operation)) throw new Error("PUBLISH_ATTEMPT_IDENTITY_INVALID: unknown operation.");
  const signature = { category: "publication", operation, candidateSha, baseSha, ...(technicalCandidateSha ? { technicalCandidateSha } : {}) };
  const signatureId = createInvestigationSignatureId(signature);
  return mutateState(repositoryRoot, stateFile, (state) => {
    const previous = state.attempts.filter((entry) => entry.kind === "attempt"
      && entry.signature?.category === "publication"
      && entry.signature?.operation === operation
      && entry.signature?.candidateSha === candidateSha);
    const limit = Math.min(maxAttempts, ...previous.map((entry) => entry.attemptLimit ?? maxAttempts));
    if (previous.length >= limit) {
      throw new Error(`PUBLISH_ATTEMPT_BUDGET_EXHAUSTED: ${candidateSha} against ${baseSha} (${previous.length}/${limit}).`);
    }
    state.attempts.push({ kind: "attempt", timestamp: new Date().toISOString(), signatureId, signature,
      candidate: { sha: candidateSha, scope: "PUSH_CANDIDATE" }, attemptLimit: limit,
      ...(technicalCandidateSha ? { technicalCandidateSha } : {}),
      ...(attributedCommitShas?.length ? { attributedCommitShas } : {}),
      relevantFingerprint: signatureId, fingerprintScope: "PUSH_CANDIDATE", relevantFiles: [],
      hypothesisVerified: [], corrections: [], result: "PUBLICATION_ATTEMPT", nextAction: "Inspect the publication result." });
    return { write: true, value: { attempt: previous.length + 1, limit } };
  });
}

function parseCli(argv) {
  const options = { _: [] };
  for (const value of argv) {
    if (!value.startsWith("--")) { options._.push(value); continue; }
    const separator = value.indexOf("=");
    if (separator === -1) options[value.slice(2)] = true;
    else options[value.slice(2, separator)] = value.slice(separator + 1);
  }
  return options;
}

function main() {
  const args = parseCli(process.argv.slice(2));
  const repositoryRoot = process.cwd();
  const relevantFiles = String(args.files ?? "").split(",").filter(Boolean);
  const command = args._[0];
  let result;
  if (command === "record-failure") {
    const signature = Object.fromEntries(["phase", "scenario", "file", "line", "assertion", "expected", "actual", "code", "category"]
      .filter((key) => args[key] !== undefined).map((key) => [key, args[key]]));
    const signatureId = args["signature-id"] ?? createInvestigationSignatureId(signature);
    result = recordInvestigationAttempts({
      repositoryRoot,
      stateFile: args.state,
      candidateIdentity: resolveInvestigationCandidateIdentity({ repositoryRoot, candidateSha: args["candidate-sha"], candidateScope: args.scope }),
      failures: [{ signatureId, signature }],
      relevantFiles,
      result: args.result ?? "FAIL",
      nextAction: args["next-action"] ?? "Reproduce the minimal affected scenario after checking setup dependencies.",
    });
    result = { outcome: "RECORDED", signatureId, ...result };
  } else if (command === "retry-check") {
    result = assessInvestigationRetry({
      repositoryRoot,
      stateFile: args.state,
      signatureId: args["signature-id"],
      relevantFiles,
      hypothesis: args.hypothesis,
      evidence: args.evidence,
      correction: args.correction,
      result: args.result,
      nextAction: args["next-action"],
    });
  } else {
    throw new Error("Usage: validation-investigation-state.mjs record-failure|retry-check --signature-id=<sha256> --files=<comma-separated paths>");
  }
  process.stdout.write(`${JSON.stringify(result)}\n`);
  if (result.outcome === "DIAGNOSIS_REQUIRED") process.exitCode = 2;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  try { main(); }
  catch (error) { console.error(`VALIDATION_INVESTIGATION: ${error instanceof Error ? error.message : String(error)}`); process.exitCode = 1; }
}
