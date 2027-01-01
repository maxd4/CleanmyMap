import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { redactDiagnosticSecrets } from "./diagnostic-redaction.mjs";
import { boundValidationDiagnostic } from "./run-validation-mode-support.mjs";
import { resolvePathWithinRoot } from "./safe-paths.mjs";
import {
  DEPLOY_VALIDATION_EVIDENCE_RELATIVE_ROOT,
  FULL_VALIDATION_EVIDENCE_RELATIVE_ROOT,
  FULL_VALIDATION_LOCK_RELATIVE_PATH,
  VALIDATION_EVIDENCE_RELATIVE_ROOT,
} from "./validation-evidence-candidate.mjs";

const VALIDATION_EVIDENCE_VERSION = 2;
const SHA256_PATTERN = /^[0-9a-f]{64}$/i;
const COMMIT_SHA_PATTERN = /^[0-9a-f]{40}$/i;
const WINDOWS_CLEANUP_RETRIES = 5;
const WINDOWS_CLEANUP_RETRY_DELAY_MS = 50;
const TRANSIENT_CLEANUP_ERRORS = new Set(["EBUSY", "ENOTEMPTY", "EPERM"]);
const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;

function sanitizeStoredDiagnostic(value) {
  return boundValidationDiagnostic(
    redactDiagnosticSecrets(value).replace(EMAIL_PATTERN, "[REDACTED_EMAIL]"),
  );
}

function evidenceRoot(repositoryRoot) {
  return resolvePathWithinRoot(repositoryRoot, VALIDATION_EVIDENCE_RELATIVE_ROOT, { label: "validation evidence" });
}

function evidencePath(repositoryRoot, candidateFingerprint) {
  if (!SHA256_PATTERN.test(String(candidateFingerprint ?? ""))) throw new Error(`Invalid validation evidence fingerprint: ${candidateFingerprint ?? "<missing>"}`);
  return path.join(evidenceRoot(repositoryRoot), `${candidateFingerprint}.json`);
}

function fullEvidencePath(repositoryRoot, candidateSha) {
  if (!COMMIT_SHA_PATTERN.test(String(candidateSha ?? ""))) throw new Error(`Invalid validation evidence candidate SHA: ${candidateSha ?? "<missing>"}`);
  return resolvePathWithinRoot(repositoryRoot, `${FULL_VALIDATION_EVIDENCE_RELATIVE_ROOT}/${candidateSha}.json`, { label: "full validation evidence" });
}

function deployEvidencePath(repositoryRoot, candidateSha) {
  if (!COMMIT_SHA_PATTERN.test(String(candidateSha ?? ""))) throw new Error(`Invalid deploy validation candidate SHA: ${candidateSha ?? "<missing>"}`);
  return resolvePathWithinRoot(repositoryRoot, `${DEPLOY_VALIDATION_EVIDENCE_RELATIVE_ROOT}/${candidateSha}.json`, { label: "deploy validation evidence" });
}

function fullValidationLockPath(repositoryRoot) {
  return resolvePathWithinRoot(repositoryRoot, FULL_VALIDATION_LOCK_RELATIVE_PATH, { label: "full validation lock" });
}

function isProcessAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === "EPERM";
  }
}

function readFullValidationLock(lockPath) {
  try {
    const document = JSON.parse(fs.readFileSync(lockPath, "utf8"));
    if (
      !document
      || document.version !== VALIDATION_EVIDENCE_VERSION
      || typeof document.executionId !== "string"
      || document.executionId.length === 0
      || !Number.isSafeInteger(document.pid)
      || document.pid <= 0
      || typeof document.candidateSha !== "string"
      || document.candidateSha.length === 0
      || typeof document.startedAt !== "string"
      || !Number.isFinite(Date.parse(document.startedAt))
    ) {
      return null;
    }
    return document;
  } catch {
    return null;
  }
}

function fullValidationRecoveryPath(lockPath) {
  return `${lockPath}.${process.pid}-${Date.now()}-${randomUUID()}.recovery`;
}

