import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import * as gitTools from "../ci/git-executable.mjs";
import {
  DIAGNOSTIC_MAX_RUNS_PER_TYPE,
  DIAGNOSTIC_RETENTION_MS,
  RAW_RETENTION_MS,
} from "../ci/artifact-storage-policy.mjs";
import { resolveReferencedArtifacts } from "../ci/artifact-references.mjs";
import * as candidateLifecycle from "../ci/candidate-lifecycle.mjs";
import * as safePathTools from "../ci/safe-paths.mjs";
import { validateCoveragePublicationProof } from "../ci/coverage-publication.mjs";
import { validateDuplicationPublicationProof } from "../ci/duplication-publication.mjs";
import {
  architectureAuditPlans,
  compactDiagnosticType,
  managedArtifactPlans,
  ordinaryLogPlans,
  publicationArchivePlans,
  rawPlaywrightTargets,
} from "./artifact-retention-managed.mjs";

const gitExecutable = gitTools.gitExecutable ?? gitTools.default?.gitExecutable;
const withArtifactLifecycleLock = candidateLifecycle.withArtifactLifecycleLock
  ?? candidateLifecycle.default?.withArtifactLifecycleLock;
const reserveArtifactFamily = candidateLifecycle.reserveArtifactFamily
  ?? candidateLifecycle.default?.reserveArtifactFamily;
const assertSafeDirectoryRoot = safePathTools.assertSafeDirectoryRoot ?? safePathTools.default?.assertSafeDirectoryRoot;
const resolvePathWithinRoot = safePathTools.resolvePathWithinRoot ?? safePathTools.default?.resolvePathWithinRoot;
const retentionHelpers = { treeInfo, isTracked, pathStatus, assertSafeDirectoryRoot, resolvePathWithinRoot, gitExecutable };
const DIAGNOSTIC_ROOT = "artifacts/ci/playwright-diagnostics";
const LEGACY_DIAGNOSTICS = Object.freeze(["artifacts/ci/playwright-diagnostic.json", "artifacts/ci/playwright-diagnostic-measure.json"]);

function normalized(value) { return value.replaceAll("\\", "/"); }

