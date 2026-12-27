import { createHash, randomUUID } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";
import { gitExecutable } from "./git-executable.mjs";
import { verifyRemoteAttributedCommit } from "./remote-commit-attribution.mjs";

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
      const { recordedAt: _existingAt, attestedAt: _existingAttestedAt, ...existingIdentity } = existing;
      const { recordedAt: _recordedAt, attestedAt: _recordAttestedAt, ...recordIdentity } = record;
      if (JSON.stringify(existingIdentity) !== JSON.stringify(recordIdentity)) throw new Error("PUBLISH_ATTRIBUTION_COLLISION: shared queue record differs.");
    }
  } finally {
    try { fs.unlinkSync(temporary); } catch { /* the atomic link already consumed it */ }
  }
}

export function finalizeCommitAttribution({ repositoryRoot, commitSha, parentSha, parentShas, treeSha, files, evidence, provenance, deliveryState, intentId } = {}) {
  return finalizeCommitAttributionInternal({ repositoryRoot, commitSha, parentSha, parentShas, treeSha, files, evidence, provenance, deliveryState, intentId });
}

function finalizeCommitAttributionInternal({ repositoryRoot = process.cwd(), commitSha, parentSha, parentShas, treeSha, files, evidence = [], provenance = null, deliveryState = "PENDING_VALIDATION", intentId, trustedPatchSha256 } = {}) {
  if (!/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i.test(String(commitSha ?? "")) || !/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i.test(String(parentSha ?? "")) || !/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i.test(String(treeSha ?? ""))) throw new Error("PUBLISH_ATTRIBUTION_INVALID: commit identity is incomplete.");
  const normalizedParents = (parentShas ?? [parentSha]).map((sha) => String(sha).toLowerCase());
  if (normalizedParents.length < 1 || normalizedParents.length > 2 || normalizedParents.some((sha) => !/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(sha)) || normalizedParents[0] !== parentSha.toLowerCase()) {
    throw new Error("PUBLISH_ATTRIBUTION_INVALID: parent list must match the verified commit identity.");
  }
  const normalizedFiles = sortedUnique(files);
  if (!intentId) throw new Error("PUBLISH_ATTRIBUTION_INTENT_MISSING: a pre-commit intent is required.");
  assertCommitIntentTrailer({ repositoryRoot, commitSha, intentId });
  const intent = verifyCommitAttributionIntentInternal({ repositoryRoot, intentId, parentSha, parentShas: normalizedParents, treeSha, files: normalizedFiles, trustedPatchSha256 });
  const actualPatchSha256 = intent.patchSha256;
  if (intent.patchSha256 !== actualPatchSha256) throw new Error("PUBLISH_ATTRIBUTION_INTENT_MISMATCH: committed Git objects differ from the pre-commit intent.");
  const gitOwner = commitGitFacts({ repositoryRoot, commitSha }).author;
  const root = attributionRegistry(repositoryRoot);
  writeAtomicJson(root, `commit-${commitSha.toLowerCase()}.json`, { schemaVersion: 1, kind: "publication-queue-commit", commitSha: commitSha.toLowerCase(), parentSha: parentSha.toLowerCase(), parentShas: normalizedParents, treeSha: treeSha.toLowerCase(), files: normalizedFiles, owner: gitOwner, evidence: Array.isArray(evidence) ? evidence : [], provenance: provenance && typeof provenance === "object" ? provenance : null, deliveryState, blockReason: null, recordedAt: new Date().toISOString() });
  writeCommitAttestation({ repositoryRoot, commitSha, record: { schemaVersion: 1, kind: "commit-attribution-attestation", commitSha: commitSha.toLowerCase(), parents: normalizedParents, scope: intent.scope, treeSha: treeSha.toLowerCase(), files: normalizedFiles, patchSha256: actualPatchSha256, intentId, evidence: intent.evidence, attestedAt: new Date().toISOString() } });
  return normalizedFiles;
}

