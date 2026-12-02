import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

import {
  canReuseGitNexusIndex,
  acquireAuditLock,
  classifyGitNexusIndex,
  getGitNexusStepTimeoutMs,
  isReusableGitNexusIndex,
  main,
  parseArgs,
  isCompleteCycleReport,
  releaseAuditLock,
  runGitNexusCommand,
} from "./audit-gitnexus.mjs";
import {
  createCandidateFingerprint,
  createValidationEvidenceKey,
  writeDevelopmentValidationEvidence,
} from "../ci/validation-evidence.mjs";

test("GitNexus audit accepts only the optional cycles flag", () => {
  assert.deepEqual(parseArgs([]), { cycles: false });
  assert.deepEqual(parseArgs(["--cycles"]), { cycles: true });
  assert.throws(() => parseArgs(["--force"]), /Usage:/);
});

test("GitNexus cycle reports use bounded linear JSON detection", () => {
  assert.equal(isCompleteCycleReport(`${"noise ".repeat(100_000)}{"status":"cycles_found","enumeration":"complete","cycles":[]}`), true);
  assert.equal(isCompleteCycleReport("diagnostic prefix\n{\"status\":\"cycles_found\",\"enumeration\":\"complete\",\"cycles\":[]}"), true);
  assert.equal(
    isCompleteCycleReport('GitNexus index: {cached=1}\n{"status":"cycles_found","enumeration":"complete","cycles":[]}'),
    true,
  );
  assert.equal(
    isCompleteCycleReport('{"status":"diagnostic","message":"index warmup"}\n{"status":"cycles_found","enumeration":"complete","cycles":[]}'),
    true,
  );
  assert.equal(
    isCompleteCycleReport('{"status":"cycles_found","enumeration":"complete","cycles":[{"status":"open","files":["a.ts"]}]}'),
    true,
  );
  assert.equal(
    isCompleteCycleReport('{"status":"cycles_found","enumeration":"complete","cycles":[{"files":["brace } and \\\"quote\\\""]}]}'),
    true,
  );
  assert.equal(
    isCompleteCycleReport('{"status":"cycles_found","enumeration":"complete","cycles":[{"status":"open","details":{"status":"nested"}}]}'),
    true,
  );
  assert.equal(isCompleteCycleReport('GitNexus: report\n{"status":"cycles_found","enumeration":"complete","cycles":[]}'), true);
  assert.equal(isCompleteCycleReport('{"status":"cycles_found","enumeration":"complete","cycles":[]'), false);
  assert.equal(isCompleteCycleReport('{"status":"cycles_found","enumeration":"complete","cycles":[{"files":[]}'), false);
  assert.equal(isCompleteCycleReport('{"status":"unknown","enumeration":"complete","cycles":[]}'), false);
  assert.equal(isCompleteCycleReport('{"status":"cycles_found","enumeration":"partial","cycles":[]}'), false);
  assert.equal(isCompleteCycleReport('{"status":"cycles_found","enumeration":"complete","cycles":[]}\ntrailing diagnostic'), false);
  assert.equal(isCompleteCycleReport('{"status":"cycles_found","enumeration":"complete","cycles":[]}\n{"status":"cycles_found"'), false);
  assert.equal(isCompleteCycleReport(`${"{\"status\":\"noise\"}".repeat(100_000)}not-json`), false);
  assert.equal(isCompleteCycleReport(`${"diagnostic ".repeat(500_000)}{"status":"cycles_found","enumeration":"complete","cycles":[]}`), true);
  assert.equal(isCompleteCycleReport(`{"status":"cycles_found","enumeration":"complete","cycles":[{"files":["${"x".repeat(4 * 1024 * 1024)}"]}]}`), false);
});

test("GitNexus lock tokens are cryptographic and cleanup is owner-conditional", (t) => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-gitnexus-lock-contract-"));
  fs.mkdirSync(path.join(repoRoot, ".gitnexus"));
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));

  const first = acquireAuditLock(repoRoot);
  assert.ok(first);
  assert.match(first.token, /^[0-9a-f-]{36}$/);
  assert.equal(acquireAuditLock(repoRoot), null);

  fs.writeFileSync(first.lockPath, JSON.stringify({ token: "another-owner" }));
  releaseAuditLock(first);
  assert.equal(fs.readFileSync(first.lockPath, "utf8"), JSON.stringify({ token: "another-owner" }));

  const replacement = fs.openSync(first.lockPath, "w");
  try {
    fs.writeSync(replacement, JSON.stringify({ token: first.token }));
  } finally {
    fs.closeSync(replacement);
  }
  releaseAuditLock(first);
  assert.throws(() => fs.readFileSync(first.lockPath, "utf8"), { code: "ENOENT" });
});