function trackedPaths(root) {
  const output = execFileSync(gitExecutable(), ["ls-files", "-z", "--", "artifacts"], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return new Set(output.split("\0").filter(Boolean).map(normalized));
}

function isTracked(relativePath, tracked) {
  const value = normalized(relativePath);
  for (const entry of tracked) if (entry === value || entry.startsWith(`${value}/`)) return true;
  return false;
}

function treeInfo(root, relativePath) {
  const absolute = resolvePathWithinRoot(root, relativePath, { label: "retained artifact" });
  const files = [];
  const tokens = [];
  const visit = (target, rel) => {
    const stat = fs.lstatSync(target);
    if (stat.isSymbolicLink() || (!stat.isFile() && !stat.isDirectory())) throw new Error("LINK_OR_SPECIAL_ENTRY");
    tokens.push(`${rel}\0${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeMs}`);
    if (stat.isFile()) files.push({ absolutePath: target, relativePath: rel, size: stat.size, mtimeMs: stat.mtimeMs });
    else {
      for (const entry of fs.readdirSync(target, { withFileTypes: true })) visit(path.join(target, entry.name), `${rel}/${entry.name}`);
    }
  };
  visit(absolute, normalized(relativePath));
  const newestMtime = files.reduce((max, file) => Math.max(max, file.mtimeMs), 0);
  return { absolute, files, newestMtime, bytes: files.reduce((sum, file) => sum + file.size, 0), fingerprint: createHash("sha256").update(tokens.sort().join("\n")).digest("hex") };
}

function pathStatus(root, relativePath) {
  try {
    const stat = fs.lstatSync(resolvePathWithinRoot(root, relativePath, { label: "retention path" }));
    return stat.isSymbolicLink() ? { exists: true, unsafe: true } : { exists: true, unsafe: false };
  } catch (error) {
    if (error?.code === "ENOENT") return { exists: false, unsafe: false };
    return { exists: false, unsafe: true };
  }
}

function restoreProofFile(fsApi, targetPath, rawBuffer) {
  if (rawBuffer !== null) {
    writeProofAtomically(fsApi, targetPath, rawBuffer);
  } else {
    try { fsApi.unlinkSync(targetPath); } catch (error) { if (error?.code !== "ENOENT") throw error; }
  }
}

const MAX_DEPLOYMENT_PROOF_BYTES = 64 * 1024;
const MAX_DEPLOYMENT_JOURNAL_BYTES = 180 * 1024;
const DEPLOYMENT_PROOF_RESERVATION_BYTES = 2 * MAX_DEPLOYMENT_PROOF_BYTES * 2 + 2 * MAX_DEPLOYMENT_JOURNAL_BYTES;
const proofDigest = (bytes) => createHash("sha256").update(bytes).digest("hex");

function readBoundedProofFile(fsApi, file, limit) {
  let descriptor;
  try {
    descriptor = fsApi.openSync(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW ?? 0) | (fs.constants.O_NONBLOCK ?? 0));
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
  try {
    const opened = fsApi.fstatSync(descriptor);
    if (!opened.isFile()) throw new Error("DEPLOYMENT_PROOF_FILE_INVALID_OR_TOO_LARGE");
    if (opened.size > limit) throw new Error("DEPLOYMENT_PROOF_TOO_LARGE");
    // Confirm the opened descriptor still identifies the requested path, including
    // on platforms without O_NOFOLLOW. All reads use the descriptor.
    const named = fsApi.lstatSync(file);
    if (!named.isFile() || opened.dev !== named.dev || opened.ino !== named.ino || opened.size !== named.size) {
      throw new Error("DEPLOYMENT_PROOF_FILE_CHANGED");
    }
    const bytes = Buffer.alloc(opened.size);
    let offset = 0;
    while (offset < bytes.length) {
      const count = fsApi.readSync(descriptor, bytes, offset, bytes.length - offset, offset);
      if (count === 0) throw new Error("DEPLOYMENT_PROOF_FILE_CHANGED");
      offset += count;
    }
    const final = fsApi.fstatSync(descriptor);
    if (!final.isFile() || final.dev !== opened.dev || final.ino !== opened.ino || final.size !== opened.size) {
      throw new Error("DEPLOYMENT_PROOF_FILE_CHANGED");
    }
    return bytes;
  } finally { fsApi.closeSync(descriptor); }
}

function writeProofAtomically(fsApi, target, bytes) {
  const temporary = `${target}.tmp-${randomUUID()}`;
  let written = false;
  let primaryFailed = false;
  let primaryError;
  try {
    fsApi.writeFileSync(temporary, bytes, { flag: "wx" });
    written = true;
    fsApi.renameSync(temporary, target);
  } catch (error) {
    primaryFailed = true;
    primaryError = error;
  }
  if (written) {
    try { fsApi.unlinkSync(temporary); } catch (error) {
      if (!primaryFailed && error?.code !== "ENOENT") throw error;
    }
  }
  if (primaryFailed) throw primaryError;
}

function describeProof(bytes, includeContent = false) {
  if (bytes === null) return null;
  return { size: bytes.length, sha256: proofDigest(bytes), ...(includeContent ? { base64: bytes.toString("base64") } : {}) };
}

function decodeJournalProof(value, includeContent) {
  if (value === null) return null;
  const keys = includeContent ? ["base64", "sha256", "size"] : ["sha256", "size"];
  if (!value || typeof value !== "object" || Array.isArray(value)
    || Object.keys(value).sort().join(",") !== keys.join(",")
    || !Number.isSafeInteger(value.size) || value.size < 0 || value.size > MAX_DEPLOYMENT_PROOF_BYTES
    || !/^[a-f0-9]{64}$/.test(value.sha256)) throw new Error("DEPLOYMENT_PROOF_JOURNAL_INVALID");
  if (!includeContent) return value;
  if (typeof value.base64 !== "string" || value.base64.length > Math.ceil(MAX_DEPLOYMENT_PROOF_BYTES / 3) * 4) {
    throw new Error("DEPLOYMENT_PROOF_JOURNAL_INVALID");
  }
  const bytes = Buffer.from(value.base64, "base64");
  if (bytes.toString("base64") !== value.base64 || bytes.length !== value.size || proofDigest(bytes) !== value.sha256) {
    throw new Error("DEPLOYMENT_PROOF_JOURNAL_INTEGRITY");
  }
  return bytes;
}

function sameProofDescriptor(left, right) {
  return left === null ? right === null : right !== null && left.size === right.size && left.sha256 === right.sha256;
}

function readDeploymentJournal(bytes) {
  let journal;
  try { journal = JSON.parse(bytes.toString("utf8")); } catch { throw new Error("DEPLOYMENT_PROOF_JOURNAL_INVALID"); }
  if (!journal || typeof journal !== "object" || Array.isArray(journal)
    || Object.keys(journal).sort().join(",") !== "data,sha256,version" || journal.version !== 2
    || !journal.data || typeof journal.data !== "object" || Array.isArray(journal.data)
    || Object.keys(journal.data).sort().join(",") !== "after,current,previous"
    || !journal.data.after || typeof journal.data.after !== "object" || Array.isArray(journal.data.after)
    || Object.keys(journal.data.after).sort().join(",") !== "current,previous"
    || proofDigest(Buffer.from(JSON.stringify(journal.data))) !== journal.sha256) {
    throw new Error("DEPLOYMENT_PROOF_JOURNAL_INVALID");
  }
  const current = decodeJournalProof(journal.data.current, true);
  const previous = decodeJournalProof(journal.data.previous, true);
  const after = { current: decodeJournalProof(journal.data.after.current, false), previous: decodeJournalProof(journal.data.after.previous, false) };
  if (after.current === null) throw new Error("DEPLOYMENT_PROOF_JOURNAL_INVALID");
  return { current, previous, after };
}

function recoverDeploymentProofIfNeeded(fsApi, recoveryPath, currentPath, previousPath) {
  const raw = readBoundedProofFile(fsApi, recoveryPath, MAX_DEPLOYMENT_JOURNAL_BYTES);
  if (raw === null) return false;
  const journal = readDeploymentJournal(raw);
  const current = readBoundedProofFile(fsApi, currentPath, MAX_DEPLOYMENT_PROOF_BYTES);
  const previous = readBoundedProofFile(fsApi, previousPath, MAX_DEPLOYMENT_PROOF_BYTES);
  for (const [actual, before, after] of [
    [current, journal.current, journal.after.current], [previous, journal.previous, journal.after.previous],
  ]) {
    const observed = describeProof(actual);
    if (!sameProofDescriptor(observed, describeProof(before)) && !sameProofDescriptor(observed, after)) {
      throw new Error("DEPLOYMENT_PROOF_JOURNAL_STATE_MISMATCH");
    }
  }
  if (!sameProofDescriptor(describeProof(previous), describeProof(journal.previous))) restoreProofFile(fsApi, previousPath, journal.previous);
  if (!sameProofDescriptor(describeProof(current), describeProof(journal.current))) restoreProofFile(fsApi, currentPath, journal.current);
  fsApi.unlinkSync(recoveryPath);
  return true;
}

function parseVerifiedProof(rawBuffer) {
  if (!rawBuffer) return null;
  try {
    const parsed = JSON.parse(rawBuffer.toString("utf8"));
    if (parsed && parsed.verified === true && typeof parsed.sha === "string" && typeof parsed.deploymentId === "string") {
      return parsed;
    }
  } catch { /* ignore unreadable prior proof */ }
  return null;
}

function recordDeploymentProof(root, proof, { reserve = reserveArtifactFamily, fsApi = fs } = {}) {
  if (!proof || typeof proof !== "object" || proof.verified !== true
    || typeof proof.sha !== "string" || !/^[0-9a-f]{40}$/i.test(proof.sha.trim())
    || typeof proof.deploymentId !== "string" || !proof.deploymentId.trim()) {
    throw new Error("DEPLOYMENT_PROOF_INVALID");
  }
  const payload = `${JSON.stringify(proof, null, 2)}\n`;
  const payloadBytes = Buffer.byteLength(payload, "utf8");
  const maxSingleProofBytes = MAX_DEPLOYMENT_PROOF_BYTES;
  const maxTotalBytes = maxSingleProofBytes * 2;
  if (payloadBytes > maxSingleProofBytes) {
    throw new Error("DEPLOYMENT_PROOF_TOO_LARGE");
  }
  const normalizedRoot = path.resolve(root);
  const deployRelative = "artifacts/ci/deploy-proof/current";
  const deployDir = path.join(normalizedRoot, deployRelative);
  fsApi.mkdirSync(deployDir, { recursive: true });
  assertSafeDirectoryRoot(deployDir, { label: "deploy proof directory" });
  const currentPath = resolvePathWithinRoot(normalizedRoot, `${deployRelative}/vercel-production-proof.json`, { label: "current deploy proof" });
  const previousPath = resolvePathWithinRoot(normalizedRoot, `${deployRelative}/vercel-production-proof.previous.json`, { label: "previous deploy proof" });
  const recoveryPath = resolvePathWithinRoot(normalizedRoot, "artifacts/ci/deploy-proof/vercel-production-proof.rollback.json", { label: "deploy proof rollback journal" });
  const legacyCurrentPath = resolvePathWithinRoot(normalizedRoot, "artifacts/deploy/vercel-production-proof.json", { label: "legacy current deploy proof" });
  const legacyPreviousPath = resolvePathWithinRoot(normalizedRoot, "artifacts/deploy/vercel-production-proof.previous.json", { label: "legacy previous deploy proof" });
  const reservation = reserve({
    repositoryRoot: normalizedRoot,
    family: "ci",
    type: "deploy-proof",
    runId: "current",
    outputPath: deployRelative,
    accountingPath: "artifacts/ci/deploy-proof",
    maximumBytes: DEPLOYMENT_PROOF_RESERVATION_BYTES,
  });
  const tempFiles = [];
  try {
    return withArtifactLifecycleLock(normalizedRoot, () => {
      recoverDeploymentProofIfNeeded(fsApi, recoveryPath, currentPath, previousPath);
      const existingCurrentRaw = readBoundedProofFile(fsApi, currentPath, maxSingleProofBytes);
      const existingPreviousRaw = readBoundedProofFile(fsApi, previousPath, maxSingleProofBytes);
      const legacyCurrentRaw = !existingCurrentRaw ? readBoundedProofFile(fsApi, legacyCurrentPath, maxSingleProofBytes) : null;
      const legacyPreviousRaw = !existingPreviousRaw ? readBoundedProofFile(fsApi, legacyPreviousPath, maxSingleProofBytes) : null;

      const priorCurrent = parseVerifiedProof(existingCurrentRaw) ?? parseVerifiedProof(legacyCurrentRaw);
      let previous = null;
      if (priorCurrent && (priorCurrent.sha !== proof.sha || priorCurrent.deploymentId !== proof.deploymentId)) {
        previous = priorCurrent;
      } else if (!existingPreviousRaw && legacyPreviousRaw) {
        previous = parseVerifiedProof(legacyPreviousRaw);
      }

      const previousPayload = previous ? `${JSON.stringify(previous, null, 2)}\n` : null;
      const effectivePreviousBytes = previousPayload
        ? Buffer.byteLength(previousPayload, "utf8")
        : (existingPreviousRaw ? existingPreviousRaw.byteLength : 0);
      if (effectivePreviousBytes > maxSingleProofBytes || payloadBytes + effectivePreviousBytes > maxTotalBytes) {
        throw new Error("DEPLOYMENT_PROOF_TOO_LARGE");
      }

      const prevTmp = previousPayload
        ? path.join(deployDir, `.vercel-production-proof.previous.tmp-${randomUUID()}.json`)
        : null;
      const currTmp = path.join(deployDir, `.vercel-production-proof.tmp-${randomUUID()}.json`);
      if (prevTmp) {
        tempFiles.push(prevTmp);
        fsApi.writeFileSync(prevTmp, previousPayload, { encoding: "utf8", flag: "wx" });
      }
      tempFiles.push(currTmp);
      fsApi.writeFileSync(currTmp, payload, { encoding: "utf8", flag: "wx" });

      const data = {
        current: describeProof(existingCurrentRaw, true),
        previous: describeProof(existingPreviousRaw, true),
        after: {
          current: describeProof(Buffer.from(payload, "utf8")),
          previous: describeProof(previousPayload ? Buffer.from(previousPayload, "utf8") : existingPreviousRaw),
        },
      };
      const journal = Buffer.from(`${JSON.stringify({ version: 2, data, sha256: proofDigest(Buffer.from(JSON.stringify(data))) })}\n`, "utf8");
      if (journal.length > MAX_DEPLOYMENT_JOURNAL_BYTES) throw new Error("DEPLOYMENT_PROOF_JOURNAL_TOO_LARGE");
      writeProofAtomically(fsApi, recoveryPath, journal);

      try {
        if (prevTmp) fsApi.renameSync(prevTmp, previousPath);
        fsApi.renameSync(currTmp, currentPath);
        reservation.check();
        if (fsApi.existsSync(recoveryPath)) fsApi.unlinkSync(recoveryPath);
      } catch (error) {
        try { recoverDeploymentProofIfNeeded(fsApi, recoveryPath, currentPath, previousPath); }
        catch (rollbackError) {
          const primaryMessage = error instanceof Error ? error.message : String(error);
          const rollbackMessage = rollbackError instanceof Error ? rollbackError.message : String(rollbackError);
          throw new Error(`DEPLOYMENT_PROOF_ROLLBACK_FAILED:${primaryMessage}:${rollbackMessage}`, { cause: error });
        }
        throw error;
      }
      return { currentPath, previousPath: fsApi.existsSync(previousPath) ? previousPath : null };
    });
  } finally {
    for (const tmp of tempFiles) {
      try { if (fsApi.existsSync(tmp)) fsApi.unlinkSync(tmp); } catch { /* ignore temp cleanup failure */ }
    }
    reservation.release();
  }
}

function compactDiagnosticPlans(root, now, tracked, references, helpers) {
  const plans = [];
  const diagnostics = [];
  const targets = [];
  const rootStatus = helpers.pathStatus(root, DIAGNOSTIC_ROOT);
  if (rootStatus.unsafe) diagnostics.push("COMPACT_DIAGNOSTICS_UNSAFE_ROOT");
  if (rootStatus.exists && !rootStatus.unsafe) {
    try {
      const absoluteRoot = path.join(root, DIAGNOSTIC_ROOT);
      helpers.assertSafeDirectoryRoot(absoluteRoot, { label: "compact diagnostics root" });
      for (const sha of fs.readdirSync(absoluteRoot, { withFileTypes: true })) {
        if (!sha.isDirectory() || sha.isSymbolicLink() || !/^[0-9a-f]{40}$/i.test(sha.name)) { diagnostics.push(`COMPACT_DIAGNOSTIC_UNKNOWN_ENTRY:${sha.name}`); continue; }
        const shaPath = `${DIAGNOSTIC_ROOT}/${sha.name}`;
        helpers.assertSafeDirectoryRoot(path.join(root, shaPath), { label: "compact diagnostic SHA root" });
        for (const entry of fs.readdirSync(path.join(root, shaPath), { withFileTypes: true })) {
          if (!entry.isFile() || entry.isSymbolicLink() || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}\.json$/.test(entry.name)) { diagnostics.push(`COMPACT_DIAGNOSTIC_UNKNOWN_ENTRY:${sha.name}/${entry.name}`); continue; }
          targets.push(`${shaPath}/${entry.name}`);
        }
      }
    } catch (error) { diagnostics.push(`COMPACT_DIAGNOSTICS_PRESERVED:${error.message}`); }
  }
  const roots = [...targets, ...LEGACY_DIAGNOSTICS.filter((item) => helpers.pathStatus(root, item).exists && !helpers.pathStatus(root, item).unsafe)];
  const unreferenced = [];
  for (const relative of roots) {
    try {
      const tree = helpers.treeInfo(root, relative);
      if (!tree.files.length) continue;
      if (helpers.isTracked(relative, tracked)) diagnostics.push(`COMPACT_DIAGNOSTIC_TRACKED:${relative}`);
      else if (references.includes(relative)) diagnostics.push(`COMPACT_DIAGNOSTIC_REFERENCED:${relative}`);
      else {
        const typeInfo = compactDiagnosticType(root, relative, helpers);
        if (!typeInfo.valid) diagnostics.push(`COMPACT_DIAGNOSTIC_UNVERIFIED:${relative}:${typeInfo.reason}`);
        else unreferenced.push({ relative, tree, type: typeInfo.type });
      }
    } catch (error) { diagnostics.push(`COMPACT_DIAGNOSTIC_PRESERVED:${relative}:${error.message}`); }
  }
  const byType = new Map();
  for (const item of unreferenced) byType.set(item.type, [...(byType.get(item.type) ?? []), item]);
  for (const items of byType.values()) items.toSorted((a, b) => b.tree.newestMtime - a.tree.newestMtime || a.relative.localeCompare(b.relative))
    .forEach((item, index) => {
      if (index < DIAGNOSTIC_MAX_RUNS_PER_TYPE && now - item.tree.newestMtime < DIAGNOSTIC_RETENTION_MS) diagnostics.push(`COMPACT_DIAGNOSTIC_YOUNGER_THAN_30D:${item.relative}`);
      else plans.push({ kind: "compact-diagnostic", paths: [item.relative], bytes: item.tree.bytes, fingerprints: [item.tree.fingerprint], files: item.tree.files.length });
    });
  return { plans, diagnostics };
}



