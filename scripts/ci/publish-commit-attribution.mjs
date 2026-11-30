import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { gitExecutable } from "./git-executable.mjs";

function normalizePath(file) {
  return String(file).replaceAll("\\", "/").replace(/^\.\//, "");
}

function sortedUnique(files = []) {
  return [...new Set(files.map(normalizePath).filter(Boolean))].sort((left, right) => left.localeCompare(right, "en"));
}

function normalizeCommitAttributions(attributedCommits) {
  if (!Array.isArray(attributedCommits)) return new Map();
  const attributions = new Map();
  for (const entry of attributedCommits) {
    if (!entry || typeof entry.commitSha !== "string" || !entry.commitSha.trim() || /\s/.test(entry.commitSha)) {
      throw new Error("PUBLISH_ATTRIBUTION_INVALID: every attribution must identify an exact commit SHA.");
    }
    const files = sortedUnique(entry.files);
    if (files.length === 0) throw new Error(`PUBLISH_ATTRIBUTION_INVALID: commit ${entry.commitSha} has no attributed paths.`);
    const key = entry.commitSha.toLowerCase();
    const existing = attributions.get(key) ?? new Set();
    for (const file of files) existing.add(file);
    attributions.set(key, existing);
  }
  return attributions;
}

function attributionRegistry(repositoryRoot) {
  const commonDir = execFileSync(gitExecutable(), ["rev-parse", "--path-format=absolute", "--git-common-dir"], {
    cwd: repositoryRoot,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
  return path.join(commonDir, "cleanmymap-commit-attribution");
}

export function writeExplicitCommitAttribution({ repositoryRoot = process.cwd(), commitSha, files, recordedBy = "explicit-publisher-input" } = {}) {
  if (!/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i.test(String(commitSha ?? ""))) {
    throw new Error("PUBLISH_ATTRIBUTION_INVALID: shared attribution requires a full commit SHA.");
  }
  const normalizedFiles = sortedUnique(files);
  if (normalizedFiles.length === 0) throw new Error("PUBLISH_ATTRIBUTION_INVALID: explicit attribution requires at least one path.");
  const root = attributionRegistry(repositoryRoot);
  fs.mkdirSync(root, { recursive: true });
  for (const file of normalizedFiles) {
    const pathHash = createHash("sha256").update(file).digest("hex");
    const target = path.join(root, `${commitSha.toLowerCase()}-${pathHash}.json`);
    const record = { schemaVersion: 1, kind: "explicit-commit-attribution", commitSha: commitSha.toLowerCase(), file, recordedBy, recordedAt: new Date().toISOString() };
    const temporary = `${target}.${process.pid}-${randomUUID()}.tmp`;
    try {
      fs.writeFileSync(temporary, `${JSON.stringify(record, null, 2)}\n`, { flag: "wx", mode: 0o600 });
      try { fs.linkSync(temporary, target); }
      catch (error) {
        if (error?.code !== "EEXIST") throw error;
        const existing = JSON.parse(fs.readFileSync(target, "utf8"));
        if (existing.commitSha !== record.commitSha || existing.file !== file) throw new Error("PUBLISH_ATTRIBUTION_COLLISION: shared record differs from the explicitly attributed path.");
      }
    } finally {
      try { fs.unlinkSync(temporary); } catch { /* atomic link or failure already removed it */ }
    }
  }
  return normalizedFiles;
}

export function readExplicitCommitAttributions({ repositoryRoot = process.cwd(), commitSha } = {}) {
  if (!/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i.test(String(commitSha ?? ""))) return [];
  let entries;
  try { entries = fs.readdirSync(attributionRegistry(repositoryRoot)); }
  catch (error) { if (error?.code === "ENOENT") return []; throw error; }
  const prefix = `${commitSha.toLowerCase()}-`;
  const files = [];
  for (const entry of entries.filter((name) => name.startsWith(prefix) && name.endsWith(".json"))) {
    const record = JSON.parse(fs.readFileSync(path.join(attributionRegistry(repositoryRoot), entry), "utf8"));
    if (record.schemaVersion !== 1 || record.kind !== "explicit-commit-attribution" || record.commitSha !== commitSha.toLowerCase()
      || typeof record.file !== "string" || !record.file || !record.recordedBy || !Number.isFinite(Date.parse(record.recordedAt))) {
      throw new Error(`PUBLISH_ATTRIBUTION_REGISTRY_INVALID: ${entry}`);
    }
    files.push(record.file);
  }
  return sortedUnique(files);
}

export function verifyPublishedCommitAttributions({ remoteSha, candidateSha, attributedCommits, runGitCommand, repositoryRoot = process.cwd() }) {
  const attributions = normalizeCommitAttributions(attributedCommits);
  const commitsResult = runGitCommand(["rev-list", "--reverse", `${remoteSha}..${candidateSha}`]);
  if (commitsResult.status !== 0) throw new Error("PUBLISH_ATTRIBUTION_UNVERIFIED: cannot enumerate the commits being published.");
  const seen = new Set();
  for (const commitSha of commitsResult.stdout.split(/\r?\n/).map((sha) => sha.trim()).filter(Boolean)) {
    const key = commitSha.toLowerCase();
    const shared = readExplicitCommitAttributions({ repositoryRoot, commitSha });
    if (shared.length > 0) {
      const existing = attributions.get(key) ?? new Set();
      for (const file of shared) existing.add(file);
      attributions.set(key, existing);
    }
    const allowed = attributions.get(key);
    if (!allowed) throw new Error(`PUBLISH_ATTRIBUTION_REQUIRED: commit ${commitSha} has no explicit lot attribution in the shared registry or publisher input.`);
    seen.add(key);
    const pathsResult = runGitCommand(["diff-tree", "--no-commit-id", "--name-only", "-z", "-m", "-r", "--root", commitSha, "--"]);
    if (pathsResult.status !== 0) throw new Error(`PUBLISH_ATTRIBUTION_UNVERIFIED: cannot inspect paths changed by ${commitSha}.`);
    const changedFiles = sortedUnique(pathsResult.stdout.split("\0"));
    const foreignFiles = changedFiles.filter((file) => !allowed.has(file));
    if (foreignFiles.length > 0) {
      throw new Error(`PUBLISH_FOREIGN_COMMIT_PATHS: commit ${commitSha} contains paths outside its explicitly attributed lots: ${foreignFiles.join(", ")}.`);
    }
  }
  const extra = [...attributions.keys()].filter((sha) => !seen.has(sha));
  if (extra.length > 0) throw new Error(`PUBLISH_ATTRIBUTION_OUTSIDE_RANGE: attribution references commits outside ${remoteSha}..${candidateSha}: ${extra.join(", ")}.`);
}
