#!/usr/bin/env node

import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { gitExecutable } from "./git-executable.mjs";
import { computeCoverageEnvironmentFingerprint } from "../checks/coverage-evidence.mjs";
import { isInstrumentableCoveragePath } from "../checks/coverage-policy.mjs";

const SHA = /^[0-9a-f]{40}$/i;
const PROOF_VERSION = 1;

function git(repositoryRoot, args) {
  return execFileSync(gitExecutable(), args, {
    cwd: repositoryRoot,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function filesChanged(repositoryRoot, baseSha, candidateSha) {
  return [...new Set(git(repositoryRoot, ["diff", "--name-only", "-z", baseSha, candidateSha, "--"]).split("\0").filter(Boolean))]
    .sort((a, b) => a.localeCompare(b, "en"));
}

function treeSha(repositoryRoot, candidateSha) {
  return git(repositoryRoot, ["rev-parse", `${candidateSha}^{tree}`]);
}

function proofRoot(repositoryRoot) {
  const commonDir = path.resolve(repositoryRoot, git(repositoryRoot, ["rev-parse", "--path-format=absolute", "--git-common-dir"]));
  return path.join(commonDir, "cleanmymap-behavioral-proofs");
}

function proofPath(repositoryRoot, candidateSha, baseSha) {
  if (!SHA.test(candidateSha) || !SHA.test(baseSha)) throw new Error("BEHAVIORAL_PROOF_REFS_INVALID");
  return path.join(proofRoot(repositoryRoot), candidateSha.toLowerCase(), `${baseSha.toLowerCase()}-web.json`);
}

function hash(value) {
  return createHash("sha256").update(value).digest("hex");
}

function expectedRelatedRuntimeFiles(repositoryRoot, baseSha, candidateSha) {
  return filesChanged(repositoryRoot, baseSha, candidateSha)
    .filter((file) => file.startsWith("apps/web/") && !file.startsWith("apps/web/supabase/"))
    .map((file) => file.replace(/^apps\/web\//, ""))
    .filter((file) => isInstrumentableCoveragePath(file, { scope: "web" }))
    .filter((file) => {
      try { git(repositoryRoot, ["cat-file", "-e", `${candidateSha}:apps/web/${file}`]); return true; }
      catch { return false; }
    })
    .sort((a, b) => a.localeCompare(b, "en"));
}

function makePayload({ repositoryRoot, candidateSha, baseSha, method, testManifest }) {
  if (!SHA.test(candidateSha) || !SHA.test(baseSha)) throw new Error("BEHAVIORAL_PROOF_REFS_INVALID");
  if (!new Set(["vitest-related", "vitest-full"]).has(method)) throw new Error("BEHAVIORAL_PROOF_METHOD_INVALID");
  if (testManifest?.success !== true || testManifest.candidateSha !== candidateSha || testManifest.baseSha !== baseSha
    || !Number.isInteger(testManifest.testCount) || testManifest.testCount < 1
    || !Array.isArray(testManifest.testFiles) || testManifest.testFiles.length < 1
    || !testManifest.execution || testManifest.execution.status !== "PASS" || testManifest.execution.exitCode !== 0
    || !Number.isFinite(testManifest.execution.elapsedMs) || testManifest.execution.elapsedMs <= 0
    || !/^[0-9a-f]{64}$/i.test(testManifest.execution.reportSha256 ?? "")
    || !/^[0-9a-f]{40}$/i.test(testManifest.execution.candidateTreeSha ?? "")
    || !Array.isArray(testManifest.execution.args) || !testManifest.execution.args.includes("--run")
    || !String(testManifest.execution.args[0] ?? "").replaceAll("\\", "/").endsWith("node_modules/vitest/vitest.mjs")
    || testManifest.execution.cwd !== "apps/web" || testManifest.execution.command !== "node"
    || !Array.isArray(testManifest.execution.selectedRuntimeFiles)
    || !/^[0-9a-f]{64}$/i.test(testManifest.execution.environmentFingerprint ?? "")) {
    throw new Error("BEHAVIORAL_PROOF_TEST_MANIFEST_INVALID");
  }
  const candidateTreeSha = treeSha(repositoryRoot, candidateSha);
  const executionFiles = [...new Set(testManifest.execution.selectedRuntimeFiles)].sort((a, b) => a.localeCompare(b, "en"));
  if (testManifest.execution.candidateTreeSha !== candidateTreeSha
    || testManifest.execution.environmentFingerprint !== computeCoverageEnvironmentFingerprint({ environment: { ...process.env, CI: "true" } })) {
    throw new Error("BEHAVIORAL_PROOF_EXECUTION_CONTEXT_MISMATCH");
  }
  if (method === "vitest-related") {
    const expectedRuntimeFiles = expectedRelatedRuntimeFiles(repositoryRoot, baseSha, candidateSha);
    const expectedFiles = expectedRuntimeFiles.map((file) => `apps/web/${file}`);
    if (JSON.stringify(executionFiles) !== JSON.stringify(expectedFiles)
      || !testManifest.execution.args.includes("related")
      || expectedRuntimeFiles.some((file) => !testManifest.execution.args.includes(file))) {
      throw new Error("BEHAVIORAL_PROOF_EXECUTED_SCOPE_MISMATCH");
    }
  } else if (method === "vitest-full") {
    if (executionFiles.length !== 0 || !testManifest.execution.args.includes("run")) throw new Error("BEHAVIORAL_PROOF_EXECUTED_SCOPE_MISMATCH");
  }
  const testFiles = testManifest.testFiles.map((entry) => {
    const file = String(entry.path ?? "").replaceAll("\\", "/");
    if (!/^apps\/web\/src\/.*\.test\.tsx?$/i.test(file) || !/^[0-9a-f]{64}$/i.test(entry.sha256 ?? "")) {
      throw new Error(`BEHAVIORAL_PROOF_TEST_FILE_INVALID: ${file || "<missing>"}`);
    }
    const content = execFileSync(gitExecutable(), ["show", `${candidateSha}:${file}`], {
      cwd: repositoryRoot,
      env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
      encoding: "buffer",
      stdio: ["ignore", "pipe", "pipe"],
    });
    if (hash(content) !== entry.sha256.toLowerCase()) throw new Error(`BEHAVIORAL_PROOF_TEST_SOURCE_MISMATCH: ${file}`);
    return { path: file, sha256: entry.sha256.toLowerCase() };
  }).sort((a, b) => a.path.localeCompare(b.path, "en"));
  if (new Set(testFiles.map(({ path: file }) => file)).size !== testFiles.length) throw new Error("BEHAVIORAL_PROOF_TEST_FILES_DUPLICATE");
  const changedFiles = filesChanged(repositoryRoot, baseSha, candidateSha);
  const ancestor = execFileSync(gitExecutable(), ["merge-base", "--is-ancestor", baseSha, candidateSha], {
    cwd: repositoryRoot,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" },
    stdio: "ignore",
  });
  void ancestor;
  return {
    schemaVersion: PROOF_VERSION,
    kind: "cleanmymap-behavioral-validation-proof",
    scope: "web",
    candidateSha: candidateSha.toLowerCase(),
    candidateTreeSha: treeSha(repositoryRoot, candidateSha),
    baseSha: baseSha.toLowerCase(),
    changedFiles,
    method,
    execution: {
      status: testManifest.execution.status,
      exitCode: testManifest.execution.exitCode,
      elapsedMs: testManifest.execution.elapsedMs,
      reportSha256: testManifest.execution.reportSha256.toLowerCase(),
      command: testManifest.execution.command,
      args: [...testManifest.execution.args],
      cwd: testManifest.execution.cwd,
      candidateTreeSha: candidateTreeSha,
      selectedRuntimeFiles: executionFiles,
      environmentFingerprint: testManifest.execution.environmentFingerprint.toLowerCase(),
      runtime: { node: process.version, platform: process.platform, arch: process.arch },
    },
    testCount: testManifest.testCount,
    testFiles,
    successful: true,
    runtime: { node: process.version, platform: process.platform, arch: process.arch },
  };
}

export function writeBehavioralValidationProof({ repositoryRoot = process.cwd(), candidateSha, baseSha, method, testManifest } = {}) {
  const payload = makePayload({ repositoryRoot, candidateSha, baseSha, method, testManifest });
  const proof = { ...payload, proofSha256: hash(JSON.stringify(payload)), recordedAt: new Date().toISOString() };
  const target = proofPath(repositoryRoot, candidateSha, baseSha);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const temporary = `${target}.${process.pid}.${cryptoRandomId()}.tmp`;
  try {
    fs.writeFileSync(temporary, `${JSON.stringify(proof, null, 2)}\n`, { flag: "wx", mode: 0o600 });
    fs.renameSync(temporary, target);
  } finally {
    try { fs.unlinkSync(temporary); } catch { /* atomic rename already consumed it */ }
  }
  return proof;
}

function cryptoRandomId() {
  return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

export function verifyBehavioralValidationProof({ repositoryRoot = process.cwd(), candidateSha, baseSha } = {}) {
  try {
    const proof = JSON.parse(fs.readFileSync(proofPath(repositoryRoot, candidateSha, baseSha), "utf8"));
    const { proofSha256, recordedAt, ...payload } = proof;
    const expected = makePayload({
      repositoryRoot,
      candidateSha,
      baseSha,
      method: proof.method,
      testManifest: {
        success: proof.successful,
        candidateSha: proof.candidateSha,
        baseSha: proof.baseSha,
        testCount: proof.testCount,
        testFiles: proof.testFiles,
        execution: proof.execution,
      },
    });
    if (JSON.stringify(payload) !== JSON.stringify(expected)
      || proof.proofSha256 !== hash(JSON.stringify(payload))
      || !Number.isFinite(Date.parse(recordedAt))) return { verified: false, reason: "PROOF_CONTENT_MISMATCH" };
    return { verified: true, proof };
  } catch (error) {
    return { verified: false, reason: error instanceof Error ? error.message : String(error) };
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  const candidateSha = process.argv.find((arg) => arg.startsWith("--candidate-ref="))?.slice("--candidate-ref=".length);
  const baseSha = process.argv.find((arg) => arg.startsWith("--base-ref="))?.slice("--base-ref=".length);
  const repositoryRoot = process.env.CMM_CANONICAL_REPO_ROOT || process.cwd();
  const result = verifyBehavioralValidationProof({ repositoryRoot, candidateSha, baseSha });
  console.log(result.verified ? `BEHAVIORAL_PROOF: PASS candidate=${candidateSha} base=${baseSha}` : `BEHAVIORAL_PROOF: MISS reason=${result.reason}`);
  if (!result.verified) process.exitCode = 1;
}