function inspectPlans({ root, now, tracked, references, processState, scope = "all", proofValidators, keepRecentShaCount = 3 }) {
  const plans = [];
  const diagnostics = [];
  if (scope === "architecture") return { plans: architectureAuditPlans(root, now, tracked, references, diagnostics, keepRecentShaCount, retentionHelpers), diagnostics };
  const processSafe = processState?.known && !processState.active;
  if (!processSafe && scope !== "compact-diagnostics") {
    diagnostics.push(!processState?.known ? "PROCESS_STATE_UNKNOWN" : "PLAYWRIGHT_PROCESS_ACTIVE");
  }
  const rawStatuses = !processSafe ? [] : rawPlaywrightTargets(root, scope, retentionHelpers);
  const unsafeRaw = rawStatuses.filter(([, status]) => status.unsafe);
  if (unsafeRaw.length) diagnostics.push(`PLAYWRIGHT_REPORTS_UNSAFE_PATH:${unsafeRaw.map(([relative]) => relative).join(",")}`);
  const rawTargets = rawStatuses.filter(([, status]) => status.exists && !status.unsafe).map(([relative]) => relative);
  if (processSafe && scope !== "compact-diagnostics") plans.push(...publicationArchivePlans(root, tracked, references, diagnostics, proofValidators, retentionHelpers));
  for (const relative of rawTargets) {
    try {
      const tree = treeInfo(root, relative);
      if (references.includes(relative)) diagnostics.push(`PLAYWRIGHT_REPORTS_REFERENCED:${relative}`);
      else if (tree.files.some((file) => isTracked(file.relativePath, tracked))) diagnostics.push(`PLAYWRIGHT_REPORTS_TRACKED:${relative}`);
      else if (now - tree.newestMtime < RAW_RETENTION_MS) diagnostics.push(`PLAYWRIGHT_REPORTS_YOUNGER_THAN_7D:${relative}`);
      else plans.push({ kind: "playwright-reports", paths: [relative], bytes: tree.bytes, fingerprints: [tree.fingerprint], files: tree.files.length });
    } catch (error) { diagnostics.push(`PLAYWRIGHT_REPORTS_PRESERVED:${error.message}`); }
  }

  const compact = compactDiagnosticPlans(root, now, tracked, references, retentionHelpers);
  plans.push(...compact.plans);
  diagnostics.push(...compact.diagnostics);
  if (scope === "compact-diagnostics" || !processSafe) return { plans, diagnostics };
  try {
    const ordinaryLogs = ordinaryLogPlans({ root, now, tracked, references, retentionMs: RAW_RETENTION_MS, helpers: retentionHelpers });
    plans.push(...ordinaryLogs.plans, ...managedArtifactPlans(root, now, tracked, references, diagnostics, retentionHelpers));
    diagnostics.push(...ordinaryLogs.diagnostics);
  } catch (error) { diagnostics.push(`ARTIFACT_RETENTION_PLANNING_PRESERVED:${error.message}`); }
  return { plans, diagnostics };
}