function commitPatchHash({ repositoryRoot, parentSha, treeSha, runGitCommand = null }) {
  if (runGitCommand) {
    const patch = runGitCommand(["diff", "--binary", "--full-index", "--no-textconv", parentSha, treeSha, "--"]);
    if (patch.status !== 0) throw new Error("PUBLISH_ATTRIBUTION_UNVERIFIED: cannot fingerprint the candidate patch.");
    return createHash("sha256").update(patch.stdout).digest("hex");
  }
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-attribution-patch-"));
  const patchPath = path.join(temporaryDirectory, "candidate.patch");
  let descriptor;
  try {
    descriptor = fs.openSync(patchPath, "wx+", 0o600);
    const result = spawnSync(gitExecutable(), ["diff", "--binary", "--full-index", "--no-textconv", parentSha, treeSha, "--"], {
      cwd: repositoryRoot,
      stdio: ["ignore", descriptor, "pipe"],
      windowsHide: true,
    });
    if ((result.status ?? 1) !== 0) throw new Error("PUBLISH_ATTRIBUTION_UNVERIFIED: cannot fingerprint the candidate patch.");
    const hash = createHash("sha256");
    const chunk = Buffer.allocUnsafe(1024 * 1024);
    let bytesRead;
    let position = 0;
    while ((bytesRead = fs.readSync(descriptor, chunk, 0, chunk.length, position)) > 0) {
      hash.update(chunk.subarray(0, bytesRead));
      position += bytesRead;
    }
    fs.closeSync(descriptor);
    descriptor = undefined;
    return hash.digest("hex");
  } finally {
    if (descriptor !== undefined) fs.closeSync(descriptor);
    fs.rmSync(temporaryDirectory, { recursive: true, force: true });
  }
}

function assertCommitIntentTrailer({ repositoryRoot, commitSha, intentId, runGitCommand = (args) => runGitResult(repositoryRoot, args) }) {
  const message = runGitCommand(["show", "-s", "--format=%B", commitSha]);
  if (message.status !== 0) throw new Error(`PUBLISH_ATTRIBUTION_UNVERIFIED: cannot inspect commit message for ${commitSha}.`);
  const trailers = message.stdout.match(/^CleanMyMap-Attribution-Intent: ([0-9a-f-]{36})\s*$/gim) ?? [];
  if (trailers.length !== 1 || trailers[0].split(":").slice(1).join(":").trim() !== intentId) {
    throw new Error(`PUBLISH_ATTRIBUTION_INTENT_MISSING: ${commitSha} does not carry its pre-commit intent identifier.`);
  }
}

