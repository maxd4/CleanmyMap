import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createHash } from "node:crypto";

import { attachCompleteFailureSignatures, buildBehavioralProof, buildCompactPlaywrightDiagnostic, CompactPlaywrightDiagnosticsReporter, compareCompactDiagnostics } from "./playwright-compact-diagnostics.mjs";

function report(errors) {
  return {
    status: errors.length ? "failed" : "passed",
    stats: { expected: 9, unexpected: errors.length, skipped: 0, flaky: 0 },
    suites: [{ title: "pilot", file: "e2e/pilot.spec.ts", specs: errors.map((error) => ({
      title: error.scenario ?? "scenario", file: "e2e/pilot.spec.ts", line: error.line ?? 42,
      tests: [{ projectName: "chromium", status: error.status ?? "unexpected", results: [{ status: error.status === "flaky" ? "passed" : "failed", phase: error.phase ?? "test", errors: [error] }] }],
    })) }],
  };
}

test("groups repeated cascade failures but preserves distinct signatures and the first causal signal", () => {
  const infrastructure = { message: "webServer process exit code 1", code: "SERVER_EXIT" };
  const assertion = { message: "Expected: 200\nReceived: 500", expected: 200, actual: 500, code: "ASSERTION" };
  const result = buildCompactPlaywrightDiagnostic(report([infrastructure, assertion, infrastructure]));
  assert.equal(result.diagnostic.failures.length, 2);
  assert.equal(result.diagnostic.failures[0].occurrences, 2);
  assert.equal(result.diagnostic.failures[1].category, "assertion");
  assert.equal(result.diagnostic.firstSignal.category, "infrastructure");
});