test("GitNexus preflight fails immediately when the local runner is missing", async (t) => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-gitnexus-audit-"));
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));

  const diagnostics = [];
  assert.equal(await main([], repoRoot, { writeDiagnostic: (line) => diagnostics.push(line) }), 1);
  assert.deepEqual(diagnostics.slice(0, 3), [
    "GITNEXUS_PREFLIGHT",
    `RUNNER_PATH: ${path.join(repoRoot, ".gitnexus", "run.cjs")}`,
    "RUNNER_PRESENT: no",
  ]);
  assert.ok(diagnostics.includes("HOST_ENVIRONMENT: GitNexus runner missing"));
  assert.ok(diagnostics.includes("GITNEXUS_STATUS: RUNNER_MISSING"));
  assert.ok(diagnostics.includes("SETUP_CANONICAL: npm install --global gitnexus@1.6.12"));
});

test("GitNexus audit refuses a concurrent index producer", async (t) => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-gitnexus-lock-"));
  const runnerPath = path.join(repoRoot, ".gitnexus", "run.cjs");
  fs.mkdirSync(path.dirname(runnerPath), { recursive: true });
  fs.writeFileSync(runnerPath, "process.stdout.write('runner\\n');\\n");
  fs.writeFileSync(path.join(repoRoot, ".gitnexus", "quality-audit.lock"), "{\"pid\":123}");
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));

  const diagnostics = [];
  assert.equal(await main([], repoRoot, { writeDiagnostic: (line) => diagnostics.push(line) }), 1);
  assert.ok(diagnostics.includes("GITNEXUS_STATUS: HOST_ENVIRONMENT"));
  assert.ok(diagnostics.includes("HOST_ENVIRONMENT: another GitNexus audit holds the index lock."));
});

test("GitNexus phase failures identify the failed phase", async (t) => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-gitnexus-phase-failure-"));
  const runnerPath = path.join(repoRoot, ".gitnexus", "run.cjs");
  fs.mkdirSync(path.dirname(runnerPath), { recursive: true });
  fs.writeFileSync(
    runnerPath,
    String.raw`if (process.argv[2] === 'analyze') process.exitCode = 7; else process.stdout.write('status\\n');
`,
  );
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));

  const diagnostics = [];
  assert.equal(await main([], repoRoot, { writeDiagnostic: (line) => diagnostics.push(line) }), 7);
  assert.ok(diagnostics.includes("GITNEXUS_STEP_FAILED: analyze --index-only"));
  assert.ok(diagnostics.includes("GITNEXUS_STATUS: HOST_ENVIRONMENT"));
});

test("GitNexus audit reports visible steps and PASS for a controlled non-cycle runner", async (t) => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-gitnexus-audit-"));
  const runnerPath = path.join(repoRoot, ".gitnexus", "run.cjs");
  fs.mkdirSync(path.dirname(runnerPath), { recursive: true });
  fs.writeFileSync(
    runnerPath,
    "const args = process.argv.slice(2); if (args[0] === 'check') process.stdout.write(JSON.stringify({ status: 'clean', enumeration: 'complete', cycles: [] })); else process.stdout.write(args.join(' ') + '\\n');\n",
  );
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));

  const diagnostics = [];
  const result = await main([], repoRoot, { writeDiagnostic: (line) => diagnostics.push(line) });
  assert.equal(result, 0);
  assert.ok(diagnostics.includes("GITNEXUS_STEP_START: analyze --index-only"));
  assert.ok(diagnostics.includes("GITNEXUS_STEP_START: status"));
  assert.ok(diagnostics.includes("GITNEXUS_STATUS: PASS"));
});

test("GitNexus cycle audit is skipped before preflight by repository policy", async (t) => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-gitnexus-cycle-policy-"));
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));

  const diagnostics = [];
  const result = await main(["--cycles"], repoRoot, { writeDiagnostic: (line) => diagnostics.push(line) });
  assert.equal(result, 0);
  assert.ok(diagnostics.includes("GITNEXUS_STATUS: SKIPPED_BY_POLICY"));
  assert.equal(diagnostics.some((line) => line.includes("GITNEXUS_PREFLIGHT")), false);
});

test("GitNexus audit captures a non-zero report for its parent checker", async (t) => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-gitnexus-audit-"));
  const runnerPath = path.join(repoRoot, ".gitnexus", "run.cjs");
  fs.mkdirSync(path.dirname(runnerPath), { recursive: true });
  fs.writeFileSync(
    runnerPath,
    "process.stdout.write(JSON.stringify({ status: 'cycles_found', enumeration: 'complete', cycles: [{ files: ['a.ts', 'b.ts', 'a.ts'] }] })); process.exitCode = 1;\n",
  );
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));

  const result = await runGitNexusCommand(repoRoot, ["check", "--cycles", "--json"]);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /cycles_found/);
});