function removeEmptyParents(root, relativePath) {
  let current = path.dirname(resolvePathWithinRoot(root, relativePath, { label: "retention deletion" }));
  const artifactsRoot = path.resolve(root, "artifacts");
  while (current !== artifactsRoot && current.startsWith(`${artifactsRoot}${path.sep}`)) {
    if (fs.readdirSync(current).length) break;
    fs.rmdirSync(current);
    current = path.dirname(current);
  }
}

export function pruneArtifactRetention({ root, apply = false, now = Date.now(), getProcessState = () => ({ known: false, active: true }), logger = () => {}, getReferences = resolveReferencedArtifacts, scope = "all", proofValidators = { coverage: validateCoveragePublicationProof, duplication: validateDuplicationPublicationProof }, keepRecentShaCount = 3 } = {}) {
  const normalizedRoot = path.resolve(root);
  let gitRoot;
  try { gitRoot = execFileSync(gitExecutable(), ["rev-parse", "--show-toplevel"], { cwd: normalizedRoot, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); }
  catch { return { plans: [], diagnostics: ["NO_GIT_WORKTREE"], deleted: [] }; }
  if (path.resolve(gitRoot) !== normalizedRoot) return { plans: [], diagnostics: ["REPOSITORY_ROOT_MISMATCH"], deleted: [] };
  const tracked = trackedPaths(normalizedRoot);
  let references;
  try { references = getReferences(normalizedRoot); }
  catch (error) { references = { ambiguous: true, includes: () => true }; logger(`[artifact-retention] preserve all: reference scan ambiguous (${error.message})`); }
  const processState = getProcessState();
  const report = inspectPlans({ root: normalizedRoot, now, tracked, references, processState, scope, proofValidators, keepRecentShaCount });
  for (const plan of report.plans) logger(`[artifact-retention] ${apply ? "expire" : "dry-run"} ${plan.kind}: ${plan.paths.join(", ")} (${plan.bytes} bytes)`);
  for (const diagnostic of report.diagnostics) logger(`[artifact-retention] preserve ${diagnostic}`);
  if (!apply || !report.plans.length) return { ...report, deleted: [] };
  const deleted = withArtifactLifecycleLock(normalizedRoot, () => {
    const removed = [];
    const latestTracked = trackedPaths(normalizedRoot);
    const latestRefs = getReferences(normalizedRoot);
    const latestState = getProcessState();
    const fresh = inspectPlans({ root: normalizedRoot, now: Date.now(), tracked: latestTracked, references: latestRefs, processState: latestState, scope, proofValidators, keepRecentShaCount });
    const freshPlans = new Map(fresh.plans.map((plan) => [plan.paths.join("\0"), plan]));
    for (const expected of report.plans) {
      const current = freshPlans.get(expected.paths.join("\0"));
      if (!current || current.fingerprints.join("\0") !== expected.fingerprints.join("\0")) continue;
      for (const relative of current.paths) {
        const absolute = resolvePathWithinRoot(normalizedRoot, relative, { label: "retention deletion" });
        const stat = fs.lstatSync(absolute);
        if (stat.isSymbolicLink()) throw new Error(`RETENTION_LINK:${relative}`);
        if (stat.isDirectory()) fs.rmSync(absolute, { recursive: true, force: false });
        else fs.unlinkSync(absolute);
        removeEmptyParents(normalizedRoot, relative);
      }
      removed.push(current);
    }
    return removed;
  });
  const deletedKeys = new Set(deleted.map((plan) => plan.paths.join("\0")));
  return { ...report, plans: report.plans.filter((plan) => !deletedKeys.has(plan.paths.join("\0"))), deleted };
}

export { DIAGNOSTIC_RETENTION_MS, RAW_RETENTION_MS, recordDeploymentProof, resolveReferencedArtifacts };
