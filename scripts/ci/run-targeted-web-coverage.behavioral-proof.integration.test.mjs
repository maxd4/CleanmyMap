import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import { computeCoverageEnvironmentFingerprint } from "../checks/coverage-evidence.mjs";
import { verifyBehavioralValidationProof } from "./behavioral-validation-proof.mjs";
import { buildVitestArguments } from "./targeted-web-coverage-command.mjs";
import { runTargetedWebCoverage } from "./run-targeted-web-coverage.mjs";

function git(root, args, options = {}) {
  return execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], ...options }).trim();
}

function createCandidate(root) {
  git(root, ["init", "--initial-branch=main", "--quiet"]);
  git(root, ["config", "user.name", "Behavior proof fixture"]);
  git(root, ["config", "user.email", "behavior-proof@example.invalid"]);
  fs.mkdirSync(path.join(root, "apps/web/src/lib"), { recursive: true });
  fs.mkdirSync(path.join(root, "apps/web/coverage"), { recursive: true });
  fs.writeFileSync(path.join(root, "apps/web/src/lib/sample.ts"), "export const result = 0;\n");
  fs.writeFileSync(path.join(root, "apps/web/src/lib/sample.test.ts"), [
    'import { expect, it } from "vitest";',
    'import { result } from "./sample.ts";',
    'it("runs the candidate behavior", () => expect(result).toBe(1));',
    "",
  ].join("\n"));
  git(root, ["add", "--", "apps/web/src/lib/sample.ts", "apps/web/src/lib/sample.test.ts"]);
  git(root, ["commit", "--quiet", "-m", "behavior proof base"]);
  const baseSha = git(root, ["rev-parse", "HEAD"]);
  fs.writeFileSync(path.join(root, "apps/web/src/lib/sample.ts"), "export const result = 1;\n");
  git(root, ["add", "--", "apps/web/src/lib/sample.ts"]);
  git(root, ["commit", "--quiet", "-m", "behavior proof candidate"]);
  return { baseSha, candidateSha: git(root, ["rev-parse", "HEAD"]) };
}

test("runner produces an execution-bound proof that its consumer reuses without a second Vitest run", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cmm-behavior-proof-integration-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const { baseSha, candidateSha } = createCandidate(root);
  const modulesTarget = path.resolve("node_modules");
  fs.symlinkSync(modulesTarget, path.join(root, "node_modules"), "junction");
  const runtimePath = "src/lib/sample.ts";
  const testPath = "apps/web/src/lib/sample.test.ts";
  const reportPath = path.join(root, "apps/web/coverage/coverage-related-results.json");
  const vitestCli = path.join(modulesTarget, "vitest/vitest.mjs");
  let vitestRuns = 0;

  const runVitest = ({ fullSuite, files, candidateSha: executedCandidateSha, coverageEnabled }) => {
    vitestRuns += 1;
    const args = buildVitestArguments({ fullSuite, files, coverage: coverageEnabled });
    const commandArgs = [vitestCli, ...args.slice(1)];
    const started = performance.now();
    const startedAt = Date.now();
    const result = spawnSync(process.execPath, commandArgs, {
      cwd: path.join(root, "apps/web"),
      encoding: "utf8",
      env: { ...process.env, CI: "true" },
      timeout: 60_000,
      windowsHide: true,
    });
    const elapsedMs = performance.now() - started;
    const exitCode = result.status ?? 1;
    const status = exitCode === 0 ? "PASS" : "FAIL";
    return {
      reportPath,
      startedAt,
      elapsedMs,
      exitCode,
      status,
      launchFailed: result.error !== undefined,
      telemetry: null,
      priorReportStats: new Map([[reportPath, null]]),
      execution: {
        status,
        exitCode,
        elapsedMs,
        command: "node",
        args: commandArgs,
        cwd: "apps/web",
        candidateTreeSha: git(root, ["rev-parse", `${executedCandidateSha}^{tree}`]),
        selectedRuntimeFiles: fullSuite ? [] : files.map((file) => `apps/web/${file}`).sort(),
        environmentFingerprint: computeCoverageEnvironmentFingerprint({ environment: { ...process.env, CI: "true" } }),
      },
    };
  };
  const dependencies = {
    coveragePolicy: { suspension: { active: true } },
    gitText: (args) => git(root, args),
    blobHash: (sha, file) => requireGitBlobHash(root, sha, file),
    getCandidateDiffFiles: () => ["apps/web/src/lib/sample.ts"],
    getCumulativeGitDiffStats: () => ({ added: 1, deleted: 1, total: 2, binaryFiles: 0, generatedOrLockfiles: 0 }),
    resolveRuntimeFiles: () => [runtimePath],
    runVitest,
    runCoveragePublicationGate: () => ({ status: "OBSERVE" }),
    readCoverageInsights: () => null,
    persistDiagnostic: () => null,
  };

  const first = await runTargetedWebCoverage({ root, argv: [`--base-ref=${baseSha}`], env: {}, dependencies });
  assert.equal(first.testExecution.status, "PASS");
  assert.equal(first.testManifest.execution.status, "PASS");
  const producedProof = verifyBehavioralValidationProof({ repositoryRoot: root, candidateSha, baseSha });
  assert.equal(producedProof.verified, true, producedProof.reason);
  assert.deepEqual(producedProof.proof.execution.selectedRuntimeFiles, ["apps/web/src/lib/sample.ts"]);
  assert.equal(producedProof.proof.execution.candidateTreeSha, git(root, ["rev-parse", `${candidateSha}^{tree}`]));

  const reused = await runTargetedWebCoverage({ root, argv: [`--base-ref=${baseSha}`], env: {}, dependencies });
  assert.equal(reused.testExecution.status, "PASS");
  assert.equal(reused.testExecution.reused, true);
  assert.equal(vitestRuns, 1, "the exact produced proof must bypass a redundant Vitest execution");
});

function requireGitBlobHash(root, sha, file) {
  const content = execFileSync("git", ["show", `${sha}:${file}`], { cwd: root, encoding: "buffer", stdio: ["ignore", "pipe", "pipe"] });
  return createHash("sha256").update(content).digest("hex");
}
