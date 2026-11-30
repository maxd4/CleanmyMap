import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test } from "node:test";

import { buildCompactPlaywrightDiagnostic, CompactPlaywrightDiagnosticsReporter } from "./playwright-compact-diagnostics.mjs";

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
    observedErrors: [{ error: new Error("intermediate retry failed password=local-secret"), phase: "failed" }],
  });
  assert.equal(result.diagnostic.outcome, "PASS");
  assert.deepEqual(result.diagnostic.stats, { expected: 1, unexpected: 1, skipped: 0, flaky: 1 });
  assert.equal(result.diagnostic.failures.length, 0);
  assert.doesNotMatch(result.serialized, /intermediate retry|local-secret/);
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
    i3EvidenceDirectory: directory, candidateIdentity: { sha: candidateSha }, executionId,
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
    i3EvidenceDirectory: directory, candidateIdentity: { sha: candidateSha }, executionId,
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
    maxBytes: 1024, i3EvidenceDirectory: directory, candidateIdentity: { sha: candidateSha }, executionId,
  });
  const diagnostic = JSON.parse(result.serialized);
  assert.ok(result.bytes <= 1024);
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
});

test("reporter writes compact output to a private local path and keeps the default cap", (context) => {
  const directory = mkdtempSync(join(tmpdir(), "cmm-playwright-reporter-"));
  context.after(() => rmSync(directory, { recursive: true, force: true }));
  const reporter = new CompactPlaywrightDiagnosticsReporter({ repositoryRoot: directory, executionId: "run-one" });
  reporter.onEnd(report([{ message: "Timeout waiting for webServer", code: "TIMEOUT" }]));
  const outputFile = reporter.outputFile;
  const written = readFileSync(outputFile, "utf8");
  assert.ok(Buffer.byteLength(written) <= 4096);
  assert.match(written, /infrastructure/);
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
});

test("classifies the committed-runtime guard as an infrastructure preflight blocker", () => {
  const result = buildCompactPlaywrightDiagnostic({ status: "failed" }, {
    observedErrors: [{ error: new Error("Visual evidence requires committed application and pilot-harness paths."), phase: "runner" }],
  });
  assert.equal(result.diagnostic.failures[0].category, "infrastructure");
  assert.equal(result.diagnostic.firstSignal.code, "Error");
});
