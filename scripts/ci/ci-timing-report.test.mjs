import assert from "node:assert/strict";
import test from "node:test";
import {
  formatTimingMarkdown,
  loadTimingBaseline,
  parsePlaywrightJsonReport,
  sanitizeTimingLabel,
  summarizeTimings,
} from "./ci-timing-report.mjs";

test("sanitizeTimingLabel redacts forbidden public artifact terms", () => {
  const sanitized = sanitizeTimingLabel("security-02-two-sessions session_token bearer");
  assert.equal(sanitized.includes("session_token"), false);
  assert.equal(sanitized.includes("bearer"), false);
});

test("summarizeTimings identifies slowest items and regressions", () => {
  const summary = summarizeTimings(
    [
      { name: "fast.sql", outcome: "PASS", durationMs: 500 },
      { name: "medium.sql", outcome: "PASS", durationMs: 12000 },
      { name: "slow.sql", outcome: "PASS", durationMs: 42000 },
    ],
    {
      slowThresholdMs: 30_000,
      baselineDurationsMs: { "medium.sql": 5000 },
    },
  );

  assert.equal(summary.count, 3);
  assert.equal(summary.totalDurationMs, 54500);
  assert.equal(summary.slowest[0].name, "slow.sql");
  assert.equal(summary.regressions.length, 2);
  assert.equal(summary.regressions[0].reason, "exceeded-threshold");
  assert.equal(summary.regressions[1].reason, "exceeded-baseline");
});

test("parsePlaywrightJsonReport extracts durations and formats markdown", () => {
  const entries = parsePlaywrightJsonReport({
    suites: [
      {
        suites: [
          {
            projectName: "action sharing",
            specs: [
              {
                title: "creates and shares action",
                tests: [{ results: [{ status: "passed", duration: 1234 }] }],
              },
            ],
          },
        ],
      },
    ],
  });

  assert.equal(entries.length, 1);
  assert.equal(entries[0].durationMs, 1234);
  const md = formatTimingMarkdown("E2E", summarizeTimings(entries));
  assert.match(md, /\[action sharing\] creates and shares action/);

  const testLevelProject = parsePlaywrightJsonReport({
    suites: [
      {
        title: "e2e/action-sharing.spec.ts",
        specs: [
          {
            title: "shares action",
            tests: [{ projectName: "action sharing", results: [{ status: "passed", duration: 500 }] }],
          },
        ],
      },
    ],
  });
  assert.equal(testLevelProject[0].project, "action sharing");
  assert.equal(testLevelProject[0].name, "[action sharing] shares action");
  assert.deepEqual(loadTimingBaseline(), {});
});

test("timing distinguishes unexecuted and skipped scenarios from retries and measured durations", () => {
  const entries = parsePlaywrightJsonReport({ suites: [{ specs: [
    { title: "not executed", tests: [{ results: [] }] },
    { title: "skipped", tests: [{ results: [{ status: "skipped", duration: 0 }] }] },
    { title: "retry", tests: [{ status: "flaky", results: [{ status: "failed", duration: 800 }, { status: "passed", duration: 500 }] }] },
    { title: "missing duration", tests: [{ results: [{ status: "passed" }] }] },
  ] }] });
  const summary = summarizeTimings(entries);
  assert.equal(summary.count, 4);
  assert.equal(summary.measuredCount, 1);
  assert.equal(summary.attemptedCount, 2);
  assert.equal(summary.notRunCount, 1);
  assert.equal(summary.skippedCount, 1);
  assert.equal(summary.flakyCount, 1);
  assert.equal(summary.totalDurationMs, 1300);
  assert.equal(summary.slowest[0].attempts, 2);
  assert.equal(summary.slowest[0].outcome, "flaky");
  assert.match(formatTimingMarkdown("E2E", summary), /not wall clock/);
});

test("timing redacts values as well as key names before public summary generation", () => {
  const label = sanitizeTimingLabel('scenario password="synthetic secret phrase" user@example.test https://localhost/path?private=synthetic-query');
  assert.doesNotMatch(label, /synthetic secret phrase|user@example\.test|synthetic-query/);
  assert.match(label, /\[REDACTED\]/);
});
