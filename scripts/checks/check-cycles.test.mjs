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
      tool: "architecture-import-graph",
      toolVersion: "1.0.0",
      sourceCommit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
      cycles: [cycleFingerprint(cycle)],
    },
  });
  assert.equal(result.gateStatus, "FAIL_STALE_BASELINE");
  assert.deepEqual(result.comparison.stale, [cycleFingerprint(cycle)]);
});

test("buildArchitectureCycleReport distingue cycles runtime, auto-imports, type-only et tests et filtre par scope", () => {
  const graph = {
    gitSha: "a".repeat(40),
    provenance: { gitRef: null, measuredSource: "filesystem", verified: false },
    summary: { unresolvedInternalImports: 1 },
    findings: { unresolvedInternal: [{ from: "apps/web/src/a.ts", specifier: "./missing", line: 1 }] },
    nodes: [
      { path: "apps/web/src/a.ts" },
      { path: "apps/web/src/b.ts" },
      { path: "apps/web/src/self.ts" },
      { path: "apps/web/src/t1.ts" },
      { path: "apps/web/src/t2.ts" },
      { path: "apps/web/src/a.test.ts" },
      { path: "apps/mobile/src/m1.ts" },
      { path: "apps/mobile/src/m2.ts" },
    ],
    edges: [
      { from: "apps/web/src/a.ts", to: "apps/web/src/b.ts", kind: "runtime", sourceKind: "runtime" },
      { from: "apps/web/src/b.ts", to: "apps/web/src/a.ts", kind: "runtime", sourceKind: "runtime" },
      { from: "apps/web/src/self.ts", to: "apps/web/src/self.ts", kind: "runtime", sourceKind: "runtime" },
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
  assert.equal(allReport.enumeration, "partial");
  assert.equal(allReport.completeness, "PARTIAL_UNRESOLVED_IMPORTS");
  assert.equal(allReport.unresolvedInternalImports, 1);
  assert.deepEqual(allReport.counts, { runtime: 2, typeOnly: 2, tests: 1 });
  assert.deepEqual(allReport.cycles.map((c) => c.files), [
    ["apps/web/src/a.ts", "apps/web/src/b.ts"],
    ["apps/web/src/self.ts"],
  ]);

  const mobileReport = buildArchitectureCycleReport(graph, "mobile");
  assert.equal(mobileReport.status, "clean");
  assert.equal(mobileReport.enumeration, "complete");
  assert.equal(mobileReport.completeness, "COMPLETE");
  assert.equal(mobileReport.unresolvedInternalImports, 0);
  assert.deepEqual(mobileReport.counts, { runtime: 0, typeOnly: 1, tests: 0 });
  assert.deepEqual(mobileReport.cycles, []);

  const webReport = buildArchitectureCycleReport(graph, "web");
  assert.equal(webReport.status, "cycles_found");
  assert.equal(webReport.enumeration, "partial");
  assert.equal(webReport.unresolvedInternalImports, 1);
  assert.deepEqual(webReport.counts, { runtime: 2, typeOnly: 1, tests: 1 });
});

test("buildArchitectureCycleReport et runCycleGate refusent un graphe absent, vide ou sans provenance valide", async () => {
  assert.throws(() => buildArchitectureCycleReport(null), /Graphe architectural absent ou malformé/);
  assert.throws(() => buildArchitectureCycleReport({ nodes: [], edges: [] }), /aucun nœud mesuré/);
  assert.throws(
    () => buildArchitectureCycleReport({ nodes: [{ path: "a.ts" }], edges: [], gitSha: "invalid" }),
    /Provenance du graphe architectural invalide/,
  );
  assert.throws(
    () => buildArchitectureCycleReport({ nodes: [{ path: "a.ts" }], edges: [], gitSha: "a".repeat(40) }),
    /Métadonnées de provenance du graphe architectural absentes/,
  );
  await assert.rejects(
    () => runCycleGate({ cyclePolicy: ENABLED_CYCLE_POLICY, graphBuilder: () => null }),
    (error) => error.code === "MALFORMED_REPORT",
  );
});

test("assertBaselineFresh refuse une baseline pointant sur un ancien moteur gitnexus", async () => {
  await assert.rejects(
    () => runCycleGate({
      cyclePolicy: ENABLED_CYCLE_POLICY,
      expectedSha: "a".repeat(40),
      requireVerifiedProvenance: false,
      graphBuilder: () => ({
        gitSha: "a".repeat(40),
        provenance: { gitRef: null, measuredSource: "filesystem", verified: false },
        nodes: [{ path: "apps/web/src/a.ts" }],
        edges: [],
      }),
      baseline: {
        schemaVersion: 1,
        tool: "gitnexus",
        toolVersion: "1.6.12",
        sourceCommit: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
        cycles: [],
      },
    }),
    (error) => error.code === "MALFORMED_REPORT" && /malformed or tool mismatch/.test(error.message),
  );
});

test("runCycleGate refuse un SHA divergent, une provenance non vérifiée et un graphe partiel sans cycle détecté", async () => {
  const head = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  const validBaseline = {
    schemaVersion: 1,
    tool: "architecture-import-graph",
    toolVersion: "1.0.0",
    sourceCommit: head,
    cycles: [],
  };
  const shaA = "a".repeat(40);
  const shaB = "b".repeat(40);

  await assert.rejects(
    () => runCycleGate({
      cyclePolicy: ENABLED_CYCLE_POLICY,
      expectedSha: shaB,
      baseline: validBaseline,
      graphBuilder: () => ({
        gitSha: shaA,
        provenance: { gitRef: shaA, measuredSource: "git", verified: true },
        nodes: [{ path: "apps/web/src/a.ts" }],
        edges: [],
      }),
    }),
    (error) => error.code === "MALFORMED_REPORT" && /divergente/.test(error.message),
  );

  await assert.rejects(
    () => runCycleGate({
      cyclePolicy: ENABLED_CYCLE_POLICY,
      expectedSha: shaA,
      requireVerifiedProvenance: true,
      baseline: validBaseline,
      graphBuilder: () => ({
        gitSha: shaA,
        provenance: { gitRef: null, measuredSource: "filesystem", verified: false },
        nodes: [{ path: "apps/web/src/a.ts" }],
        edges: [],
      }),
    }),
    (error) => error.code === "MALFORMED_REPORT" && /non vérifiée/.test(error.message),
  );

  await assert.rejects(
    () => runCycleGate({
      cyclePolicy: ENABLED_CYCLE_POLICY,
      expectedSha: shaA,
      requireVerifiedProvenance: true,
      baseline: validBaseline,
      graphBuilder: () => ({
        gitSha: shaA,
        provenance: { gitRef: shaA, measuredSource: "git", verified: true },
        summary: { unresolvedInternalImports: 1, outOfScopeImports: 1 },
        findings: {
          unresolvedInternal: [{ from: "apps/web/src/a.ts", specifier: "./missing", line: 1 }],
          outOfScopeImports: [{ from: "apps/web/src/a.ts", specifier: "./data.json", line: 2 }],
        },
        nodes: [{ path: "apps/web/src/a.ts" }],
        edges: [],
      }),
    }),
    (error) => error.code === "INCOMPLETE_GRAPH" && /import\(s\) interne\(s\) non résolu\(s\)/.test(error.message),
  );

  const outOfScopeClean = await runCycleGate({
    cyclePolicy: ENABLED_CYCLE_POLICY,
    expectedSha: shaA,
    requireVerifiedProvenance: true,
    baseline: validBaseline,
    graphBuilder: () => ({
      gitSha: shaA,
      provenance: { gitRef: shaA, measuredSource: "git", verified: true },
      summary: { unresolvedInternalImports: 0, outOfScopeImports: 2 },
      findings: {
        unresolvedInternal: [],
        outOfScopeImports: [
          { from: "apps/web/src/a.ts", specifier: "./data.json", line: 2 },
          { from: "apps/web/src/a.ts", specifier: "../../../scripts/tool.mjs", line: 3 },
        ],
      },
      nodes: [{ path: "apps/web/src/a.ts" }],
      edges: [],
    }),
  });
  assert.equal(outOfScopeClean.gateStatus, "PASS");
  assert.equal(outOfScopeClean.report.enumeration, "complete");
  assert.equal(outOfScopeClean.report.outOfScopeImports, 2);
});