test("Playwright loads the compact diagnostics reporter through its real reporter loader", () => {
  const root = mkdtempSync(join(tmpdir(), "cleanmymap-playwright-reporter-loader-"));
  try {
    const reporterPath = fileURLToPath(new URL("./playwright-compact-diagnostics.mjs", import.meta.url));
    const specPath = join(root, "reporter-loader.spec.mjs");
    const configPath = join(root, "playwright.config.mjs");
    writeFileSync(specPath, `import { test } from ${JSON.stringify(import.meta.resolve("@playwright/test"))}; test("reporter loader sentinel", () => {});\n`);
    writeFileSync(configPath, `export default { testDir: ${JSON.stringify(root)}, testMatch: "*.spec.mjs", reporter: [["line"], [${JSON.stringify(reporterPath)}]] };\n`);

    const result = spawnSync(process.execPath, [
      fileURLToPath(new URL("../../node_modules/playwright/cli.js", import.meta.url)),
      "test", "--config", configPath, "--list",
    ], { cwd: process.cwd(), encoding: "utf8", timeout: 30_000 });

    assert.equal(result.error, undefined, result.error?.message);
    assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
    assert.match(result.stdout, /reporter loader sentinel/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("separates business and unknown causes from assertions and authentication", () => {
  const result = buildCompactPlaywrightDiagnostic(report([
    { scenario: "business", message: "invalid state conflict" },
    { scenario: "unknown", message: "unexpected renderer state" },
    { scenario: "auth", message: "403 Forbidden" },
    { scenario: "assertion", message: "Assertion failed" },
  ]));
  assert.deepEqual(result.diagnostic.failures.map(({ category }) => category), ["business", "unknown", "authentication", "assertion"]);
});

test("keeps incomplete JSON reports usable and classifies authentication errors", () => {
  const result = buildCompactPlaywrightDiagnostic({ suites: [{ title: "auth", specs: [{ title: "sign in", file: "e2e/auth.spec.ts", tests: [{ results: [{ errors: [{ message: "401 Unauthorized" }] }] }] }] }] });
  assert.equal(result.diagnostic.outcome, "FAIL");
  assert.equal(result.diagnostic.failures[0].category, "authentication");
  assert.equal(result.diagnostic.failures[0].line, null);
  assert.equal(result.diagnostic.stats, null);
  assert.equal(buildCompactPlaywrightDiagnostic({}).diagnostic.outcome, "INCOMPLETE");
});

test("redacts synthetic passwords, JSON secrets, and Authorization bearer tokens", () => {
  const secrets = [
    'password=synthetic multi word password',
    '"client_secret": "synthetic json secret phrase"',
    'Authorization: Bearer synthetic.bearer.token',
    'api_key: synthetic api key phrase',
  ].join(" | ");
  const result = buildCompactPlaywrightDiagnostic(report([{ message: `Request failed: ${secrets}` }]));
  assert.doesNotMatch(result.serialized, /synthetic multi word password|synthetic json secret phrase|synthetic\.bearer\.token|synthetic api key phrase/);
  assert.match(result.serialized, /\[REDACTED\]/);
});

test("uses final status and failures, counting recovered retries as flaky rather than failed", () => {
  const suite = {
    allTests: () => [
      { outcome: () => "expected", expectedStatus: "passed" },
      { outcome: () => "flaky", expectedStatus: "passed" },
      { outcome: () => "unexpected", expectedStatus: "passed" },
    ],
  };
  const result = buildCompactPlaywrightDiagnostic({ status: "passed" }, {
    suite,
  });
  assert.equal(result.diagnostic.outcome, "FAIL");
  assert.deepEqual(result.diagnostic.stats, { expected: 1, unexpected: 1, skipped: 0, flaky: 1 });
  assert.equal(result.diagnostic.failures.length, 0);
});

test("does not claim success for empty, skipped-only or incomplete reports", () => {
  for (const input of [
    { status: "passed" },
    { status: "passed", stats: { expected: 0, unexpected: 0, skipped: 0, flaky: 0 } },
    { stats: { expected: 0, unexpected: 0, skipped: 3, flaky: 0 } },
    { stats: { expected: 1 } },
  ]) assert.equal(buildCompactPlaywrightDiagnostic(input).diagnostic.outcome, "INCOMPLETE");
  assert.equal(buildCompactPlaywrightDiagnostic({
    status: "passed", stats: { expected: 1, unexpected: 0, skipped: 0, flaky: 0 },
  }).diagnostic.outcome, "PASS");
  assert.equal(buildCompactPlaywrightDiagnostic({
    status: "passed", stats: { expected: 0, unexpected: 0, skipped: 0, flaky: 1 },
  }).diagnostic.outcome, "PASS");
});

test("uses actual Jest or Vitest success counts rather than planned tests", () => {
  const result = buildCompactPlaywrightDiagnostic({
    success: false, numTotalTests: 10, numPassedTests: 5, numFailedTests: 2,
    numPendingTests: 2, numTodoTests: 1, testResults: [],
  }).diagnostic;
  assert.equal(result.outcome, "FAIL");
  assert.deepEqual(result.stats, { expected: 5, unexpected: 2, skipped: 3, flaky: null });
  assert.equal(buildCompactPlaywrightDiagnostic({
    success: true, numTotalTests: 1, numPassedTests: 1, numFailedTests: 0, numPendingTests: 0, testResults: [],
  }).diagnostic.outcome, "PASS");
});

test("behavioral proofs include only exact scenarios with a final expected pass on an attestable candidate", () => {
  const suite = { allTests: () => [
    { title: "fixed contrast", titlePath: () => ["visual", "fixed contrast"], parent: { project: () => ({ name: "chromium" }) }, outcome: () => "expected", expectedStatus: "passed", results: [{ status: "passed" }] },
    { title: "recovered retry", titlePath: () => ["visual", "recovered retry"], parent: { project: () => ({ name: "chromium" }) }, outcome: () => "flaky", expectedStatus: "passed", results: [{ status: "passed" }] },
    { title: "skipped", titlePath: () => ["visual", "skipped"], parent: { project: () => ({ name: "chromium" }) }, outcome: () => "skipped", expectedStatus: "skipped", results: [{ status: "skipped" }] },
  ] };
  const proof = buildBehavioralProof(suite, { sha: "a".repeat(40), treeSha: "b".repeat(40), id: "run-1", attestable: true });
  assert.deepEqual(proof.passedScenarios, ["visual › fixed contrast › chromium"]);
  assert.equal(buildBehavioralProof(suite, { sha: "UNVERIFIED", treeSha: "UNVERIFIED", attestable: false }), null);
});

test("behavioral history records each selected scenario, project, conditions, and final retry outcome", () => {
  const makeTest = (title, outcome, status, message = null) => ({
    title, titlePath: () => ["pilot", title], outcome: () => outcome, expectedStatus: title === "skipped" ? "skipped" : "passed",
    location: { file: "C:/checkout/e2e/pilot.spec.ts", line: 12 },
    parent: { project: () => ({ name: "chromium" }) },
    results: [{ status, errors: message ? [{ message }] : [] }],
  });
  const tests = [makeTest("passed", "expected", "passed"), makeTest("retry recovered", "flaky", "passed"), makeTest("skipped", "skipped", "skipped"), makeTest("failed", "unexpected", "failed", "Expected: 200\nReceived: 500")];
  const suite = { allTests: () => tests };
  const config = { projects: [{ name: "chromium", use: { browserName: "chromium", locale: "fr-FR" } }], retries: 1, workers: 1, fullyParallel: false };
  const projected = buildCompactPlaywrightDiagnostic({ status: "failed" }, { suite, campaignConfig: config });
  const proof = buildBehavioralProof(suite, { sha: "a".repeat(40), treeSha: "b".repeat(40), id: "history", attestable: true, config, failures: projected.investigationFailures });
  assert.equal(proof.campaign.complete, true);
  assert.equal(proof.campaign.projects[0], "chromium");
  assert.equal(proof.campaign.conditions.projects[0].use.locale, "fr-FR");
  assert.deepEqual(proof.campaign.entries.map((entry) => entry.status).sort(), ["failed", "flaky", "passed", "skipped"]);
  assert.equal(proof.campaign.entries.find((entry) => entry.scenario.includes("failed")).failureSignatures.length, 1);
  assert.deepEqual(proof.passedScenarios, ["pilot › passed › chromium"]);
});

test("projects terminal failures from Playwright FullResult test objects and omits recovered retries", () => {
  const testCase = (title, outcome, results, file = "e2e/pilot.spec.ts") => ({
    title,
    titlePath: () => ["pilot", title],
    outcome: () => outcome,
    expectedStatus: "passed",
    location: { file, line: 42 },
    parent: { project: () => ({ name: "chromium" }) },
    results,
  });
  const suite = {
    allTests: () => [
      testCase("success", "expected", [{ status: "passed", errors: [] }]),
      testCase("retry recovered", "flaky", [{ status: "failed", errors: [{ message: "recovered retry secret=synthetic retry" }] }, { status: "passed", errors: [] }]),
      testCase("terminal", "unexpected", [{ status: "failed", errors: [{ message: "intermediate attempt" }] }, { status: "failed", errors: [{ message: "terminal assertion failure" }] }]),
    ],
  };
  const result = buildCompactPlaywrightDiagnostic({ status: "failed" }, { suite });
  assert.deepEqual(result.diagnostic.stats, { expected: 1, unexpected: 1, skipped: 0, flaky: 1 });
  assert.equal(result.diagnostic.failures.length, 1);
  assert.match(result.diagnostic.failures[0].assertion, /terminal assertion failure/);
  assert.doesNotMatch(result.serialized, /intermediate attempt|recovered retry|synthetic retry/);
});

test("keeps Playwright runner errors even when the final result reports a pass", () => {
  const result = buildCompactPlaywrightDiagnostic({ status: "passed" }, {
    suite: { allTests: () => [] },
    observedErrors: [{ error: new Error("runner failed after test discovery"), phase: "runner" }],
  });
  assert.equal(result.diagnostic.outcome, "FAIL");
  assert.match(result.diagnostic.failures[0].scenario, /Playwright runner/);
});

test("reports only the terminal retry error for tests that still fail", () => {
  const input = {
    status: "failed",
    suites: [{ title: "pilot", file: "e2e/pilot.spec.ts", specs: [{ title: "route", file: "e2e/pilot.spec.ts", tests: [{
      projectName: "chromium", status: "unexpected", results: [
        { status: "failed", errors: [{ message: "intermediate attempt error" }] },
        { status: "failed", errors: [{ message: "terminal error" }] },
      ],
    }] }] }],
  };
  const result = buildCompactPlaywrightDiagnostic(input);
  assert.equal(result.diagnostic.outcome, "FAIL");
  assert.equal(result.diagnostic.failures.length, 1);
  assert.match(result.diagnostic.failures[0].assertion, /terminal error/);
  assert.doesNotMatch(result.serialized, /intermediate attempt error/);
});

test("projects existing Jest and Vitest JSON failures without retaining unrelated coverage data", () => {
  const input = {
    success: false, numTotalTests: 2, numFailedTests: 1, numPendingTests: 0,
    testResults: [{ name: "C:/repo/e2e/route.spec.ts", assertionResults: [{
      status: "failed", title: "route returns expected result", fullName: "public route › returns expected result",
      location: { line: 18 }, failureMessages: ["Error: Expected: 200\nReceived: 500 user@example.com 11111111-1111-4111-8111-111111111111\n    at C:/repo/e2e/route.spec.ts:18:4"],
    }] }],
    coverageMap: { token: "must not be projected" },
  };
  const result = buildCompactPlaywrightDiagnostic(input);
  assert.equal(result.diagnostic.outcome, "FAIL");
  assert.equal(result.diagnostic.failures[0].file, "route.spec.ts");
  assert.equal(result.diagnostic.failures[0].line, 18);
  assert.equal(result.diagnostic.failures[0].expected, "200");
  assert.match(result.diagnostic.failures[0].actual, /^500/);
  assert.doesNotMatch(result.serialized, /coverageMap|must not be projected|user@example.com|11111111-1111/);
});

test("retains numerical I3 measurements and redacts secrets from compact output", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "cmm-i3-diagnostic-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const candidateSha = "a".repeat(40);
  const executionId = "run-123-a1";
  writeFileSync(join(directory, `${candidateSha}-${executionId}-homepage.json`), JSON.stringify({
    candidateSha, executionId, scenario: { id: "homepage" }, viewport: { viewport: 390, content: 412 },
    contrast: { measured: 4, failures: [{ ratio: 2.1, target: "client_secret=synthetic-i3-secret" }], access_token: "private-value" },
  }));
  const result = buildCompactPlaywrightDiagnostic(report([{ scenario: "visual family evidence · homepage", message: "Assertion failed cookie=private-cookie-value" }]), { i3EvidenceDirectory: directory });
  assert.equal(JSON.parse(result.serialized).i3.length, 0, "measurements without a verified matching candidate and execution must be excluded");
  const matched = buildCompactPlaywrightDiagnostic(report([{ scenario: "visual family evidence · homepage", message: "Assertion failed cookie=private-cookie-value" }]), {
    i3EvidenceDirectory: directory, candidateIdentity: { sha: candidateSha, treeSha: "e".repeat(40), scope: "DYNAMIC_CANDIDATE", attestable: true }, executionId,
  });
  const compact = JSON.parse(matched.serialized);
  assert.deepEqual(compact.i3[0].viewport, { viewport: 390, content: 412, main: null });
  assert.equal(compact.i3[0].contrast.failures[0].ratio, 2.1);
  assert.ok(matched.bytes <= 4096);
  assert.doesNotMatch(matched.serialized, /private-value|private-cookie-value|synthetic-i3-secret/);
});

test("accepts only numeric I3 measurements from sensitive evidence inputs", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "cmm-i3-numeric-evidence-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const candidateSha = "b".repeat(40);
  const executionId = "run-i3-numeric";
  writeFileSync(join(directory, `${candidateSha}-${executionId}-homepage.json`), JSON.stringify({
    candidateSha, executionId, scenario: { id: "homepage" }, viewport: { viewport: "password=viewport-secret", content: 412 },
    contrast: { measured: "api_key=measurement-secret", failures: [{ ratio: "secret=ratio-secret", target: "authorization=Bearer synthetic-header-token" }] },
  }));
  const result = buildCompactPlaywrightDiagnostic(report([{ scenario: "visual family evidence · homepage", message: "Assertion failed" }]), {
    i3EvidenceDirectory: directory, candidateIdentity: { sha: candidateSha, treeSha: "f".repeat(40), scope: "DYNAMIC_CANDIDATE", attestable: true }, executionId,
  });
  const diagnostic = JSON.parse(result.serialized);
  assert.equal(diagnostic.i3[0].viewport.viewport, null);
  assert.equal(diagnostic.i3[0].contrast.measured, null);
  assert.equal(diagnostic.i3[0].contrast.failures[0].ratio, null);
  assert.doesNotMatch(result.serialized, /viewport-secret|measurement-secret|ratio-secret|synthetic-header-token/);
});

test("keeps numerical I3 geometry and contrast under truncation and counts omitted scenarios", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "cmm-i3-truncated-evidence-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const candidateSha = "c".repeat(40);
  const executionId = "run-i3-truncated";
  const errors = Array.from({ length: 12 }, (_, index) => {
    const scenario = `family-i3-${index}`;
    writeFileSync(join(directory, `${candidateSha}-${executionId}-${scenario}.json`), JSON.stringify({
      candidateSha, executionId, scenario: { id: scenario }, stage: "MEASUREMENTS_CAPTURED",
      viewport: { viewport: 390, content: 402, main: 398, offenders: [{ tag: "main", right: 402, width: 402 }] },
      contrast: { measured: 5, numericTextCandidates: 3, numericTextMeasured: 3, failures: [{ ratio: 2.4, target: "text" }] },
    }));
    return { scenario: `visual family evidence · ${scenario}`, message: `Timeout after measuring ${scenario}` };
  });
  const result = buildCompactPlaywrightDiagnostic(report(errors), {
    maxBytes: 2048, i3EvidenceDirectory: directory, candidateIdentity: { sha: candidateSha, treeSha: "d".repeat(40), scope: "DYNAMIC_CANDIDATE", attestable: true }, executionId,
  });
  const diagnostic = JSON.parse(result.serialized);
  assert.ok(result.bytes <= 2048);
  assert.equal(diagnostic.i3TotalScenarios, 12);
  assert.ok(diagnostic.i3.length > 0);
  assert.equal(diagnostic.i3OmittedScenarios, 12 - diagnostic.i3.length);
  assert.equal(diagnostic.i3[0].viewport.content, 402);
  assert.equal(diagnostic.i3[0].overflow[0].right, 402);
  assert.equal(diagnostic.i3[0].contrast.measured, 5);
});

test("preserves causal signal and counters under the byte ceiling when the first error is huge", () => {
  const result = buildCompactPlaywrightDiagnostic({ status: "failed", stats: { expected: 3, unexpected: 1, skipped: 0, flaky: 1 } }, {
    maxBytes: 1024,
    observedErrors: [{ error: new Error(`webServer failed before tests: ${"x".repeat(50_000)}`), phase: "runner" }],
  });
  assert.ok(result.bytes <= 1024);
  assert.equal(result.diagnostic.outcome, "FAIL");
  assert.equal(result.diagnostic.stats.unexpected, 1);
  assert.equal(result.diagnostic.firstSignal.category, "infrastructure");
  assert.match(result.diagnostic.firstSignal.detail, /webServer failed/);
  assert.equal(result.diagnostic.truncated, true);
});

test("bounds agent output to the requested byte limit while retaining the full signature count", () => {
  const errors = Array.from({ length: 40 }, (_, index) => ({ message: `Assertion ${index} failed ${"x".repeat(400)}`, expected: index, actual: -index }));
  const result = buildCompactPlaywrightDiagnostic(report(errors), { maxBytes: 2048 });
  assert.ok(result.bytes <= 2048);
  assert.equal(result.diagnostic.truncated, true);
  assert.equal(result.investigationFailures.length, 40);
  assert.equal(result.diagnostic.failures.length < result.investigationFailures.length, true);
  const complete = attachCompleteFailureSignatures(result.diagnostic, result.investigationFailures);
  assert.equal(complete.failures.length, 40);
  assert.equal(complete.totalSignatures, 40);
  assert.equal(complete.omittedSignatures, 0);
});

test("reporter writes compact output to a private local path and keeps the default cap", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "cmm-playwright-reporter-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const reporter = new CompactPlaywrightDiagnosticsReporter({ repositoryRoot: directory, executionId: "run-one" });
  reporter.onEnd(report([{ message: "Timeout waiting for webServer", code: "TIMEOUT" }]));
  const outputFile = join(directory, reporter.outputFile);
  const written = readFileSync(outputFile, "utf8");
  assert.ok(Buffer.byteLength(written) <= 4096);
  assert.match(written, /infrastructure/);
  assert.ok(existsSync(join(directory, "documentation/operations/audits/browser-anomalies/anomalies.json")));
  assert.ok(existsSync(join(directory, "documentation/operations/audits/browser-anomalies/README.md")));
  const second = new CompactPlaywrightDiagnosticsReporter({ repositoryRoot: directory, executionId: "run-two" });
  assert.notEqual(second.outputFile, reporter.outputFile);
  assert.match(reporter.outputFile, /artifacts[\\/]ci[\\/]playwright-diagnostics/);
});