test("a healthy GitNexus phase is not bounded by the former ten-second ceiling", async (t) => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-gitnexus-healthy-"));
  const diagnostics = [];
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));

  const result = await runGitNexusCommand(repoRoot, ["analyze", "--index-only"], {
    runCommand: async ({ timeoutMs }) => ({
      status: "PASS",
      exitCode: 0,
      stdout: "healthy analysis\n",
      stderr: "",
      elapsedSeconds: 21.8,
      timedOut: false,
      interrupted: false,
      timeoutMs,
    }),
    writeDiagnostic: (line) => diagnostics.push(line),
    writeStdout: () => {},
    writeStderr: () => {},
  });

  assert.equal(result.status, 0);
  assert.equal(result.timedOut, false);
  assert.ok(getGitNexusStepTimeoutMs(["analyze", "--index-only"]) > 10_000);
  assert.ok(diagnostics.includes("GITNEXUS_STEP_START: analyze --index-only"));
});

test("GitNexus audit emits a heartbeat and bounds a silent local runner", async (t) => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-gitnexus-timeout-"));
  const runnerPath = path.join(repoRoot, ".gitnexus", "run.cjs");
  fs.mkdirSync(path.dirname(runnerPath), { recursive: true });
  fs.writeFileSync(runnerPath, "setInterval(() => {}, 1000);\n");
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));

  const diagnostics = [];
  const startedAt = performance.now();
  const result = await runGitNexusCommand(repoRoot, ["status"], {
    timeoutMs: 120,
    heartbeatMs: 20,
    writeDiagnostic: (line) => diagnostics.push(line),
    writeStdout: () => {},
    writeStderr: () => {},
  });
  assert.equal(result.timedOut, true);
  assert.ok(diagnostics.includes("GITNEXUS_STEP_START: status"));
  assert.ok(diagnostics.some((line) => line.startsWith("GITNEXUS_STILL_RUNNING: status elapsed=")));
  // Windows process-tree cleanup may take longer than the 120 ms child budget;
  // keep a finite upper bound without making the test depend on sub-second host scheduling.
  assert.ok(performance.now() - startedAt < 5000);
});

test("GitNexus audit preserves partial stdout and stderr diagnostics", async (t) => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-gitnexus-partial-"));
  const runnerPath = path.join(repoRoot, ".gitnexus", "run.cjs");
  fs.mkdirSync(path.dirname(runnerPath), { recursive: true });
  fs.writeFileSync(runnerPath, "process.stdout.write('partial stdout'); process.stderr.write('partial stderr'); process.exitCode = 1;\n");
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));

  const result = await runGitNexusCommand(repoRoot, ["status"], {
    writeStdout: () => {},
    writeStderr: () => {},
    writeDiagnostic: () => {},
  });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "partial stdout");
  assert.equal(result.stderr, "partial stderr");
});

test("GitNexus index reuse requires the same candidate, version, and index configuration", () => {
  const metadata = {
    lastCommit: "candidate-a",
    runnerIdentity: { cliVersion: "1.6.12" },
    contentRetention: "full",
    ftsProfile: "full",
    schemaFingerprint: "schema-a",
  };
  assert.equal(canReuseGitNexusIndex(metadata, { candidate: "candidate-a" }), true);
  assert.equal(canReuseGitNexusIndex(metadata, { candidate: "candidate-b" }), false);
  assert.equal(canReuseGitNexusIndex(metadata, { candidate: "candidate-a", expectedVersion: "1.6.13" }), false);
  assert.equal(canReuseGitNexusIndex({ ...metadata, schemaFingerprint: "" }, { candidate: "candidate-a" }), false);
  assert.equal(canReuseGitNexusIndex({ ...metadata, incrementalInProgress: { phase: "load-graph" } }, { candidate: "candidate-a" }), false);
});