export function prepareCommitAttributionIntent({ repositoryRoot = process.cwd(), parentSha, parentShas, treeSha, files, scope = "", evidence = [], runGitCommand, recoveryAuthorization = null } = {}) {
  if ((typeof scope === "string" && /[\r\n]/.test(scope)) || (Array.isArray(files) && files.some((file) => typeof file === "string" && /[\r\n]/.test(file)))) {
    throw new Error("Attribution intent scope and files must not contain line breaks");
  }
  if (!/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i.test(String(parentSha ?? "")) || !/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i.test(String(treeSha ?? ""))) throw new Error("PUBLISH_ATTRIBUTION_INTENT_INVALID: parent and tree are required.");
  const normalizedFiles = sortedUnique(files);
  if (!normalizedFiles.length) throw new Error("PUBLISH_ATTRIBUTION_INTENT_INVALID: empty change set.");
  const normalizedParents = (parentShas ?? [parentSha]).map((sha) => String(sha).toLowerCase());
  if (!normalizedParents.length || normalizedParents.length > 2 || normalizedParents.some((sha) => !/^[0-9a-f]{40}(?:[0-9a-f]{24})?$/.test(sha)) || normalizedParents[0] !== parentSha.toLowerCase()) throw new Error("PUBLISH_ATTRIBUTION_INTENT_INVALID: invalid parent list.");
  const git = runGitCommand ?? ((args) => runGitResult(repositoryRoot, args));
  const history = git(["rev-list", "--all", "--reflog", "--format=%H%x00%T%x00%P"]);
  if (history.status !== 0) throw new Error("PUBLISH_ATTRIBUTION_UNVERIFIED: cannot establish that the candidate commit does not already exist.");
  for (const row of history.stdout.split(/\r?\n/).filter((line) => line.includes("\0"))) {
    const [existingSha, existingTree, parentText = ""] = row.split("\0");
    const existingParents = parentText.trim().split(/\s+/).filter(Boolean);
    if (JSON.stringify(existingParents) !== JSON.stringify(normalizedParents)) continue;
    if (existingTree.toLowerCase() === String(treeSha).toLowerCase()) {
      if (recoveryAuthorization && existingSha === recoveryAuthorization.originalCommitSha) {
        const common = attributionRegistry(repositoryRoot);
        const expectedDirectory = path.join(common, "unpublished-chain-recoveries", recoveryAuthorization.backupId);
        const providedDirectory = path.resolve(recoveryAuthorization.backupDirectory ?? "");
        if (providedDirectory !== expectedDirectory) throw new Error("PUBLISH_ATTRIBUTION_RECOVERY_BACKUP_INVALID: recovery backup is outside the canonical registry.");
        const manifestFile = path.join(expectedDirectory, "manifest.json");
        const manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
        if (manifest.schemaVersion !== 1 || manifest.kind !== "unpublished-chain-recovery" || manifest.backupId !== recoveryAuthorization.backupId
          || manifest.originalRef !== `refs/cleanmymap/recovery/${recoveryAuthorization.backupId}`) throw new Error("PUBLISH_ATTRIBUTION_RECOVERY_BACKUP_INVALID: manifest identity is invalid.");
        const original = manifest.commits?.find((item) => item.sha === recoveryAuthorization.originalCommitSha);
        if (!original || original.parent !== existingParents[0] || original.tree !== String(treeSha).toLowerCase()
          || original.intentId !== recoveryAuthorization.originalIntentId || original.patchSha256 !== recoveryAuthorization.originalPatchSha256) {
          throw new Error("PUBLISH_ATTRIBUTION_RECOVERY_BACKUP_INVALID: original commit is not proven by this backup.");
        }
        const payload = manifest.payloads?.find((item) => item.path === original.patchPath);
        const patchFile = path.join(expectedDirectory, original.patchPath);
        const patchBytes = fs.readFileSync(patchFile);
        if (!payload || payload.sha256 !== original.patchSha256 || createHash("sha256").update(patchBytes).digest("hex") !== payload.sha256) {
          throw new Error("PUBLISH_ATTRIBUTION_RECOVERY_BACKUP_INVALID: original patch digest does not match the protected backup.");
        }
        const backupRef = git(["rev-parse", "--verify", manifest.originalRef]);
        if (backupRef.status !== 0 || backupRef.stdout.trim() !== manifest.expectedHead) throw new Error("PUBLISH_ATTRIBUTION_RECOVERY_BACKUP_INVALID: original chain ref is missing.");
        continue;
      }
      throw new Error(`PUBLISH_ATTRIBUTION_INTENT_LATE: matching commit ${existingSha} already exists; recovery requires its previously prepared intent.`);
    }
  }
  const patchSha256 = commitPatchHash({ repositoryRoot, parentSha, treeSha, runGitCommand });
  const intentId = randomUUID();
  const record = { schemaVersion: 1, kind: "commit-attribution-intent", intentId, parentSha: parentSha.toLowerCase(), parentShas: normalizedParents, scope: String(scope || normalizedFiles.join(",")), treeSha: treeSha.toLowerCase(), files: normalizedFiles, patchSha256, evidence: Array.isArray(evidence) ? evidence : [], preparedAt: new Date().toISOString() };
  writeAtomicJson(path.join(attributionRegistry(repositoryRoot), "intents"), `${intentId}.json`, record);
  return record;
}

export function readCommitAttributionIntent({ repositoryRoot = process.cwd(), intentId } = {}) {
  try { return JSON.parse(fs.readFileSync(path.join(attributionRegistry(repositoryRoot), "intents", `${intentId}.json`), "utf8")); }
  catch (error) { if (error?.code === "ENOENT") return null; throw error; }
}