test("default execution identity stays unique for multiple campaigns in one GitHub run", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "cmm-playwright-run-identity-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const previous = {
    runId: process.env.GITHUB_RUN_ID,
    attempt: process.env.GITHUB_RUN_ATTEMPT,
    executionId: process.env.CMM_PLAYWRIGHT_EXECUTION_ID,
  };
  process.env.GITHUB_RUN_ID = "synthetic-run-42";
  process.env.GITHUB_RUN_ATTEMPT = "2";
  delete process.env.CMM_PLAYWRIGHT_EXECUTION_ID;
  context.after(() => {
    if (previous.runId === undefined) delete process.env.GITHUB_RUN_ID;
    else process.env.GITHUB_RUN_ID = previous.runId;
    if (previous.attempt === undefined) delete process.env.GITHUB_RUN_ATTEMPT;
    else process.env.GITHUB_RUN_ATTEMPT = previous.attempt;
    if (previous.executionId === undefined) delete process.env.CMM_PLAYWRIGHT_EXECUTION_ID;
    else process.env.CMM_PLAYWRIGHT_EXECUTION_ID = previous.executionId;
  });
  const first = new CompactPlaywrightDiagnosticsReporter({ repositoryRoot: directory });
  const second = new CompactPlaywrightDiagnosticsReporter({ repositoryRoot: directory });
  assert.match(first.executionId, /^gh-synthetic-run-42-a2-[0-9a-f-]{36}$/);
  assert.notEqual(first.executionId, second.executionId);
  assert.notEqual(first.outputFile, second.outputFile);
});

