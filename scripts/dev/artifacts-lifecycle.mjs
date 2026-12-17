#!/usr/bin/env node

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { gitExecutable } from "../ci/git-executable.mjs";
import { ARTIFACT_FAMILY_POLICIES, ARTIFACT_STORAGE_LIMITS, CANDIDATE_MARKER, candidateOwnerStatus, getArtifactReservationSummary, withArtifactLifecycleLock } from "../ci/candidate-lifecycle.mjs";
import { assertSafeDirectoryRoot, readFileNoFollowSync, removeDirectoryIfUnchangedSync, resolvePathWithinRoot } from "../ci/safe-paths.mjs";
import { pruneArtifactRetention, resolveReferencedArtifacts } from "./artifact-retention.mjs";

const directScriptPath = process.argv[1] && path.basename(path.resolve(process.argv[1])) === "artifacts-lifecycle.mjs"
  && path.basename(path.dirname(path.resolve(process.argv[1]))) === "dev"
  ? path.resolve(process.argv[1])
  : null;
const defaultRoot = directScriptPath ? path.resolve(path.dirname(directScriptPath), "../..") : process.cwd();
const DAY_MS = 24 * 60 * 60 * 1000;
const MIN_CANDIDATE_AGE_MS = DAY_MS;
const MAX_INVENTORY_ROWS = 1_000;
const MAX_TREE_DEPTH = 96;
const MAX_TREE_ENTRIES = 3_000_000;

function pathKind(relativePath) {
  const normalized = relativePath.replaceAll("\\", "/");
  if (/^(quality-audits|backups|exports|deploy)(\/|$)/.test(normalized)) return "PROTECTED";
  if (/(^|\/)\.[^/]+\.remove-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(\/|$)/i.test(normalized)) return "REGENERABLE";
  if (/^(validation\/(prepush-candidate|playwright-next))(\/|$)/.test(normalized)) return "REGENERABLE";
  if (/^validation\/(?:playwright-.+-next|(?:visual-pilot|compatibility)-next|cross-platform-compat-next(?:-target)?)(\/|$)/i.test(normalized)) return "REGENERABLE";
  if (/^(coverage-publication|duplication-publication|ci\/public-evidence|ci\/security-evidence|ci\/quality-evidence)(\/|$)/.test(normalized)) return "EVIDENCE";
  if (/^(validation|playwright|quality-audits|coverage-publication|duplication-publication|reports|logs|backups|exports|ci)(\/|$)/.test(normalized)) return "EVIDENCE";
  return "UNKNOWN";
}

function metadataTree(rootPath, onFile = () => {}, onProgress = () => {}, onNode = () => {}, onError = () => {}) {
  const hash = createHash("sha256");
  let logicalBytes = 0;
  let uniqueBytes = 0;
  let fileCount = 0;
  let directories = 0;
  let symlinks = 0;
  let errors = 0;
  const links = [];
  let entriesSeen = 0;
  let aborted = false;
  const startedAt = Date.now();
  let lastProgressAt = startedAt;
  // Most files have a single link. Retain identities only for hard-linked files
  // so large build trees do not allocate one JS object per file.
  const hardLinks = new Set();
  const visit = (absolute, relativePath, depth = 0) => {
    if (aborted) return;
    if (depth > MAX_TREE_DEPTH || entriesSeen >= MAX_TREE_ENTRIES) { errors += 1; aborted = true; onError(relativePath); return; }
    entriesSeen += 1;
    if (entriesSeen % 8_192 === 0 && Date.now() - lastProgressAt >= 1_000) {
      lastProgressAt = Date.now();
      onProgress({ entries: entriesSeen, files: fileCount, directories, logicalBytes, elapsedMs: lastProgressAt - startedAt, rssBytes: process.memoryUsage().rss, peakRssBytes: process.resourceUsage().maxRSS * 1024 });
    }
    let stat;
    try { stat = fs.lstatSync(absolute); } catch { errors += 1; onError(relativePath); return; }
    if (stat.isSymbolicLink()) {
      symlinks += 1;
      try {
        const target = path.resolve(path.dirname(absolute), fs.readlinkSync(absolute));
        links.push({ path: relativePath.replaceAll("\\", "/"), target });
        hash.update(`L\0${relativePath}\0${target}\n`);
        onNode({ kind: "link", path: relativePath, stat, target });
      } catch { errors += 1; onError(relativePath); }
      return;
    }
    if (stat.isDirectory()) {
      directories += 1;
      onNode({ kind: "directory", path: relativePath, stat });
      let entries;
      try { entries = fs.readdirSync(absolute, { withFileTypes: true }); } catch { errors += 1; onError(relativePath); return; }
      entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
      hash.update(`D\0${relativePath}\0${stat.dev}:${stat.ino}\n`);
      for (const entry of entries) {
        visit(path.join(absolute, entry.name), relativePath ? `${relativePath}/${entry.name}` : entry.name, depth + 1);
        if (aborted) break;
      }
      return;
    }
    if (!stat.isFile()) { onError(relativePath); return; }
    onNode({ kind: "file", path: relativePath, stat });
    logicalBytes += stat.size;
    fileCount += 1;
    const id = stat.nlink > 1 ? `${stat.dev}:${stat.ino}` : null;
    if (!id || !hardLinks.has(id)) {
      uniqueBytes += stat.size;
      if (id) hardLinks.add(id);
    }
    hash.update(`F\0${relativePath}\0${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.nlink}\n`);
    onFile({ path: relativePath, size: stat.size, mtimeMs: stat.mtimeMs, dev: stat.dev, ino: stat.ino, links: stat.nlink });
    if (fileCount % 24_576 === 0 && Date.now() - lastProgressAt >= 1_000) {
      lastProgressAt = Date.now();
      const maxRss = process.resourceUsage().maxRSS * 1024;
      onProgress({ entries: entriesSeen, files: fileCount, directories, logicalBytes, elapsedMs: lastProgressAt - startedAt, rssBytes: process.memoryUsage().rss, peakRssBytes: maxRss });
    }
  };
  visit(rootPath, "");
  return { entries: entriesSeen, files: fileCount, logicalBytes, uniqueBytes, directories, symlinks, errors, links, fingerprint: hash.digest("hex") };
}