function reclaimStaleFullValidationLock(lockPath, expected) {
  // Serialize reclaimers before inspecting or moving the lock. A second
  // reclaimer must never rename a new owner's lock after the stale one moved.
  const guardPath = `${lockPath}.reclaiming`;
  let guard;
  try {
    guard = fs.openSync(guardPath, "wx");
  } catch (error) {
    if (error?.code === "EEXIST") throw new Error("Récupération concurrente du verrou FULL; récupération refusée.");
    throw error;
  }
  try {
    const current = readFullValidationLock(lockPath);
    if (!current) return false;
    if (current.executionId !== expected.executionId || current.pid !== expected.pid
      || current.candidateSha !== expected.candidateSha || isProcessAlive(current.pid)) {
      throw new Error("Identité du verrou FULL incertaine; récupération refusée.");
    }
    return moveStaleFullValidationLock(lockPath, expected);
  } finally {
    fs.closeSync(guard);
    removePathWithRetry(guardPath);
  }
}

function moveStaleFullValidationLock(lockPath, expected) {
  const recoveryPath = fullValidationRecoveryPath(lockPath);
  try {
    fs.renameSync(lockPath, recoveryPath);
  } catch (error) {
    if (error?.code === "ENOENT") return false;
    throw new Error(`Impossible de réclamer atomiquement le verrou FULL existant: ${error?.message ?? String(error)}`);
  }

  const claimed = readFullValidationLock(recoveryPath);
  if (
    !claimed
    || claimed.executionId !== expected.executionId
    || claimed.pid !== expected.pid
    || claimed.candidateSha !== expected.candidateSha
  ) {
    throw new Error("Verrou FULL déplacé avec une identité incertaine; récupération refusée.");
  }
  if (isProcessAlive(claimed.pid)) {
    throw new Error("Le propriétaire du verrou FULL est redevenu actif; récupération refusée.");
  }

  removePathWithRetry(recoveryPath);
  return true;
}

export function acquireFullValidationLock({
  repositoryRoot = process.cwd(),
  candidateSha,
} = {}) {
  const lockPath = fullValidationLockPath(repositoryRoot);
  const root = path.dirname(lockPath);
  fs.mkdirSync(root, { recursive: true });
  const executionId = `${process.pid}-${Date.now()}-${randomUUID()}`;
  const document = {
    version: VALIDATION_EVIDENCE_VERSION,
    executionId,
    pid: process.pid,
    candidateSha,
    startedAt: new Date().toISOString(),
  };

  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const descriptor = fs.openSync(lockPath, "wx");
      try {
        fs.writeFileSync(descriptor, `${JSON.stringify(document, null, 2)}\n`, "utf8");
      } finally {
        fs.closeSync(descriptor);
      }
      return () => {
        const current = readFullValidationLock(lockPath);
        if (current?.executionId === executionId && current.pid === process.pid) removePathWithRetry(lockPath);
      };
    } catch (error) {
      if (error?.code !== "EEXIST") throw error;
      const current = readFullValidationLock(lockPath);
      if (!current) {
        if (!fs.existsSync(lockPath)) continue;
        throw new Error("Verrou FULL existant mais vide, partiel ou illisible; récupération automatique refusée.");
      }
      if (isProcessAlive(Number(current?.pid))) {
        throw new Error(
          `Un seul FULL est autorisé par exécution : un FULL est déjà actif (candidate=${current?.candidateSha ?? "unknown"}, pid=${current.pid}).`,
        );
      }
      reclaimStaleFullValidationLock(lockPath, current);
    }
  }

  throw new Error("Impossible d'acquérir le verrou FULL après une récupération concurrente.");
}