test("reporter captures runner errors missing from incomplete JSON reports", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "cmm-playwright-runner-error-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const outputFile = join(directory, "diagnostic.json");
  const reporter = new CompactPlaywrightDiagnosticsReporter({
    outputFile,
    investigationStateFile: "artifacts/validation/investigation-state.json",
    repositoryRoot: directory,
    recordInvestigationState: true,
  });
  reporter.onError(new Error("Error: test discovery failed: no tests found"));
  reporter.onEnd({ status: "failed" });
  const diagnostic = JSON.parse(readFileSync(outputFile, "utf8"));
  assert.equal(diagnostic.outcome, "FAIL");
  assert.equal(diagnostic.failures[0].category, "infrastructure");
  const state = JSON.parse(readFileSync(join(directory, "artifacts/validation/investigation-state.json"), "utf8"));
  assert.equal(state.attempts.length, 1);
  assert.equal(state.attempts[0].result, "FAIL");
  assert.equal(state.attempts[0].candidate.scope, "WORKTREE_LIVE");
  assert.equal(state.attempts[0].candidate.sha, "UNVERIFIED");
  assert.equal(state.attempts[0].candidate.attestable, false);
  assert.equal(state.attempts[0].fingerprintScope, "WORKTREE_LIVE_UNATTESTED");
});