export function verifyCommitAttributionIntent({ repositoryRoot, intentId, parentSha, parentShas, treeSha, files, runGitCommand } = {}) {
  return verifyCommitAttributionIntentInternal({ repositoryRoot, intentId, parentSha, parentShas, treeSha, files, runGitCommand });
}

function verifyCommitAttributionIntentInternal({ repositoryRoot = process.cwd(), intentId, parentSha, parentShas = [parentSha], treeSha, files, runGitCommand, trustedPatchSha256 } = {}) {
  const intent = readCommitAttributionIntent({ repositoryRoot, intentId });
  const normalizedParents = parentShas.map((sha) => String(sha).toLowerCase());
  const normalizedFiles = sortedUnique(files);
  const metadataMatches = intent && intent.schemaVersion === 1 && intent.kind === "commit-attribution-intent" && intent.intentId === intentId && Boolean(intent.scope)
    && JSON.stringify(intent.parentShas) === JSON.stringify(normalizedParents) && intent.treeSha === String(treeSha).toLowerCase()
    && JSON.stringify(intent.files) === JSON.stringify(normalizedFiles) && /^[0-9a-f]{64}$/i.test(intent.patchSha256 ?? "");
  if (!metadataMatches) throw new Error("PUBLISH_ATTRIBUTION_INTENT_MISMATCH: candidate differs from the prepared pre-commit intent.");
  if (trustedPatchSha256 !== undefined && !/^[0-9a-f]{64}$/i.test(String(trustedPatchSha256))) throw new Error("PUBLISH_ATTRIBUTION_UNVERIFIED: supplied patch digest is invalid.");
  const patchSha256 = trustedPatchSha256 ?? commitPatchHash({ repositoryRoot, parentSha, treeSha, runGitCommand });
  if (intent.patchSha256 !== patchSha256) throw new Error("PUBLISH_ATTRIBUTION_INTENT_MISMATCH: candidate differs from the prepared pre-commit intent.");
  return intent;
}

function writeCommitAttestation({ repositoryRoot, commitSha, record }) {
  writeAtomicJson(path.join(attributionRegistry(repositoryRoot), "attestations"), `${commitSha.toLowerCase()}.json`, record);
}

function verifyCommitAttestation({ repositoryRoot, facts, runGitCommand }) {
  const file = path.join(attributionRegistry(repositoryRoot), "attestations", `${facts.commitSha.toLowerCase()}.json`);
  let attestation;
  try { attestation = JSON.parse(fs.readFileSync(file, "utf8")); }
  catch (error) {
    if (error?.code === "ENOENT") throw new Error(`PUBLISH_ATTRIBUTION_MISSING: ${facts.commitSha} has no pre-commit attribution attestation.`);
    throw new Error(`PUBLISH_ATTRIBUTION_INVALID: ${facts.commitSha} attestation cannot be read.`);
  }
  const intent = verifyCommitAttributionIntent({ repositoryRoot, intentId: attestation.intentId, parentSha: facts.parents[0], parentShas: facts.parents, treeSha: facts.treeSha, files: facts.changedPaths, runGitCommand });
  assertCommitIntentTrailer({ repositoryRoot, commitSha: facts.commitSha, intentId: attestation.intentId, runGitCommand });
  const intentPreparedAt = Date.parse(intent.preparedAt);
  const commitTimestamp = Date.parse(facts.committedAt);
  if (!Number.isFinite(intentPreparedAt) || !Number.isFinite(commitTimestamp) || Math.floor(intentPreparedAt / 1000) > Math.floor(commitTimestamp / 1000)) {
    throw new Error(`PUBLISH_ATTRIBUTION_INTENT_LATE: ${facts.commitSha} intent timestamp is later than the Git commit timestamp.`);
  }
  const expectedPatch = facts.parents.length > 0 ? intent.patchSha256 : null;
  if (attestation.schemaVersion !== 1 || attestation.kind !== "commit-attribution-attestation" || !attestation.scope || attestation.scope !== intent.scope || !Array.isArray(attestation.evidence) || JSON.stringify(attestation.evidence) !== JSON.stringify(intent.evidence) || attestation.commitSha !== facts.commitSha || attestation.parents?.join(" ") !== facts.parents.join(" ") || attestation.treeSha !== facts.treeSha || JSON.stringify(attestation.files) !== JSON.stringify(facts.changedPaths) || attestation.patchSha256 !== expectedPatch) {
    throw new Error(`PUBLISH_ATTRIBUTION_MISMATCH: ${facts.commitSha} does not match its pre-commit intent and Git objects.`);
  }
  return attestation;
}

