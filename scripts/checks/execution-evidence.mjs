#!/usr/bin/env node

import { createHash, randomUUID } from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gitExecutable } from "../ci/git-executable.mjs";
import { resolvePathWithinRoot } from "../ci/safe-paths.mjs";

const SHA = /^[0-9a-f]{40}$/i;
const DIGEST = /^[0-9a-f]{64}$/i;
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const validArgv = (argv) => Array.isArray(argv) && argv.length > 0 && typeof argv[0] === "string" && argv[0].length > 0
  && Array.from(argv).every((arg) => typeof arg === "string" && !arg.includes("\0"));

function sameExecutionArgv(left, right) {
  return validArgv(left) && validArgv(right) && left.length === right.length
    && left.every((arg, index) => arg === right[index]);
}

function git(root, args) {
  return execFileSync(gitExecutable(), args, {
    cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
  }).trim();
}

function cleanIdentity(root) {
  const changes = git(root, ["status", "--porcelain", "--untracked-files=normal"]);
  if (changes) {
    throw new Error(`Execution evidence requires a clean candidate checkout: ${changes}`);
  }
  const candidateSha = git(root, ["rev-parse", "HEAD"]);
  const candidateTreeSha = git(root, ["rev-parse", "HEAD^{tree}"]);
  if (!SHA.test(candidateSha) || !SHA.test(candidateTreeSha)) throw new Error("Invalid candidate identity.");
  return { candidateSha, candidateTreeSha };
}

// The execution record is written only after the child has terminated. Output
// files are separate, hashed evidence and the command is executed without a shell.
export function runWithExecutionEvidence({ repositoryRoot, artifactPath, argv }) {
  if (!validArgv(argv)) {
    throw new Error("An executable and its arguments are required.");
  }
  const target = resolvePathWithinRoot(repositoryRoot, artifactPath, { label: "execution evidence" });
  if (!target.toLowerCase().endsWith(".json")) throw new Error("Execution evidence must be JSON.");
  const identity = cleanIdentity(repositoryRoot);
  const environment = { ...process.env };
  // A nested Node test runner otherwise skips files when invoked from node:test.
  delete environment.NODE_TEST_CONTEXT;
  const child = spawnSync(argv[0], argv.slice(1), {
    cwd: repositoryRoot, env: environment, shell: false, timeout: 120_000, maxBuffer: 4 * 1024 * 1024,
  });
  if (child.error) throw child.error;
  const after = cleanIdentity(repositoryRoot);
  if (after.candidateSha !== identity.candidateSha || after.candidateTreeSha !== identity.candidateTreeSha) {
    throw new Error("Candidate changed during execution.");
  }
  const stdout = child.stdout ?? Buffer.alloc(0);
  const stderr = child.stderr ?? Buffer.alloc(0);
  const result = {
    schema: "COMMAND_EXECUTION_V1", executionId: randomUUID(), ...identity,
    argv, status: child.status === 0 && !child.signal ? "PASS" : "FAIL",
    exitCode: child.status, signal: child.signal ?? null,
    stdoutSha256: digest(stdout), stderrSha256: digest(stderr),
  };
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(`${target}.stdout`, stdout, { flag: "wx" });
  fs.writeFileSync(`${target}.stderr`, stderr, { flag: "wx" });
  fs.writeFileSync(target, JSON.stringify(result, null, 2), { flag: "wx" });
  return { ...result, artifactSha256: digest(fs.readFileSync(target)) };
}

export function verifyExecutionEvidence(repositoryRoot, record, expectedCandidateSha, { expectedStatus = "PASS", expectedArgv, gitRepositoryRoot = repositoryRoot } = {}) {
  try {
    // V1 artifacts already contain argv. Older references without argv are usable
    // only when the caller independently supplies the expected argument vector.
    const argv = expectedArgv === undefined ? record?.argv : expectedArgv;
    if (!SHA.test(String(expectedCandidateSha ?? "")) || !DIGEST.test(String(record?.artifactSha256 ?? ""))
      || !validArgv(argv) || (record?.argv !== undefined && !sameExecutionArgv(record.argv, argv))) return false;
    const target = resolvePathWithinRoot(repositoryRoot, record.artifactPath, { label: "execution evidence" });
    if (!target.toLowerCase().endsWith(".json")) return false;
    const bytes = fs.readFileSync(target);
    if (digest(bytes) !== record.artifactSha256.toLowerCase()) return false;
    const proof = JSON.parse(bytes.toString("utf8"));
    if (proof.schema !== "COMMAND_EXECUTION_V1" || typeof proof.executionId !== "string" || !proof.executionId
      || !SHA.test(String(proof.candidateSha ?? "")) || proof.candidateSha.toLowerCase() !== expectedCandidateSha.toLowerCase()
      || !SHA.test(String(proof.candidateTreeSha ?? "")) || !["PASS", "FAIL"].includes(expectedStatus)
      || proof.status !== expectedStatus || !Number.isInteger(proof.exitCode)
      || (expectedStatus === "PASS" ? proof.exitCode !== 0 : proof.exitCode === 0)
      || proof.signal !== null || !sameExecutionArgv(proof.argv, argv)) return false;
    if (git(gitRepositoryRoot, ["rev-parse", "--verify", `${expectedCandidateSha}^{tree}`]).toLowerCase()
      !== proof.candidateTreeSha.toLowerCase()) return false;
    for (const stream of ["stdout", "stderr"]) {
      const expected = proof[`${stream}Sha256`];
      if (!DIGEST.test(String(expected ?? ""))) return false;
      const streamPath = resolvePathWithinRoot(repositoryRoot, `${record.artifactPath}.${stream}`, { label: "execution output" });
      if (digest(fs.readFileSync(streamPath)) !== expected.toLowerCase()) return false;
    }
    return true;
  } catch {
    return false;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv[2] === "--verify") {
    const [artifactPath, shaFlag, candidateSha, digestFlag, artifactSha256, argvFlag, argvJson] = process.argv.slice(3);
    if (shaFlag !== "--sha" || digestFlag !== "--digest" || argvFlag !== "--argv-json" || process.argv.length !== 10) {
      throw new Error("Usage: node scripts/checks/execution-evidence.mjs --verify <path> --sha <sha> --digest <sha256> --argv-json <json-array>");
    }
    const verified = verifyExecutionEvidence(process.cwd(), { artifactPath, artifactSha256 }, candidateSha, { expectedArgv: JSON.parse(argvJson) });
    process.stdout.write(JSON.stringify({ verified }) + "\n");
    if (!verified) process.exitCode = 1;
  } else {
    const separator = process.argv.indexOf("--");
    if (process.argv[2] !== "--artifact" || separator !== 4) {
      throw new Error("Usage: node scripts/checks/execution-evidence.mjs --artifact <path> -- <executable> [args...]");
    }
    const result = runWithExecutionEvidence({ repositoryRoot: process.cwd(), artifactPath: process.argv[3], argv: process.argv.slice(5) });
    process.stdout.write(JSON.stringify(result) + "\n");
    if (result.status !== "PASS") process.exitCode = 1;
  }
}