test("CLI resolves its default SHA-isolated output and preserves an explicit output path", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "cmm-playwright-cli-default-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  execFileSync("git", ["init", "--quiet"], { cwd: directory });
  const reportPath = join(directory, "report.json");
  writeFileSync(reportPath, JSON.stringify({ status: "passed", stats: { expected: 1, unexpected: 0, skipped: 0, flaky: 0 } }));
  const cliPath = fileURLToPath(new URL("./playwright-compact-diagnostics.mjs", import.meta.url));
  const environment = { ...process.env };
  for (const key of ["CMM_PLAYWRIGHT_DIAGNOSTIC_PATH", "CMM_PLAYWRIGHT_EXECUTION_ID", "CMM_DYNAMIC_CANDIDATE_ROOT", "CMM_DYNAMIC_CANDIDATE_SHA", "CMM_VALIDATION_CANDIDATE_SHA", "CMM_VALIDATION_SCOPE", "CMM_CANDIDATE_SCOPE", "CMM_CANONICAL_REPO_ROOT", "CMM_I3_EVIDENCE_DIR"]) delete environment[key];
  const defaultRun = spawnSync(process.execPath, [cliPath, reportPath], { cwd: directory, env: environment, encoding: "utf8" });
  assert.equal(defaultRun.status, 0, defaultRun.stderr);
  const defaultDirectory = join(directory, "artifacts/ci/playwright-diagnostics/unverified");
  const defaultFiles = readdirSync(defaultDirectory).filter((name) => name.endsWith(".json"));
  assert.equal(defaultFiles.length, 1);
  const defaultText = readFileSync(join(defaultDirectory, defaultFiles[0]), "utf8");
  assert.ok(Buffer.byteLength(defaultText) <= 4096);
  const explicitPath = join(directory, "explicit", "diagnostic.json");
  const explicitRun = spawnSync(process.execPath, [cliPath, reportPath, explicitPath], { cwd: directory, env: environment, encoding: "utf8" });
  assert.equal(explicitRun.status, 0, explicitRun.stderr);
  assert.ok(readFileSync(explicitPath, "utf8").length > 0);

  execFileSync("git", ["config", "user.name", "Fixture"], { cwd: directory });
  execFileSync("git", ["config", "user.email", "fixture@example.invalid"], { cwd: directory });
  writeFileSync(join(directory, "tracked.txt"), "fixture\n");
  execFileSync("git", ["add", "tracked.txt"], { cwd: directory });
  execFileSync("git", ["commit", "--quiet", "-m", "baseline"], { cwd: directory });
  const baselineSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: directory, encoding: "utf8" }).trim();
  const baselineTree = execFileSync("git", ["rev-parse", "HEAD^{tree}"], { cwd: directory, encoding: "utf8" }).trim();
  const historyPath = `artifacts/ci/playwright-diagnostics/${baselineSha}/baseline.json`;
  const historyFile = join(directory, historyPath);
  mkdirSync(join(directory, `artifacts/ci/playwright-diagnostics/${baselineSha}`), { recursive: true });
  writeFileSync(historyFile, JSON.stringify({
    kind: "playwright-compact-diagnostic", outcome: "PASS", failures: [], truncated: false, omittedSignatures: 0,
    execution: { id: "baseline", candidateSha: baselineSha, candidateTreeSha: baselineTree, scope: "WORKTREE_LIVE", attestable: true, completedAt: new Date().toISOString() },
  }));
  writeFileSync(`${historyFile}.behavior.json`, JSON.stringify({
    kind: "playwright-behavioral-proof", execution: { id: "baseline", candidateSha: baselineSha, candidateTreeSha: baselineTree, attestable: true },
    campaign: { complete: true, selectionHash: "old", projects: ["chromium"], conditionsHash: "old", entries: [] },
  }));
  const comparedPath = join(directory, "compared.json");
  const comparedRun = spawnSync(process.execPath, [cliPath, reportPath, comparedPath, "--baseline=" + historyPath], { cwd: directory, env: environment, encoding: "utf8" });
  assert.equal(comparedRun.status, 0, comparedRun.stderr);
  assert.equal(JSON.parse(readFileSync(comparedPath, "utf8")).comparison.reason, "MISSING_COMPLETE_SCENARIO_EVIDENCE");
});

