import { randomUUID } from "node:crypto";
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

export function finalizeCommitAttribution({ repositoryRoot = process.cwd(), commitSha, parentSha, parentShas, treeSha, files, evidence = [], provenance = null, deliveryState = "PENDING_VALIDATION" } = {}) {
  if (!/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i.test(String(commitSha ?? "")) || !/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i.test(String(parentSha ?? "")) || !/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i.test(String(treeSha ?? ""))) throw new Error("PUBLISH_ATTRIBUTION_INVALID: commit identity is incomplete.");
  const normalizedParents = (parentShas ?? [parentSha]).map((sha) => String(sha).toLowerCase());
  if (normalizedParents.length < 1 || normalizedParents.length > 2 || normalizedParents.some((sha) => !/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(sha)) || normalizedParents[0] !== parentSha.toLowerCase()) {
    throw new Error("PUBLISH_ATTRIBUTION_INVALID: parent list must match the verified commit identity.");
  }
  const normalizedFiles = sortedUnique(files);
  const gitOwner = commitGitFacts({ repositoryRoot, commitSha }).author;
  const root = attributionRegistry(repositoryRoot);
  writeAtomicJson(root, `commit-${commitSha.toLowerCase()}.json`, { schemaVersion: 1, kind: "publication-queue-commit", commitSha: commitSha.toLowerCase(), parentSha: parentSha.toLowerCase(), parentShas: normalizedParents, treeSha: treeSha.toLowerCase(), files: normalizedFiles, owner: gitOwner, evidence: Array.isArray(evidence) ? evidence : [], provenance: provenance && typeof provenance === "object" ? provenance : null, deliveryState, blockReason: null, recordedAt: new Date().toISOString() });
  return normalizedFiles;
}

