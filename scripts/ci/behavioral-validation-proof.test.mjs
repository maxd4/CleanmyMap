import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { computeCoverageEnvironmentFingerprint } from "../checks/coverage-evidence.mjs";
import { gitExecutable } from "./git-executable.mjs";
import { verifyBehavioralValidationProof, writeBehavioralValidationProof } from "./behavioral-validation-proof.mjs";

function git(root, args) {
  return execFileSync(gitExecutable(), args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

function fixture() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-behavior-proof-"));
  const testFile = path.join(root, "apps/web/src/features/example.test.ts");
  fs.mkdirSync(path.dirname(testFile), { recursive: true });
  fs.writeFileSync(testFile, "export const testIdentity = true;\n");
  git(root, ["init", "--quiet"]);
  git(root, ["config", "user.name", "Proof Test"]);
  git(root, ["config", "user.email", "proof@example.invalid"]);
  git(root, ["add", "."]);
  git(root, ["commit", "--quiet", "-m", "base"]);
  const baseSha = git(root, ["rev-parse", "HEAD"]);
  const runtime = path.join(root, "apps/web/src/features/example.ts");
  fs.writeFileSync(runtime, "export const value = 1;\n");
  git(root, ["add", "."]);
  git(root, ["commit", "--quiet", "-m", "candidate"]);
  const candidateSha = git(root, ["rev-parse", "HEAD"]);
  const candidateTreeSha = git(root, ["rev-parse", `${candidateSha}^{tree}`]);
  const sha256 = createHash("sha256").update(fs.readFileSync(testFile)).digest("hex");
  const reportPath = path.join(root, "vitest-report.json");
  const report = {
    success: true, numTotalTests: 1, numPassedTests: 1, numFailedTests: 0,
    testResults: [{ name: testFile, status: "passed", assertionResults: [] }],
  };
  fs.writeFileSync(reportPath, JSON.stringify(report));
  const reportSha256 = createHash("sha256").update(fs.readFileSync(reportPath)).digest("hex");
  return {
    root,
    candidateSha,
    baseSha,
    reportPath,
    manifest: {
      success: true,
      candidateSha,
      baseSha,
      testCount: 1,
      testFiles: [{ path: "apps/web/src/features/example.test.ts", sha256 }],
      execution: {
        status: "PASS", exitCode: 0, elapsedMs: 100, reportSha256,
        command: "node", args: ["node_modules/vitest/vitest.mjs", "related", "src/features/example.ts", "--run"], cwd: "apps/web",
        candidateTreeSha, selectedRuntimeFiles: ["apps/web/src/features/example.ts"],
        environmentFingerprint: computeCoverageEnvironmentFingerprint({ environment: { ...process.env, CI: "true" } }),
      },
    },
  };
}

test("behavioral proof is reusable only for the exact candidate, base and test sources", (t) => {
  const candidate = fixture();
  t.after(() => fs.rmSync(candidate.root, { recursive: true, force: true }));
  writeBehavioralValidationProof({
    repositoryRoot: candidate.root,
    candidateSha: candidate.candidateSha,
    baseSha: candidate.baseSha,
    method: "vitest-related",
    testManifest: candidate.manifest,
    reportPath: candidate.reportPath,
  });
  const verification = verifyBehavioralValidationProof({
    repositoryRoot: candidate.root,
    candidateSha: candidate.candidateSha,
    baseSha: candidate.baseSha,
  });
  assert.equal(verification.verified, true, JSON.stringify(verification));
  assert.equal(verifyBehavioralValidationProof({
    repositoryRoot: candidate.root,
    candidateSha: "f".repeat(40),
    baseSha: candidate.baseSha,
  }).verified, false);
  const archivedReport = path.join(git(candidate.root, ["rev-parse", "--path-format=absolute", "--git-common-dir"]), "cleanmymap-behavioral-proofs", candidate.candidateSha, `${candidate.baseSha}-web.json.vitest-report.json`);
  fs.writeFileSync(archivedReport, "{}\n");
  assert.equal(verifyBehavioralValidationProof({ repositoryRoot: candidate.root, candidateSha: candidate.candidateSha, baseSha: candidate.baseSha }).verified, false);
  assert.throws(() => writeBehavioralValidationProof({
    repositoryRoot: candidate.root,
    candidateSha: candidate.candidateSha,
    baseSha: candidate.baseSha,
    method: "vitest-related",
    testManifest: {
      ...candidate.manifest,
      execution: { ...candidate.manifest.execution, selectedRuntimeFiles: [] },
    },
    reportPath: candidate.reportPath,
  }), /BEHAVIORAL_PROOF_EXECUTED_SCOPE_MISMATCH/);
  assert.equal(verifyBehavioralValidationProof({
    repositoryRoot: candidate.root,
    candidateSha: candidate.candidateSha,
    baseSha: "f".repeat(40),
  }).verified, false);
});

test("behavioral proof rejects modified test source and tampered manifests", (t) => {
  const candidate = fixture();
  t.after(() => fs.rmSync(candidate.root, { recursive: true, force: true }));
  const proof = writeBehavioralValidationProof({
    repositoryRoot: candidate.root,
    candidateSha: candidate.candidateSha,
    baseSha: candidate.baseSha,
    method: "vitest-full",
    testManifest: { ...candidate.manifest, execution: { ...candidate.manifest.execution, args: ["node_modules/vitest/vitest.mjs", "run", "--run"], selectedRuntimeFiles: [] } },
    reportPath: candidate.reportPath,
  });
  assert.equal(proof.successful, true);
  const proofFile = path.join(git(candidate.root, ["rev-parse", "--path-format=absolute", "--git-common-dir"]), "cleanmymap-behavioral-proofs", candidate.candidateSha, `${candidate.baseSha}-web.json`);
  const altered = JSON.parse(fs.readFileSync(proofFile, "utf8"));
  altered.testCount = 0;
  fs.writeFileSync(proofFile, JSON.stringify(altered));
  assert.equal(verifyBehavioralValidationProof({
    repositoryRoot: candidate.root,
    candidateSha: candidate.candidateSha,
    baseSha: candidate.baseSha,
  }).verified, false);
});