test("real Playwright smoke records one terminal failure, one recovered retry, and one pass without changing exit status", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "cmm-playwright-terminal-smoke-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const specDirectory = join(directory, "specs");
  mkdirSync(specDirectory, { recursive: true });
  const specFile = join(specDirectory, "reporter-smoke.spec.mjs");
  const retryState = join(directory, "retry-count.txt");
  const playwrightTestUrl = pathToFileURL(join(process.cwd(), "node_modules/@playwright/test/index.mjs")).href;
  writeFileSync(specFile, `
    import { test, expect } from ${JSON.stringify(playwrightTestUrl)};
    import { readFileSync, writeFileSync } from 'node:fs';
    test('terminal failure', () => { throw new Error('terminal {"password":"synthetic json phrase"} api_key=synthetic multi word key'); });
    test('retry recovers', () => {
      let count = 0;
      try { count = Number(readFileSync(${JSON.stringify(retryState)}, 'utf8')); } catch {}
      writeFileSync(${JSON.stringify(retryState)}, String(count + 1));
      if (count === 0) throw new Error('recovered retry password=synthetic retry phrase');
      expect(true).toBe(true);
    });
    test('success', () => expect(2 + 2).toBe(4));
  `);
  const configPath = join(directory, "playwright.config.mjs");
  const reporterPath = fileURLToPath(new URL("./playwright-compact-diagnostics.mjs", import.meta.url));
  const outputPath = join(directory, "diagnostic.json");
  const statePath = "artifacts/validation/investigation-state.json";
  writeFileSync(configPath, `export default {
    testDir: ${JSON.stringify(specDirectory)},
    testMatch: '**/*.spec.mjs', workers: 1, retries: 1, forbidOnly: true,
    outputDir: ${JSON.stringify(join(directory, "test-output"))},
    reporter: [[${JSON.stringify(reporterPath)}, { repositoryRoot: ${JSON.stringify(directory)}, outputFile: ${JSON.stringify(outputPath)}, investigationStateFile: ${JSON.stringify(statePath)}, recordInvestigationState: true, executionId: 'smoke-terminal-retry', maxBytes: 4096 }]],
  };
`);
  const cliPath = join(process.cwd(), "node_modules/playwright/cli.js");
  const result = spawnSync(process.execPath, [cliPath, "test", "--config", configPath], { cwd: directory, encoding: "utf8", timeout: 30_000 });
  assert.equal(result.status, 1, `${result.stdout}\n${result.stderr}`);
  const serialized = readFileSync(outputPath, "utf8");
  assert.ok(Buffer.byteLength(serialized) <= 4096);
  const diagnostic = JSON.parse(serialized);
  assert.equal(diagnostic.outcome, "FAIL");
  assert.deepEqual(diagnostic.stats, { expected: 1, unexpected: 1, skipped: 0, flaky: 1 });
  assert.equal(diagnostic.failures.length, 1);
  assert.match(diagnostic.failures[0].assertion, /terminal/);
  assert.doesNotMatch(serialized, /synthetic json phrase|synthetic multi word key|synthetic retry phrase/);
  const state = JSON.parse(readFileSync(join(directory, statePath), "utf8"));
  assert.equal(state.attempts.length, 1);
  assert.equal(state.attempts[0].signatureId, diagnostic.failures[0].signatureId);
});

test("reporter does not attach a mutable run to the SHA observed after HEAD advances", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "cmm-playwright-head-advance-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  execFileSync("git", ["init", "--quiet"], { cwd: directory });
  execFileSync("git", ["config", "user.name", "Fixture"], { cwd: directory });
  execFileSync("git", ["config", "user.email", "fixture@example.invalid"], { cwd: directory });
  const spec = join(directory, "e2e/pilot.spec.ts");
  const statePath = "artifacts/validation/investigation-state.json";
  mkdirSync(join(directory, "e2e"), { recursive: true });
  writeFileSync(spec, "test('pilot', () => {});\n");
  execFileSync("git", ["add", "e2e/pilot.spec.ts"], { cwd: directory });
  execFileSync("git", ["commit", "--quiet", "-m", "initial"], { cwd: directory });
  const firstSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: directory, encoding: "utf8" }).trim();
  const previous = Object.fromEntries(["CMM_VALIDATION_CANDIDATE_SHA", "CMM_CANDIDATE_SCOPE", "CMM_DYNAMIC_CANDIDATE_ROOT", "CMM_CANONICAL_REPO_ROOT"]
    .map((key) => [key, process.env[key]]));
  process.env.CMM_VALIDATION_CANDIDATE_SHA = firstSha;
  process.env.CMM_CANDIDATE_SCOPE = "COMMITTED_SNAPSHOT";
  delete process.env.CMM_DYNAMIC_CANDIDATE_ROOT;
  delete process.env.CMM_CANONICAL_REPO_ROOT;
  context.after(() => {
    for (const [key, value] of Object.entries(previous)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
  });
  const reporter = new CompactPlaywrightDiagnosticsReporter({ repositoryRoot: directory, outputFile: "diagnostic.json", investigationStateFile: statePath, recordInvestigationState: true });
  assert.equal(reporter.candidateIdentity.attestable, false);
  writeFileSync(spec, "test('pilot changed after run start', () => {});\n");
  execFileSync("git", ["add", "e2e/pilot.spec.ts"], { cwd: directory });
  execFileSync("git", ["commit", "--quiet", "-m", "advance head"], { cwd: directory });
  const secondSha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: directory, encoding: "utf8" }).trim();
  reporter.onEnd(report([{ message: "terminal error", scenario: "pilot" }]));
  const state = JSON.parse(readFileSync(join(directory, statePath), "utf8"));
  assert.equal(state.attempts[0].candidate.sha, "UNVERIFIED");
  assert.equal(state.attempts[0].candidate.treeSha, "UNVERIFIED");
  assert.equal(state.attempts[0].candidate.scope, "WORKTREE_LIVE");
  assert.equal(state.attempts[0].fingerprintScope, "WORKTREE_LIVE_UNATTESTED");
  assert.notEqual(state.attempts[0].candidate.sha, firstSha);
  assert.notEqual(state.attempts[0].candidate.sha, secondSha);
});