export function writeFullValidationEvidence({
  repositoryRoot = process.cwd(),
  candidateSha,
  completionSha,
  completionFingerprint,
  candidateFingerprint,
  plan,
  baseSha = "",
  passed = [],
  failed = [],
  blocked = [],
  notRun = [],
  reused = [],
  preexisting = [],
  controls = [],
  verdict,
} = {}) {
  if (!candidateSha || candidateSha === "NO_GIT_HEAD") return;
  const root = path.join(repositoryRoot, FULL_VALIDATION_EVIDENCE_RELATIVE_ROOT);
  fs.mkdirSync(root, { recursive: true });
  const checkoutStable = completionSha === candidateSha && completionFingerprint === candidateFingerprint;
  fs.writeFileSync(
    fullEvidencePath(repositoryRoot, candidateSha),
    `${JSON.stringify({
      version: VALIDATION_EVIDENCE_VERSION,
      candidateSha,
      completionSha,
      completionFingerprint,
      candidateFingerprint,
      checkoutStable,
      attestationStatus: checkoutStable ? "ATTESTED_CANDIDATE" : "NOT_ATTESTED_CHECKOUT_CHANGED",
      generatedAt: new Date().toISOString(),
      mode: plan?.mode,
      candidateScope: plan?.candidateScope,
      baseSha,
      passed,
      failed,
      blocked,
      notRun,
      reused,
      preexisting,
      controls: controls.map((control) => ({
        id: String(control.id ?? "unknown").slice(0, 120),
        category: String(control.category ?? "unknown").slice(0, 120),
        candidateScope: String(control.candidateScope ?? "unknown").slice(0, 40),
        configurationFingerprint: SHA256_PATTERN.test(String(control.configurationFingerprint ?? ""))
          ? String(control.configurationFingerprint).toLowerCase()
          : null,
        state: String(control.state ?? "NOT_RUN").slice(0, 40),
        durationSeconds: Number.isFinite(Number(control.durationSeconds)) ? Number(control.durationSeconds) : 0,
        failureKind: String(control.failureKind ?? "").slice(0, 80),
        diagnostic: sanitizeStoredDiagnostic(control.diagnostic),
      })),
      verdict,
      releaseReady: checkoutStable
        && verdict === "PASS"
        && failed.length === 0
        && blocked.length === 0
        && notRun.length === 0,
    }, null, 2)}\n`,
    "utf8",
  );
}

export function writeDeployValidationEvidence({
  repositoryRoot = process.cwd(),
  candidateSha,
  completionSha,
  candidateTreeSha,
  completionTreeSha,
  completionFingerprint,
  candidateFingerprint,
  plan,
  baseRef,
  baseSha,
  productionBaseSha = baseSha,
  publicationBaseSha = "",
  publicationReference = null,
  baselineMode = "VERIFIED_PRODUCTION",
  dependencyGraphChanged = false,
  changedFiles = [],
  validationFiles = changedFiles,
  validationScope = "DIFF",
  scopeEstablished = false,
  passed = [],
  failed = [],
  blocked = [],
  notRun = [],
  reused = [],
  preexisting = [],
  verdict,
  dynamicCandidate = null,
  deploymentUrl = "",
  deploymentId = "",
  vercelDeploymentInspection = null,
} = {}) {
  if (!candidateSha || candidateSha === "NO_GIT_HEAD") return;
  const root = path.join(repositoryRoot, DEPLOY_VALIDATION_EVIDENCE_RELATIVE_ROOT);
  fs.mkdirSync(root, { recursive: true });
  const checkoutStable = completionSha === candidateSha
    && completionTreeSha === candidateTreeSha
    && completionFingerprint === candidateFingerprint;
  const attested = checkoutStable && scopeEstablished;
  fs.writeFileSync(
    deployEvidencePath(repositoryRoot, candidateSha),
    `${JSON.stringify({
      version: 2,
      mode: "DEPLOY",
      profile: "deploy",
      candidateSha,
      completionSha,
      candidateTreeSha,
      completionTreeSha,
      completionFingerprint,
      candidateFingerprint,
      checkoutStable,
      attestationStatus: attested ? "ATTESTED_CANDIDATE" : "NOT_ATTESTED_CHECKOUT_CHANGED",
      generatedAt: new Date().toISOString(),
      candidateScope: plan?.candidateScope,
      dynamicCandidate: plan?.candidateScope === "DYNAMIC_CANDIDATE" ? dynamicCandidate : null,
      baseRef,
      baseSha,
      productionBaseSha,
      publicationBaseSha,
      publicationReference,
      baselineMode,
      deploymentUrl,
      deploymentId,
      vercelDeploymentInspection,
      dependencyGraphChanged,
      changedFiles,
      validationFiles,
      validationScope,
      scopeEstablished,
      scopeComplete: attested && scopeEstablished,
      plannedChecks: plan?.checks?.map((check) => check.id) ?? [],
      passed,
      failed,
      blocked,
      notRun,
      reused,
      preexisting,
      verdict,
      releaseReady: attested
        && verdict === "PASS"
        && failed.length === 0
        && blocked.length === 0
        && notRun.length === 0
        && preexisting.length === 0,
    }, null, 2)}\n`,
    "utf8",
  );
}