export function finalizeMergeCommitAttribution({ repositoryRoot = process.cwd(), commitSha, files = [], publisher = "unknown", owner, evidence = [] } = {}) {
  const runRaw = (args) => execFileSync(gitExecutable(), args, { cwd: repositoryRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const run = (args) => runRaw(args).trim();
  const identity = run(["rev-list", "--parents", "-n", "1", commitSha]).split(/\s+/);
  if (identity[0] !== commitSha || identity.length !== 3) throw new Error("PUBLISH_MERGE_ATTRIBUTION_INVALID: expected the exact merge SHA and two parents.");
  const parentShas = identity.slice(1);
  const treeSha = run(["rev-parse", `${commitSha}^{tree}`]);
  const resolutionPaths = sortedUnique(runRaw(["show", "--remerge-diff", "--format=", "--name-only", "-z", commitSha]).split("\0"));
  // `files` is accepted for legacy callers, but Git is authoritative for the
  // merge paths and no lot owner is inferred from a resolution.
  void files;
  const recordedPublisher = String(publisher || owner || "unknown");
  const inheritedPaths = sortedUnique(runRaw(["diff-tree", "--no-commit-id", "--name-only", "-z", "-m", "-r", commitSha, "--"]).split("\0"))
    .filter((file) => !resolutionPaths.includes(file));
  const root = attributionRegistry(repositoryRoot);
  writeAtomicJson(root, `commit-${commitSha.toLowerCase()}.json`, {
    schemaVersion: 1,
    kind: "publication-queue-commit",
    commitSha: commitSha.toLowerCase(),
    parentSha: parentShas[0],
    parentShas,
    treeSha,
    files: resolutionPaths,
    owner: "unknown",
    publisher: recordedPublisher,
    evidence: Array.isArray(evidence) ? evidence : [],
    provenance: { kind: "merge-resolution", inheritedPaths, resolutionPaths },
    deliveryState: "PENDING_VALIDATION",
    blockReason: null,
    recordedAt: new Date().toISOString(),
  });
  return { commitSha, parentShas, treeSha, inheritedPaths, resolutionPaths };
}

export function recoverPostCommitAttribution({ repositoryRoot = process.cwd(), runGitCommand = (args) => {
  try { return { status: 0, stdout: execFileSync(gitExecutable(), args, { cwd: repositoryRoot, encoding: "utf8" }), stderr: "" }; }
  catch (error) { return { status: error.status ?? 1, stdout: error.stdout ?? "", stderr: error.stderr ?? "" }; }
} } = {}) {
  const head = runGitCommand(["rev-parse", "HEAD"]);
  if (head.status !== 0) return null;
  const commitSha = head.stdout.trim();
  const parents = runGitCommand(["rev-list", "--parents", "-n", "1", commitSha]);
  if (parents.status !== 0) return commitSha;
  const parentShas = parents.stdout.trim().split(/\s+/).slice(1);
  const actual = runGitCommand(["diff-tree", "--no-commit-id", "--name-only", "-z", "-r", "--root", commitSha]);
  if (actual.status !== 0) return commitSha;
  const actualFiles = sortedUnique(actual.stdout.split("\0"));
  const tree = runGitCommand(["rev-parse", `${commitSha}^{tree}`]);
  if (tree.status !== 0) return commitSha;
  try { recordCommitProvenance({ repositoryRoot, commitSha, runGitCommand }); } catch { /* Optional metadata; Git remains authoritative. */ }
  if (actualFiles.length && parentShas.length === 1) {
    try { finalizeCommitAttribution({ repositoryRoot, commitSha, parentSha: parentShas[0], parentShas, treeSha: tree.stdout.trim(), files: actualFiles }); }
    catch { /* Metadata never changes the status of an already-created commit. */ }
  }
  return commitSha;
}

export function readPublicationQueue({ repositoryRoot = process.cwd() } = {}) {
  let entries;
  try { entries = fs.readdirSync(attributionRegistry(repositoryRoot)); }
  catch (error) { if (error?.code === "ENOENT") return []; throw error; }
  return entries.filter((name) => /^commit-[0-9a-f]{40,64}\.json$/i.test(name)).map((name) => JSON.parse(fs.readFileSync(path.join(attributionRegistry(repositoryRoot), name), "utf8")));
}

function runGitResult(repositoryRoot, args) {
  try { return { status: 0, stdout: execFileSync(gitExecutable(), args, { cwd: repositoryRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }), stderr: "" }; }
  catch (error) { return { status: error.status ?? 1, stdout: error.stdout ?? "", stderr: error.stderr ?? "" }; }
}

function commitGitFacts({ repositoryRoot, commitSha, runGitCommand = (args) => runGitResult(repositoryRoot, args) }) {
  const identity = runGitCommand(["show", "-s", "--format=%H%x00%P%x00%T%x00%an%x00%ae%x00%cn%x00%ce%x00%aI%x00%cI", commitSha]);
  if (identity.status !== 0) throw new Error(`PUBLISH_PROVENANCE_UNVERIFIED: cannot inspect commit ${commitSha}.`);
  const [sha, parentText, treeSha, authorName, authorEmail, committerName, committerEmail, authoredAt, committedAt] = identity.stdout.trimEnd().split("\0");
  if (sha !== commitSha || !treeSha) throw new Error(`PUBLISH_PROVENANCE_UNVERIFIED: incomplete Git identity for ${commitSha}.`);
  const parents = parentText ? parentText.split(" ") : [];
  const paths = parents.length === 2
    ? runGitCommand(["show", "--remerge-diff", "--format=", "--name-only", "-z", commitSha])
    : runGitCommand(["diff-tree", "--no-commit-id", "--name-only", "-z", "-r", "--root", commitSha, "--"]);
  if (paths.status !== 0) throw new Error(`PUBLISH_PROVENANCE_UNVERIFIED: cannot inspect changed paths for ${commitSha}.`);
  return { commitSha: sha, parents, treeSha, author: { name: authorName, email: authorEmail }, committer: { name: committerName, email: committerEmail }, authoredAt, committedAt, changedPaths: sortedUnique(paths.stdout.split("\0")) };
}

export function recordCommitProvenance({ repositoryRoot = process.cwd(), commitSha, runGitCommand } = {}) {
  const facts = commitGitFacts({ repositoryRoot, commitSha, runGitCommand });
  const root = attributionRegistry(repositoryRoot);
  const record = { schemaVersion: 1, kind: "git-verified-commit-provenance", ...facts, lotOwner: facts.author, publisher: null, recordedAt: new Date().toISOString() };
  writeAtomicJson(root, `provenance-${commitSha.toLowerCase()}.json`, record);
  return record;
}

export function readCommitProvenance({ repositoryRoot = process.cwd(), commitSha } = {}) {
  const file = path.join(attributionRegistry(repositoryRoot), `provenance-${String(commitSha).toLowerCase()}.json`);
  try { return JSON.parse(fs.readFileSync(file, "utf8")); }
  catch (error) { if (error?.code === "ENOENT") return null; throw error; }
}

export function recordPublicationProvenance({ repositoryRoot = process.cwd(), candidateSha, commitShas, publisher = "unknown" } = {}) {
  if (!/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i.test(String(candidateSha ?? ""))) return;
  const root = attributionRegistry(repositoryRoot);
  for (const commitSha of commitShas ?? []) {
    if (!/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i.test(String(commitSha))) continue;
    writeAtomicJson(root, `publication-${commitSha.toLowerCase()}-${candidateSha.toLowerCase()}.json`, {
      schemaVersion: 1, kind: "git-publication-provenance", commitSha: commitSha.toLowerCase(), candidateSha: candidateSha.toLowerCase(),
      publisher: String(publisher || "unknown"), publishedAt: new Date().toISOString(),
    });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href && process.argv.includes("--recover-post-commit")) {
  recoverPostCommitAttribution();
}

export function verifyPublishedCommitAttributions({ remoteSha, candidateSha, runGitCommand, repositoryRoot = process.cwd() }) {
  // Git objects are the sole attribution source. Sidecar metadata is optional
  // and cannot block a safe publication.
  const commitsResult = runGitCommand(["rev-list", "--reverse", `${remoteSha}..${candidateSha}`]);
  if (commitsResult.status !== 0) throw new Error("PUBLISH_ATTRIBUTION_UNVERIFIED: cannot enumerate the commits being published.");
  const inventory = [];
  for (const commitSha of commitsResult.stdout.split(/\r?\n/).map((sha) => sha.trim()).filter(Boolean)) {
    const facts = commitGitFacts({ repositoryRoot, commitSha, runGitCommand });
    let provenanceRecorded = false;
    try { recordCommitProvenance({ repositoryRoot, commitSha, runGitCommand }); provenanceRecorded = true; }
    catch { /* Optional metadata never blocks a verified Git publication. */ }
    inventory.push({ ...facts, lotOwner: facts.author, provenanceRecorded });
  }
  return inventory;
}