test("reporter attests the exact clean GitHub checkout and revokes that identity when tracked source changes", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "cmm-playwright-ci-checkout-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  execFileSync("git", ["init", "--quiet"], { cwd: directory });
  execFileSync("git", ["config", "user.name", "Fixture"], { cwd: directory });
  execFileSync("git", ["config", "user.email", "fixture@example.invalid"], { cwd: directory });
  const spec = join(directory, "e2e/pilot.spec.ts");
  mkdirSync(join(directory, "e2e"), { recursive: true });
  writeFileSync(spec, "test('pilot', () => {});\n");
  execFileSync("git", ["add", "e2e/pilot.spec.ts"], { cwd: directory });
  execFileSync("git", ["commit", "--quiet", "-m", "CI checkout"], { cwd: directory });
  const sha = execFileSync("git", ["rev-parse", "HEAD"], { cwd: directory, encoding: "utf8" }).trim();
  const tree = execFileSync("git", ["rev-parse", "HEAD^{tree}"], { cwd: directory, encoding: "utf8" }).trim();
  const keys = ["GITHUB_ACTIONS", "GITHUB_SHA", "CMM_DYNAMIC_CANDIDATE_ROOT", "CMM_DYNAMIC_CANDIDATE_SHA", "CMM_VALIDATION_CANDIDATE_SHA", "CMM_VALIDATION_SCOPE", "CMM_CANDIDATE_SCOPE", "CMM_CANONICAL_REPO_ROOT"];
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  try {
    process.env.GITHUB_ACTIONS = "true";
    process.env.GITHUB_SHA = sha;
    for (const key of keys.slice(2)) delete process.env[key];
    const reporter = new CompactPlaywrightDiagnosticsReporter({ repositoryRoot: directory, executionId: "gh-42-a1-ci-checkout", outputFile: "diagnostic.json", investigationStateFile: false });
    assert.equal(reporter.candidateIdentity.attestable, true);
    assert.equal(reporter.candidateIdentity.treeSha, tree);
    reporter.onBegin({ projects: [] }, { allTests: () => [] });
    reporter.onEnd(report([{ message: "terminal assertion failure", scenario: "pilot" }]));
    const diagnostic = JSON.parse(readFileSync(join(directory, "diagnostic.json"), "utf8"));
    assert.equal(diagnostic.execution.candidateSha, sha);
    assert.equal(diagnostic.execution.candidateTreeSha, tree);
    assert.equal(diagnostic.execution.scope, "CI_CHECKOUT");
    assert.equal(diagnostic.execution.attestationMethod, "github-actions-checkout-v1");
    assert.equal(diagnostic.execution.attestable, true);

    const changedReporter = new CompactPlaywrightDiagnosticsReporter({ repositoryRoot: directory, executionId: "gh-42-a1-changed-checkout", outputFile: "changed.json", investigationStateFile: false });
    assert.equal(changedReporter.candidateIdentity.attestable, true);
    writeFileSync(spec, "test('changed after reporter start', () => {});\n");
    changedReporter.onBegin({ projects: [] }, { allTests: () => [] });
    changedReporter.onEnd(report([{ message: "terminal assertion failure", scenario: "pilot" }]));
    const changed = JSON.parse(readFileSync(join(directory, "changed.json"), "utf8"));
    assert.equal(changed.execution.candidateSha, null);
    assert.equal(changed.execution.candidateTreeSha, null);
    assert.equal(changed.execution.attestable, false);
  } finally {
    for (const [key, value] of Object.entries(previous)) if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
});

test("classifies the committed-runtime guard as an infrastructure preflight blocker", () => {
  const result = buildCompactPlaywrightDiagnostic({ status: "failed" }, {
    observedErrors: [{ error: new Error("Visual evidence requires committed application and pilot-harness paths."), phase: "runner" }],
  });
  assert.equal(result.diagnostic.failures[0].category, "infrastructure");
  assert.equal(result.diagnostic.firstSignal.code, "Error");
});

test("groups normalized failures, separates observed facts from supposed cause, extracts business state, and builds repro command", () => {
  const r = report([
    {
      scenario: "scenario A",
      message: "POST /api/reports/generations failed: SQLSTATE 23514 check_violation on 11111111-1111-4111-8111-111111111111",
      code: "PG_ERROR",
    },
    {
      scenario: "scenario B",
      message: "POST /api/reports/generations failed: SQLSTATE 23514 check_violation on 22222222-2222-4222-8222-222222222222",
      code: "PG_ERROR",
    },
  ]);
  const result = buildCompactPlaywrightDiagnostic(r, {
    diagnosticPath: "artifacts/ci/playwright-diagnostics/unverified/run-1.json",
  });
  assert.equal(result.diagnostic.failures.length, 2);
  assert.equal(result.diagnostic.normalizedGroups.length, 1);
  assert.equal(result.diagnostic.normalizedGroups[0].occurrences, 2);
  assert.equal(result.diagnostic.normalizedGroups[0].diagnosticKind, "persistance");
  assert.equal(result.diagnostic.failures[0].diagnosticKind, "persistance");
  assert.ok(result.diagnostic.failures[0].observedFacts.some((f) => f.includes("sqlstate=23514")));
  assert.match(result.diagnostic.failures[0].supposedCause, /hypothèse/);
  assert.equal(result.diagnostic.failures[0].businessState.sqlstate, "23514");
  assert.equal(result.diagnostic.failures[0].businessState.route, "/api/reports/generations");
  assert.match(result.diagnostic.failures[0].reproCommand, /npx playwright test 'e2e\/pilot\.spec\.ts' --project 'chromium'/);
  assert.match(result.diagnostic.failures[0].reproCommand, /--grep '\^scenario A\$'/);
  assert.equal(result.diagnostic.evidenceRefs.diagnostic, "artifacts/ci/playwright-diagnostics/unverified/run-1.json");

  const distinctFailures = buildCompactPlaywrightDiagnostic(report([
    { message: "Expected: saved\n    at POST /api/actions/confirm SQLSTATE 23514" },
    { message: "Expected: saved\n    at POST /api/reports/generations SQLSTATE 23514" },
    { message: "Expected: saved\n    at POST /api/reports/generations SQLSTATE 23503" },
  ]), { maxBytes: 16_000 }).diagnostic;
  assert.equal(distinctFailures.normalizedGroups.length, 3);
});