function readTracked(root) {
  const output = execFileSync(gitExecutable(), ["ls-files", "-z", "--", "artifacts"], { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return new Set(output.split("\0").filter(Boolean).map((entry) => entry.replaceAll("\\", "/")));
}

function ownerStatus(owner, hostname = os.hostname(), createdAt = null) {
  const state = candidateOwnerStatus(owner, { hostname, createdAt });
  if (!state.known) return "UNKNOWN";
  return state.active ? "ACTIVE" : "ABSENT";
}

function markerInfo(targetPath, { root, family, key, expectedMaterializedRoot = targetPath } = {}) {
  const markerPath = path.join(targetPath, CANDIDATE_MARKER);
  let bytes;
  try {
    ({ bytes } = readFileNoFollowSync(markerPath, { maxBytes: 16 * 1024, label: "candidate marker" }));
  } catch (error) {
    const detail = String(error?.code ?? error?.name ?? "READ_ERROR");
    const message = error?.syscall ? "" : String(error?.message ?? "").replaceAll(/[\r\n]/g, " ").slice(0, 180);
    return { marker: null, rawMarker: null, reason: `MARKER_READ_FAILED:${detail}${message ? `:${message}` : ""}` };
  }
  let marker;
  try { marker = JSON.parse(bytes.toString("utf8")); }
  catch (error) {
    const message = String(error?.message ?? "invalid JSON").replaceAll(/[\r\n]/g, " ").slice(0, 180);
    return { marker: null, rawMarker: null, reason: `MARKER_JSON_INVALID:${message}` };
  }
  const reasons = [];
  if (marker?.version !== 1) reasons.push("MARKER_VERSION_INVALID");
  if (marker?.generated !== true) reasons.push("MARKER_NOT_GENERATED");
  if (marker?.cleanupRequired !== true) reasons.push("MARKER_CLEANUP_NOT_REQUIRED");
  if (marker?.family !== family) reasons.push("MARKER_FAMILY_MISMATCH");
  if (marker?.key !== key) reasons.push("MARKER_KEY_MISMATCH");
  if (typeof marker?.purpose !== "string" || marker.purpose.length === 0) reasons.push("MARKER_PURPOSE_INVALID");
  if (!marker?.owner || typeof marker.owner !== "object") reasons.push("MARKER_OWNER_MISSING");
  else {
    if (!Number.isInteger(marker.owner.pid) || marker.owner.pid <= 0) reasons.push("MARKER_OWNER_PID_INVALID");
    if (typeof marker.owner.hostname !== "string" || marker.owner.hostname.length === 0) reasons.push("MARKER_OWNER_HOST_INVALID");
    if (marker.owner.childPids !== undefined && (!Array.isArray(marker.owner.childPids)
      || marker.owner.childPids.some((pid) => !Number.isInteger(pid) || pid <= 0))) reasons.push("MARKER_CHILD_PIDS_INVALID");
  }
  if (typeof marker?.repositoryRoot !== "string") reasons.push("MARKER_REPOSITORY_ROOT_MISSING");
  else if (path.resolve(marker.repositoryRoot) !== path.resolve(root)) reasons.push("MARKER_REPOSITORY_ROOT_MISMATCH");
  if (typeof marker?.materializedRoot !== "string") reasons.push("MARKER_MATERIALIZED_ROOT_MISSING");
  else if (path.resolve(marker.materializedRoot) !== path.resolve(expectedMaterializedRoot)) reasons.push("MARKER_MATERIALIZED_ROOT_MISMATCH");
  if (marker?.ownedLinks !== undefined && (!Array.isArray(marker.ownedLinks) || marker.ownedLinks.length > 10_000
    || marker.ownedLinks.some((link) => !link || typeof link.path !== "string" || typeof link.target !== "string"
      || link.path.replaceAll("\\", "/").split("/").includes("..") || path.isAbsolute(link.path)))) reasons.push("MARKER_OWNED_LINKS_INVALID");
  if (!Number.isFinite(Date.parse(marker?.createdAt))) reasons.push("MARKER_CREATED_AT_INVALID");
  return { marker: reasons.length ? null : marker, rawMarker: marker, reason: reasons.join(";") || null };
}

function linkOwnershipStatus(tree, marker) {
  if (tree.links.length === 0) return "NO_LINKS";
  if (marker?.ownedLinks === undefined) return "LINK_PROVENANCE_MISSING";
  if (!Array.isArray(marker.ownedLinks)) return "LINK_PROVENANCE_INVALID";
  const actual = tree.links.map((link) => `${link.path}\0${normalizedTarget(link.target)}`).sort();
  const recorded = marker.ownedLinks.map((link) => `${link.path.replaceAll("\\", "/")}\0${normalizedTarget(link.target)}`).sort();
  return JSON.stringify(actual) === JSON.stringify(recorded) ? "LINK_PROVENANCE_MATCH" : "LINK_PROVENANCE_MISMATCH";
}

export function inventoryRetainedCandidates({ root = defaultRoot, families = ["prepush-candidate", "playwright-next"], now = Date.now() } = {}) {
  const base = path.join(root, "artifacts", "validation");
  let tracked;
  let trackedError = null;
  try { tracked = readTracked(root); }
  catch (error) { tracked = new Set(); trackedError = String(error?.message ?? error); }
  let references = null;
  let referenceError = null;
  try {
    references = resolveReferencedArtifacts(root);
    if (references.ambiguous) referenceError = references.diagnostics?.join("; ") || "ambiguous reference scan";
  } catch (error) { referenceError = String(error?.message ?? error); }
  const rows = [];
  const diagnostics = trackedError ? [`GIT_TRACKING_UNAVAILABLE:${trackedError}`] : [];
  for (const family of families) {
    const familyPath = path.join(base, family);
    let keys;
    try { assertSafeDirectoryRoot(familyPath, { label: `${family} root` }); keys = fs.readdirSync(familyPath, { withFileTypes: true }); }
    catch (error) { if (error?.code !== "ENOENT") diagnostics.push(`${path.relative(root, familyPath)}:FAMILY_READ_FAILED:${error.code ?? error.message}`); continue; }
    for (const key of keys) {
      const keyPath = path.join(familyPath, key.name);
      if (!key.isDirectory() || key.isSymbolicLink()) {
        diagnostics.push(`${path.relative(root, keyPath)}:KEY_NOT_DIRECTORY_OR_IS_LINK`);
        continue;
      }
      let runs;
      try { assertSafeDirectoryRoot(keyPath, { label: `${family} key root` }); runs = fs.readdirSync(keyPath, { withFileTypes: true }); }
      catch (error) { diagnostics.push(`${path.relative(root, keyPath)}:KEY_READ_FAILED:${error.code ?? error.message}`); continue; }
      for (const run of runs) {
        const targetPath = path.join(keyPath, run.name);
        const relative = path.relative(root, targetPath).replaceAll("\\", "/");
        if (!run.isDirectory() || run.isSymbolicLink()) {
          let entryBytes = null;
          try { entryBytes = fs.lstatSync(targetPath).size; } catch { /* report an unreadable entry with unknown size */ }
          rows.push({ path: relative, family, key: key.name, logicalBytes: entryBytes, uniqueBytes: entryBytes, ageMs: null, ownerState: "UNKNOWN", ownerPid: null, childPids: [], links: 0, linkOwnership: "NOT_SCANNED", referenced: null, reason: "ENTRY_NOT_DIRECTORY_OR_IS_LINK" });
          continue;
        }
        let tree;
        try { assertSafeDirectoryRoot(targetPath, { label: "retained candidate root" }); tree = metadataTree(targetPath); }
        catch (error) {
          rows.push({ path: relative, family, key: key.name, logicalBytes: null, uniqueBytes: null, ageMs: null, ownerState: "UNKNOWN", ownerPid: null, childPids: [], links: 0, linkOwnership: "UNKNOWN", referenced: null, reason: `TREE_SCAN_FAILED:${error.code ?? error.message}` });
          continue;
        }
        const markerResult = markerInfo(targetPath, { root, family, key: key.name });
        const marker = markerResult.marker;
        const observedMarker = markerResult.rawMarker;
        const ownerState = observedMarker?.owner ? ownerStatus(observedMarker.owner, os.hostname(), observedMarker.createdAt) : "UNKNOWN";
        const markerTime = Date.parse(observedMarker?.createdAt ?? "");
        const ageMs = Number.isFinite(markerTime) ? now - markerTime : null;
        const pathIsTracked = isTrackedPath(relative, tracked);
        const referenced = references && !referenceError ? references.includes(relative) : null;
        const linkOwnership = linkOwnershipStatus(tree, observedMarker);
        const reasons = [];
        if (!marker) reasons.push(markerResult.reason);
        if (trackedError) reasons.push("GIT_TRACKING_UNKNOWN");
        if (ownerState === "ACTIVE") reasons.push("OWNER_OR_CHILD_PROCESS_ACTIVE");
        else if (ownerState === "UNKNOWN") reasons.push("OWNER_PROCESS_STATE_UNKNOWN");
        if (ageMs !== null && ageMs < 0) reasons.push("MARKER_TIME_IN_FUTURE");
        else if (ageMs !== null && ageMs < MIN_CANDIDATE_AGE_MS) reasons.push("24_HOUR_SAFETY_WINDOW_NOT_EXPIRED");
        if (pathIsTracked) reasons.push("PATH_TRACKED_BY_GIT");
        if (referenceError) reasons.push(`REFERENCE_SCAN_AMBIGUOUS:${referenceError}`);
        else if (referenced) reasons.push("REFERENCED_BY_VALIDATION_EVIDENCE");
        if (tree.errors > 0) reasons.push(`TREE_SCAN_ERRORS:${tree.errors}`);
        if (["LINK_PROVENANCE_MISSING", "LINK_PROVENANCE_INVALID", "LINK_PROVENANCE_MISMATCH"].includes(linkOwnership)) reasons.push(linkOwnership);
        const eligible = Boolean(marker && !trackedError && ownerState === "ABSENT" && ageMs >= MIN_CANDIDATE_AGE_MS && !pathIsTracked
          && referenced === false && !tree.errors && !referenceError
          && (linkOwnership === "NO_LINKS" || linkOwnership === "LINK_PROVENANCE_MATCH"));
        rows.push({
          path: relative, family, key: key.name, logicalBytes: tree.logicalBytes, uniqueBytes: tree.uniqueBytes,
          files: tree.files, ageMs, ownerState, ownerPid: observedMarker?.owner?.pid ?? null,
          childPids: observedMarker?.owner?.childPids ?? [], links: tree.links.length, linkOwnership,
          linkEntries: tree.links, recordedLinks: observedMarker?.ownedLinks ?? null,
          referenced, reason: eligible ? "ELIGIBLE_FOR_CANONICAL_CLEANUP" : reasons.join("; ") || "RETAINED_UNCLASSIFIED",
        });
      }
    }
  }
  rows.sort((a, b) => (b.uniqueBytes ?? -1) - (a.uniqueBytes ?? -1) || a.path.localeCompare(b.path));
  return { logicalBytes: rows.reduce((sum, row) => sum + (row.logicalBytes ?? 0), 0), uniqueBytes: rows.reduce((sum, row) => sum + (row.uniqueBytes ?? 0), 0), rows, diagnostics };
}

function hasActiveNextProcess(root, { excludePids = [] } = {}) {
  const rootNeedle = path.resolve(root).toLowerCase();
  const excluded = new Set([process.pid, ...excludePids]);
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

function legacyNextCandidate(root, entry, tracked, now, processState, onProgress = () => {}) {
  if (!entry.isDirectory() || entry.isSymbolicLink() || entry.name.toLowerCase() === "playwright-next"
    || !/^(?:playwright-.+|visual-pilot-next|cross-platform-compat-next(?:-target)?|learn3-next)$/i.test(entry.name)) return null;
  const absolutePath = path.join(root, "artifacts", "validation", entry.name);
  try {
    resolvePathWithinRoot(root, `artifacts/validation/${entry.name}`, { label: "legacy Next candidate path" });
    assertSafeDirectoryRoot(absolutePath, { label: "legacy Next candidate" });
  } catch { return null; }
  const names = fs.readdirSync(absolutePath, { withFileTypes: true });
  const generatedNextLayout = names.length === 2
    && names.some((item) => item.name === "next" && item.isDirectory() && !item.isSymbolicLink())
    && names.some((item) => item.name === "tsconfig.json" && item.isFile() && !item.isSymbolicLink());
  const legacyDevLayout = names.length === 1
    && names[0].name === "dev" && names[0].isDirectory() && !names[0].isSymbolicLink()
    && isGeneratedNextDevDirectory(path.join(absolutePath, "dev"));
  if (!generatedNextLayout && !legacyDevLayout) return null;
  let newestMtime = 0;
  const tree = metadataTree(absolutePath, (file) => { newestMtime = Math.max(newestMtime, file.mtimeMs); }, (progress) => onProgress({ ...progress, phase: `legacy:${entry.name}` }));
  if (tree.errors || tree.symlinks || tree.files === 0) return null;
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
  if (newestMtime > now || fs.statSync(absolutePath).mtimeMs > now) return null;
  return { path: relativePath, absolutePath, family: "legacy-playwright-next", key: entry.name, bytes: tree.uniqueBytes, files: tree.files, fingerprint: fingerprint(tree), markerCreatedAt: null, markerOwner: null };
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
  return tree.fingerprint;
}

function normalizedTarget(value) {
  const resolved = path.resolve(value).replace(/^\\\\\?\\/, "");
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

function isTrackedPath(relativePath, tracked) {
  const normalized = relativePath.replaceAll("\\", "/").replace(/\/$/, "");
  for (const item of tracked) if (item === normalized || item.startsWith(`${normalized}/`)) return true;
  return false;
}

const INTERRUPTED_QUARANTINE_NAME = /^\..+\.remove-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isInterruptedQuarantineDirectory(name) {
  return INTERRUPTED_QUARANTINE_NAME.test(name);
}

function originalRunNameFromQuarantine(name) {
  if (!isInterruptedQuarantineDirectory(name)) return null;
  const withoutPrefix = name.slice(1);
  const removeIndex = withoutPrefix.lastIndexOf(".remove-");
  if (removeIndex <= 0) return null;
  return withoutPrefix.slice(0, removeIndex);
}

function verifyInterruptedQuarantine(targetPath, { root, family, key, runName }) {
  const originalName = originalRunNameFromQuarantine(runName);
  if (!originalName) return { valid: false, reason: "QUARANTINE_NAME_INVALID" };
  const expectedOriginalPath = path.join(path.dirname(targetPath), originalName);
  const markerResult = markerInfo(targetPath, { root, family, key, expectedMaterializedRoot: expectedOriginalPath });
  if (!markerResult.marker) return { valid: false, reason: `QUARANTINE_IDENTITY_MISSING:${markerResult.reason}` };
  const marker = markerResult.marker;
  if (typeof marker.runId !== "string" || !marker.runId.trim()) {
    return { valid: false, reason: "QUARANTINE_RUN_ID_MISSING" };
  }
  if (marker.runId !== originalName) {
    return { valid: false, reason: "QUARANTINE_RUN_ID_MISMATCH" };
  }
  const status = ownerStatus(marker.owner, os.hostname(), marker.createdAt);
  if (status !== "ABSENT") {
    return { valid: false, reason: status === "ACTIVE" ? "ACTIVE" : "OWNER_UNKNOWN" };
  }
  return {
    valid: true,
    marker,
    originalRel: `artifacts/validation/${family}/${key}/${originalName}`,
  };
}

function findOwnedCandidates(root, tracked, now = Date.now(), processState = hasActiveNextProcess(root), onProgress = () => {}, { metadataOnly = false, families = ["prepush-candidate", "playwright-next"] } = {}) {
  const familyRoot = path.join(root, "artifacts", "validation");
  const candidates = [];
  const diagnostics = [];
  if (!fs.existsSync(familyRoot)) return { candidates, diagnostics };
  try { assertSafeDirectoryRoot(familyRoot, { label: "validation root" }); }
  catch { return { candidates, diagnostics: ["artifacts/validation:UNSAFE_VALIDATION_ROOT"] }; }
  for (const family of families) {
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
        const rel = path.relative(root, targetPath).replaceAll("\\", "/");
        if (isInterruptedQuarantineDirectory(run.name)) {
          let quarantineStat;
          try { quarantineStat = fs.lstatSync(targetPath); } catch { diagnostics.push(`${rel}:INTERRUPTED_CLEANUP_STAT_FAILED`); continue; }
          const provenance = verifyInterruptedQuarantine(targetPath, { root, family, key: key.name, runName: run.name });
          if (!provenance.valid) {
            diagnostics.push(`${rel}:INTERRUPTED_CLEANUP_AMBIGUOUS:${provenance.reason}`);
            continue;
          }
          const ageMs = now - quarantineStat.mtimeMs;
          if (!processState?.known || processState.active || !Number.isFinite(ageMs) || ageMs < MIN_CANDIDATE_AGE_MS
            || isTrackedPath(rel, tracked) || isTrackedPath(provenance.originalRel, tracked)) {
            diagnostics.push(`${rel}:INTERRUPTED_CLEANUP_PRESERVED`);
            continue;
          }
          if (metadataOnly) {
            candidates.push({ path: rel, originalPath: provenance.originalRel, absolutePath: targetPath, family: "interrupted-cleanup", key: key.name, bytes: 0, files: 0, fingerprint: null, markerCreatedAt: provenance.marker.createdAt, markerOwner: provenance.marker.owner });
            continue;
          }
          const tree = metadataTree(targetPath, () => {}, (progress) => onProgress({ ...progress, phase: `${family}/${key.name}/${run.name}` }));
          if (tree.errors || tree.symlinks > 0) {
            diagnostics.push(`${rel}:INTERRUPTED_CLEANUP_UNSAFE:${tree.errors ? "SCAN_ERROR" : "CONTAINS_LINKS"}`);
            continue;
          }
          candidates.push({ path: rel, originalPath: provenance.originalRel, absolutePath: targetPath, family: "interrupted-cleanup", key: key.name, bytes: tree.uniqueBytes, files: tree.files, fingerprint: fingerprint(tree), markerCreatedAt: provenance.marker.createdAt, markerOwner: provenance.marker.owner });
          continue;
        }
        const markerResult = markerInfo(targetPath, { root, family, key: key.name });
        const marker = markerResult.marker;
        if (!marker) { diagnostics.push(`${path.relative(root, targetPath)}:UNKNOWN_PROVENANCE:${markerResult.reason}`); continue; }
        const status = ownerStatus(marker.owner, os.hostname(), marker.createdAt);
        const ageMs = now - Date.parse(marker.createdAt);
        if (status !== "ABSENT" || !Number.isFinite(ageMs) || ageMs < MIN_CANDIDATE_AGE_MS || isTrackedPath(rel, tracked)) {
          diagnostics.push(`${rel}:${status === "ACTIVE" ? "ACTIVE" : status === "UNKNOWN" ? "OWNER_UNKNOWN" : ageMs < 0 ? "FUTURE_MARKER_TIME" : ageMs < MIN_CANDIDATE_AGE_MS ? "NOT_EXPIRED" : isTrackedPath(rel, tracked) ? "TRACKED" : "NOT_SAFE"}`);
          continue;
        }
        if (metadataOnly) {
          candidates.push({ path: rel, absolutePath: targetPath, family, key: key.name, bytes: 0, files: 0, fingerprint: null, markerCreatedAt: marker.createdAt, markerOwner: marker.owner, ownedLinks: marker.ownedLinks });
          continue;
        }
        const tree = metadataTree(targetPath, () => {}, (progress) => onProgress({ ...progress, phase: `${family}/${key.name}/${run.name}` }));
        const safe = tree.errors === 0;
        if (!safe) diagnostics.push(`${rel}:${status === "ACTIVE" ? "ACTIVE" : status === "UNKNOWN" ? "OWNER_UNKNOWN" : ageMs < 0 ? "FUTURE_MARKER_TIME" : tree.errors ? "SCAN_ERROR" : isTrackedPath(rel, tracked) ? "TRACKED" : "NOT_SAFE"}`);
        if (safe) candidates.push({ path: rel, absolutePath: targetPath, family, key: key.name, bytes: tree.uniqueBytes, files: tree.files, fingerprint: fingerprint(tree), markerCreatedAt: marker.createdAt, markerOwner: marker.owner });
      }
    }
  }
  let legacyEntries;
  try { legacyEntries = fs.readdirSync(familyRoot, { withFileTypes: true }); } catch { legacyEntries = []; }
  for (const entry of legacyEntries) {
    const candidate = legacyNextCandidate(root, entry, tracked, now, processState, onProgress);
    if (candidate) candidates.push(candidate);
    else if (entry.isDirectory() && entry.name.toLowerCase() !== "playwright-next"
      && /(?:playwright|visual-pilot|compatibility|cross-platform-compat).*next/i.test(entry.name)) diagnostics.push(`artifacts/validation/${entry.name}:LEGACY_NEXT_NOT_PROVEN_SAFE`);
  }
  return { candidates, diagnostics };
}

function inventoryArtifacts(root = defaultRoot, processState = hasActiveNextProcess(root), onProgress = () => {}, { candidateFamilies = null } = {}) {
  const artifactRoot = path.join(root, "artifacts");
  if (!fs.existsSync(artifactRoot)) return {
    artifactRoot, files: 0, directories: 0, logicalBytes: 0, uniqueBytes: 0, symlinks: 0, errors: 0,
    protectedProofBytes: 0, activeRunBytes: 0, unknownRetainedBytes: 0, regenerableDeletableBytes: 0,
    otherRetainedBytes: 0, classificationDriftBytes: 0, groups: [], candidates: [], diagnostics: [],
  };
  const stage = (phase) => onProgress({ phase, elapsedMs: 0, rssBytes: process.memoryUsage().rss, peakRssBytes: process.resourceUsage().maxRSS * 1024 });
  const groups = new Map();
  let tracked;
  let candidates = [];
  const diagnostics = [];
  stage("tracked-path-discovery");
  try {
    tracked = readTracked(root);
    stage("candidate-marker-discovery");
    const candidateScan = findOwnedCandidates(root, tracked, Date.now(), processState, onProgress, candidateFamilies
      ? { families: candidateFamilies }
      : { metadataOnly: true });
    candidates = candidateScan.candidates;
    diagnostics.push(...candidateScan.diagnostics);
  } catch (error) {
    diagnostics.push(`GIT_PROVENANCE_UNAVAILABLE:${error.message}`);
  }
  if (candidateFamilies) {
    stage("reference-discovery");
    try {
      const references = resolveReferencedArtifacts(root);
      candidates = candidates.filter((candidate) => {
        if (!references.includes(candidate.path) && !(candidate.originalPath && references.includes(candidate.originalPath))) return true;
        diagnostics.push(`REFERENCED_CANDIDATE_PRESERVED:${candidate.path}`);
        return false;
      });
    } catch (error) {
      diagnostics.push(`REFERENCE_SCAN_AMBIGUOUS:${error.message}`);
      candidates = [];
    }
    const regenerableDeletableBytes = candidates.reduce((sum, candidate) => sum + candidate.bytes, 0);
    return { artifactRoot, files: candidates.reduce((sum, candidate) => sum + candidate.files, 0), directories: 0,
      logicalBytes: regenerableDeletableBytes, uniqueBytes: regenerableDeletableBytes, symlinks: 0, errors: 0,
      protectedProofBytes: 0, activeRunBytes: 0, unknownRetainedBytes: 0, regenerableDeletableBytes, otherRetainedBytes: 0,
      classificationDriftBytes: 0, groups: [], candidates, diagnostics, scope: candidateFamilies.join(",") };
  }
  let references;
  stage("reference-discovery");
  try { references = resolveReferencedArtifacts(root); }
  catch (error) { references = null; diagnostics.push(`REFERENCE_SCAN_AMBIGUOUS:${error.message}`); }
  if (!references || references.ambiguous || typeof references.includes !== "function") candidates = [];
  else candidates = candidates.filter((candidate) => {
    if (!references.includes(candidate.path) && !(candidate.originalPath && references.includes(candidate.originalPath))) return true;
    diagnostics.push(`REFERENCED_CANDIDATE_PRESERVED:${candidate.path}`);
    return false;
  });
  const candidatePaths = candidates.map((candidate) => `${candidate.path.replaceAll("\\", "/")}/`);
  const candidateStates = new Map(candidates.map((candidate) => [candidate.path.slice("artifacts/".length).replaceAll("\\", "/"), {
    candidate, hash: createHash("sha256"), files: 0, logicalBytes: 0, uniqueBytes: 0, links: [], errors: 0, hardLinks: new Set(), deletableBytes: 0,
  }]));
  const candidateFamiliesByPath = new Map();
  for (const [candidatePath, state] of candidateStates) {
    const familyEnd = candidatePath.indexOf("/", "validation/".length);
    const family = familyEnd < 0 ? candidatePath : candidatePath.slice(0, familyEnd);
    const entries = candidateFamiliesByPath.get(family) ?? [];
    entries.push([candidatePath, state]);
    candidateFamiliesByPath.set(family, entries);
  }
  const candidateStateForPath = (relativePath) => {
    if (!relativePath.startsWith("validation/")) return null;
    const exactCandidate = candidateStates.get(relativePath);
    if (exactCandidate) return { state: exactCandidate, localPath: "" };
    const familyEnd = relativePath.indexOf("/", "validation/".length);
    if (familyEnd < 0) return null;
    const family = relativePath.slice(0, familyEnd);
    for (const [candidatePath, state] of candidateFamiliesByPath.get(family) ?? []) {
      if (relativePath === candidatePath || relativePath.startsWith(`${candidatePath}/`)) {
        return { state, localPath: relativePath === candidatePath ? "" : relativePath.slice(candidatePath.length + 1) };
      }
    }
    return null;
  };
  const activeRunPaths = new Set();
  stage("active-run-discovery");
  for (const candidate of findActiveCandidateRoots(root)) activeRunPaths.add(`${candidate}/`);
  const categoryBytes = { protectedProofBytes: 0, activeRunBytes: 0, unknownRetainedBytes: 0, regenerableDeletableBytes: 0, otherRetainedBytes: 0 };
  const bucketRank = { protectedProofBytes: 5, activeRunBytes: 4, unknownRetainedBytes: 3, regenerableDeletableBytes: 2, otherRetainedBytes: 1 };
  const classifiedIds = new Map();
  const groupedHardLinks = new Map();
  stage("artifact-tree-walk");
  const all = metadataTree(artifactRoot, (file) => {
    const segments = file.path.split("/");
    const group = segments[0] === "validation" && segments[1] ? `validation/${segments[1]}` : segments[0];
    const row = groups.get(group) ?? { path: group, category: pathKind(group), files: 0, logicalBytes: 0, uniqueBytes: 0 };
    row.files += 1;
    row.logicalBytes += file.size;
    const id = `${file.dev}:${file.ino}`;
    if (file.links > 1) {
      let ids = groupedHardLinks.get(group);
      if (!ids) { ids = new Set(); groupedHardLinks.set(group, ids); }
      if (!ids.has(id)) { ids.add(id); row.uniqueBytes += file.size; }
    } else row.uniqueBytes += file.size;
    groups.set(group, row);
    const relative = `artifacts/${file.path}`.replaceAll("\\", "/");
    const isReferenced = references?.includes(relative) ?? false;
    const isCandidate = candidatePaths.some((prefix) => relative.startsWith(prefix));
    let activePrefix = file.path;
    let isActive = false;
    while (activePrefix) {
      const separator = activePrefix.lastIndexOf("/");
      if (separator < 0) break;
      activePrefix = activePrefix.slice(0, separator);
      if (activeRunPaths.has(`${activePrefix}/`)) { isActive = true; break; }
    }
    const isUnknownCandidate = /^validation\/(?:prepush-candidate|playwright-next|playwright-.+-next|visual-pilot-next|cross-platform-compat-next)(\/|$)/i.test(file.path)
      && !isCandidate && !isActive;
    let bucket;
    if (pathKind(file.path) === "PROTECTED" || isReferenced) bucket = "protectedProofBytes";
    else if (isActive) bucket = "activeRunBytes";
    else if (isUnknownCandidate || pathKind(file.path) === "UNKNOWN" || !references) bucket = "unknownRetainedBytes";
    else if (isCandidate && file.links === 1) bucket = "regenerableDeletableBytes";
    else if (isCandidate) bucket = "unknownRetainedBytes";
    else bucket = "otherRetainedBytes";
    if (file.links === 1) {
      categoryBytes[bucket] += file.size;
      if (isCandidate) {
        const state = candidateStateForPath(file.path)?.state;
        if (state) state.deletableBytes += file.size;
      }
    }
    else {
      const previous = classifiedIds.get(id);
      if (!previous || bucketRank[bucket] > bucketRank[previous.bucket]) classifiedIds.set(id, { bucket, size: file.size });
    }
  }, (progress) => onProgress({ ...progress, phase: "artifacts" }), ({ kind, path: relativePath, stat, target }) => {
    const found = candidateStateForPath(relativePath);
    if (!found) return;
    const { state, localPath } = found;
    if (kind === "directory") state.hash.update(`D\0${localPath}\0${stat.dev}:${stat.ino}\n`);
    else if (kind === "file") {
      state.files += 1;
      state.logicalBytes += stat.size;
      const id = stat.nlink > 1 ? `${stat.dev}:${stat.ino}` : null;
      if (!id || !state.hardLinks.has(id)) {
        state.uniqueBytes += stat.size;
        if (id) state.hardLinks.add(id);
      }
      state.hash.update(`F\0${localPath}\0${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.nlink}\n`);
    } else if (kind === "link") {
      state.links.push({ path: localPath, target });
      state.hash.update(`L\0${localPath}\0${target}\n`);
    }
  }, (relativePath) => {
    const state = candidateStateForPath(relativePath)?.state;
    if (state) state.errors += 1;
  });
  candidates = candidates.filter((candidate) => {
    const state = candidateStates.get(candidate.path.slice("artifacts/".length).replaceAll("\\", "/"));
    if (!state || all.errors || state.errors) {
      diagnostics.push(`${candidate.path}:SCAN_ERROR`);
      categoryBytes.regenerableDeletableBytes -= state?.deletableBytes ?? 0;
      categoryBytes.unknownRetainedBytes += state?.deletableBytes ?? 0;
      return false;
    }
    const linkOwnership = linkOwnershipStatus(state, candidate);
    if (["LINK_PROVENANCE_MISSING", "LINK_PROVENANCE_INVALID", "LINK_PROVENANCE_MISMATCH"].includes(linkOwnership)) {
      diagnostics.push(`${candidate.path}:${linkOwnership}`);
      categoryBytes.regenerableDeletableBytes -= state.deletableBytes;
      categoryBytes.unknownRetainedBytes += state.deletableBytes;
      return false;
    }
    candidate.bytes = state.uniqueBytes;
    candidate.files = state.files;
    candidate.fingerprint = state.hash.digest("hex");
    return true;
  });
  for (const { bucket, size } of classifiedIds.values()) categoryBytes[bucket] += size;
  const classificationDriftBytes = all.uniqueBytes - Object.values(categoryBytes).reduce((sum, bytes) => sum + bytes, 0);
  if (classificationDriftBytes > 0) categoryBytes.unknownRetainedBytes += classificationDriftBytes;
  else if (classificationDriftBytes < 0) {
    categoryBytes.unknownRetainedBytes = Math.max(0, categoryBytes.unknownRetainedBytes + classificationDriftBytes);
    diagnostics.push(`CLASSIFICATION_SCAN_DRIFT:${classificationDriftBytes}`);
  }
  const rows = [...groups.values()].map(({ _ids, ...row }) => row);
  const allowedFamilies = new Set(Object.keys(ARTIFACT_FAMILY_POLICIES));
  const familyBudgets = Object.entries(ARTIFACT_FAMILY_POLICIES).map(([family, policy]) => {
    const members = rows.filter((row) => family === "validation" ? row.path.startsWith("validation/") : row.path === family);
    let reservations = { reservedBytes: 0, reservations: 0 };
    try { reservations = getArtifactReservationSummary(root, family); }
    catch (error) { diagnostics.push(`ARTIFACT_RESERVATION_SCAN_AMBIGUOUS:${family}:${error.message}`); }
    const activeBytes = family === "validation" ? categoryBytes.activeRunBytes : 0;
    const uniqueBytes = members.reduce((sum, row) => sum + row.uniqueBytes, 0);
    const inactiveBytes = Math.max(0, uniqueBytes - activeBytes);
    return { family, maximumRetainedBytes: policy.maximumRetainedBytes,
      uniqueBytes, inactiveBytes,
      logicalBytes: members.reduce((sum, row) => sum + row.logicalBytes, 0),
      files: members.reduce((sum, row) => sum + row.files, 0),
      activeRuns: family === "validation" ? activeRunPaths.size : 0, activeBytes,
      reservations: reservations.reservations, reservedBytes: reservations.reservedBytes,
      removableBytes: candidates.filter((candidate) => family === "validation" ? candidate.path.startsWith("artifacts/validation/") : candidate.family === family).reduce((sum, candidate) => sum + candidate.bytes, 0),
      retention: { days: policy.retentionDays, maximumRunsPerType: policy.maximumRunsPerType ?? null,
        retainRecentShaCount: policy.retainRecentShaCount ?? null, retainLatestComplete: policy.retainLatestComplete ?? false,
        protected: policy.protected ?? false },
      overBudget: inactiveBytes > policy.maximumRetainedBytes };
  });
  const controlFiles = rows.filter((row) => /^\.\.lifecycle\.lock\.(?:remove|quarantine)-/i.test(row.path));
  const unclassifiedRoots = rows.filter((row) => !controlFiles.includes(row)
    && !allowedFamilies.has(row.path.split("/")[0])
    && row.path !== "validation" && !row.path.startsWith("validation/"));
  return {
    artifactRoot,
    files: all.files,
    directories: all.directories,
    logicalBytes: all.logicalBytes,
    uniqueBytes: all.uniqueBytes,
    symlinks: all.symlinks,
    errors: all.errors,
    groups: rows.sort((a, b) => b.uniqueBytes - a.uniqueBytes),
    familyBudgets,
    controlFiles: controlFiles.map((row) => ({ path: row.path, logicalBytes: row.logicalBytes, uniqueBytes: row.uniqueBytes, files: row.files })),
    controlUniqueBytes: controlFiles.reduce((sum, row) => sum + row.uniqueBytes, 0),
    unclassifiedRoots: unclassifiedRoots.map((row) => ({ path: row.path, logicalBytes: row.logicalBytes, uniqueBytes: row.uniqueBytes, files: row.files })),
    unclassifiedUniqueBytes: unclassifiedRoots.reduce((sum, row) => sum + row.uniqueBytes, 0),
    candidates,
    diagnostics,
    referenceScanKnown: references !== null,
    classificationDriftBytes,
    ...categoryBytes,
  };
}

function findActiveCandidateRoots(root) {
  const active = [];
  for (const family of ["prepush-candidate", "playwright-next"]) {
    const familyRoot = path.join(root, "artifacts", "validation", family);
    let keys;
    try { keys = fs.readdirSync(familyRoot, { withFileTypes: true }); } catch { continue; }
    for (const key of keys) {
      if (!key.isDirectory() || key.isSymbolicLink()) continue;
      let runs;
      try { runs = fs.readdirSync(path.join(familyRoot, key.name), { withFileTypes: true }); } catch { continue; }
      for (const run of runs) {
        if (!run.isDirectory() || run.isSymbolicLink()) continue;
        const runPath = path.join(familyRoot, key.name, run.name);
        const marker = markerInfo(runPath, { root, family, key: key.name }).marker;
        if (marker && ownerStatus(marker.owner, os.hostname(), marker.createdAt) === "ACTIVE") active.push(path.relative(path.join(root, "artifacts"), runPath).replaceAll("\\", "/"));
      }
    }
  }
  return active;
}

function availableBytes(root) {
  try { const stat = fs.statfsSync(root); return stat.bavail * stat.bsize; } catch { return null; }
}

function runArtifactsLifecycle({ root = defaultRoot, apply = false, logger = console.log, getProcessState = () => hasActiveNextProcess(root), onProgress = () => {}, candidateFamilies = null } = {}) {
  const startedAt = Date.now();
  const peakRssBytes = () => process.resourceUsage().maxRSS * 1024;
  const beforeFreeBytes = availableBytes(root);
  onProgress({ phase: "process-state-discovery", elapsedMs: 0, rssBytes: process.memoryUsage().rss, peakRssBytes: peakRssBytes() });
  const report = inventoryArtifacts(root, getProcessState(), onProgress, { candidateFamilies });
  const retention = pruneArtifactRetention({ root, apply: false, getProcessState, logger });
  logger(`[artifacts] mode=${apply ? "apply" : "dry-run"} files=${report.files} directories=${report.directories} logical=${report.logicalBytes} unique=${report.uniqueBytes} symlinks-skipped=${report.symlinks} errors=${report.errors}`);
  const classifiedBytes = report.protectedProofBytes + report.activeRunBytes + report.unknownRetainedBytes + report.regenerableDeletableBytes + report.otherRetainedBytes;
  const inactiveBytes = report.uniqueBytes - report.protectedProofBytes - report.activeRunBytes;
  logger(`[artifacts] protectedProofs=${report.protectedProofBytes} activeRuns=${report.activeRunBytes} unknownRetained=${report.unknownRetainedBytes} regenerableDeletable=${report.regenerableDeletableBytes} otherRetained=${report.otherRetainedBytes} classified=${classifiedBytes} inactive=${inactiveBytes} total=${report.uniqueBytes} target=${ARTIFACT_STORAGE_LIMITS.targetInactiveBytes} bytes`);
  for (const budget of report.familyBudgets ?? []) logger(`[artifacts] family=${budget.family} uniqueBytes=${budget.uniqueBytes} logicalBytes=${budget.logicalBytes} reservedBytes=${budget.reservations} activeRuns=${budget.activeRuns} removableBytes=${budget.removableBytes} limit=${budget.maximumRetainedBytes} overBudget=${budget.overBudget}`);
  if (report.unclassifiedUniqueBytes) logger(`[artifacts] unclassified historical roots=${report.unclassifiedUniqueBytes} bytes; preserved pending owner/reference verification`);
  if (report.classificationDriftBytes !== 0) logger(`[artifacts] preserve classification scan drift=${report.classificationDriftBytes} bytes as unverified volume`);
  if (inactiveBytes > ARTIFACT_STORAGE_LIMITS.blockInactiveBytes) {
    logger(`[artifacts] ALERT: inactive volume (${inactiveBytes} bytes) exceeds 10 GiB limit (total=${report.uniqueBytes} bytes); protected evidence will not be deleted to meet the quota.`);
  } else if (report.uniqueBytes > ARTIFACT_STORAGE_LIMITS.blockInactiveBytes) {
    logger(`[artifacts] NOTICE: total volume (${report.uniqueBytes} bytes) exceeds 10 GiB while inactive volume (${inactiveBytes} bytes) remains within the 10 GiB limit.`);
  }
  if (classifiedBytes !== report.uniqueBytes) logger("[artifacts] ALERT: volume classification does not balance; preserve all candidates.");
  if (inactiveBytes > ARTIFACT_STORAGE_LIMITS.targetInactiveBytes) logger(`[artifacts] ALERT: inactive volume (${inactiveBytes} bytes, total=${report.uniqueBytes} bytes) outside protected proofs and active runs exceeds the 3 GiB target; inspect retained unknowns and evidence.`);
  for (const row of report.groups.slice(0, MAX_INVENTORY_ROWS)) logger(`${row.category.padEnd(13)} ${String(row.files).padStart(8)} files ${String(row.uniqueBytes).padStart(14)} bytes ${row.path}`);
  logger(`[artifacts] verified inactive generated outputs=${report.candidates.length} bytes=${report.candidates.reduce((sum, entry) => sum + entry.bytes, 0)}`);
  for (const candidate of report.candidates) logger(`[artifacts] ${apply ? "delete" : "dry-run"} ${candidate.path} (${candidate.bytes} bytes; created ${candidate.markerCreatedAt})`);
  for (const diagnostic of report.diagnostics) {
    logger(`[artifacts] preserve ${diagnostic}`);
  }
  if (!apply) {
    logger(`[artifacts] execution elapsedMs=${Date.now() - startedAt} peakRssBytes=${peakRssBytes()}`);
    return { ...report, beforeFreeBytes, afterFreeBytes: beforeFreeBytes, deleted: [], retention };
  }

  const deleted = withArtifactLifecycleLock(root, () => {
    const tracked = readTracked(root);
    const current = findOwnedCandidates(root, tracked, Date.now(), getProcessState(), () => {}, { metadataOnly: true, families: candidateFamilies ?? ["prepush-candidate", "playwright-next"] });
    const planned = new Map(report.candidates.map((entry) => [entry.path, entry]));
    const removed = [];
    for (const candidate of current.candidates) {
      const expected = planned.get(candidate.path);
      if (!expected) continue;
      let currentMarker = null;
      if (candidate.family === "legacy-playwright-next") {
        const latestProcessState = getProcessState();
        const fresh = legacyNextCandidate(root, { name: path.basename(candidate.absolutePath), isDirectory: () => true, isSymbolicLink: () => false }, tracked, Date.now(), latestProcessState);
        if (latestProcessState.active || !latestProcessState.known || !fresh || fresh.fingerprint !== expected.fingerprint) continue;
      } else if (candidate.family === "interrupted-cleanup") {
        const latestProcessState = getProcessState();
        const freshProvenance = verifyInterruptedQuarantine(candidate.absolutePath, {
          root,
          family: path.basename(path.dirname(path.dirname(candidate.absolutePath))),
          key: candidate.key,
          runName: path.basename(candidate.absolutePath),
        });
        if (latestProcessState.active || !latestProcessState.known || !freshProvenance.valid) continue;
        currentMarker = freshProvenance.marker;
      } else {
        currentMarker = markerInfo(candidate.absolutePath, { root, family: candidate.family, key: candidate.key }).marker;
        if (!currentMarker || path.resolve(currentMarker.repositoryRoot) !== path.resolve(root)
          || ownerStatus(currentMarker.owner, os.hostname(), currentMarker.createdAt) !== "ABSENT" || Date.now() - Date.parse(currentMarker.createdAt) < 0) continue;
      }
      if (isTrackedPath(candidate.path, tracked)) continue;
      assertSafeDirectoryRoot(candidate.absolutePath, { label: "artifact deletion target" });
      const currentTree = metadataTree(candidate.absolutePath);
      if (currentTree.errors || currentTree.uniqueBytes !== expected.bytes || fingerprint(currentTree) !== expected.fingerprint) continue;
      const linkOwnership = linkOwnershipStatus(currentTree, currentMarker);
      if (["LINK_PROVENANCE_MISSING", "LINK_PROVENANCE_INVALID", "LINK_PROVENANCE_MISMATCH"].includes(linkOwnership)) continue;
      let latestReferences;
      try { latestReferences = resolveReferencedArtifacts(root); }
      catch (error) {
        logger(`[artifacts] preserve ${candidate.path}: reference scan ambiguous (${error.message})`);
        continue;
      }
      if (latestReferences.ambiguous || typeof latestReferences.includes !== "function"
        || latestReferences.includes(candidate.path)
        || (candidate.originalPath && latestReferences.includes(candidate.originalPath))) {
        logger(`[artifacts] preserve ${candidate.path}: referenced or reference scan ambiguous`);
        continue;
      }
      // The materialization root is exclusively generated by this lifecycle.
      // Recursive removal unlinks symlink entries without following their targets;
      // including link paths and targets in the fingerprint detects concurrent swaps.
      const targetStat = fs.lstatSync(candidate.absolutePath);
      if (!removeDirectoryIfUnchangedSync(candidate.absolutePath, targetStat, { label: "artifact deletion target" })) continue;
      removed.push({ ...candidate, bytes: expected.bytes, files: expected.files });
    }
    return removed;
  });
  const appliedRetention = pruneArtifactRetention({ root, apply: true, getProcessState, logger });
  const afterFreeBytes = availableBytes(root);
  logger(`[artifacts] deleted=${deleted.length} logicalBytes=${deleted.reduce((sum, entry) => sum + entry.bytes, 0)} freeBytesBefore=${beforeFreeBytes ?? "UNKNOWN"} freeBytesAfter=${afterFreeBytes ?? "UNKNOWN"}`);
  logger(`[artifacts] execution elapsedMs=${Date.now() - startedAt} peakRssBytes=${peakRssBytes()}`);
  const deletedPaths = new Set(deleted.map((entry) => entry.path));
  return { ...report, candidates: report.candidates.filter((entry) => !deletedPaths.has(entry.path)), inventorySnapshot: "pre-clean", beforeFreeBytes, afterFreeBytes, deleted, retention: appliedRetention };
}

/** Enforce the on-disk budget before a heavy campaign. Cleanup uses the same
 * canonical owner and lock as explicit maintenance; ambiguous inventories fail closed. */
export function prepareHeavyArtifactBudget({ root = defaultRoot, logger = console.log, getProcessState = () => hasActiveNextProcess(root), onProgress = () => {} } = {}) {
  const cleaned = runArtifactsLifecycle({ root, apply: true, logger, getProcessState, onProgress });
  const finalReport = cleaned.deleted.length || cleaned.retention?.deleted?.length
    ? inventoryArtifacts(root, getProcessState(), onProgress)
    : cleaned;
  const inactiveBytes = finalReport.uniqueBytes - finalReport.protectedProofBytes - finalReport.activeRunBytes;
  logger(`[artifacts] budget-recheck files=${finalReport.files} uniqueBytes=${finalReport.uniqueBytes} protectedBytes=${finalReport.protectedProofBytes} activeBytes=${finalReport.activeRunBytes} inactiveBytes=${inactiveBytes}`);
  for (const row of finalReport.groups) logger(`[artifacts] budget-family ${row.path} files=${row.files} logicalBytes=${row.logicalBytes} uniqueBytes=${row.uniqueBytes} category=${row.category}`);
  const blockers = [];
  if (finalReport.errors) blockers.push(`INVENTORY_ERRORS:${finalReport.errors}`);
  if (finalReport.diagnostics.some((entry) => entry.startsWith("REFERENCE_SCAN_AMBIGUOUS"))) blockers.push("REFERENCE_SCAN_AMBIGUOUS");
  if (inactiveBytes > ARTIFACT_STORAGE_LIMITS.blockInactiveBytes) blockers.push(`INACTIVE_ARTIFACT_BUDGET_EXCEEDED:${inactiveBytes}`);
  if (blockers.length) {
    const error = new Error(`ARTIFACT_DISK_BUDGET_EXCEEDED: ${blockers.join(",")}`);
    error.code = "ARTIFACT_DISK_BUDGET_EXCEEDED";
    error.report = finalReport;
    throw error;
  }
  if (inactiveBytes > ARTIFACT_STORAGE_LIMITS.targetInactiveBytes) logger(`[artifacts] WARNING inactive volume ${inactiveBytes} bytes exceeds 3 GiB target`);
  const freeBytes = availableBytes(root);
  if (freeBytes === null || freeBytes < ARTIFACT_STORAGE_LIMITS.minimumFreeBytesBeforeHeavyRun) {
    const error = new Error(`ARTIFACT_DISK_BUDGET_EXCEEDED: free=${freeBytes ?? "UNKNOWN"} minimum=${ARTIFACT_STORAGE_LIMITS.minimumFreeBytesBeforeHeavyRun}`);
    error.code = "ARTIFACT_DISK_BUDGET_EXCEEDED";
    error.report = finalReport;
    throw error;
  }
  return { ...finalReport, inactiveBytes, freeBytes };
}

function main(argv = process.argv.slice(2), { root = defaultRoot } = {}) {
  const familyFlag = argv.find((arg) => arg.startsWith("--candidate-family="));
  const candidateFamilies = familyFlag ? familyFlag.slice("--candidate-family=".length).split(",") : null;
  if (candidateFamilies && (!candidateFamilies.length || candidateFamilies.some((family) => !["prepush-candidate", "playwright-next"].includes(family)))) throw new Error("Unsupported candidate family scope.");
  const retainedCandidates = argv.includes("--retained-candidates");
  const summaryOnly = argv.includes("--summary");
  const unknownFlags = argv.filter((arg) => arg !== "--apply" && arg !== "--verbose" && arg !== "--retained-candidates" && arg !== "--summary" && arg !== familyFlag);
  if (unknownFlags.length) throw new Error(`Unsupported option: ${unknownFlags.join(" ")}`);
  if (summaryOnly) {
    const report = inventoryArtifacts(root, hasActiveNextProcess(root));
    process.stdout.write(`${JSON.stringify({ root: report.artifactRoot, files: report.files, directories: report.directories,
      logicalBytes: report.logicalBytes, uniqueBytes: report.uniqueBytes, protectedProofBytes: report.protectedProofBytes,
      activeRunBytes: report.activeRunBytes, unknownRetainedBytes: report.unknownRetainedBytes,
      regenerableDeletableBytes: report.regenerableDeletableBytes, classificationDriftBytes: report.classificationDriftBytes,
      familyBudgets: report.familyBudgets, unclassifiedUniqueBytes: report.unclassifiedUniqueBytes,
      unclassifiedRootCount: report.unclassifiedRoots.length,
      unclassifiedRoots: [...report.unclassifiedRoots].sort((a, b) => b.uniqueBytes - a.uniqueBytes).slice(0, 20),
      controlFiles: report.controlFiles, diagnostics: report.diagnostics.slice(0, 20) }, null, 2)}\n`);
    return;
  }
  if (retainedCandidates) {
    process.stdout.write(`${JSON.stringify(inventoryRetainedCandidates({ root, families: candidateFamilies ?? undefined }), null, 2)}\n`);
    return;
  }
  runArtifactsLifecycle({ root, apply: argv.includes("--apply"), candidateFamilies, onProgress: (progress) => {
    console.log(`[artifacts] progress phase=${progress.phase} entries=${progress.entries} files=${progress.files} directories=${progress.directories} logicalBytes=${progress.logicalBytes} elapsedMs=${progress.elapsedMs} rssBytes=${progress.rssBytes} peakRssBytes=${progress.peakRssBytes}`);
  } });
}

if (directScriptPath) {
  try { main(); } catch (error) { console.error(`[artifacts] BLOCKED: ${error.message}`); process.exitCode = 1; }
}

export { DAY_MS, findOwnedCandidates, hasActiveNextProcess, inventoryArtifacts, metadataTree, ownerStatus, pathKind, runArtifactsLifecycle, main as runArtifactsLifecycleCli };
