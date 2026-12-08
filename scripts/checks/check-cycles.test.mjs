import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";

import { buildArchitectureCycleReport, compareCycleBaseline, cycleFingerprint, formatCycleDiagnostic, normalizeCycleReport, runCycleGate } from "./check-cycles.mjs";

const ENABLED_CYCLE_POLICY = { status: "ENABLED" };

test("cycle analysis is skipped only when an active SKIPPED_BY_POLICY policy is supplied", async () => {
  let called = false;
  const result = await runCycleGate({
    cyclePolicy: { status: "SKIPPED_BY_POLICY", reason: "fixture policy" },
    runAudit: () => {
      called = true;
      throw new Error("Cycle runner must not run while explicitly suspended");
    },
  });
  assert.equal(result.status, "SKIPPED_BY_POLICY");
  assert.equal(result.gateStatus, "SKIPPED_BY_POLICY");
  assert.equal(called, false);
});

test("cycle fingerprints are stable regardless of member order", () => {
  assert.equal(cycleFingerprint({ members: ["b", "a"], edges: [{ to: "b", from: "a" }] }), cycleFingerprint({ edges: [{ from: "a", to: "b" }], members: ["a", "b"] }));
});

test("new and stale cycles are both reported", () => {
  const current = normalizeCycleReport({ status: "clean", enumeration: "complete", cycles: [{ members: ["a", "b"] }] });
  const baseline = normalizeCycleReport({ status: "clean", enumeration: "complete", cycles: [{ members: ["legacy", "cycle"] }] });
  const result = compareCycleBaseline(current, baseline);
  assert.equal(result.added.length, 1);
  assert.equal(result.stale.length, 1);
});

test("incomplete GitNexus reports fail closed", () => {
  assert.throws(() => normalizeCycleReport({ status: "clean", enumeration: "partial", cycles: [] }), /malformed or incomplete/);
});

test("a complete clean report passes", async () => {
  const result = await runCycleGate({
    cyclePolicy: ENABLED_CYCLE_POLICY,
    runAudit: () => ({ status: 0, stdout: JSON.stringify({ status: "clean", enumeration: "complete", cycles: [] }), stderr: "" }),
  });
  assert.deepEqual(result.cycles, []);
  assert.deepEqual(result.comparison, { added: [], stale: [] });
  assert.equal(result.gateStatus, "PASS");
});

test("a new cycle fails with a stable fingerprint and readable files", async () => {
  const cycle = { files: ["a.ts", "b.ts", "a.ts"] };
  const result = await runCycleGate({
    cyclePolicy: ENABLED_CYCLE_POLICY,
    runAudit: () => ({ status: 1, stdout: JSON.stringify({ status: "cycles_found", enumeration: "complete", cycles: [cycle] }), stderr: "" }),
  });
  assert.deepEqual(result.comparison.added, [cycleFingerprint(cycle)]);
  assert.equal(formatCycleDiagnostic(cycle), "files=a.ts -> b.ts -> a.ts");
  assert.equal(result.gateStatus, "FAIL_NEW_CYCLE");
});

test("a failed GitNexus process without a report is classified as host environment", async () => {
  await assert.rejects(
    () => runCycleGate({ cyclePolicy: ENABLED_CYCLE_POLICY, runAudit: () => ({ status: 1, stdout: "", stderr: "GitNexus crashed" }) }),
    (error) => error.code === "HOST_ENVIRONMENT" && /exited with code 1/.test(error.message),
  );
});

test("a successful GitNexus process without a report remains a malformed report", async () => {
  await assert.rejects(
    () => runCycleGate({ cyclePolicy: ENABLED_CYCLE_POLICY, runAudit: () => ({ status: 0, stdout: "", stderr: "" }) }),
    (error) => error.code === "MALFORMED_REPORT" && /no JSON report/.test(error.message),
  );
});

test("a failed analyze phase is classified before cycle JSON parsing", async () => {
  await assert.rejects(
    () => runCycleGate({
      cyclePolicy: ENABLED_CYCLE_POLICY,
      runAudit: () => ({
        status: 1,
        stdout: "GITNEXUS_STEP_FAILED: analyze --index-only\n",
        stderr: "",
      }),
    }),
    (error) => error.code === "HOST_ENVIRONMENT" && /analyze --index-only/.test(error.message),
  );
});