export function finalizeMergeCommitAttribution({ repositoryRoot = process.cwd(), commitSha, files = [], publisher = "unknown", owner, evidence = [], intentId } = {}) {
  const runRaw = (args) => execFileSync(gitExecutable(), args, { cwd: repositoryRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  const run = (args) => runRaw(args).trim();
  const identity = run(["rev-list", "--parents", "-n", "1", commitSha]).split(/\s+/);
  if (identity[0] !== commitSha || identity.length !== 3) throw new Error("PUBLISH_MERGE_ATTRIBUTION_INVALID: expected the exact merge SHA and two parents.");
  const parentShas = identity.slice(1);
  const treeSha = run(["rev-parse", `${commitSha}^{tree}`]);
  const resolutionPaths = sortedUnique(runRaw(["show", "--no-renames", "--remerge-diff", "--format=", "--name-only", "-z", commitSha]).split("\0"));
  const mergeFacts = commitGitFacts({ repositoryRoot, commitSha });
  if (!intentId) throw new Error("PUBLISH_ATTRIBUTION_INTENT_MISSING: a pre-commit merge intent is required.");
  assertCommitIntentTrailer({ repositoryRoot, commitSha, intentId });
  const intent = verifyCommitAttributionIntent({ repositoryRoot, intentId, parentSha: parentShas[0], parentShas, treeSha, files: mergeFacts.changedPaths });
  const patchSha256 = intent.patchSha256;
  if (intent.patchSha256 !== patchSha256) throw new Error("PUBLISH_ATTRIBUTION_INTENT_MISMATCH: merge commit differs from its pre-commit intent.");
  // `files` is accepted for legacy callers, but Git is authoritative for the
  // merge paths and no lot owner is inferred from a resolution.
  void files;
  const recordedPublisher = String(publisher || owner || "unknown");
  const inheritedPaths = sortedUnique(runRaw(["diff-tree", "--no-renames", "--no-commit-id", "--name-only", "-z", "-m", "-r", commitSha, "--"]).split("\0"))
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
  writeCommitAttestation({ repositoryRoot, commitSha, record: { schemaVersion: 1, kind: "commit-attribution-attestation", commitSha: commitSha.toLowerCase(), parents: parentShas, scope: intent.scope, treeSha, files: mergeFacts.changedPaths, patchSha256, intentId, evidence: intent.evidence, attestedAt: new Date().toISOString() } });
  return { commitSha, parentShas, treeSha, inheritedPaths, resolutionPaths };
}

export function recoverPostCommitAttribution({ repositoryRoot = process.cwd(), runGitCommand = null } = {}) {
  const injectedRunner = runGitCommand !== null;
  const run = runGitCommand ?? ((args) => {
    try { return { status: 0, stdout: execFileSync(gitExecutable(), args, { cwd: repositoryRoot, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 }), stderr: "" }; }
    catch (error) { return { status: error.status ?? 1, stdout: error.stdout ?? "", stderr: error.stderr ?? "" }; }
  });
  const head = run(["rev-parse", "HEAD"]);
  if (head.status !== 0) return null;
  const commitSha = head.stdout.trim();
  const parents = run(["rev-list", "--parents", "-n", "1", commitSha]);
  if (parents.status !== 0) return commitSha;
  const parentShas = parents.stdout.trim().split(/\s+/).slice(1);
  const actual = run(["diff-tree", "--no-renames", "--no-commit-id", "--name-only", "-z", "-r", "--root", commitSha]);
  if (actual.status !== 0) return commitSha;
  const actualFiles = sortedUnique(actual.stdout.split("\0"));
  const tree = run(["rev-parse", `${commitSha}^{tree}`]);
  if (tree.status !== 0) return commitSha;
  if (parentShas.length === 1 && actualFiles.length) {
    const message = run(["show", "-s", "--format=%B", commitSha]);
    if (message.status !== 0) throw new Error("PUBLISH_ATTRIBUTION_UNVERIFIED: cannot inspect commit message during post-commit recovery.");
    const trailers = [...message.stdout.matchAll(/^CleanMyMap-Attribution-Intent: ([0-9a-f-]{36})\s*$/gim)].map((match) => match[1]);
    let intentIds = trailers.length === 1 ? trailers : null;
    if (intentIds === null) {
      const intentsRoot = path.join(attributionRegistry(repositoryRoot), "intents");
      let intentNames = [];
      try { intentNames = fs.readdirSync(intentsRoot).filter((name) => /^[0-9a-f-]{36}\.json$/i.test(name)); }
      catch (error) { if (error?.code !== "ENOENT") throw error; }
      intentIds = intentNames.map((name) => name.slice(0, -5));
    }
    const candidates = intentIds.map((intentId) => readCommitAttributionIntent({ repositoryRoot, intentId })).filter((intent) => intent
      && intent.parentShas?.length === parentShas.length && JSON.stringify(intent.parentShas) === JSON.stringify(parentShas)
      && intent.treeSha === tree.stdout.trim().toLowerCase() && JSON.stringify(intent.files) === JSON.stringify(actualFiles)
      && /^[0-9a-f]{64}$/i.test(intent.patchSha256 ?? ""));
    const matching = [];
    if (candidates.length) {
      const actualPatchSha256 = injectedRunner
        ? commitPatchHash({ repositoryRoot, parentSha: parentShas[0], treeSha: tree.stdout.trim(), runGitCommand: run })
        : commitPatchHash({ repositoryRoot, parentSha: parentShas[0], treeSha: tree.stdout.trim() });
      for (const intent of candidates) if (intent.patchSha256 === actualPatchSha256) matching.push(intent.intentId);
    }
    if (matching.length === 1) {
      const intent = readCommitAttributionIntent({ repositoryRoot, intentId: matching[0] });
      assertCommitIntentTrailer({ repositoryRoot, commitSha, intentId: intent.intentId, runGitCommand: run });
      finalizeCommitAttributionInternal({ repositoryRoot, commitSha, parentSha: parentShas[0], parentShas, treeSha: tree.stdout.trim(), files: actualFiles, intentId: intent.intentId, evidence: intent.evidence, trustedPatchSha256: candidates.length ? candidates.find((candidate) => candidate.intentId === intent.intentId)?.patchSha256 : undefined });
    }
  }
  // Without one unique matching pre-commit intent, recovery records no attribution.
  return commitSha;
}

export function readPublicationQueue({ repositoryRoot = process.cwd() } = {}) {
  let entries;
  try { entries = fs.readdirSync(attributionRegistry(repositoryRoot)); }
  catch (error) { if (error?.code === "ENOENT") return []; throw error; }
  return entries.filter((name) => /^commit-[0-9a-f]{40,64}\.json$/i.test(name)).map((name) => JSON.parse(fs.readFileSync(path.join(attributionRegistry(repositoryRoot), name), "utf8")));
}

function runGitResult(repositoryRoot, args) {
  try { return { status: 0, stdout: execFileSync(gitExecutable(), args, { cwd: repositoryRoot, encoding: "utf8", maxBuffer: 256 * 1024 * 1024, stdio: ["ignore", "pipe", "pipe"] }), stderr: "" }; }
  catch (error) { return { status: error.status ?? 1, stdout: error.stdout ?? "", stderr: error.stderr ?? "" }; }
}

function commitGitFacts({ repositoryRoot, commitSha, runGitCommand = (args) => runGitResult(repositoryRoot, args) }) {
  const identity = runGitCommand(["show", "-s", "--format=%H%x00%P%x00%T%x00%an%x00%ae%x00%cn%x00%ce%x00%aI%x00%cI", commitSha]);
  if (identity.status !== 0) throw new Error(`PUBLISH_PROVENANCE_UNVERIFIED: cannot inspect commit ${commitSha}.`);
  const [sha, parentText, treeSha, authorName, authorEmail, committerName, committerEmail, authoredAt, committedAt] = identity.stdout.trimEnd().split("\0");
  if (sha !== commitSha || !treeSha) throw new Error(`PUBLISH_PROVENANCE_UNVERIFIED: incomplete Git identity for ${commitSha}.`);
  const parents = parentText ? parentText.split(" ") : [];
  const paths = parents.length > 0
    ? runGitCommand(["diff", "--name-only", "--no-renames", "-z", parents[0], commitSha, "--"])
    : runGitCommand(["diff-tree", "--no-renames", "--no-commit-id", "--name-only", "-z", "-r", "--root", commitSha, "--"]);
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

export function verifyPublishedCommitAttributions({ remoteSha, candidateSha, runGitCommand = (args) => runGitResult(repositoryRoot, args), repositoryRoot = process.cwd() }) {
  if (remoteSha && candidateSha && remoteSha !== candidateSha) {
    const ancestor = runGitCommand(["merge-base", "--is-ancestor", remoteSha, candidateSha]);
    if (ancestor.status !== 0) {
      throw new Error(`REMOTE_ATTRIBUTION_BASE_MISMATCH: ${candidateSha} does not descend from ${remoteSha}.`);
    }
  }
  const commitsResult = runGitCommand(["rev-list", "--reverse", "--parents", `${remoteSha}..${candidateSha}`]);
  if (commitsResult.status !== 0) throw new Error("PUBLISH_ATTRIBUTION_UNVERIFIED: cannot enumerate the commits being published.");

  const commits = commitsResult.stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean).map((line) => {
    const [sha, ...parents] = line.split(/\s+/);
    const message = runGitCommand(["show", "-s", "--format=%B", sha]);
    if (message.status !== 0) throw new Error(`PUBLISH_ATTRIBUTION_UNVERIFIED: cannot inspect commit message for ${sha}.`);
    return {
      sha,
      parents,
      remoteIntentTrailers: [...message.stdout.matchAll(/^CleanMyMap-Remote-Intent\s*:/gim)],
      remoteCandidateTrailers: [...message.stdout.matchAll(/^CleanMyMap-Remote-Intent-Commit\s*:/gim)],
      localIntentTrailers: [...message.stdout.matchAll(/^CleanMyMap-Attribution-Intent\s*:/gim)],
    };
  });

  const rangeSet = new Set(commits.map((commit) => commit.sha));
  const childrenByParent = new Map();
  const remoteIntents = new Map();
  const remoteCandidates = new Map();
  for (const commit of commits) {
    for (const parentSha of commit.parents) {
      const children = childrenByParent.get(parentSha) ?? [];
      children.push(commit.sha);
      childrenByParent.set(parentSha, children);
    }
    if (commit.remoteIntentTrailers.length > 0 && commit.remoteCandidateTrailers.length === 0) {
      if (commit.remoteIntentTrailers.length !== 1 || commit.localIntentTrailers.length !== 0) {
        throw new Error(`REMOTE_ATTRIBUTION_TRAILER_MISMATCH: ${commit.sha} has ambiguous or malformed remote intent trailers.`);
      }
      if (commit.parents.length !== 1) {
        throw new Error(`REMOTE_ATTRIBUTION_INCOMPLETE_INTENT_PAIR: ${commit.sha} must have one parent.`);
      }
      remoteIntents.set(commit.sha, commit);
    } else if (commit.remoteCandidateTrailers.length > 0) {
      if (commit.remoteIntentTrailers.length !== 0) {
        throw new Error(`REMOTE_ATTRIBUTION_TRAILER_MISMATCH: ${commit.sha} has ambiguous remote trailers.`);
      }
      if (commit.remoteCandidateTrailers.length !== 1 || commit.localIntentTrailers.length !== 0) {
        throw new Error(`REMOTE_ATTRIBUTION_INCOMPLETE_INTENT_PAIR: ${commit.sha} has ambiguous or malformed remote candidate trailers.`);
      }
      remoteCandidates.set(commit.sha, commit);
    } else if (commit.localIntentTrailers.length > 1) {
      throw new Error(`PUBLISH_ATTRIBUTION_INTENT_INVALID: ${commit.sha} has ambiguous local intent trailers.`);
    }
  }

  for (const [intentSha] of remoteIntents) {
    const children = childrenByParent.get(intentSha) ?? [];
    if (children.length !== 1 || !remoteCandidates.has(children[0])) {
      throw new Error(`REMOTE_ATTRIBUTION_INCOMPLETE_INTENT_PAIR: ${intentSha} is not paired with one unambiguous remote candidate.`);
    }
  }

  const verifiedRemoteBySha = new Map();
  const pairedIntents = new Set();
  for (const [candSha] of remoteCandidates) {
    const remoteCandidate = verifyRemoteAttributedCommit({ repositoryRoot, commitSha: candSha });
    if (!remoteIntents.has(remoteCandidate.parentSha) || pairedIntents.has(remoteCandidate.parentSha)) {
      throw new Error(`REMOTE_ATTRIBUTION_INCOMPLETE_INTENT_PAIR: ${candSha} references an unverified or duplicate remote intent.`);
    }
    if (!rangeSet.has(remoteCandidate.baseSha) && remoteCandidate.baseSha !== remoteSha) {
      const baseAncestor = runGitCommand(["merge-base", "--is-ancestor", remoteCandidate.baseSha, remoteSha]);
      if (baseAncestor.status !== 0) {
        throw new Error(`REMOTE_ATTRIBUTION_BASE_MISMATCH: ${candSha} does not continue the attributed range from ${remoteSha}.`);
      }
    }
    pairedIntents.add(remoteCandidate.parentSha);
    verifiedRemoteBySha.set(candSha, remoteCandidate);
  }

  const inventory = [];
  for (const commit of commits) {
    if (remoteIntents.has(commit.sha)) continue;
    const remoteCandidate = verifiedRemoteBySha.get(commit.sha);
    if (remoteCandidate) {
      inventory.push({
        commitSha: commit.sha,
        parents: [remoteCandidate.parentSha],
        treeSha: remoteCandidate.treeSha,
        changedPaths: remoteCandidate.files,
        attested: true,
        attribution: "remote-parent-intent",
        evidence: remoteCandidate.evidence,
      });
      continue;
    }
    const facts = commitGitFacts({ repositoryRoot, commitSha: commit.sha, runGitCommand });
    const attestation = verifyCommitAttestation({ repositoryRoot, facts, runGitCommand });
    let provenanceRecorded = false;
    try { recordCommitProvenance({ repositoryRoot, commitSha: commit.sha, runGitCommand }); provenanceRecorded = true; }
    catch { /* Commit attestation is mandatory; the secondary provenance projection is optional. */ }
    inventory.push({ ...facts, lotOwner: facts.author, attested: true, patchSha256: attestation.patchSha256, provenanceRecorded });
  }
  return inventory;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const range = process.argv.find((argument) => argument.startsWith("--verify-range="))?.slice("--verify-range=".length);
  if (range) {
    const [remoteSha, candidateSha, ...extra] = range.split("..");
    if (!remoteSha || !candidateSha || extra.length) throw new Error("PUBLISH_ATTRIBUTION_RANGE_INVALID: expected <base>..<candidate>.");
    verifyPublishedCommitAttributions({ remoteSha, candidateSha });
    console.log(`PUBLISH_ATTRIBUTION_VERIFIED: ${range}`);
  }
}
