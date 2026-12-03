#!/usr/bin/env node

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { gitExecutable } from "../ci/git-executable.mjs";
import { CANDIDATE_MARKER, withArtifactLifecycleLock } from "../ci/candidate-lifecycle.mjs";
import { assertSafeDirectoryRoot, readFileNoFollowSync, removeDirectoryIfUnchangedSync, resolvePathWithinRoot } from "../ci/safe-paths.mjs";
import { pruneArtifactRetention, resolveReferencedArtifacts } from "./artifact-retention.mjs";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const defaultRoot = path.resolve(scriptDir, "../..");
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_INVENTORY_ROWS = 20;

function pathKind(relativePath) {
  const normalized = relativePath.replaceAll("\\", "/");
  if (/^(quality-audits|backups|exports)(\/|$)/.test(normalized)) return "PROTECTED";
  if (/^(validation\/(prepush-candidate|playwright-next))(\/|$)/.test(normalized)) return "REGENERABLE";
  if (/^validation\/(?:playwright-.+-next|(?:visual-pilot|compatibility)-next|cross-platform-compat-next(?:-target)?)(\/|$)/i.test(normalized)) return "REGENERABLE";
  if (/^(coverage-publication|coverage-run|ci-public-evidence|ci-runs|lot\d|sql-proof|supabase-proof)(\/|$)/.test(normalized)) return "EVIDENCE";
  if (/^(validation|playwright|coverage|ci)(\/|$)/.test(normalized)) return "EVIDENCE";
  if (/^(tmp|logs)(\/|$)/.test(normalized)) return "UNKNOWN";
  return "UNKNOWN";
}

function metadataTree(rootPath) {
  const files = [];
  let logicalBytes = 0;
  let uniqueBytes = 0;
  let directories = 0;
  let symlinks = 0;
  let errors = 0;
  const ids = new Set();
  const visit = (absolute, relativePath) => {
    let stat;
    try { stat = fs.lstatSync(absolute); } catch { errors += 1; return; }
    if (stat.isSymbolicLink()) { symlinks += 1; return; }
    if (stat.isDirectory()) {
      directories += 1;
      let entries;
      try { entries = fs.readdirSync(absolute, { withFileTypes: true }); } catch { errors += 1; return; }
      for (const entry of entries) visit(path.join(absolute, entry.name), relativePath ? `${relativePath}/${entry.name}` : entry.name);
      return;
    }
    if (!stat.isFile()) return;
    logicalBytes += stat.size;
    const id = `${stat.dev}:${stat.ino}`;
    if (!ids.has(id)) { ids.add(id); uniqueBytes += stat.size; }
    files.push({ path: relativePath, size: stat.size, mtimeMs: stat.mtimeMs, dev: stat.dev, ino: stat.ino, links: stat.nlink });
  };
  visit(rootPath, "");
  return { files, logicalBytes, uniqueBytes, directories, symlinks, errors };
}