test("GitNexus freshness status is deterministic for current, partial, stale, and unavailable indexes", () => {
  const metadata = {
    lastCommit: "candidate-a",
    runnerIdentity: { cliVersion: "1.6.12" },
    contentRetention: "full",
    ftsProfile: "full",
    schemaFingerprint: "schema-a",
  };
  assert.equal(classifyGitNexusIndex({ metadata, candidate: "candidate-a" }), "INDEX_CURRENT");
  assert.equal(classifyGitNexusIndex({ metadata, candidate: "candidate-a", worktreeDirty: true }), "INDEX_PARTIALLY_STALE");
  assert.equal(classifyGitNexusIndex({ metadata, candidate: "candidate-b" }), "INDEX_STALE");
  assert.equal(classifyGitNexusIndex({ metadata: { ...metadata, ftsProfile: "unavailable" }, candidate: "candidate-a" }), "INDEX_STALE");
  assert.equal(classifyGitNexusIndex({ metadata: null, candidate: "candidate-a" }), "INDEX_UNAVAILABLE");
  assert.equal(classifyGitNexusIndex({ metadata, candidate: "candidate-a", runnerPresent: false }), "INDEX_UNAVAILABLE");
  assert.equal(classifyGitNexusIndex({ metadata, candidate: "candidate-a", mcpAvailable: false }), "INDEX_UNAVAILABLE");
});

test("stale indexed commits never reuse evidence for the current candidate", async (t) => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-gitnexus-stale-evidence-"));
  fs.writeFileSync(path.join(repoRoot, "README.md"), "fixture\n");
  fs.writeFileSync(path.join(repoRoot, ".gitignore"), ".gitnexus/\n/artifacts/\n");
  execFileSync("git", ["init", "-q"], { cwd: repoRoot });
  execFileSync("git", ["add", "README.md", ".gitignore"], { cwd: repoRoot });
  execFileSync("git", ["-c", "user.name=fixture", "-c", "user.email=fixture", "commit", "-qm", "fixture"], { cwd: repoRoot });
  const candidate = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim();
  const runnerPath = path.join(repoRoot, ".gitnexus", "run.cjs");
  fs.mkdirSync(path.dirname(runnerPath), { recursive: true });
  fs.writeFileSync(runnerPath, "if (process.argv[2] === 'analyze') process.exitCode = 7; else process.stdout.write('status\\n');\n");
  fs.writeFileSync(path.join(repoRoot, ".gitnexus", "gitnexus.json"), JSON.stringify({
    lastCommit: "old-index-commit",
    runnerIdentity: { cliVersion: "1.6.12" },
    contentRetention: "full",
    ftsProfile: "full",
    schemaFingerprint: "schema-a",
  }));
  const candidateFingerprint = createCandidateFingerprint({ repositoryRoot: repoRoot, candidateScope: "WORKTREE", changedFiles: [] });
  const check = { id: "audit:gitnexus:analyze", command: { executable: "node", args: [".gitnexus/run.cjs", "analyze", "--index-only"] } };
  const evidenceKey = createValidationEvidenceKey({
    candidateFingerprint,
    candidateScope: "WORKTREE",
    check,
    configuration: {
      expectedVersion: "1.6.12",
      indexCommit: "old-index-commit",
      schemaFingerprint: "schema-a",
      contentRetention: "full",
      ftsProfile: "full",
    },
  });
  writeDevelopmentValidationEvidence({
    repositoryRoot: repoRoot,
    candidateFingerprint,
    entries: new Map([[evidenceKey, {
      ...check,
      indexCommit: "old-index-commit",
      runnerVersion: "1.6.12",
    }]]),
  });
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));

  const diagnostics = [];
  assert.equal(await main([], repoRoot, { writeDiagnostic: (line) => diagnostics.push(line) }), 7);
  assert.ok(diagnostics.includes("GITNEXUS_INDEX_STATUS: INDEX_STALE"));
  assert.ok(diagnostics.includes("GITNEXUS_STEP_START: analyze --index-only"));
  assert.ok(!diagnostics.includes("GITNEXUS_STEP_REUSED: analyze --index-only"));
  assert.notEqual(candidate, "old-index-commit");
});