const campaignEntry = (scenario, status, failureSignatures = []) => ({
  id: createHashForTest(scenario), file: "e2e/pilot.spec.ts", project: "chromium", scenario, status, failureSignatures,
});
const createHashForTest = (text) => createHash("sha256").update(text).digest("hex");
const campaignEvidence = (entries, changes = {}) => ({
  complete: true, selectionHash: createHashForTest(entries.map((entry) => entry.id).sort().join("|")),
  projects: ["chromium"], conditionsHash: "condition-a", conditions: { retries: 1 }, entries, ...changes,
});
const sig = (signatureId, scenario) => ({ signatureId, scenario });
const historicalDiagnostic = (failures, entries, changes = {}) => ({
  kind: "playwright-compact-diagnostic", outcome: "FAIL", execution: { id: "old", scope: "DYNAMIC_CANDIDATE" },
  stats: { expected: 2, unexpected: failures.length, skipped: 0, flaky: 0 }, failures,
  campaignEvidence: campaignEvidence(entries, changes), truncated: false, omittedSignatures: 0,
});
const currentDiagnostic = (failures, entries, changes = {}) => ({
  kind: "playwright-compact-diagnostic", outcome: "PASS", execution: { id: "new", scope: "DYNAMIC_CANDIDATE" },
  stats: { expected: entries.filter((entry) => entry.status === "passed").length, unexpected: failures.length, skipped: entries.filter((entry) => entry.status === "skipped").length, flaky: entries.filter((entry) => entry.status === "flaky").length },
  failures, campaignEvidence: campaignEvidence(entries, changes), truncated: false, omittedSignatures: 0,
});

test("compares only identical full or targeted campaigns and requires a positive pass to resolve", () => {
  const baselineEntries = [campaignEntry("fixed scenario", "failed", ["f1"]), campaignEntry("still broken", "failed", ["f2"]), campaignEntry("formerly passing", "passed")];
  const currentEntries = [campaignEntry("fixed scenario", "passed"), campaignEntry("still broken", "failed", ["f2"]), campaignEntry("formerly passing", "failed", ["f3"])];
  const baseline = historicalDiagnostic([sig("f1", "fixed scenario"), sig("f2", "still broken")], baselineEntries);
  const cmp = compareCompactDiagnostics(currentDiagnostic([sig("f2", "still broken"), sig("f3", "formerly passing")], currentEntries), baseline);
  assert.equal(cmp.comparable, true);
  assert.deepEqual(cmp.resolus, ["f1"]);
  assert.deepEqual(cmp.persistants, ["f2"]);
  assert.deepEqual(cmp.nouveaux, ["f3"]);

  const targeted = currentDiagnostic([sig("f2", "still broken")], [currentEntries[1]]);
  const fullVsTargeted = compareCompactDiagnostics(targeted, baseline);
  assert.equal(fullVsTargeted.comparable, false);
  assert.equal(fullVsTargeted.reason, "SCENARIO_SELECTION_MISMATCH");
  assert.ok(fullVsTargeted.nonExecutes.includes("fixed scenario"));
  assert.ok(fullVsTargeted.nonExecutes.includes("formerly passing"));
});

test("does not resolve skipped or unselected scenarios and identifies recovered retries individually", () => {
  const baselineEntries = [campaignEntry("skip this", "failed", ["s1"]), campaignEntry("retry me", "failed", ["s2"]), campaignEntry("not selected", "failed", ["s3"])];
  const currentEntries = [campaignEntry("skip this", "skipped"), campaignEntry("retry me", "flaky")];
  const baseline = historicalDiagnostic([sig("s1", "skip this"), sig("s2", "retry me"), sig("s3", "not selected")], baselineEntries);
  const current = currentDiagnostic([], currentEntries);
  const cmp = compareCompactDiagnostics(current, baseline);
  assert.equal(cmp.comparable, false);
  assert.equal(cmp.reason, "SCENARIO_SELECTION_MISMATCH");
  assert.ok(cmp.nonExecutes.includes("skip this"));
  assert.ok(cmp.nonExecutes.includes("not selected"));
  assert.ok(cmp.intermittents.includes("retry me"));
  assert.deepEqual(cmp.resolus, []);
});

test("marks reports without complete signatures or with truncation non-comparable", () => {
  const entries = [campaignEntry("one", "failed", ["s1"])];
  const baseline = historicalDiagnostic([sig("s1", "one")], entries);
  const current = { ...currentDiagnostic([], [campaignEntry("one", "passed")]), truncated: true, omittedSignatures: 1 };
  assert.equal(compareCompactDiagnostics(current, baseline).reason, "TRUNCATED_FAILURE_EVIDENCE");
  assert.equal(compareCompactDiagnostics({ ...current, truncated: false, omittedSignatures: 0, campaignEvidence: null }, baseline).reason, "MISSING_COMPLETE_SCENARIO_EVIDENCE");
});

test("requires equal browser projects and execution conditions", () => {
  const entry = campaignEntry("same", "passed");
  const base = historicalDiagnostic([], [entry]);
  assert.equal(compareCompactDiagnostics(currentDiagnostic([], [entry], { projects: ["firefox"] }), base).reason, "PROJECT_MISMATCH");
  assert.equal(compareCompactDiagnostics(currentDiagnostic([], [entry], { conditionsHash: "different" }), base).reason, "EXECUTION_CONDITIONS_MISMATCH");
  assert.equal(compareCompactDiagnostics({ ...currentDiagnostic([], [entry]), execution: { scope: "COMMITTED_SNAPSHOT" } }, base).reason, "SCOPE_MISMATCH");
});