function sleepSync(milliseconds) {
  const signal = new Int32Array(new SharedArrayBuffer(4));
  Atomics.wait(signal, 0, 0, milliseconds);
}

export function removePathWithRetry(
  target,
  {
    recursive = false,
    force = true,
    maxRetries = process.platform === "win32" ? WINDOWS_CLEANUP_RETRIES : 0,
    retryDelayMs = WINDOWS_CLEANUP_RETRY_DELAY_MS,
    remove = fs.rmSync,
    sleep = sleepSync,
  } = {},
) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      remove(target, { recursive, force });
      return;
    } catch (error) {
      const code = error && typeof error === "object" ? error.code : undefined;
      if (!TRANSIENT_CLEANUP_ERRORS.has(code) || attempt >= maxRetries) throw error;
      sleep(retryDelayMs * (2 ** attempt));
    }
  }
}

export function readDevelopmentValidationEvidence({
  repositoryRoot = process.cwd(),
  candidateFingerprint,
} = {}) {
  if (!candidateFingerprint) return new Map();
  try {
    const document = JSON.parse(fs.readFileSync(evidencePath(repositoryRoot, candidateFingerprint), "utf8"));
    if (document.version !== VALIDATION_EVIDENCE_VERSION) return new Map();
    return new Map(Object.entries(document.entries ?? {}));
  } catch {
    return new Map();
  }
}

export function writeDevelopmentValidationEvidence({
  repositoryRoot = process.cwd(),
  candidateFingerprint,
  entries = new Map(),
} = {}) {
  const root = evidenceRoot(repositoryRoot);
  fs.mkdirSync(root, { recursive: true });
  const rawEntries = entries instanceof Map ? Object.fromEntries(entries) : entries;
  const serialized = Object.fromEntries(Object.entries(rawEntries ?? {}).map(([key, entry]) => [key, {
    ...entry,
    diagnostic: sanitizeStoredDiagnostic(entry?.diagnostic),
  }]));
  fs.writeFileSync(
    evidencePath(repositoryRoot, candidateFingerprint),
    `${JSON.stringify({
      version: VALIDATION_EVIDENCE_VERSION,
      candidateFingerprint,
      createdAt: new Date().toISOString(),
      entries: serialized,
    }, null, 2)}\n`,
    "utf8",
  );
}

export function cleanupValidationEvidence({
  repositoryRoot = process.cwd(),
  candidateFingerprint,
} = {}) {
  if (!candidateFingerprint) return;
  const target = evidencePath(repositoryRoot, candidateFingerprint);
  removePathWithRetry(target);
  const root = evidenceRoot(repositoryRoot);
  if (fs.existsSync(root) && fs.readdirSync(root).length === 0) {
    removePathWithRetry(root, { recursive: true });
    const validationRoot = path.dirname(root);
    if (fs.existsSync(validationRoot) && fs.readdirSync(validationRoot).length === 0) {
      removePathWithRetry(validationRoot, { recursive: true });
    }
  }
}