test("a GitNexus host timeout is classified explicitly", async () => {
  await assert.rejects(
    () => runCycleGate({
      cyclePolicy: ENABLED_CYCLE_POLICY,
      runAudit: () => ({
        status: 1,
        stdout: "",
        stderr: "HOST_ENVIRONMENT: GitNexus command timed out",
      }),
    }),
    (error) => error.code === "TIMEOUT" && /HOST_ENVIRONMENT: GitNexus command timed out/.test(error.message),
  );
});

test("a GitNexus runner absence is classified before JSON parsing", async () => {
  await assert.rejects(
    () => runCycleGate({
      cyclePolicy: ENABLED_CYCLE_POLICY,
      runAudit: () => ({
        status: 1,
        stdout: "",
        stderr: "GITNEXUS_PREFLIGHT\nHOST_ENVIRONMENT: GitNexus runner missing",
      }),
    }),
    (error) => error.code === "RUNNER_MISSING" && /HOST_ENVIRONMENT: GitNexus runner missing/.test(error.message),
  );
});

test("a stale baseline is classified separately from a new cycle", async () => {
  const cycle = { members: ["legacy.ts"] };
  const result = await runCycleGate({
    cyclePolicy: ENABLED_CYCLE_POLICY,
    runAudit: () => ({ status: 0, stdout: JSON.stringify({ status: "clean", enumeration: "complete", cycles: [] }), stderr: "" }),
    baseline: {
      schemaVersion: 1,
      tool: "gitnexus",
      toolVersion: "1.6.12",
      sourceCommit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
      cycles: [cycleFingerprint(cycle)],
    },
  });
  assert.equal(result.gateStatus, "FAIL_STALE_BASELINE");
  assert.deepEqual(result.comparison.stale, [cycleFingerprint(cycle)]);
});

test("buildArchitectureCycleReport distingue cycles runtime, type-only et tests et filtre par scope", () => {
  const graph = {
    gitSha: "a".repeat(40),
    nodes: [
      { path: "apps/web/src/a.ts" },
      { path: "apps/web/src/b.ts" },
      { path: "apps/web/src/t1.ts" },
      { path: "apps/web/src/t2.ts" },
      { path: "apps/web/src/a.test.ts" },
      { path: "apps/mobile/src/m1.ts" },
      { path: "apps/mobile/src/m2.ts" },
    ],
    edges: [
      { from: "apps/web/src/a.ts", to: "apps/web/src/b.ts", kind: "runtime", sourceKind: "runtime" },
      { from: "apps/web/src/b.ts", to: "apps/web/src/a.ts", kind: "runtime", sourceKind: "runtime" },
      { from: "apps/web/src/t1.ts", to: "apps/web/src/t2.ts", kind: "type-only", sourceKind: "runtime" },
      { from: "apps/web/src/t2.ts", to: "apps/web/src/t1.ts", kind: "runtime", sourceKind: "runtime" },
      { from: "apps/web/src/a.test.ts", to: "apps/web/src/a.ts", kind: "runtime", sourceKind: "test" },
      { from: "apps/web/src/a.ts", to: "apps/web/src/a.test.ts", kind: "runtime", sourceKind: "runtime" },
      { from: "apps/mobile/src/m1.ts", to: "apps/mobile/src/m2.ts", kind: "type-only", sourceKind: "runtime" },
      { from: "apps/mobile/src/m2.ts", to: "apps/mobile/src/m1.ts", kind: "type-only", sourceKind: "runtime" },
    ],
  };

  const allReport = buildArchitectureCycleReport(graph, "all");
  assert.equal(allReport.status, "cycles_found");
  assert.deepEqual(allReport.counts, { runtime: 1, typeOnly: 2, tests: 1 });
  assert.deepEqual(allReport.cycles[0].files, ["apps/web/src/a.ts", "apps/web/src/b.ts"]);

  const mobileReport = buildArchitectureCycleReport(graph, "mobile");
  assert.equal(mobileReport.status, "clean");
  assert.deepEqual(mobileReport.counts, { runtime: 0, typeOnly: 1, tests: 0 });
  assert.deepEqual(mobileReport.cycles, []);

  const webReport = buildArchitectureCycleReport(graph, "web");
  assert.equal(webReport.status, "cycles_found");
  assert.deepEqual(webReport.counts, { runtime: 1, typeOnly: 1, tests: 1 });
});
