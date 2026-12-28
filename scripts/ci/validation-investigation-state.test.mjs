import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

import {
  assessInvestigationRetry,
  createInvestigationSignatureId,
  isStateLockContention,
  recordInvestigationAttempts,
  reservePublicationAttempt,
  resolveInvestigationCandidateIdentity,
  VALIDATION_INVESTIGATION_RELATIVE_PATH,
} from "./validation-investigation-state.mjs";
import { CANDIDATE_FAMILIES, createCandidateMaterialization } from "./candidate-lifecycle.mjs";

const signature = { phase: "test", scenario: "route › loads", file: "e2e/route.spec.ts", line: 42, assertion: "Expected: 200", expected: "200", actual: "500", code: "ASSERTION", category: "assertion" };

test("Windows EPERM on an existing state lock is contention, while unrelated permission errors propagate", (t) => {
  const root = fixture(t);
  const lockFile = path.join(root, "artifacts", "validation", "investigation-state.json.lock");
  mkdirSync(path.dirname(lockFile), { recursive: true });
  writeFileSync(lockFile, JSON.stringify({ pid: process.pid }));
  assert.equal(isStateLockContention(Object.assign(new Error("operation not permitted"), { code: "EPERM" }), lockFile), true);
  rmSync(lockFile);
  assert.equal(isStateLockContention(Object.assign(new Error("operation not permitted"), { code: "EPERM" }), lockFile), false);
  assert.equal(isStateLockContention(Object.assign(new Error("file exists"), { code: "EEXIST" }), lockFile), true);
});

test("publication budget persists across processes, base advances, and technical candidate changes without resetting", (t) => {
  const root = fixture(t);
  const moduleUrl = new URL("./validation-investigation-state.mjs", import.meta.url).href;
  const run = (candidate, base, limit, technicalCandidate = "") => {
    const code = `import { reservePublicationAttempt } from ${JSON.stringify(moduleUrl)};
      console.log(JSON.stringify(reservePublicationAttempt({ repositoryRoot: process.env.CMM_TEST_ROOT,
        candidateSha: process.env.CMM_TEST_CANDIDATE, baseSha: process.env.CMM_TEST_BASE, maxAttempts: Number(process.env.CMM_TEST_LIMIT),
        ...(process.env.CMM_TEST_TECH ? { technicalCandidateSha: process.env.CMM_TEST_TECH } : {}) })));`;
    return spawnSync(process.execPath, ["--input-type=module", "-e", code], { encoding: "utf8", env: {
      ...process.env, CMM_TEST_ROOT: root, CMM_TEST_CANDIDATE: candidate, CMM_TEST_BASE: base, CMM_TEST_LIMIT: String(limit), CMM_TEST_TECH: technicalCandidate,
    } });
  };
  assert.deepEqual(reservePublicationAttempt({ repositoryRoot: root, candidateSha: "task", baseSha: "base-1", maxAttempts: 2, technicalCandidateSha: "tech-1" }), { attempt: 1, limit: 2 });
  assert.deepEqual(JSON.parse(run("task", "base-2", 5, "tech-2").stdout), { attempt: 2, limit: 2 });
  const exhaustedSameBase = run("task", "base-2", 5, "tech-2");
  assert.notEqual(exhaustedSameBase.status, 0);
  assert.match(exhaustedSameBase.stderr, /PUBLISH_ATTEMPT_BUDGET_EXHAUSTED/);
  const exhaustedNewBase = run("task", "base-3", 2, "tech-3");
  assert.notEqual(exhaustedNewBase.status, 0);
  assert.match(exhaustedNewBase.stderr, /PUBLISH_ATTEMPT_BUDGET_EXHAUSTED/);
  assert.deepEqual(JSON.parse(run("new-task", "base-1", 2).stdout), { attempt: 1, limit: 2 });
  assert.throws(() => reservePublicationAttempt({ repositoryRoot: root, candidateSha: "", baseSha: "base", maxAttempts: 2 }), /IDENTITY_INVALID/);
});

