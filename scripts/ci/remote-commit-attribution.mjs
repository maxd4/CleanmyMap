import { execFileSync } from "node:child_process";
import { gitExecutable } from "./git-executable.mjs";

const HASH = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/i;
const PATH = /^[^\0]+$/;

function git(repositoryRoot, args) {
  try {
    return execFileSync(gitExecutable(), args, { cwd: repositoryRoot, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  } catch {
    throw new Error(`REMOTE_ATTRIBUTION_GIT_FAILED: ${args[0]}`);
  }
}

function pathsBetween(repositoryRoot, base, candidate) {
  return git(repositoryRoot, ["diff", "--name-only", "--no-renames", "-z", base, candidate, "--"])
    .split("\0").filter(Boolean).sort();
}

export function verifyRemoteAttributedCommit({ repositoryRoot = process.cwd(), commitSha } = {}) {
  if (!HASH.test(String(commitSha ?? ""))) throw new Error("REMOTE_ATTRIBUTION_SHA_INVALID");
  const parents = git(repositoryRoot, ["rev-list", "--parents", "-n", "1", commitSha]).split(/\s+/);
  if (parents.length !== 2) throw new Error("REMOTE_ATTRIBUTION_EXPECTED_INTENT_PARENT");
  const [candidateSha, intentSha] = parents;
  if (candidateSha !== commitSha) throw new Error("REMOTE_ATTRIBUTION_SHA_MISMATCH");

  const intentParents = git(repositoryRoot, ["rev-list", "--parents", "-n", "1", intentSha]).split(/\s+/);
  if (intentParents.length !== 2) throw new Error("REMOTE_ATTRIBUTION_INTENT_MUST_HAVE_ONE_PARENT");
  const baseSha = intentParents[1];
  const baseTree = git(repositoryRoot, ["rev-parse", `${baseSha}^{tree}`]);
  if (git(repositoryRoot, ["rev-parse", `${intentSha}^{tree}`]) !== baseTree) {
    throw new Error("REMOTE_ATTRIBUTION_INTENT_COMMIT_MUST_NOT_CHANGE_FILES");
  }

  const intentMessage = git(repositoryRoot, ["show", "-s", "--format=%B", intentSha]);
  const payloads = [...intentMessage.matchAll(/^CleanMyMap-Remote-Intent: ([A-Za-z0-9_-]+)\s*$/gim)];
  if (payloads.length !== 1) throw new Error("REMOTE_ATTRIBUTION_INTENT_MISSING");
  let intent;
  try {
    intent = JSON.parse(Buffer.from(payloads[0][1], "base64url").toString("utf8"));
  } catch {
    throw new Error("REMOTE_ATTRIBUTION_INTENT_INVALID");
  }
  const actualPaths = pathsBetween(repositoryRoot, baseSha, candidateSha);
  if (intent.schemaVersion !== 1 || intent.kind !== "remote-commit-attribution-intent"
    || intent.baseSha !== baseSha || intent.baseTreeSha !== baseTree
    || intent.treeSha !== git(repositoryRoot, ["rev-parse", `${candidateSha}^{tree}`])
    || !Array.isArray(intent.paths) || !intent.paths.length
    || intent.paths.some((file) => typeof file !== "string" || !PATH.test(file))
    || JSON.stringify([...new Set(intent.paths)].sort()) !== JSON.stringify(intent.paths)
    || JSON.stringify(intent.paths) !== JSON.stringify(actualPaths)
    || typeof intent.scope !== "string" || !intent.scope.trim()
    || !Array.isArray(intent.evidence) || intent.evidence.length === 0
    || intent.evidence.some((item) => !item || typeof item.kind !== "string" || !item.kind.trim()
      || !["PASS", "FAIL", "BLOCKED", "NOT_RUN"].includes(item.status)
      || typeof item.source !== "string" || !item.source.trim())) {
    throw new Error("REMOTE_ATTRIBUTION_INTENT_MISMATCH");
  }
  const candidateMessage = git(repositoryRoot, ["show", "-s", "--format=%B", candidateSha]);
  const references = [...candidateMessage.matchAll(/^CleanMyMap-Remote-Intent-Commit: ([0-9a-f]{40}(?:[0-9a-f]{24})?)\s*$/gim)];
  if (references.length !== 1 || references[0][1] !== intentSha) throw new Error("REMOTE_ATTRIBUTION_CANDIDATE_REFERENCE_MISMATCH");
  return { commitSha: candidateSha, parentSha: intentSha, baseSha, treeSha: intent.treeSha, files: actualPaths, scope: intent.scope, evidence: intent.evidence };
}

export function verifyRemoteAttributedRange({ repositoryRoot = process.cwd(), baseSha, candidateSha } = {}) {
  if (!HASH.test(String(baseSha ?? "")) || !HASH.test(String(candidateSha ?? ""))) throw new Error("REMOTE_ATTRIBUTION_RANGE_INVALID");
  const commits = git(repositoryRoot, ["rev-list", "--reverse", `${baseSha}..${candidateSha}`]).split(/\r?\n/).filter(Boolean);
  if (commits.length % 2 !== 0) throw new Error("REMOTE_ATTRIBUTION_INCOMPLETE_INTENT_PAIR");
  const verified = [];
  let expectedBase = baseSha;
  for (let index = 0; index < commits.length; index += 2) {
    const intentSha = commits[index];
    const intentParents = git(repositoryRoot, ["rev-list", "--parents", "-n", "1", intentSha]).split(/\s+/);
    if (intentParents.length !== 2 || intentParents[1] !== expectedBase) throw new Error("REMOTE_ATTRIBUTION_CONCURRENT_OR_UNATTRIBUTED_INTENT");
    const result = verifyRemoteAttributedCommit({ repositoryRoot, commitSha: commits[index + 1] });
    if (result.baseSha !== expectedBase || result.parentSha !== intentSha) throw new Error("REMOTE_ATTRIBUTION_BASE_MISMATCH");
    verified.push(result);
    expectedBase = result.commitSha;
  }
  return verified;
}