function readTracked(root) {
  const output = execFileSync(gitExecutable(), ["ls-files", "-z", "--", "artifacts"], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return new Set(output.split("\0").filter(Boolean).map((entry) => entry.replaceAll("\\", "/")));
}

function ownerStatus(owner, hostname = os.hostname()) {
  if (!owner || owner.hostname !== hostname || !Number.isInteger(owner.pid) || owner.pid <= 0) return "UNKNOWN";
  const pids = [owner.pid, ...(Array.isArray(owner.childPids) ? owner.childPids : [])];
  if (owner.childPids !== undefined && (!Array.isArray(owner.childPids) || owner.childPids.some((pid) => !Number.isInteger(pid) || pid <= 0))) return "UNKNOWN";
  let absent = false;
  for (const pid of pids) {
    try { process.kill(pid, 0); return "ACTIVE"; }
    catch (error) {
      if (error?.code === "ESRCH" || error?.code === "ENOENT") { absent = true; continue; }
      return "UNKNOWN";
    }
  }
  return absent ? "ABSENT" : "UNKNOWN";
}

function markerInfo(targetPath, { root, family, key } = {}) {
  try {
    const markerPath = path.join(targetPath, CANDIDATE_MARKER);
    const { bytes } = readFileNoFollowSync(markerPath, { maxBytes: 16 * 1024, label: "candidate marker" });
    const marker = JSON.parse(bytes.toString("utf8"));
    const expectedRoot = path.resolve(root);
    if (marker?.version !== 1 || marker.generated !== true || marker.cleanupRequired !== true
      || marker.family !== family || marker.key !== key
      || typeof marker.purpose !== "string" || marker.purpose.length === 0
      || !marker.owner || !Number.isInteger(marker.owner.pid) || marker.owner.pid <= 0
      || typeof marker.owner.hostname !== "string" || marker.owner.hostname.length === 0
      || (marker.owner.childPids !== undefined && (!Array.isArray(marker.owner.childPids)
        || marker.owner.childPids.some((pid) => !Number.isInteger(pid) || pid <= 0)))
      || path.resolve(marker.repositoryRoot ?? "") !== expectedRoot
      || path.resolve(marker.materializedRoot ?? "") !== path.resolve(targetPath)
      || !Number.isFinite(Date.parse(marker.createdAt))) return null;
    return marker;
  } catch { return null; }
}

function hasActiveNextProcess(root, { excludePids = [] } = {}) {
  const rootNeedle = path.resolve(root).toLowerCase();
  const excluded = new Set(excludePids);
  try {
    if (process.platform === "win32") {
      const encoded = Buffer.from(rootNeedle, "utf16le").toString("base64");
      const excludedCsv = [...excluded].join(",");
      const script = `$root=[Text.Encoding]::Unicode.GetString([Convert]::FromBase64String('${encoded}')); $excluded='${excludedCsv}'.Split(',') | Where-Object { $_ }; (Get-CimInstance Win32_Process | Where-Object { $_.ProcessId.ToString() -notin $excluded -and $_.Name -match '^(node|npm|playwright).*' -and $_.CommandLine -and $_.CommandLine.ToLowerInvariant().Contains($root) -and $_.CommandLine -match 'playwright|next.+dev|dev-with-fallback-port|capture-bounded-log\\.mjs' } | Measure-Object).Count`;
      const count = Number(execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8", windowsHide: true }).trim());
      return Number.isFinite(count) ? { known: true, active: count > 0 } : { known: false, active: true };
    }
    const lines = execFileSync("ps", ["-eo", "pid=,args="], { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 }).split(/\r?\n/);
    const active = lines.some((line) => {
      const match = line.trim().match(/^(\d+)\s+(.*)$/);
      return match && !excluded.has(Number(match[1])) && match[2].toLowerCase().includes(rootNeedle)
        && /playwright|next.+dev|dev-with-fallback-port|capture-bounded-log\.mjs/i.test(match[2]);
    });
    return { known: true, active };
  } catch { return { known: false, active: true }; }
}

function legacyNextCandidate(root, entry, tracked, now, processState) {
  if (!entry.isDirectory() || entry.isSymbolicLink() || !/^(?:playwright-.+|visual-pilot-next|cross-platform-compat-next(?:-target)?|learn3-next)$/i.test(entry.name)) return null;
  const absolutePath = path.join(root, "artifacts", "validation", entry.name);
  try {
    resolvePathWithinRoot(root, `artifacts/validation/${entry.name}`, { label: "legacy Next candidate path" });
    assertSafeDirectoryRoot(absolutePath, { label: "legacy Next candidate" });
  } catch { return null; }
  const tree = metadataTree(absolutePath);
  if (tree.errors || tree.symlinks || tree.files.length === 0) return null;
  const names = fs.readdirSync(absolutePath, { withFileTypes: true });
  const generatedNextLayout = names.length === 2
    && names.some((item) => item.name === "next" && item.isDirectory() && !item.isSymbolicLink())
    && names.some((item) => item.name === "tsconfig.json" && item.isFile() && !item.isSymbolicLink());
  const legacyDevLayout = names.length === 1
    && names[0].name === "dev" && names[0].isDirectory() && !names[0].isSymbolicLink()
    && isGeneratedNextDevDirectory(path.join(absolutePath, "dev"));
  if (!generatedNextLayout && !legacyDevLayout) return null;
  if (generatedNextLayout) {
    const tsconfigPath = path.join(absolutePath, "tsconfig.json");
    let config;
    try {
      const { bytes } = readFileNoFollowSync(tsconfigPath, { maxBytes: 64 * 1024, label: "generated candidate tsconfig" });
      config = JSON.parse(bytes.toString("utf8"));
    } catch { return null; }
    if (typeof config.extends !== "string" || !config.extends.includes("apps/web/tsconfig.json")
      || !Array.isArray(config.include) || !config.include.some((item) => item.includes("apps/web/**/*.ts"))) return null;
  }
  const relativePath = path.relative(root, absolutePath).replaceAll("\\", "/");
  if (isTrackedPath(relativePath, tracked) || processState.active || !processState.known) return null;
  if (tree.files.some((file) => file.mtimeMs > now) || fs.statSync(absolutePath).mtimeMs > now) return null;
  return { path: relativePath, absolutePath, family: "legacy-playwright-next", key: entry.name, bytes: tree.uniqueBytes, files: tree.files.length, fingerprint: fingerprint(tree), markerCreatedAt: null, markerOwner: null };
}

function isGeneratedNextDevDirectory(directory) {
  const allowedDirectories = new Set(["build", "cache", "logs", "server", "static", "types"]);
  const requiredFiles = new Set(["build-manifest.json", "fallback-build-manifest.json", "package.json", "prerender-manifest.json", "routes-manifest.json", "trace"]);
  const allowedFiles = new Set([...requiredFiles, "app-build-manifest.json", "app-paths-manifest.json", "react-loadable-manifest.json", "middleware-manifest.json", "font-manifest.json", "next-font-manifest.json", "server-reference-manifest.json", "required-server-files.json", "images-manifest.json", "export-marker.json", "BUILD_ID"]);
  try {
    assertSafeDirectoryRoot(directory, { label: "legacy Next dev output" });
    const entries = fs.readdirSync(directory, { withFileTypes: true });
    const directories = entries.filter((entry) => entry.isDirectory() && !entry.isSymbolicLink());
    const files = entries.filter((entry) => entry.isFile() && !entry.isSymbolicLink());
    return directories.length === 6 && directories.every((entry) => allowedDirectories.has(entry.name))
      && [...requiredFiles].every((name) => files.some((entry) => entry.name === name))
      && files.every((entry) => allowedFiles.has(entry.name))
      && entries.length === directories.length + files.length;
  } catch { return false; }
}

function fingerprint(tree) {
  const value = tree.files.map((file) => `${file.path}\0${file.dev}:${file.ino}:${file.size}:${file.mtimeMs}`).sort().join("\n");
  return createHash("sha256").update(value).digest("hex");
}

function isTrackedPath(relativePath, tracked) {
  const normalized = relativePath.replaceAll("\\", "/").replace(/\/$/, "");
  for (const item of tracked) if (item === normalized || item.startsWith(`${normalized}/`)) return true;
  return false;
}

function findOwnedCandidates(root, tracked, now = Date.now(), processState = hasActiveNextProcess(root)) {
  const familyRoot = path.join(root, "artifacts", "validation");
  const candidates = [];
  const diagnostics = [];
  if (!fs.existsSync(familyRoot)) return { candidates, diagnostics };
  try { assertSafeDirectoryRoot(familyRoot, { label: "validation root" }); }
  catch { return { candidates, diagnostics: ["artifacts/validation:UNSAFE_VALIDATION_ROOT"] }; }
  for (const family of ["prepush-candidate", "playwright-next"]) {
    const familyPath = path.join(familyRoot, family);
    let keys;
    try { if (!fs.existsSync(familyPath)) continue; assertSafeDirectoryRoot(familyPath, { label: `${family} root` }); keys = fs.readdirSync(familyPath, { withFileTypes: true }); } catch { diagnostics.push(`${family}:UNSAFE_OR_UNREADABLE_FAMILY`); continue; }
    for (const key of keys) {
      if (!key.isDirectory() || key.isSymbolicLink()) { diagnostics.push(`${family}/${key.name}:UNKNOWN_ENTRY`); continue; }
      const keyPath = path.join(familyPath, key.name);
      let runs;
      try { assertSafeDirectoryRoot(keyPath, { label: `${family} key root` }); runs = fs.readdirSync(keyPath, { withFileTypes: true }); } catch { diagnostics.push(`${family}/${key.name}:UNSAFE_OR_UNREADABLE_KEY`); continue; }
      for (const run of runs) {
        if (!run.isDirectory() || run.isSymbolicLink()) { diagnostics.push(`${family}/${key.name}/${run.name}:UNKNOWN_ENTRY`); continue; }
        const targetPath = path.join(keyPath, run.name);
        try { assertSafeDirectoryRoot(targetPath, { label: "candidate materialization" }); } catch { diagnostics.push(`${path.relative(root, targetPath)}:UNSAFE_MATERIALIZATION`); continue; }
        const marker = markerInfo(targetPath, { root, family, key: key.name });
        if (!marker) { diagnostics.push(`${path.relative(root, targetPath)}:UNKNOWN_PROVENANCE`); continue; }
        const status = ownerStatus(marker.owner);
        const ageMs = now - Date.parse(marker.createdAt);
        const rel = path.relative(root, targetPath).replaceAll("\\", "/");
        const tree = metadataTree(targetPath);
        const safe = status === "ABSENT" && Number.isFinite(ageMs) && ageMs >= 0 && tree.errors === 0 && tree.symlinks === 0 && !isTrackedPath(rel, tracked);
        if (!safe) diagnostics.push(`${rel}:${status === "ACTIVE" ? "ACTIVE" : status === "UNKNOWN" ? "OWNER_UNKNOWN" : ageMs < 0 ? "FUTURE_MARKER_TIME" : tree.errors ? "SCAN_ERROR" : tree.symlinks ? "SYMLINK_PRESENT" : isTrackedPath(rel, tracked) ? "TRACKED" : "NOT_SAFE"}`);
        if (safe) candidates.push({ path: rel, absolutePath: targetPath, family, key: key.name, bytes: tree.uniqueBytes, files: tree.files.length, fingerprint: fingerprint(tree), markerCreatedAt: marker.createdAt, markerOwner: marker.owner });
      }
    }
  }
  let legacyEntries;
  try { legacyEntries = fs.readdirSync(familyRoot, { withFileTypes: true }); } catch { legacyEntries = []; }
  for (const entry of legacyEntries) {
    const candidate = legacyNextCandidate(root, entry, tracked, now, processState);
    if (candidate) candidates.push(candidate);
    else if (entry.isDirectory() && /(?:playwright|visual-pilot|compatibility|cross-platform-compat).*next/i.test(entry.name)) diagnostics.push(`artifacts/validation/${entry.name}:LEGACY_NEXT_NOT_PROVEN_SAFE`);
  }
  return { candidates, diagnostics };
}

function inventoryArtifacts(root = defaultRoot, processState = hasActiveNextProcess(root)) {
  const artifactRoot = path.join(root, "artifacts");
  if (!fs.existsSync(artifactRoot)) return { artifactRoot, files: 0, directories: 0, logicalBytes: 0, uniqueBytes: 0, symlinks: 0, errors: 0, groups: [], candidates: [], diagnostics: [] };
  const all = metadataTree(artifactRoot);
  const groups = new Map();
  for (const file of all.files) {
    const segments = file.path.split("/");
    const group = segments[0] === "validation" && segments[1] ? `validation/${segments[1]}` : segments[0];
    const row = groups.get(group) ?? { path: group, category: pathKind(group), files: 0, logicalBytes: 0, uniqueBytes: 0 };
    row.files += 1;
    row.logicalBytes += file.size;
    const id = `${file.dev}:${file.ino}`;
    row._ids ??= new Set();
    if (!row._ids.has(id)) { row._ids.add(id); row.uniqueBytes += file.size; }
    groups.set(group, row);
  }
  let tracked;
  let candidates = [];
  let diagnostics = [];
  try {
    tracked = readTracked(root);
    ({ candidates, diagnostics } = findOwnedCandidates(root, tracked, Date.now(), processState));
  } catch (error) {
    diagnostics = [`GIT_PROVENANCE_UNAVAILABLE:${error.message}`];
  }
  let references;
  try { references = resolveReferencedArtifacts(root); }
  catch (error) { references = null; diagnostics.push(`REFERENCE_SCAN_AMBIGUOUS:${error.message}`); }
  if (!references || references.ambiguous || typeof references.includes !== "function") {
    candidates = [];
  } else {
    candidates = candidates.filter((candidate) => {
      if (!references.includes(candidate.path)) return true;
      diagnostics.push(`REFERENCED_CANDIDATE_PRESERVED:${candidate.path}`);
      return false;
    });
  }
  const candidatePaths = candidates.map((candidate) => `${candidate.path.replaceAll("\\", "/")}/`);
  const activeRunPaths = new Set();
  const checkedRunPaths = new Set();
  for (const file of all.files) {
    const match = file.path.match(/^validation\/prepush-candidate\/[^/]+\/(\.run-[^/]+)\//);
    if (!match) continue;
    const key = file.path.split("/")[2];
    const runPath = `validation/prepush-candidate/${key}/${match[1]}/`;
    if (checkedRunPaths.has(runPath)) continue;
    checkedRunPaths.add(runPath);
    const target = path.join(artifactRoot, "validation", "prepush-candidate", key, match[1]);
    const marker = markerInfo(target, { root, family: "prepush-candidate", key });
    if (marker && ownerStatus(marker.owner) === "ACTIVE") activeRunPaths.add(runPath);
  }
  const categoryBytes = { protectedProofBytes: 0, activeRunBytes: 0, unknownRetainedBytes: 0, regenerableDeletableBytes: 0, otherRetainedBytes: 0 };
  const bucketRank = { protectedProofBytes: 5, activeRunBytes: 4, unknownRetainedBytes: 3, regenerableDeletableBytes: 2, otherRetainedBytes: 1 };
  const classifiedIds = new Map();
  for (const file of all.files) {
    const id = `${file.dev}:${file.ino}`;
    const relative = `artifacts/${file.path}`.replaceAll("\\", "/");
    const isReferenced = references?.includes(relative) ?? false;
    const isCandidate = candidatePaths.some((prefix) => relative.startsWith(prefix));
    const isActive = [...activeRunPaths].some((prefix) => file.path.startsWith(prefix));
    const isUnknownCandidate = /^validation\/(?:prepush-candidate|playwright-next|playwright-.+-next|visual-pilot-next|cross-platform-compat-next)(\/|$)/i.test(file.path)
      && !isCandidate && !isActive;
    let bucket;
    if (pathKind(file.path) === "PROTECTED" || isReferenced) bucket = "protectedProofBytes";
    else if (isActive) bucket = "activeRunBytes";
    else if (isUnknownCandidate || pathKind(file.path) === "UNKNOWN" || !references) bucket = "unknownRetainedBytes";
    else if (isCandidate && file.links === 1) bucket = "regenerableDeletableBytes";
    else if (isCandidate) bucket = "unknownRetainedBytes";
    else bucket = "otherRetainedBytes";
    const previous = classifiedIds.get(id);
    if (!previous || bucketRank[bucket] > bucketRank[previous.bucket]) classifiedIds.set(id, { bucket, size: file.size });
  }
  for (const { bucket, size } of classifiedIds.values()) categoryBytes[bucket] += size;
  const classificationDriftBytes = all.uniqueBytes - Object.values(categoryBytes).reduce((sum, bytes) => sum + bytes, 0);
  if (classificationDriftBytes > 0) categoryBytes.unknownRetainedBytes += classificationDriftBytes;
  else if (classificationDriftBytes < 0) {
    categoryBytes.unknownRetainedBytes = Math.max(0, categoryBytes.unknownRetainedBytes + classificationDriftBytes);
    diagnostics.push(`CLASSIFICATION_SCAN_DRIFT:${classificationDriftBytes}`);
  }
  return {
    artifactRoot,
    files: all.files.length,
    directories: all.directories,
    logicalBytes: all.logicalBytes,
    uniqueBytes: all.uniqueBytes,
    symlinks: all.symlinks,
    errors: all.errors,
    groups: [...groups.values()].map(({ _ids, ...row }) => row).sort((a, b) => b.uniqueBytes - a.uniqueBytes),
    candidates,
    diagnostics,
    referenceScanKnown: references !== null,
    classificationDriftBytes,
    ...categoryBytes,
  };
}

function detachLinks(targetPath) {
  const stat = fs.lstatSync(targetPath);
  if (stat.isSymbolicLink()) { fs.unlinkSync(targetPath); return; }
  if (!stat.isDirectory()) return;
  for (const entry of fs.readdirSync(targetPath, { withFileTypes: true })) detachLinks(path.join(targetPath, entry.name));
}

function availableBytes(root) {
  try { const stat = fs.statfsSync(root); return stat.bavail * stat.bsize; } catch { return null; }
}

function runArtifactsLifecycle({ root = defaultRoot, apply = false, logger = console.log, getProcessState = () => hasActiveNextProcess(root) } = {}) {
  const beforeFreeBytes = availableBytes(root);
  const report = inventoryArtifacts(root, getProcessState());
  const retention = pruneArtifactRetention({ root, apply: false, getProcessState, logger });
  logger(`[artifacts] mode=${apply ? "apply" : "dry-run"} files=${report.files} directories=${report.directories} logical=${report.logicalBytes} unique=${report.uniqueBytes} symlinks-skipped=${report.symlinks} errors=${report.errors}`);
  const classifiedBytes = report.protectedProofBytes + report.activeRunBytes + report.unknownRetainedBytes + report.regenerableDeletableBytes + report.otherRetainedBytes;
  logger(`[artifacts] protectedProofs=${report.protectedProofBytes} activeRuns=${report.activeRunBytes} unknownRetained=${report.unknownRetainedBytes} regenerableDeletable=${report.regenerableDeletableBytes} otherRetained=${report.otherRetainedBytes} classified=${classifiedBytes} target=2147483648 bytes`);
  if (report.classificationDriftBytes !== 0) logger(`[artifacts] preserve classification scan drift=${report.classificationDriftBytes} bytes as unverified volume`);
  if (report.uniqueBytes > 5 * 1024 ** 3) logger("[artifacts] ALERT: total volume exceeds 5 GiB; protected evidence will not be deleted to meet the quota.");
  if (classifiedBytes !== report.uniqueBytes) logger("[artifacts] ALERT: volume classification does not balance; preserve all candidates.");
  if (report.uniqueBytes - report.protectedProofBytes - report.activeRunBytes > 2 * 1024 ** 3) logger("[artifacts] ALERT: volume outside protected proofs and active runs exceeds the 2 GiB target; inspect retained unknowns and evidence.");
  for (const row of report.groups.slice(0, MAX_INVENTORY_ROWS)) logger(`${row.category.padEnd(13)} ${String(row.files).padStart(8)} files ${String(row.uniqueBytes).padStart(14)} bytes ${row.path}`);
  logger(`[artifacts] verified inactive generated outputs=${report.candidates.length} bytes=${report.candidates.reduce((sum, entry) => sum + entry.bytes, 0)}`);
  for (const candidate of report.candidates) logger(`[artifacts] ${apply ? "delete" : "dry-run"} ${candidate.path} (${candidate.bytes} bytes; created ${candidate.markerCreatedAt})`);
  let diagnosticBytes = 0;
  for (const diagnostic of report.diagnostics) {
    const line = `[artifacts] preserve ${diagnostic}`;
    if (diagnosticBytes + Buffer.byteLength(line) > 4_096) {
      logger("[artifacts] preserve additional diagnostics omitted at the 4 KiB cap");
      break;
    }
    diagnosticBytes += Buffer.byteLength(line);
    logger(line);
  }
  if (!apply) return { ...report, beforeFreeBytes, afterFreeBytes: beforeFreeBytes, deleted: [], retention };

  const deleted = withArtifactLifecycleLock(root, () => {
    const tracked = readTracked(root);
    const current = findOwnedCandidates(root, tracked, Date.now(), getProcessState());
    const planned = new Map(report.candidates.map((entry) => [entry.path, entry]));
    const removed = [];
    for (const candidate of current.candidates) {
      const expected = planned.get(candidate.path);
      if (!expected || expected.fingerprint !== candidate.fingerprint || expected.bytes !== candidate.bytes) continue;
      if (candidate.family === "legacy-playwright-next") {
        const latestProcessState = getProcessState();
        const fresh = legacyNextCandidate(root, { name: path.basename(candidate.absolutePath), isDirectory: () => true, isSymbolicLink: () => false }, tracked, Date.now(), latestProcessState);
        if (latestProcessState.active || !latestProcessState.known || !fresh || fresh.fingerprint !== expected.fingerprint) continue;
      } else {
        const currentMarker = markerInfo(candidate.absolutePath, { root, family: candidate.family, key: candidate.key });
        if (!currentMarker || path.resolve(currentMarker.repositoryRoot) !== path.resolve(root)
          || ownerStatus(currentMarker.owner) !== "ABSENT" || Date.now() - Date.parse(currentMarker.createdAt) < 0) continue;
      }
      if (isTrackedPath(candidate.path, tracked)) continue;
      assertSafeDirectoryRoot(candidate.absolutePath, { label: "artifact deletion target" });
      const currentTree = metadataTree(candidate.absolutePath);
      if (currentTree.errors || currentTree.symlinks || fingerprint(currentTree) !== expected.fingerprint) continue;
      let latestReferences;
      try { latestReferences = resolveReferencedArtifacts(root); }
      catch (error) {
        logger(`[artifacts] preserve ${candidate.path}: reference scan ambiguous (${error.message})`);
        continue;
      }
      if (latestReferences.ambiguous || typeof latestReferences.includes !== "function"
        || latestReferences.includes(candidate.path)) {
        logger(`[artifacts] preserve ${candidate.path}: referenced or reference scan ambiguous`);
        continue;
      }
      const targetStat = fs.lstatSync(candidate.absolutePath);
      if (!removeDirectoryIfUnchangedSync(candidate.absolutePath, targetStat, { label: "artifact deletion target" })) continue;
      removed.push(candidate);
    }
    return removed;
  });
  const appliedRetention = pruneArtifactRetention({ root, apply: true, getProcessState, logger });
  const after = inventoryArtifacts(root, getProcessState());
  const afterFreeBytes = availableBytes(root);
  logger(`[artifacts] deleted=${deleted.length} logicalBytes=${deleted.reduce((sum, entry) => sum + entry.bytes, 0)} freeBytesBefore=${beforeFreeBytes ?? "UNKNOWN"} freeBytesAfter=${afterFreeBytes ?? "UNKNOWN"}`);
  return { ...after, beforeFreeBytes, afterFreeBytes, deleted, retention: appliedRetention };
}

function main(argv = process.argv.slice(2)) {
  const unknownFlags = argv.filter((arg) => arg !== "--apply" && arg !== "--verbose");
  if (unknownFlags.length) throw new Error(`Unsupported option: ${unknownFlags.join(" ")}`);
  runArtifactsLifecycle({ apply: argv.includes("--apply") });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (error) { console.error(`[artifacts] BLOCKED: ${error.message}`); process.exitCode = 1; }
}

export { DAY_MS, findOwnedCandidates, hasActiveNextProcess, inventoryArtifacts, metadataTree, ownerStatus, pathKind, runArtifactsLifecycle };