function fixture(t) {
  const root = mkdtempSync(path.join(tmpdir(), "cmm-investigation-"));
  mkdirSync(path.join(root, "e2e"), { recursive: true });
  mkdirSync(path.join(root, "apps/web/src"), { recursive: true });
  writeFileSync(path.join(root, "e2e/route.spec.ts"), "test('route', () => {});\n");
  writeFileSync(path.join(root, "apps/web/src/page.tsx"), "export const status = 500;\n");
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

function recordFailure(root, signatureId, relevantFiles = ["e2e/route.spec.ts", "apps/web/src/page.tsx"]) {
  return recordInvestigationAttempts({
    repositoryRoot: root,
    candidateIdentity: { sha: "a".repeat(40), treeSha: "b".repeat(40), scope: "WORKTREE_LIVE" },
    failures: [{ signatureId, signature }],
    relevantFiles,
    result: "FAIL",
    nextAction: "Inspect the first failing assertion.",
  });
}

test("allows a minimal reproduction after one failure, then requires a new causal diagnosis after two", (t) => {
  const root = fixture(t);
  const signatureId = createInvestigationSignatureId(signature);
  recordFailure(root, signatureId);

  const secondRun = assessInvestigationRetry({ repositoryRoot: root, signatureId, relevantFiles: ["e2e/route.spec.ts", "apps/web/src/page.tsx"] });
  assert.equal(secondRun.outcome, "REPEAT_REPRODUCTION_ALLOWED");
  assert.equal(secondRun.sameInputFailures, 1);
  assert.equal(assessInvestigationRetry({
    repositoryRoot: root,
    signatureId,
    relevantFiles: ["e2e/route.spec.ts", "apps/web/src/page.tsx"],
    hypothesis: "The test may be starting before the local API setup is ready.",
    evidence: "The compact report classifies the first signal as infrastructure.",
    correction: "Wait for the existing readiness probe before running the scenario.",
    result: "HYPOTHESIS_UNCONFIRMED",
    nextAction: "Reproduce the same route once with its required server setup.",
  }).investigationNoteRecorded, true);

  recordFailure(root, signatureId);
  const blocked = assessInvestigationRetry({ repositoryRoot: root, signatureId, relevantFiles: ["e2e/route.spec.ts", "apps/web/src/page.tsx"] });
  assert.equal(blocked.outcome, "DIAGNOSIS_REQUIRED");
  assert.equal(blocked.priorFailures, 2);
  assert.equal(blocked.identicalRelaunch, true);

  const authorized = assessInvestigationRetry({
    repositoryRoot: root,
    signatureId,
    relevantFiles: ["e2e/route.spec.ts", "apps/web/src/page.tsx"],
    hypothesis: "The API route reads stale authorization state before validation.",
    evidence: "Both failures start after the route returns a stale 403 in the compact runner report.",
    correction: "Refresh route context before the action call.",
    result: "HYPOTHESIS_SUPPORTED",
    nextAction: "Rerun the single route spec against its required local dependencies.",
  });
  assert.equal(authorized.outcome, "REPEAT_REPRODUCTION_ALLOWED");
  assert.equal(authorized.diagnosisRecorded, true);
  assert.equal(assessInvestigationRetry({
    repositoryRoot: root,
    signatureId,
    relevantFiles: ["e2e/route.spec.ts", "apps/web/src/page.tsx"],
    hypothesis: "The API route reads stale authorization state before validation.",
    evidence: "same hypothesis",
  }).outcome, "DIAGNOSIS_REQUIRED");

  const state = JSON.parse(readFileSync(path.join(root, VALIDATION_INVESTIGATION_RELATIVE_PATH), "utf8"));
  assert.equal(state.attempts.length, 2);
  assert.equal(state.attempts[0].candidate.sha, "UNVERIFIED");
  assert.equal(state.attempts[0].candidate.attestable, false);
  assert.deepEqual(state.attempts[0].hypothesisVerified, [
    "The test may be starting before the local API setup is ready.",
    "The API route reads stale authorization state before validation.",
  ]);
  assert.equal(state.diagnoses[1].result, "HYPOTHESIS_SUPPORTED");
  assert.match(state.diagnoses[1].nextAction, /single route spec/);
});

test("relevant edits change the fingerprint but do not waive the two-failure diagnosis gate", (t) => {
  const root = fixture(t);
  const signatureId = createInvestigationSignatureId(signature);
  recordFailure(root, signatureId);
  recordFailure(root, signatureId);
  writeFileSync(path.join(root, "apps/web/src/page.tsx"), "export const status = 200;\n");

  const changed = assessInvestigationRetry({ repositoryRoot: root, signatureId, relevantFiles: ["e2e/route.spec.ts", "apps/web/src/page.tsx"] });
  assert.equal(changed.outcome, "DIAGNOSIS_REQUIRED");
  assert.equal(changed.identicalRelaunch, false);
  assert.equal(changed.sameInputFailures, 0);
  const withNewEvidence = assessInvestigationRetry({ repositoryRoot: root, signatureId, relevantFiles: ["e2e/route.spec.ts", "apps/web/src/page.tsx"],
    hypothesis: "The updated implementation now returns the expected status.", evidence: "The relevant implementation hash changed and the compact diagnostic still reports the same signature." });
  assert.equal(withNewEvidence.outcome, "RETRY_ALLOWED");
  assert.equal(withNewEvidence.diagnosisRecorded, true);
  const state = JSON.parse(readFileSync(path.join(root, VALIDATION_INVESTIGATION_RELATIVE_PATH), "utf8"));
  assert.notEqual(state.diagnoses.at(-1).relevantFingerprint, state.attempts[0].relevantFingerprint);
  assert.equal(state.attempts.every((attempt) => attempt.hypothesisVerified.length === 0), true);
});

test("fingerprints the immutable executed candidate when canonical HEAD advances", (t) => {
  const root = fixture(t);
  execFileSync("git", ["init", "--quiet"], { cwd: root });
  execFileSync("git", ["config", "user.name", "Fixture"], { cwd: root });
  execFileSync("git", ["config", "user.email", "fixture@example.invalid"], { cwd: root });
  const source = "export const status = 'candidate-source';\n";
  writeFileSync(path.join(root, "apps/web/src/page.tsx"), source);
  execFileSync("git", ["add", "e2e/route.spec.ts", "apps/web/src/page.tsx"], { cwd: root });
  execFileSync("git", ["commit", "--quiet", "-m", "candidate source"], { cwd: root });
  const candidateSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  const materialization = createCandidateMaterialization({ repositoryRoot: root, family: CANDIDATE_FAMILIES.PREPUSH, key: candidateSha, purpose: "dynamic-validation" });
  const candidateRoot = path.join(materialization.materializedRoot, "tree");
  const previous = Object.fromEntries(["CMM_DYNAMIC_CANDIDATE_ROOT", "CMM_DYNAMIC_CANDIDATE_SHA", "CMM_CANONICAL_REPO_ROOT", "CMM_VALIDATION_SCOPE"]
    .map((key) => [key, process.env[key]]));
  try {
    execFileSync("git", ["worktree", "add", "--quiet", "--detach", candidateRoot, candidateSha], { cwd: root });
    process.env.CMM_DYNAMIC_CANDIDATE_ROOT = candidateRoot;
    process.env.CMM_DYNAMIC_CANDIDATE_SHA = candidateSha;
    process.env.CMM_CANONICAL_REPO_ROOT = root;
    process.env.CMM_VALIDATION_SCOPE = "DYNAMIC_CANDIDATE";
    const identity = resolveInvestigationCandidateIdentity({ repositoryRoot: root });
    assert.equal(identity.attestable, true);
    assert.equal(identity.sha, candidateSha);

    writeFileSync(path.join(root, "apps/web/src/page.tsx"), "export const status = 'advanced-head';\n");
    execFileSync("git", ["add", "apps/web/src/page.tsx"], { cwd: root });
    execFileSync("git", ["commit", "--quiet", "-m", "advance canonical head"], { cwd: root });
    const advancedSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
    assert.notEqual(advancedSha, candidateSha);

    recordInvestigationAttempts({
      repositoryRoot: root,
      sourceRoot: identity.sourceRoot,
      candidateIdentity: identity,
      failures: [{ signature, signatureId: createInvestigationSignatureId(signature) }],
      relevantFiles: ["e2e/route.spec.ts", "apps/web/src/page.tsx"],
      result: "FAIL",
    });
    const state = JSON.parse(readFileSync(path.join(root, VALIDATION_INVESTIGATION_RELATIVE_PATH), "utf8"));
    const attempt = state.attempts[0];
    assert.equal(attempt.candidate.sha, candidateSha);
    assert.equal(attempt.candidate.attestable, true);
    assert.equal(attempt.fingerprintScope, "DYNAMIC_CANDIDATE");
    assert.equal(attempt.relevantFiles.find((entry) => entry.path === "apps/web/src/page.tsx").sha256,
      createHash("sha256").update(readFileSync(path.join(candidateRoot, "apps/web/src/page.tsx"))).digest("hex"));
  } finally {
    for (const [key, value] of Object.entries(previous)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
    try { execFileSync("git", ["worktree", "remove", "--force", candidateRoot], { cwd: root, stdio: "ignore" }); } catch { /* isolated fixture cleanup owns any interrupted worktree */ }
    materialization.cleanup();
  }
});

test("qualifies GitHub's direct checkout only after matching the committed SHA, tree, and clean tracked files", (t) => {
  const root = fixture(t);
  execFileSync("git", ["init", "--quiet"], { cwd: root });
  execFileSync("git", ["config", "user.name", "Fixture"], { cwd: root });
  execFileSync("git", ["config", "user.email", "fixture@example.invalid"], { cwd: root });
  execFileSync("git", ["add", "e2e/route.spec.ts", "apps/web/src/page.tsx"], { cwd: root });
  execFileSync("git", ["commit", "--quiet", "-m", "CI checkout"], { cwd: root });
  const sha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
  const tree = execFileSync("git", ["rev-parse", "HEAD^{tree}"], { cwd: root, encoding: "utf8" }).trim();
  const keys = ["GITHUB_ACTIONS", "GITHUB_SHA", "CMM_DYNAMIC_CANDIDATE_ROOT", "CMM_DYNAMIC_CANDIDATE_SHA", "CMM_VALIDATION_CANDIDATE_SHA", "CMM_VALIDATION_SCOPE", "CMM_CANDIDATE_SCOPE"];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  try {
    process.env.GITHUB_ACTIONS = "true";
    process.env.GITHUB_SHA = sha;
    for (const key of keys.slice(2)) delete process.env[key];
    const identity = resolveInvestigationCandidateIdentity({ repositoryRoot: root });
    assert.deepEqual({ sha: identity.sha, treeSha: identity.treeSha, scope: identity.scope, attestable: identity.attestable },
      { sha, treeSha: tree, scope: "CI_CHECKOUT", attestable: true });
    assert.equal(identity.attestationMethod, "github-actions-checkout-v1");

    recordInvestigationAttempts({ repositoryRoot: root, candidateIdentity: identity,
      failures: [{ signature, signatureId: createInvestigationSignatureId(signature) }], relevantFiles: ["e2e/route.spec.ts"] });
    const state = JSON.parse(readFileSync(path.join(root, VALIDATION_INVESTIGATION_RELATIVE_PATH), "utf8"));
    assert.deepEqual(state.attempts[0].candidate, { sha, treeSha: tree, scope: "CI_CHECKOUT", attestable: true, attestationMethod: "github-actions-checkout-v1" });
    assert.equal(state.attempts[0].fingerprintScope, "CI_CHECKOUT");

    writeFileSync(path.join(root, "apps/web/src/page.tsx"), "export const status = 200;\n");
    assert.equal(resolveInvestigationCandidateIdentity({ repositoryRoot: root }).attestable, false);
    writeFileSync(path.join(root, "apps/web/src/page.tsx"), "export const status = 500;\n");
    process.env.GITHUB_SHA = "f".repeat(40);
    assert.equal(resolveInvestigationCandidateIdentity({ repositoryRoot: root }).attestable, false);
  } finally {
    for (const [key, value] of Object.entries(previous)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
});

test("serializes concurrent writers and leaves a complete atomically replaced registry", async (t) => {
  const root = fixture(t);
  const modulePath = fileURLToPath(new URL("./validation-investigation-state.mjs", import.meta.url));
  const workers = Array.from({ length: 10 }, (_, index) => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--input-type=module", "-e", `
    import { recordInvestigationAttempts, createInvestigationSignatureId } from ${JSON.stringify(pathToFileURL(modulePath).href)};
    const n = ${index};
    const signature = { category: "assertion", code: "WORKER_" + n };
    recordInvestigationAttempts({ repositoryRoot: process.env.CMM_TEST_ROOT, candidateIdentity: { sha: "a".repeat(40), treeSha: "b".repeat(40), scope: "WORKTREE_LIVE" },
      failures: [{ signature, signatureId: createInvestigationSignatureId(signature) }], relevantFiles: ["e2e/route.spec.ts"] });
  `], { env: { ...process.env, CMM_TEST_ROOT: root } });
    let stderr = "";
    child.stderr.setEncoding("utf8").on("data", (chunk) => { stderr += chunk; });
    const timeout = setTimeout(() => child.kill(), 15000);
    child.on("error", reject);
    child.on("close", (code) => { clearTimeout(timeout); resolve({ code, stderr }); });
  }));
  const results = await Promise.all(workers);
  for (const [index, worker] of results.entries()) assert.equal(worker.code, 0, `writer ${index}: ${worker.stderr}`);
  const statePath = path.join(root, VALIDATION_INVESTIGATION_RELATIVE_PATH);
  const state = JSON.parse(readFileSync(statePath, "utf8"));
  assert.equal(state.attempts.length, 10);
  assert.equal(new Set(state.attempts.map((attempt) => attempt.signature.code)).size, 10);
  assert.equal(existsSync(`${statePath}.lock`), false);
  assert.equal(readdirSync(path.dirname(statePath)).some((name) => name.endsWith(".tmp")), false);
});

test("incomplete diagnostics record an unknown signature and redact credentials and personal data", (t) => {
  const root = fixture(t);
  recordInvestigationAttempts({
    repositoryRoot: root,
    candidateIdentity: { sha: "c".repeat(40), treeSha: "d".repeat(40), scope: "WORKTREE_LIVE" },
    failures: [{
      signatureId: "f".repeat(64),
      signature: { category: "unknown", access_token: "raw-token-value", actual: "Bearer raw-bearer-value" },
    }],
    relevantFiles: ["e2e/route.spec.ts"],
    result: "INCOMPLETE cookie=raw-cookie",
    nextAction: "Investigate user@example.com after setup.",
  });

  const stateText = readFileSync(path.join(root, VALIDATION_INVESTIGATION_RELATIVE_PATH), "utf8");
  const state = JSON.parse(stateText);
  assert.equal(state.attempts[0].signature.category, "unknown");
  assert.equal(state.attempts[0].result, "INCOMPLETE cookie=[REDACTED]");
  assert.doesNotMatch(stateText, /raw-cookie|user@example\.com|raw-token-value|raw-bearer-value/);
});

test("registry redaction removes quoted JSON and whitespace-bearing synthetic secrets", (t) => {
  const root = fixture(t);
  recordInvestigationAttempts({
    repositoryRoot: root,
    candidateIdentity: { sha: "e".repeat(40), treeSha: "f".repeat(40), scope: "WORKTREE_LIVE" },
    failures: [{ signature: {
      category: "assertion",
      detail: 'response body: {"password": "synthetic json phrase", "client_secret":"synthetic-json-secret"}',
      actual: "password=synthetic multi word password, code=E_TEST",
      authorization: "Bearer synthetic.bearer.token",
    } }],
    relevantFiles: ["e2e/route.spec.ts"],
    nextAction: 'Inspect payload {"api_key": "synthetic api key phrase"}',
  });
  const text = readFileSync(path.join(root, VALIDATION_INVESTIGATION_RELATIVE_PATH), "utf8");
  assert.doesNotMatch(text, /synthetic json phrase|synthetic-json-secret|synthetic multi word password|synthetic\.bearer\.token|synthetic api key phrase/);
  assert.match(text, /E_TEST/);
});

test("rejects traversal paths and deterministic IDs ignore object insertion order", (t) => {
  const root = fixture(t);
  assert.throws(() => recordInvestigationAttempts({ repositoryRoot: root, relevantFiles: ["../outside.txt"] }), /repository-relative/);
  assert.equal(createInvestigationSignatureId({ a: 1, nested: { x: 1, y: 2 } }), createInvestigationSignatureId({ nested: { y: 2, x: 1 }, a: 1 }));
});
