#!/usr/bin/env node

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { gitExecutable } from "../ci/git-executable.mjs";
import { CANDIDATE_MARKER, withArtifactLifecycleLock } from "../ci/candidate-lifecycle.mjs";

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
    files.push({ path: relativePath, size: stat.size, mtimeMs: stat.mtimeMs, dev: stat.dev, ino: stat.ino });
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

function markerInfo(targetPath) {
  try {
    const markerPath = path.join(targetPath, CANDIDATE_MARKER);
    const stat = fs.lstatSync(markerPath);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 16 * 1024) return null;
    const marker = JSON.parse(fs.readFileSync(markerPath, "utf8"));
    if (marker?.generated !== true || marker?.cleanupRequired !== true || path.resolve(marker.materializedRoot ?? "") !== path.resolve(targetPath)) return null;
    return marker;
  } catch { return null; }
}

function hasActiveNextProcess(root) {
  const rootNeedle = path.resolve(root).toLowerCase();
  try {
    if (process.platform === "win32") {
      const encoded = Buffer.from(rootNeedle, "utf16le").toString("base64");
      const script = `$root=[Text.Encoding]::Unicode.GetString([Convert]::FromBase64String('${encoded}')); (Get-CimInstance Win32_Process | Where-Object { $_.Name -match '^(node|npm|playwright).*' -and $_.CommandLine -and $_.CommandLine.ToLowerInvariant().Contains($root) -and $_.CommandLine -match 'playwright|next.+dev|dev-with-fallback-port' } | Measure-Object).Count`;
      const count = Number(execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8", windowsHide: true }).trim());
      return Number.isFinite(count) ? { known: true, active: count > 0 } : { known: false, active: true };
    }
    const lines = execFileSync("ps", ["-eo", "args="], { encoding: "utf8", maxBuffer: 8 * 1024 * 1024 }).split(/\r?\n/);
    const active = lines.some((line) => line.toLowerCase().includes(rootNeedle) && /playwright|next.+dev|dev-with-fallback-port/i.test(line));
    return { known: true, active };
  } catch { return { known: false, active: true }; }
}

function legacyNextCandidate(root, entry, tracked, now, processState) {
  if (!entry.isDirectory() || entry.isSymbolicLink() || !/^(?:playwright-.+|visual-pilot|cross-platform-compat(?:-target)?|compatibility)-next$/i.test(entry.name)) return null;
  const absolutePath = path.join(root, "artifacts", "validation", entry.name);
  const tree = metadataTree(absolutePath);
  if (tree.errors || tree.symlinks || tree.files.length === 0) return null;
  const names = fs.readdirSync(absolutePath, { withFileTypes: true });
  if (names.length !== 2 || !names.some((item) => item.name === "next" && item.isDirectory() && !item.isSymbolicLink())
    || !names.some((item) => item.name === "tsconfig.json" && item.isFile() && !item.isSymbolicLink())) return null;
  const tsconfigPath = path.join(absolutePath, "tsconfig.json");
  let config;
  try {
    if (fs.statSync(tsconfigPath).size > 64 * 1024) return null;
    config = JSON.parse(fs.readFileSync(tsconfigPath, "utf8"));
  } catch { return null; }
  if (typeof config.extends !== "string" || !config.extends.includes("apps/web/tsconfig.json")
    || !Array.isArray(config.include) || !config.include.some((item) => item.includes("apps/web/**/*.ts"))) return null;
  const relativePath = path.relative(root, absolutePath).replaceAll("\\", "/");
  if (isTrackedPath(relativePath, tracked) || processState.active || !processState.known) return null;
  const cutoff = now - DAY_MS;
  if (tree.files.some((file) => file.mtimeMs > cutoff) || fs.statSync(absolutePath).mtimeMs > cutoff) return null;
  return { path: relativePath, absolutePath, family: "legacy-playwright-next", key: entry.name, bytes: tree.uniqueBytes, files: tree.files.length, fingerprint: fingerprint(tree), markerCreatedAt: null, markerOwner: null };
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
  for (const family of ["prepush-candidate", "playwright-next"]) {
    const familyPath = path.join(familyRoot, family);
    let keys;
    try { keys = fs.readdirSync(familyPath, { withFileTypes: true }); } catch { continue; }
    for (const key of keys) {
      if (!key.isDirectory() || key.isSymbolicLink()) { diagnostics.push(`${family}/${key.name}:UNKNOWN_ENTRY`); continue; }
      const keyPath = path.join(familyPath, key.name);
      let runs;
      try { runs = fs.readdirSync(keyPath, { withFileTypes: true }); } catch { diagnostics.push(`${family}/${key.name}:READ_FAILED`); continue; }
      for (const run of runs) {
        if (!run.isDirectory() || run.isSymbolicLink()) { diagnostics.push(`${family}/${key.name}/${run.name}:UNKNOWN_ENTRY`); continue; }
        const targetPath = path.join(keyPath, run.name);
        const marker = markerInfo(targetPath);
        if (!marker || marker.family !== family) { diagnostics.push(`${path.relative(root, targetPath)}:UNKNOWN_PROVENANCE`); continue; }
        const status = ownerStatus(marker.owner);
        const ageMs = now - Date.parse(marker.createdAt);
        const rel = path.relative(root, targetPath).replaceAll("\\", "/");
        const tree = metadataTree(targetPath);
        const safe = status === "ABSENT" && Number.isFinite(ageMs) && ageMs >= DAY_MS && tree.errors === 0 && !isTrackedPath(rel, tracked);
        if (!safe) diagnostics.push(`${rel}:${status === "ACTIVE" ? "ACTIVE" : status === "UNKNOWN" ? "OWNER_UNKNOWN" : ageMs < DAY_MS ? "YOUNGER_THAN_24H" : tree.errors ? "SCAN_ERROR" : "TRACKED"}`);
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

function runArtifactsLifecycle({ root = defaultRoot, apply = false, logger = console.log, processState = hasActiveNextProcess(root) } = {}) {
  const beforeFreeBytes = availableBytes(root);
  const report = inventoryArtifacts(root, processState);
  logger(`[artifacts] mode=${apply ? "apply" : "dry-run"} files=${report.files} directories=${report.directories} logical=${report.logicalBytes} unique=${report.uniqueBytes} symlinks-skipped=${report.symlinks} errors=${report.errors}`);
  const protectedBytes = report.groups.filter((row) => row.category === "PROTECTED").reduce((sum, row) => sum + row.uniqueBytes, 0);
  const outsideProtectedBytes = Math.max(0, report.uniqueBytes - protectedBytes);
  logger(`[artifacts] protected=${protectedBytes} bytes outsideProtected=${outsideProtectedBytes} bytes target=2147483648 bytes`);
  if (report.uniqueBytes > 5 * 1024 ** 3) logger("[artifacts] ALERT: total volume exceeds 5 GiB; protected evidence will not be deleted to meet the quota.");
  if (outsideProtectedBytes > 2 * 1024 ** 3) logger("[artifacts] ALERT: outside-protected volume exceeds the 2 GiB target; inspect preserved active/unknown evidence.");
  for (const row of report.groups.slice(0, MAX_INVENTORY_ROWS)) logger(`${row.category.padEnd(13)} ${String(row.files).padStart(8)} files ${String(row.uniqueBytes).padStart(14)} bytes ${row.path}`);
  logger(`[artifacts] safely-aged generated candidates=${report.candidates.length} bytes=${report.candidates.reduce((sum, entry) => sum + entry.bytes, 0)}`);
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
  if (!apply) return { ...report, beforeFreeBytes, afterFreeBytes: beforeFreeBytes, deleted: [] };

  const deleted = withArtifactLifecycleLock(root, () => {
    const tracked = readTracked(root);
    const current = findOwnedCandidates(root, tracked, Date.now(), processState);
    const planned = new Map(report.candidates.map((entry) => [entry.path, entry]));
    const removed = [];
    for (const candidate of current.candidates) {
      const expected = planned.get(candidate.path);
      if (!expected || expected.fingerprint !== candidate.fingerprint || expected.bytes !== candidate.bytes) continue;
      if (candidate.family === "legacy-playwright-next") {
        const fresh = legacyNextCandidate(root, { name: path.basename(candidate.absolutePath), isDirectory: () => true, isSymbolicLink: () => false }, tracked, Date.now(), processState);
        if (!fresh || fresh.fingerprint !== expected.fingerprint) continue;
      } else {
        const currentMarker = markerInfo(candidate.absolutePath);
        if (!currentMarker || ownerStatus(currentMarker.owner) !== "ABSENT" || Date.now() - Date.parse(currentMarker.createdAt) < DAY_MS) continue;
      }
      if (isTrackedPath(candidate.path, tracked)) continue;
      detachLinks(candidate.absolutePath);
      fs.rmSync(candidate.absolutePath, { recursive: true, force: false });
      if (fs.existsSync(candidate.absolutePath)) throw new Error(`ARTIFACT_DELETE_FAILED:${candidate.path}`);
      removed.push(candidate);
    }
    return removed;
  });
  const after = inventoryArtifacts(root, processState);
  const afterFreeBytes = availableBytes(root);
  logger(`[artifacts] deleted=${deleted.length} logicalBytes=${deleted.reduce((sum, entry) => sum + entry.bytes, 0)} freeBytesBefore=${beforeFreeBytes ?? "UNKNOWN"} freeBytesAfter=${afterFreeBytes ?? "UNKNOWN"}`);
  return { ...after, beforeFreeBytes, afterFreeBytes, deleted };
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