test("partially stale worktrees do not reuse GitNexus evidence as audit proof", async (t) => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-gitnexus-partial-evidence-"));
  const git = (args) => execFileSync("git", args, { cwd: repoRoot, encoding: "utf8" }).trim();
  fs.writeFileSync(path.join(repoRoot, "README.md"), "initial\n", "utf8");
  fs.writeFileSync(path.join(repoRoot, ".gitignore"), ".gitnexus/\n", "utf8");
  git(["init", "-q"]);
  git(["config", "user.email", "fixture"]);
  git(["config", "user.name", "GitNexus Test"]);
  git(["add", "README.md", ".gitignore"]);
  git(["commit", "-qm", "initial"]);
  const candidate = git(["rev-parse", "HEAD"]);
  const runnerPath = path.join(repoRoot, ".gitnexus", "run.cjs");
  fs.mkdirSync(path.dirname(runnerPath), { recursive: true });
  fs.writeFileSync(runnerPath, "process.stdout.write(JSON.stringify({status:'clean',enumeration:'complete',cycles:[]}));\n", "utf8");
  fs.writeFileSync(path.join(repoRoot, ".gitnexus", "gitnexus.json"), JSON.stringify({
    lastCommit: candidate,
    runnerIdentity: { cliVersion: "1.6.12" },
    contentRetention: "full",
    ftsProfile: "full",
    schemaFingerprint: "schema-a",
  }), "utf8");
  fs.appendFileSync(path.join(repoRoot, "README.md"), "local change\n", "utf8");
  const candidateFingerprint = createCandidateFingerprint({ repositoryRoot: repoRoot, candidateScope: "WORKTREE", changedFiles: ["README.md"] });
  const check = { id: "audit:gitnexus:analyze", command: { executable: "node", args: [".gitnexus/run.cjs", "analyze", "--index-only"] } };
  const evidenceKey = createValidationEvidenceKey({
    candidateFingerprint,
    candidateScope: "WORKTREE",
    check,
    configuration: {
      expectedVersion: "1.6.12",
      indexCommit: candidate,
      schemaFingerprint: "schema-a",
      contentRetention: "full",
      ftsProfile: "full",
    },
  });
  writeDevelopmentValidationEvidence({
    repositoryRoot: repoRoot,
    candidateFingerprint,
    entries: new Map([[evidenceKey, {
      ...check,
      indexCommit: candidate,
      runnerVersion: "1.6.12",
    }]]),
  });
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));

  const diagnostics = [];
  assert.equal(await main([], repoRoot, { writeDiagnostic: (line) => diagnostics.push(line) }), 0);
  assert.ok(diagnostics.includes("GITNEXUS_INDEX_STATUS: INDEX_PARTIALLY_STALE"));
  assert.ok(diagnostics.includes("GITNEXUS_STEP_START: analyze --index-only"));
  assert.ok(!diagnostics.includes("GITNEXUS_STEP_REUSED: analyze --index-only"));
});

test("GitNexus audit reuses a valid index instead of rerunning analyze", async (t) => {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), "cleanmymap-gitnexus-reuse-"));
  fs.writeFileSync(path.join(repoRoot, "README.md"), "fixture\n");
  fs.writeFileSync(path.join(repoRoot, ".gitignore"), ".gitnexus/\n/artifacts/\n");
  execFileSync("git", ["init", "-q"], { cwd: repoRoot });
  execFileSync("git", ["add", "README.md", ".gitignore"], { cwd: repoRoot });
  execFileSync("git", ["-c", "user.name=fixture", "-c", "user.email=fixture", "commit", "-qm", "fixture"], { cwd: repoRoot });
  const candidate = execFileSync("git", ["rev-parse", "HEAD"], { cwd: repoRoot, encoding: "utf8" }).trim();
  const runnerPath = path.join(repoRoot, ".gitnexus", "run.cjs");
  fs.mkdirSync(path.dirname(runnerPath), { recursive: true });
  fs.writeFileSync(runnerPath, "if (process.argv[2] === 'analyze') process.exitCode = 7; else process.stdout.write('status\\n');\n");
  fs.writeFileSync(path.join(repoRoot, ".gitnexus", "gitnexus.json"), JSON.stringify({
    lastCommit: candidate,
    runnerIdentity: { cliVersion: "1.6.12" },
    contentRetention: "full",
    ftsProfile: "full",
    schemaFingerprint: "schema-a",
  }));
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));

  const diagnostics = [];
  assert.equal(await main([], repoRoot, { writeDiagnostic: (line) => diagnostics.push(line) }), 0);
  assert.ok(diagnostics.includes("GITNEXUS_INDEX_STATUS: INDEX_CURRENT"));
  assert.ok(diagnostics.includes("GITNEXUS_STEP_REUSED: analyze --index-only"));
  assert.ok(!diagnostics.includes("GITNEXUS_STEP_START: analyze --index-only"));
  assert.ok(diagnostics.includes("GITNEXUS_STEP_START: status"));

  const reusedDiagnostics = [];
  assert.equal(await main([], repoRoot, { writeDiagnostic: (line) => reusedDiagnostics.push(line) }), 0);
  assert.ok(reusedDiagnostics.includes("GITNEXUS_STEP_REUSED: analyze --index-only"));
  assert.ok(reusedDiagnostics.includes("GITNEXUS_STEP_REUSED: status"));
  assert.ok(!reusedDiagnostics.includes("GITNEXUS_STEP_START: status"));

  fs.appendFileSync(path.join(repoRoot, "README.md"), "dirty candidate\n");
  assert.equal(isReusableGitNexusIndex(repoRoot), false);
});
