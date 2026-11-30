import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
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

function writeAtomicJson(root, name, record) {
  fs.mkdirSync(root, { recursive: true });
  const target = path.join(root, name);
  const temporary = `${target}.${process.pid}-${randomUUID()}.tmp`;
  try {
    fs.writeFileSync(temporary, `${JSON.stringify(record, null, 2)}\n`, { flag: "wx", mode: 0o600 });
    try { fs.linkSync(temporary, target); }
    catch (error) {
      if (error?.code !== "EEXIST") throw error;
      const existing = JSON.parse(fs.readFileSync(target, "utf8"));
      const { recordedAt: _existingAt, ...existingIdentity } = existing;
      const { recordedAt: _recordedAt, ...recordIdentity } = record;
      if (JSON.stringify(existingIdentity) !== JSON.stringify(recordIdentity)) throw new Error("PUBLISH_ATTRIBUTION_COLLISION: shared queue record differs.");
    }
  } finally {
    try { fs.unlinkSync(temporary); } catch { /* the atomic link already consumed it */ }
  }
}

export function prepareCommitAttributionIntent({ repositoryRoot = process.cwd(), parentSha, files, owner = "unknown", evidence = [] } = {}) {
  if (!/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i.test(String(parentSha ?? ""))) throw new Error("PUBLISH_ATTRIBUTION_INVALID: intent requires a full parent SHA.");
  const normalizedFiles = sortedUnique(files);
  if (!normalizedFiles.length) throw new Error("PUBLISH_ATTRIBUTION_INVALID: intent requires explicit paths.");
  const root = attributionRegistry(repositoryRoot);
  const intent = { schemaVersion: 1, kind: "commit-attribution-intent", parentSha: parentSha.toLowerCase(), files: normalizedFiles, owner: String(owner || "unknown"), evidence: Array.isArray(evidence) ? evidence : [], createdAt: new Date().toISOString() };
  const target = path.join(root, `intent-${parentSha.toLowerCase()}.json`);
  const temporary = `${target}.${process.pid}-${randomUUID()}.tmp`;
  fs.mkdirSync(root, { recursive: true });
  fs.writeFileSync(temporary, `${JSON.stringify(intent, null, 2)}\n`, { flag: "wx", mode: 0o600 });
  try { fs.renameSync(temporary, target); }
  finally { try { fs.unlinkSync(temporary); } catch { /* already renamed */ } }
  return intent;
}

export function finalizeCommitAttribution({ repositoryRoot = process.cwd(), commitSha, parentSha, treeSha, files, owner = "unknown", evidence = [], deliveryState = "PENDING_VALIDATION" } = {}) {
  if (!/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i.test(String(commitSha ?? "")) || !/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i.test(String(parentSha ?? "")) || !/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i.test(String(treeSha ?? ""))) throw new Error("PUBLISH_ATTRIBUTION_INVALID: commit identity is incomplete.");
  const normalizedFiles = sortedUnique(files);
  writeExplicitCommitAttribution({ repositoryRoot, commitSha, files: normalizedFiles, recordedBy: String(owner || "unknown") });
  const root = attributionRegistry(repositoryRoot);
  writeAtomicJson(root, `commit-${commitSha.toLowerCase()}.json`, { schemaVersion: 1, kind: "publication-queue-commit", commitSha: commitSha.toLowerCase(), parentSha: parentSha.toLowerCase(), treeSha: treeSha.toLowerCase(), files: normalizedFiles, owner: String(owner || "unknown"), evidence: Array.isArray(evidence) ? evidence : [], deliveryState, blockReason: null, recordedAt: new Date().toISOString() });
  try { fs.unlinkSync(path.join(root, `intent-${parentSha.toLowerCase()}.json`)); } catch (error) { if (error?.code !== "ENOENT") throw error; }
  return normalizedFiles;
}

export function recoverPostCommitAttribution({ repositoryRoot = process.cwd(), runGitCommand = (args) => {
  try { return { status: 0, stdout: execFileSync(gitExecutable(), args, { cwd: repositoryRoot, encoding: "utf8" }), stderr: "" }; }
  catch (error) { return { status: error.status ?? 1, stdout: error.stdout ?? "", stderr: error.stderr ?? "" }; }
} } = {}) {
  const head = runGitCommand(["rev-parse", "HEAD"]);
  if (head.status !== 0) throw new Error("PUBLISH_ATTRIBUTION_RECOVERY_FAILED: cannot resolve HEAD.");
  const commitSha = head.stdout.trim();
  const parents = runGitCommand(["rev-list", "--parents", "-n", "1", commitSha]);
  if (parents.status !== 0) throw new Error("PUBLISH_ATTRIBUTION_RECOVERY_FAILED: cannot resolve commit parent.");
  const parentSha = parents.stdout.trim().split(/\s+/)[1];
  if (!parentSha) return null;
  const intentPath = path.join(attributionRegistry(repositoryRoot), `intent-${parentSha}.json`);
  if (!fs.existsSync(intentPath)) return null;
  const intent = JSON.parse(fs.readFileSync(intentPath, "utf8"));
  if (intent.schemaVersion !== 1 || intent.kind !== "commit-attribution-intent" || intent.parentSha !== parentSha) throw new Error("PUBLISH_ATTRIBUTION_RECOVERY_FAILED: invalid pending intent.");
  const actual = runGitCommand(["diff-tree", "--no-commit-id", "--name-only", "-z", "-r", "--root", commitSha]);
  if (actual.status !== 0) throw new Error("PUBLISH_ATTRIBUTION_RECOVERY_FAILED: cannot inspect committed paths.");
  const actualFiles = sortedUnique(actual.stdout.split("\0"));
  if (actualFiles.length === 0 || actualFiles.some((file) => !intent.files.includes(file))) throw new Error("PUBLISH_ATTRIBUTION_RECOVERY_FAILED: committed paths exceed the explicit intent; coordination required.");
  const tree = runGitCommand(["rev-parse", `${commitSha}^{tree}`]);
  if (tree.status !== 0) throw new Error("PUBLISH_ATTRIBUTION_RECOVERY_FAILED: cannot inspect committed tree.");
  finalizeCommitAttribution({ repositoryRoot, commitSha, parentSha, treeSha: tree.stdout.trim(), files: actualFiles, owner: intent.owner, evidence: intent.evidence });
  return commitSha;
}

export function readPublicationQueue({ repositoryRoot = process.cwd() } = {}) {
  let entries;
  try { entries = fs.readdirSync(attributionRegistry(repositoryRoot)); }
  catch (error) { if (error?.code === "ENOENT") return []; throw error; }
  return entries.filter((name) => /^commit-[0-9a-f]{40,64}\.json$/i.test(name)).map((name) => JSON.parse(fs.readFileSync(path.join(attributionRegistry(repositoryRoot), name), "utf8")));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href && process.argv.includes("--recover-post-commit")) {
  recoverPostCommitAttribution();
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
