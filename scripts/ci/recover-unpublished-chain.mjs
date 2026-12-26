import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { acquirePublicationFinalizationLock } from "./publication-finalization-lock.mjs";
import { gitExecutable } from "./git-executable.mjs";
import { openRegularFileNoFollowSync } from "./safe-paths.mjs";
import { finalizeCommitAttribution, prepareCommitAttributionIntent, readCommitAttributionIntent, verifyCommitAttributionIntent } from "./publish-commit-attribution.mjs";

const gitBin = gitExecutable();
const sha256 = (value) => createHash("sha256").update(value).digest("hex");
function run(root, args, { input, env = process.env, allowFailure = false } = {}) {
  try { return execFileSync(gitBin, args, { cwd: root, env, input, encoding: "buffer", maxBuffer: 256 * 1024 * 1024, stdio: ["pipe", "pipe", "pipe"] }); }
  catch (error) { if (allowFailure && error.status !== 0) return error; throw new Error(`RECOVERY_GIT_FAILED:${args.join(" ")}:${error.stderr?.toString("utf8") ?? error.message}`); }
}
function git(root, args, options) { return run(root, args, options).toString("utf8").trim(); }
function gitBytes(root, args, options) { return run(root, args, options); }
function commonDir(root) { return git(root, ["rev-parse", "--path-format=absolute", "--git-common-dir"]); }
function stateFingerprint(root) { return sha256(gitBytes(root, ["status", "--porcelain=v2", "-z", "--untracked-files=all"])); }
function safePath(root, relative) {
  const resolved = path.resolve(root, relative); const rel = path.relative(root, resolved);
  if (!rel || rel === ".." || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) throw new Error(`RECOVERY_UNSAFE_PATH:${relative}`);
  return resolved;
}
function writePayload(root, relative, bytes, payloads) {
  const target = safePath(root, relative); fs.mkdirSync(path.dirname(target), { recursive: true });
  const fd = fs.openSync(target, "wx", 0o400); try { fs.writeFileSync(fd, bytes); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  payloads.push({ path: relative.replaceAll("\\", "/"), size: bytes.length, sha256: sha256(bytes) });
}
function hashFile(file) {
  const { descriptor: fd } = openRegularFileNoFollowSync(file, { label: "recovery file" }); const hash = createHash("sha256"); const buffer = Buffer.allocUnsafe(1024 * 1024); let size = 0;
  try { let count; while ((count = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0) { hash.update(buffer.subarray(0, count)); size += count; } }
  finally { fs.closeSync(fd); }
  return { size, sha256: hash.digest("hex") };
}
function writeWorktreePayload(root, snapshotRoot, relative, targetRelative, payloads) {
  const source = safePath(root, relative); const target = safePath(snapshotRoot, targetRelative); fs.mkdirSync(path.dirname(target), { recursive: true });
  const { descriptor: inputFd, stat: before } = openRegularFileNoFollowSync(source, { label: "recovery worktree file" });
  let outputFd; const hash = createHash("sha256"); const buffer = Buffer.allocUnsafe(1024 * 1024); let size = 0;
  try {
    outputFd = fs.openSync(target, "wx", 0o400);
    let count;
    while ((count = fs.readSync(inputFd, buffer, 0, buffer.length, null)) > 0) {
      const chunk = buffer.subarray(0, count); hash.update(chunk);
      let offset = 0; while (offset < count) offset += fs.writeSync(outputFd, chunk, offset, count - offset);
      size += count;
    }
    fs.fsyncSync(outputFd);
  } finally { fs.closeSync(inputFd); if (outputFd !== undefined) fs.closeSync(outputFd); }
  const after = fs.lstatSync(source); if (!after.isFile() || after.isSymbolicLink() || before.dev !== after.dev || before.ino !== after.ino || before.size !== after.size || before.mtimeMs !== after.mtimeMs || size !== before.size) throw new Error(`RECOVERY_WORKTREE_CHANGED:${relative}`);
  const digest = hash.digest("hex"); payloads.push({ path: targetRelative.replaceAll("\\", "/"), size, sha256: digest }); return { size, sha256: digest };
}
function readWorktreeFile(root, relative) {
  const file = safePath(root, relative); let st;
  try { st = fs.lstatSync(file); } catch (error) { if (error.code === "ENOENT") return { state: "missing", mode: null, size: 0, sha256: sha256(Buffer.alloc(0)) }; throw error; }
  if (st.isSymbolicLink()) { const bytes = Buffer.from(fs.readlinkSync(file)); return { state: "symlink", mode: st.mode & 0o7777, size: bytes.length, sha256: sha256(bytes), bytes }; }
  if (!st.isFile()) throw new Error(`RECOVERY_UNSUPPORTED_WORKTREE_ENTRY:${relative}`);
  const digest = hashFile(file); const after = fs.lstatSync(file);
  if (!after.isFile() || after.isSymbolicLink() || after.ino !== st.ino || after.size !== st.size || after.mtimeMs !== st.mtimeMs || digest.size !== st.size) throw new Error(`RECOVERY_WORKTREE_CHANGED:${relative}`);
  return { state: "file", mode: st.mode & 0o7777, size: digest.size, sha256: digest.sha256 };
}
function listPaths(root, args) { return gitBytes(root, args).toString("utf8").split("\0").filter(Boolean); }
function snapshotState(root, snapshotDir, indexPath, payloads) {
  const indexBytes = fs.readFileSync(indexPath);
  writePayload(snapshotDir, "state/index", indexBytes, payloads);
  writePayload(snapshotDir, "state/staged.patch", gitBytes(root, ["diff", "--cached", "--binary", "--full-index", "HEAD", "--"]), payloads);
  writePayload(snapshotDir, "state/worktree.patch", gitBytes(root, ["diff", "--binary", "--full-index", "HEAD", "--"]), payloads);
  const paths = [...new Set([
    ...listPaths(root, ["diff", "--cached", "--name-only", "--no-renames", "-z", "HEAD", "--"]),
    ...listPaths(root, ["ls-files", "--modified", "--deleted", "--others", "--exclude-standard", "-z"]),
  ])].sort();
  const entries = [];
  for (const relative of paths) {
    const entry = readWorktreeFile(root, relative); let snapshot = null;
    if (entry.state !== "missing") {
      snapshot = `state/worktree/${sha256(Buffer.from(relative))}.blob`;
      const saved = entry.state === "file" ? writeWorktreePayload(root, snapshotDir, relative, snapshot, payloads) : (writePayload(snapshotDir, snapshot, entry.bytes, payloads), { size: entry.size, sha256: entry.sha256 });
      if (saved.size !== entry.size || saved.sha256 !== entry.sha256) throw new Error(`RECOVERY_WORKTREE_CHANGED:${relative}`);
    }
    entries.push({ path: relative, state: entry.state, mode: entry.mode, snapshot, size: entry.size, sha256: entry.sha256 });
  }
  return { indexSha256: sha256(indexBytes), indexSize: indexBytes.length, statusFingerprint: stateFingerprint(root), worktreeEntries: entries };
}
function assertSharedStateUnchanged(root, indexPath, state) {
  if (sha256(fs.readFileSync(indexPath)) !== state.indexSha256) throw new Error("RECOVERY_INDEX_CHANGED");
  if (stateFingerprint(root) !== state.statusFingerprint) throw new Error("RECOVERY_SHARED_STATUS_CHANGED");
  for (const expected of state.worktreeEntries) {
    const current = readWorktreeFile(root, expected.path);
    if (current.state !== expected.state || current.mode !== expected.mode || current.size !== expected.size || current.sha256 !== expected.sha256) {
      throw new Error(`RECOVERY_WORKTREE_CHANGED:${expected.path}`);
    }
  }
}
export function verifyUnpublishedChainRecoveryBackup(directory) {
  const rootStat = fs.lstatSync(directory); if (!rootStat.isDirectory() || rootStat.isSymbolicLink()) throw new Error("RECOVERY_BACKUP_UNSAFE");
  const manifestPath = path.join(directory, "manifest.json"); const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (manifest.schemaVersion !== 1 || manifest.kind !== "unpublished-chain-recovery" || !Array.isArray(manifest.payloads)) throw new Error("RECOVERY_MANIFEST_INVALID");
  for (const payload of manifest.payloads) {
    const file = safePath(directory, payload.path); const st = fs.lstatSync(file);
    if (!st.isFile() || st.isSymbolicLink()) throw new Error(`RECOVERY_BACKUP_PAYLOAD_UNSAFE:${payload.path}`);
    const digest = hashFile(file); if (digest.size !== payload.size || digest.sha256 !== payload.sha256) throw new Error(`RECOVERY_BACKUP_DIGEST_MISMATCH:${payload.path}`);
  }
  for (const entry of manifest.state?.worktreeEntries ?? []) {
    if (!entry.snapshot) continue;
    const payload = manifest.payloads.find((item) => item.path === entry.snapshot);
    if (!payload || payload.size !== entry.size || payload.sha256 !== entry.sha256) throw new Error(`RECOVERY_BACKUP_STATE_MISMATCH:${entry.path}`);
  }
  return { valid: true, manifest, manifestSha256: sha256(fs.readFileSync(manifestPath)) };
}
function getCommit(root, sha) {
  const fields = git(root, ["show", "-s", "--format=%P%x00%T%x00%an%x00%ae%x00%aI%x00%cn%x00%ce%x00%cI%x00%B", sha]).split("\0");
  return { parents: fields[0].split(/\s+/).filter(Boolean), tree: fields[1], authorName: fields[2], authorEmail: fields[3], authorDate: fields[4], committerName: fields[5], committerEmail: fields[6], committerDate: fields[7], message: fields.slice(8).join("\0") };
}
function originalIntent(root, sha, suppliedId, originalParent, originalTree) {
  const ids = suppliedId ? [suppliedId] : [...(getCommit(root, sha).message.matchAll(/^CleanMyMap-Attribution-Intent: ([0-9a-f-]{36})\s*$/gim))].map((match) => match[1]);
  const registry = path.join(commonDir(root), "cleanmymap-commit-attribution", "intents");
  const candidates = ids.length ? ids : fs.readdirSync(registry).filter((name) => name.endsWith(".json")).map((name) => name.slice(0, -5));
  const matches = [];
  let replayPatch;
  let replayPatchSha256;
  for (const id of candidates) {
    const intent = readCommitAttributionIntent({ repositoryRoot: root, intentId: id }); if (!intent) continue;
    const metadataValid = intent.schemaVersion === 1 && intent.kind === "commit-attribution-intent" && intent.intentId === id && Boolean(intent.scope)
      && /^[0-9a-f]{64}$/i.test(intent.patchSha256 ?? "") && Array.isArray(intent.files);
    if (!metadataValid) continue;
    if (intent.parentSha === originalParent && intent.treeSha === originalTree) {
      const actualFiles = git(root, ["diff-tree", "--no-commit-id", "--name-only", "-r", "--no-renames", originalParent, originalTree]).split(/\r?\n/).filter(Boolean).sort();
      if (JSON.stringify(actualFiles) !== JSON.stringify([...intent.files].sort())) continue;
      if (!replayPatch) {
        replayPatch = gitBytes(root, ["diff", "--binary", "--full-index", originalParent, originalTree, "--"]);
        replayPatchSha256 = sha256(replayPatch);
      }
      if (intent.patchSha256 !== replayPatchSha256) continue;
      verifyCommitAttributionIntent({ repositoryRoot: root, intentId: id, parentSha: originalParent, treeSha: originalTree, files: intent.files, patchSha256: replayPatchSha256 });
      matches.push({ intent, mode: "EXACT_PARENT_TREE", replayPatch });
    } else if (ids.includes(intent.intentId)) {
      const intentPatch = gitBytes(root, ["diff", "--binary", "--full-index", intent.parentSha, intent.treeSha, "--"]);
      const actualFiles = git(root, ["diff-tree", "--no-commit-id", "--name-only", "-r", "--no-renames", originalParent, originalTree]).split(/\r?\n/).filter(Boolean).sort();
      const baseCheck = run(root, ["merge-base", "--is-ancestor", intent.parentSha, originalParent], { allowFailure: true });
      if (!(baseCheck instanceof Error) && sha256(intentPatch) === intent.patchSha256 && JSON.stringify(actualFiles) === JSON.stringify([...intent.files].sort())) {
        const replayPatch = intent.treeSha === originalTree
          ? gitBytes(root, ["diff", "--binary", "--full-index", originalParent, originalTree, "--"])
          : replayIntentMatchesTree(root, originalParent, originalTree, intentPatch) ? intentPatch : null;
        if (replayPatch) matches.push({ intent, mode: intent.treeSha === originalTree ? "ANCESTOR_INTENT_TREE_MATCHES_COMMIT" : "ANCESTOR_INTENT_PATCH_REPLAYS_EXACTLY", replayPatch, intentPatch });
      }
    }
  }
  if (matches.length !== 1) throw new Error(`RECOVERY_ORIGINAL_INTENT_${matches.length === 0 ? "MISSING" : "AMBIGUOUS"}:${sha}`);
  return matches[0];
}
function replayIntentMatchesTree(root, parentSha, expectedTreeSha, patch) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-intent-provenance-")); const index = path.join(directory, "index"); const env = { ...process.env, GIT_INDEX_FILE: index };
  try {
    run(root, ["read-tree", parentSha], { env }); run(root, ["apply", "--cached", "--3way", "--binary", "-"], { input: patch, env });
    return git(root, ["write-tree"], { env }) === expectedTreeSha;
  } catch { return false; }
  finally { fs.rmSync(directory, { recursive: true, force: true }); }
}
function inspectHistoricalAttribution(root, sha, commit, proven) {
  const registry = path.join(commonDir(root), "cleanmymap-commit-attribution", "attestations");
  const files = [path.join(registry, `${sha}.json`), path.join(registry, `commit-${sha}.json`)].filter((file) => fs.existsSync(file));
  const trailers = [...commit.message.matchAll(/^CleanMyMap-Attribution-Intent: ([0-9a-f-]{36})\s*$/gim)].map((match) => match[1]);
  if (trailers.length > 1 || (trailers.length === 1 && trailers[0] !== proven.intent.intentId)) throw new Error(`RECOVERY_TRAILER_MISMATCH:${sha}`);
  if (!files.length) return { classification: "NO_ATTESTATION_PRECOMMIT_INTENT_VERIFIED", files: [] };
  const records = files.map((file) => ({ file, record: JSON.parse(fs.readFileSync(file, "utf8")) }));
  if (records.length !== 1) throw new Error(`RECOVERY_ATTESTATION_AMBIGUOUS:${sha}`);
  const record = records[0].record; const intent = proven.intent;
  const valid = record.commitSha === sha && record.intentId === intent.intentId && record.treeSha === commit.tree
    && JSON.stringify(record.parents) === JSON.stringify(commit.parents) && trailers.length === 1 && trailers[0] === intent.intentId;
  const staleButBound = record.commitSha === sha && record.intentId === intent.intentId && record.treeSha === intent.treeSha
    && JSON.stringify(record.parents) === JSON.stringify(intent.parentShas) && JSON.stringify(record.files) === JSON.stringify(intent.files)
    && record.patchSha256 === intent.patchSha256;
  if (!valid && !staleButBound) throw new Error(`RECOVERY_ATTESTATION_MISMATCH:${sha}`);
  return { classification: valid ? "VALID_ATTESTATION" : "STALE_ATTESTATION_REJECTED_INTENT_PATCH_VERIFIED", files: records.map(({ file }) => file) };
}
function assertLinearChain(root, baseSha, headSha, commits) {
  if (run(root, ["merge-base", "--is-ancestor", baseSha, headSha], { allowFailure: true }) instanceof Error) throw new Error("RECOVERY_BASE_NOT_ANCESTOR");
  const actual = git(root, ["rev-list", "--first-parent", "--reverse", `${baseSha}..${headSha}`]).split(/\r?\n/).filter(Boolean);
  if (JSON.stringify(actual) !== JSON.stringify(commits.map((commit) => commit.sha))) throw new Error("RECOVERY_CHAIN_MISMATCH");
  let parent = baseSha;
  for (const { sha } of commits) { const commit = getCommit(root, sha); if (commit.parents.length !== 1 || commit.parents[0] !== parent) throw new Error(`RECOVERY_DIVERGENT_PARENT:${sha}`); parent = sha; }
}
function remoteHead(root) { const result = git(root, ["ls-remote", "origin", "refs/heads/main"]); return result.split(/\s+/)[0] || ""; }

/** Recover a linear, unpublished main chain. All mutations to refs happen in one CAS at the very end. */
export function recoverUnpublishedChain({ repositoryRoot = process.cwd(), baseSha, expectedHead, commits, dryRun = false, remoteHeadReader = remoteHead } = {}) {
  if (!/^[0-9a-f]{40}$/i.test(baseSha ?? "") || !/^[0-9a-f]{40}$/i.test(expectedHead ?? "") || !Array.isArray(commits) || !commits.length) throw new Error("RECOVERY_ARGUMENTS_INVALID");
  const lock = acquirePublicationFinalizationLock({ repositoryRoot, candidateSha: expectedHead, timeoutMs: 0 });
  const indexPath = git(repositoryRoot, ["rev-parse", "--path-format=absolute", "--git-path", "index"]);
  const lockPath = `${indexPath}.lock`; let indexLockFd;
  function performRecovery() {
    try { indexLockFd = fs.openSync(lockPath, "wx", 0o600); } catch (error) { if (error.code === "EEXIST") throw new Error("RECOVERY_SHARED_INDEX_BUSY"); throw error; }
    if (git(repositoryRoot, ["branch", "--show-current"]) !== "main") throw new Error("RECOVERY_MAIN_REQUIRED");
    if (git(repositoryRoot, ["rev-parse", "HEAD"]) !== expectedHead || git(repositoryRoot, ["rev-parse", "refs/heads/main"]) !== expectedHead) throw new Error("RECOVERY_HEAD_CHANGED");
    if (remoteHeadReader(repositoryRoot) !== baseSha) throw new Error("RECOVERY_REMOTE_HEAD_CHANGED");
    assertLinearChain(repositoryRoot, baseSha, expectedHead, commits);
    if (dryRun) {
      const simulationRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-chain-recovery-dryrun-")); let simulatedParent = baseSha;
      try {
        const preview = [];
        for (const spec of commits) {
          const original = getCommit(repositoryRoot, spec.sha); const proven = originalIntent(repositoryRoot, spec.sha, spec.intentId, original.parents[0], original.tree);
          inspectHistoricalAttribution(repositoryRoot, spec.sha, original, proven);
          const patch = proven.replayPatch;
          const isolatedIndex = path.join(simulationRoot, `index-${preview.length}`); const env = { ...process.env, GIT_INDEX_FILE: isolatedIndex };
          run(repositoryRoot, ["read-tree", simulatedParent], { env }); run(repositoryRoot, ["apply", "--cached", "--3way", "--binary", "-"], { input: patch, env });
          const tree = git(repositoryRoot, ["write-tree"], { env }); preview.push({ original: spec.sha, parent: simulatedParent, tree, intentId: proven.intent.intentId, attributionMode: proven.mode, patchSha256: sha256(patch) });
          // A synthetic commit is unnecessary: the next patch's parent is represented by the next staged tree.
          simulatedParent = tree;
        }
        const originalTree = git(repositoryRoot, ["rev-parse", `${expectedHead}^{tree}`]);
        if (simulatedParent !== originalTree) throw new Error("RECOVERY_TREE_EQUIVALENCE_FAILED");
        return { dryRun: true, baseSha, expectedHead, originalTree, preview };
      } finally { fs.rmSync(simulationRoot, { recursive: true, force: true }); }
    }
    for (const spec of commits) {
      const info = getCommit(repositoryRoot, spec.sha);
      const proven = originalIntent(repositoryRoot, spec.sha, spec.intentId, info.parents[0], info.tree);
      inspectHistoricalAttribution(repositoryRoot, spec.sha, info, proven);
    }
    const beforeFingerprint = stateFingerprint(repositoryRoot); const backupId = randomUUID();
    const backupRoot = path.join(commonDir(repositoryRoot), "cleanmymap-commit-attribution", "unpublished-chain-recoveries");
    fs.mkdirSync(backupRoot, { recursive: true }); const temporary = path.join(backupRoot, `${backupId}.tmp`); const finalDir = path.join(backupRoot, backupId); fs.mkdirSync(temporary);
    const payloads = []; const state = snapshotState(repositoryRoot, temporary, indexPath, payloads);
    const registry = path.join(commonDir(repositoryRoot), "cleanmymap-commit-attribution");
    const intentEntries = []; const commitRecords = [];
    for (const spec of commits) {
      const info = getCommit(repositoryRoot, spec.sha); const parent = info.parents[0]; const proven = originalIntent(repositoryRoot, spec.sha, spec.intentId, parent, info.tree); const intent = proven.intent;
      const attribution = inspectHistoricalAttribution(repositoryRoot, spec.sha, info, proven);
      const intentFile = path.join(registry, "intents", `${intent.intentId}.json`); const intentBytes = fs.readFileSync(intentFile);
      const intentPath = `provenance/intents/${intent.intentId}.json`; writePayload(temporary, intentPath, intentBytes, payloads); intentEntries.push({ id: intent.intentId, path: intentPath, sha256: sha256(intentBytes) });
      const intentPatch = proven.intentPatch ?? gitBytes(repositoryRoot, ["diff", "--binary", "--full-index", intent.parentSha, intent.treeSha, "--"]);
      const intentPatchPath = `provenance/intent-patches/${spec.sha}.patch`; writePayload(temporary, intentPatchPath, intentPatch, payloads);
      for (const attestationFile of attribution.files) { const bytes = fs.readFileSync(attestationFile); const relative = `provenance/attestations/${path.basename(attestationFile)}`; writePayload(temporary, relative, bytes, payloads); intentEntries.push({ commit: spec.sha, path: relative, sha256: sha256(bytes), classification: attribution.classification }); }
      const patch = proven.replayPatch; const patchPath = `patches/${spec.sha}.patch`; writePayload(temporary, patchPath, patch, payloads);
      commitRecords.push({ sha: spec.sha, parent, tree: info.tree, author: { name: info.authorName, email: info.authorEmail, date: info.authorDate }, intentId: intent.intentId, intentParent: intent.parentSha, intentTree: intent.treeSha, attributionClass: proven.mode, attestationClassification: attribution.classification, intentPatchSha256: sha256(intentPatch), intentPatchPath, patchSha256: sha256(patch), patchPath });
    }
    const originalRef = `refs/cleanmymap/recovery/${backupId}`;
    const manifest = { schemaVersion: 1, kind: "unpublished-chain-recovery", backupId, createdAt: new Date().toISOString(), repository: git(repositoryRoot, ["rev-parse", "--show-toplevel"]), baseSha, expectedHead, originalRef, remoteHead: baseSha, commits: commitRecords, originalProvenance: intentEntries, state, payloads };
    const manifestBytes = Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`); fs.writeFileSync(path.join(temporary, "manifest.json"), manifestBytes, { flag: "wx", mode: 0o400 });
    fs.renameSync(temporary, finalDir);
    verifyUnpublishedChainRecoveryBackup(finalDir);
    run(repositoryRoot, ["update-ref", originalRef, expectedHead, "0".repeat(40)]);
    const planned = []; let parent = baseSha;
    for (let i = 0; i < commits.length; i += 1) {
      const spec = commits[i]; const record = commitRecords[i]; const intent = readCommitAttributionIntent({ repositoryRoot, intentId: record.intentId });
      const patch = fs.readFileSync(path.join(finalDir, record.patchPath));
      const isolatedIndex = path.join(finalDir, `index-${i}`); const env = { ...process.env, GIT_INDEX_FILE: isolatedIndex };
      run(repositoryRoot, ["read-tree", parent], { env });
      run(repositoryRoot, ["apply", "--cached", "--3way", "--binary", "-"], { input: patch, env });
      const tree = git(repositoryRoot, ["write-tree"], { env });
      const files = git(repositoryRoot, ["diff-tree", "--no-commit-id", "--name-only", "-r", "--no-renames", parent, tree]).split(/\r?\n/).filter(Boolean);
      const newIntent = prepareCommitAttributionIntent({ repositoryRoot, parentSha: parent, treeSha: tree, files, scope: `Récupération contrôlée: ${intent.scope}`, evidence: [{ kind: "unpublished-chain-recovery", backupId, originalCommit: spec.sha, originalIntent: intent.intentId, originalPatchSha256: record.patchSha256 }], recoveryAuthorization: { backupId, backupDirectory: finalDir, originalCommitSha: spec.sha, originalIntentId: intent.intentId, originalPatchSha256: record.patchSha256 } });
      const cleanMessage = getCommit(repositoryRoot, spec.sha).message.replace(/^CleanMyMap-Attribution-Intent: [0-9a-f-]{36}\s*$/gim, "").trimEnd();
      const message = `${cleanMessage}\n\nCleanMyMap-Attribution-Intent: ${newIntent.intentId}\n`;
      const newEnv = { ...env, GIT_AUTHOR_NAME: record.author.name, GIT_AUTHOR_EMAIL: record.author.email, GIT_AUTHOR_DATE: record.author.date };
      const newSha = gitBytes(repositoryRoot, ["commit-tree", tree, "-p", parent, "-F", "-"], { input: Buffer.from(message), env: newEnv }).toString("utf8").trim();
      finalizeCommitAttribution({ repositoryRoot, commitSha: newSha, parentSha: parent, treeSha: tree, files, intentId: newIntent.intentId, evidence: [{ kind: "unpublished-chain-recovery", backupId, originalCommit: spec.sha }] });
      planned.push({ original: spec.sha, recovered: newSha, parent, tree, intentId: newIntent.intentId }); parent = newSha;
      try { fs.unlinkSync(isolatedIndex); } catch { /* temporary isolated index is disposable */ }
    }
    const recoveredTree = git(repositoryRoot, ["rev-parse", `${parent}^{tree}`]); const originalTree = git(repositoryRoot, ["rev-parse", `${expectedHead}^{tree}`]);
    if (recoveredTree !== originalTree) throw new Error("RECOVERY_TREE_EQUIVALENCE_FAILED");
    if (remoteHeadReader(repositoryRoot) !== baseSha) throw new Error("RECOVERY_REMOTE_HEAD_CHANGED_DURING_RUN");
    assertSharedStateUnchanged(repositoryRoot, indexPath, state);
    if (stateFingerprint(repositoryRoot) !== beforeFingerprint) throw new Error("RECOVERY_SHARED_STATE_CHANGED");
    const result = { backupId, backupPath: finalDir, originalRef, baseSha, expectedHead, recoveredHead: parent, recoveredTree, originalTree, commits: planned, dryRun, status: "READY_TO_FINALIZE" };
    fs.writeFileSync(path.join(finalDir, "recovery-plan.json"), `${JSON.stringify(result, null, 2)}\n`, { flag: "wx", mode: 0o400 });
    if (git(repositoryRoot, ["branch", "--show-current"]) !== "main" || git(repositoryRoot, ["rev-parse", "HEAD"]) !== expectedHead) throw new Error("RECOVERY_HEAD_CHANGED_BEFORE_FINALIZE");
    run(repositoryRoot, ["update-ref", "refs/heads/main", parent, expectedHead]);
    const completed = { ...result, status: "COMPLETED" };
    fs.writeFileSync(path.join(finalDir, "recovery-result.json"), `${JSON.stringify(completed, null, 2)}\n`, { flag: "wx", mode: 0o400 });
    return completed;
  }
  let result;
  const failures = [];
  try { result = performRecovery(); } catch (error) { failures.push(error); }
  if (indexLockFd !== undefined) {
    try { fs.closeSync(indexLockFd); } catch (error) { failures.push(error); }
    try { fs.unlinkSync(lockPath); } catch (error) { if (error.code !== "ENOENT") failures.push(error); }
  }
  try { lock.release(); } catch (error) { failures.push(error); }
  if (failures.length === 1) throw failures[0];
  if (failures.length > 1) throw new AggregateError(failures, "Recovery and lock cleanup failed");
  return result;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  try {
    const manifestArg = process.argv.slice(2).find((arg) => arg.startsWith("--manifest="))?.slice("--manifest=".length);
    if (!manifestArg) throw new Error("Usage: node scripts/ci/recover-unpublished-chain.mjs --manifest=<json-file> [--dry-run]");
    const input = JSON.parse(fs.readFileSync(path.resolve(manifestArg), "utf8"));
    const result = recoverUnpublishedChain({ ...input, dryRun: process.argv.includes("--dry-run") || input.dryRun === true });
    console.log(JSON.stringify(result, null, 2));
  } catch (error) { console.error(error instanceof Error ? error.message : String(error)); process.exitCode = 1; }
}
