import { temporaryRepositoryEnvironment, temporaryRepositoryGit } from "../ci/test-repository-environment.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import test from "node:test";

import {
  acquireImprovement,
  baselineKey,
  classifyComplexityCategory,
  getComplexityTarget,
  classifyFileKind,
  compareLegacyValue,
  deriveFunctionIdentity,
  createFunctionMetadataResolver,
  listFunctionMetadata,
  evaluateNewMetric,
  intersectsChangedFunction,
  evaluateBaselinedMetric,
  isSubstantiallyChanged,
  FUNCTION_IDENTITY_SCHEME,
  FUNCTION_IDENTITY_SCHEME_VERSION,
  validateBaselineShape,
  COMPLEXITY_POLICY_FINGERPRINT,
} from "./complexity-policy.mjs";
import { assertBaselineFresh, evaluateMetrics, isComplexitySourcePath, parseChangedDiffText, resolveChangedFrom } from "./check-complexity-policy.mjs";
import { classifyFileKind as classifyTopHeavyFileKind } from "./top-heavy-measurement.mjs";

test("complexity and function-length targets distinguish PASS, REVIEW, and blocking boundaries", () => {
  const categories = [
    ["complexity", "métier/domain pur", 15, 20],
    ["complexity", "runtime/services/orchestration", 20, 25],
    ["complexity", "hooks", 20, 25],
    ["complexity", "React/JSX", 20, 25],
    ["complexity", "routes API", 20, 25],
    ["functionLength", "métier/domain pur", 60, 100],
    ["functionLength", "runtime/services/orchestration", 100, 150],
    ["functionLength", "hooks", 120, 200],
    ["functionLength", "React/JSX", 150, 250],
    ["functionLength", "routes API", 100, 150],
  ];
  for (const [metric, category, target, blockAbove] of categories) {
    assert.equal(getComplexityTarget(metric, category), target);
    assert.equal(evaluateNewMetric(metric, category, target - 1).status, "PASS");
    assert.equal(evaluateNewMetric(metric, category, target).status, "PASS");
    assert.equal(evaluateNewMetric(metric, category, target + 1).status, "REVIEW");
    assert.equal(evaluateNewMetric(metric, category, blockAbove).status, "REVIEW");
    assert.equal(evaluateNewMetric(metric, category, blockAbove + 1).status, "FAIL");
    assert.equal(evaluateBaselinedMetric(metric, category, target - 1, blockAbove + 5, false).status, "PASS");
    assert.equal(evaluateBaselinedMetric(metric, category, target, blockAbove + 5, false).status, "PASS");
    assert.equal(evaluateBaselinedMetric(metric, category, target + 1, blockAbove + 5, false).status, "REVIEW");
    assert.equal(evaluateBaselinedMetric(metric, category, blockAbove, blockAbove + 5, false).status, "REVIEW");
    assert.equal(evaluateBaselinedMetric(metric, category, blockAbove + 1, blockAbove + 5, false).status, "FAIL");
    assert.equal(evaluateBaselinedMetric(metric, category, target + 1, target, false).reason, "legacy ceiling increased");
  }
});

test("parser exception requires justification and never exceeds 30", () => {
  assert.equal(evaluateNewMetric("complexity", "parser/adaptateur exceptionnel", 30, { parserJustified: true }).status, "REVIEW");
  assert.equal(evaluateNewMetric("complexity", "parser/adaptateur exceptionnel", 26).status, "FAIL");
  assert.equal(evaluateNewMetric("complexity", "parser/adaptateur exceptionnel", 31, { parserJustified: true }).status, "FAIL");
});

test("legacy ceiling is stable, blocks growth, and exposes improvement", () => {
  assert.equal(compareLegacyValue(37, 37).status, "PASS");
  assert.equal(compareLegacyValue(39, 37).status, "FAIL");
  assert.equal(compareLegacyValue(28, 37).status, "IMPROVEMENT");
  assert.equal(acquireImprovement({ metric: "complexity", ceiling: 37, status: "LEGACY" }, 28).ceiling, 28);
  assert.equal(compareLegacyValue(31, acquireImprovement({ ceiling: 37 }, 28).ceiling).status, "FAIL");
});

test("the complexity baseline fingerprint follows policy v4 without changing entries", () => {
  const baseline = JSON.parse(fs.readFileSync("scripts/checks/complexity-baseline.json", "utf8"));
  assert.equal(baseline.policyFingerprint, COMPLEXITY_POLICY_FINGERPRINT);
});

test("categories without a declared target use the legacy ceiling instead of treating null as zero", () => {
  assert.equal(getComplexityTarget("complexity", "tests"), null);
  assert.equal(evaluateBaselinedMetric("complexity", "tests", 1, 1, true).status, "PASS");
  assert.equal(evaluateBaselinedMetric("functionLength", "tests", 4, 4, true).status, "PASS");
});

function measuredMetric(value, functionIdentity = "named:fixture#1") {
  return {
    metric: "complexity",
    category: "React/JSX",
    path: "apps/web/src/fixture.ts",
    functionIdentity,
    functionStartLine: 1,
    functionEndLine: 20,
    value,
    key: baselineKey("complexity", "apps/web/src/fixture.ts", functionIdentity),
  };
}

function changedBodyRange(line = 3) {
  return new Map([["apps/web/src/fixture.ts", [{ start: line, end: line }]]]);
}

function changedBodyHunks({ newStart = 3, newCount = 1, added = 1, deleted = 0 } = {}) {
  return new Map([[
    "apps/web/src/fixture.ts",
    [{ newStart, newEnd: newStart + Math.max(newCount, 1) - 1, added, deleted }],
  ]]);
}

function legacyFixture(value, { changedRanges = new Map(), changedHunks = new Map() } = {}) {
  return evaluateMetrics({
    metrics: [measuredMetric(value)],
    baseline: { entries: [{ metric: "complexity", path: "apps/web/src/fixture.ts", functionIdentity: "named:fixture#1", ceiling: 23 }] },
    changedRanges,
    changedHunks,
  });
}

test("A: legacy 23 untouched remains within its historical ceiling", () => {
  const result = legacyFixture(23);
  assert.equal(result.failures.length, 0);
  assert.equal(result.reviews.length, 1);
});

test("B: legacy 23 with a light correction remains within its historical ceiling", () => {
  const result = legacyFixture(23, {
    changedRanges: changedBodyRange(),
    changedHunks: changedBodyHunks(),
  });
  assert.equal(result.failures.length, 0);
  assert.equal(result.reviews.length, 1);
});

test("C: a light correction that raises legacy 23 to 24 fails the historical ceiling", () => {
  const result = legacyFixture(24, {
    changedRanges: changedBodyRange(),
    changedHunks: changedBodyHunks(),
  });
  assert.equal(result.failures.length, 1);
  assert.match(result.failures[0].reason, /legacy ceiling/);
});

test("D: a substantial rewrite between target and blockAbove is non-blocking REVIEW", () => {
  const result = legacyFixture(23, {
    changedRanges: new Map([["apps/web/src/fixture.ts", [{ start: 8, end: 11 }]]]),
    changedHunks: changedBodyHunks({ newStart: 8, newCount: 4, added: 6, deleted: 4 }),
  });
  assert.equal(result.failures.length, 0);
  assert.equal(result.reviews.length, 1);
});

test("E: a substantial rewrite that descends to target 20 passes", () => {
  const result = legacyFixture(20, {
    changedRanges: new Map([["apps/web/src/fixture.ts", [{ start: 8, end: 11 }]]]),
    changedHunks: changedBodyHunks({ newStart: 8, newCount: 4, added: 6, deleted: 4 }),
  });
  assert.equal(result.failures.length, 0);
  assert.equal(result.improvements.length, 1);
});

test("F: a substantial middle-body modification is detected", () => {
  const result = legacyFixture(23, {
    changedRanges: new Map([["apps/web/src/fixture.ts", [{ start: 8, end: 11 }]]]),
    changedHunks: changedBodyHunks({ newStart: 8, newCount: 4, added: 4 }),
  });
  assert.equal(isSubstantiallyChanged({ changedLines: 4, functionStartLine: 1, functionEndLine: 20 }), true);
  assert.equal(result.failures.length, 0);
  assert.equal(result.reviews.length, 1);
});

test("G: an important deletion in the body is counted and detected", () => {
  const parsed = parseChangedDiffText([
    "diff --git a/apps/web/src/fixture.ts b/apps/web/src/fixture.ts",
    "--- a/apps/web/src/fixture.ts",
    "+++ b/apps/web/src/fixture.ts",
    "@@ -8,5 +8,0 @@ function fixture()",
    "-  const removedA = 1;",
    "-  const removedB = 2;",
    "-  const removedC = 3;",
    "-  const removedD = 4;",
    "-  const removedE = 5;",
  ].join("\n"));
  assert.equal(parsed.hunks.get("apps/web/src/fixture.ts")[0].added, 0);
  assert.equal(parsed.hunks.get("apps/web/src/fixture.ts")[0].deleted, 5);
  const result = legacyFixture(23, { changedRanges: parsed.ranges, changedHunks: parsed.hunks });
  assert.equal(result.failures.length, 0);
  assert.equal(result.reviews.length, 1);
});

function diffForFiles(...files) {
  return files.join("\n");
}

test("changed diff tracks an existing modified file", () => {
  const parsed = parseChangedDiffText(diffForFiles(
    "diff --git a/apps/web/src/existing.ts b/apps/web/src/existing.ts",
    "--- a/apps/web/src/existing.ts",
    "+++ b/apps/web/src/existing.ts",
    "@@ -2 +2 @@",
    "-old",
    "+new",
  ));
  assert.deepEqual([...parsed.changedPaths], ["apps/web/src/existing.ts"]);
  assert.equal(parsed.deletedPaths.size, 0);
  assert.equal(parsed.hunks.get("apps/web/src/existing.ts").length, 1);
});

test("deleted files retain their candidate path without current content", () => {
  const parsed = parseChangedDiffText(diffForFiles(
    "diff --git a/apps/web/src/deleted.ts b/apps/web/src/deleted.ts",
    "deleted file mode 100644",
    "--- a/apps/web/src/deleted.ts",
    "+++ /dev/null",
    "@@ -1,2 +0,0 @@",
    "-one",
    "-two",
  ));
  assert.deepEqual([...parsed.changedPaths], ["apps/web/src/deleted.ts"]);
  assert.deepEqual([...parsed.deletedPaths], ["apps/web/src/deleted.ts"]);
  assert.equal(parsed.hunks.get("apps/web/src/deleted.ts")[0].deleted, 2);
});

test("file state resets across deleted and existing diff entries", () => {
  const parsed = parseChangedDiffText(diffForFiles(
    "diff --git a/apps/web/src/first.ts b/apps/web/src/first.ts",
    "--- a/apps/web/src/first.ts",
    "+++ b/apps/web/src/first.ts",
    "@@ -1 +1 @@",
    "-first",
    "+updated",
    "diff --git a/apps/web/src/deleted.ts b/apps/web/src/deleted.ts",
    "deleted file mode 100644",
    "--- a/apps/web/src/deleted.ts",
    "+++ /dev/null",
    "@@ -1 +0,0 @@",
    "-deleted",
    "diff --git a/apps/web/src/last.ts b/apps/web/src/last.ts",
    "--- a/apps/web/src/last.ts",
    "+++ b/apps/web/src/last.ts",
    "@@ -1 +1 @@",
    "-last",
    "+changed",
  ));
  assert.equal(parsed.hunks.get("apps/web/src/first.ts").length, 1);
  assert.equal(parsed.hunks.get("apps/web/src/deleted.ts").length, 1);
  assert.equal(parsed.hunks.get("apps/web/src/last.ts").length, 1);
  assert.equal(parsed.hunks.has("apps/web/src/first.ts"), true);
  assert.equal(parsed.hunks.get("apps/web/src/first.ts")[0].deleted, 1);
  assert.equal(parsed.hunks.get("apps/web/src/deleted.ts")[0].deleted, 1);
  assert.equal(parsed.hunks.get("apps/web/src/last.ts")[0].deleted, 1);
});

test("changed-only stale evaluation is limited to candidate paths", () => {
  const baseline = {
    entries: [
      { metric: "complexity", path: "apps/web/src/candidate.ts", functionIdentity: "named:candidate#1", ceiling: 23 },
      { metric: "complexity", path: "apps/web/src/foreign.ts", functionIdentity: "named:foreign#1", ceiling: 23 },
    ],
  };
  const result = evaluateMetrics({
    metrics: [],
    baseline,
    changedRanges: new Map(),
    stalePaths: new Set(["apps/web/src/candidate.ts"]),
  });
  assert.deepEqual(result.stale.map((entry) => entry.path), ["apps/web/src/candidate.ts"]);
});

test("deleted candidate functions are stale until their baseline entries are removed", () => {
  const baselineEntry = { metric: "complexity", path: "apps/web/src/deleted.ts", functionIdentity: "named:deleted#1", ceiling: 23 };
  const stale = evaluateMetrics({
    metrics: [],
    baseline: { entries: [baselineEntry] },
    changedRanges: new Map(),
    stalePaths: new Set(["apps/web/src/deleted.ts"]),
  });
  assert.equal(stale.stale.length, 1);
  const clean = evaluateMetrics({
    metrics: [],
    baseline: { entries: [] },
    changedRanges: new Map(),
    stalePaths: new Set(["apps/web/src/deleted.ts"]),
  });
  assert.equal(clean.stale.length, 0);
});

test("FULL comparison prefers the verified baseline source and never silently diffs the candidate against itself", () => {
  assert.equal(resolveChangedFrom({ changedOnly: false, headParent: "PARENT", baselineSourceCommit: "BASE", currentCommit: "CANDIDATE" }), "BASE");
  assert.equal(resolveChangedFrom({ changedOnly: false, environmentChangedFrom: "CANDIDATE", headParent: "PARENT", baselineSourceCommit: "BASE", currentCommit: "CANDIDATE" }), "BASE");
  assert.equal(resolveChangedFrom({ changedOnly: false, changedFromArgument: "HEAD", headParent: "PARENT", baselineSourceCommit: "BASE", currentCommit: "CANDIDATE" }), "BASE");
  assert.notEqual(resolveChangedFrom({ changedOnly: false, headParent: "PARENT", baselineSourceCommit: "BASE", currentCommit: "CANDIDATE" }), "CANDIDATE");
});

test("changed-only uses HEAD while explicit non-candidate and CI bases keep priority", () => {
  assert.equal(resolveChangedFrom({ changedOnly: true, stagedOnly: false, headParent: "PARENT", baselineSourceCommit: "BASE" }), "HEAD");
  assert.equal(resolveChangedFrom({ changedOnly: true, stagedOnly: false, changedFromArgument: "ARG", environmentChangedFrom: "ENV", headParent: "PARENT", baselineSourceCommit: "BASE" }), "ARG");
  assert.equal(resolveChangedFrom({ changedOnly: true, stagedOnly: false, environmentChangedFrom: "ENV", headParent: "PARENT", baselineSourceCommit: "BASE" }), "ENV");
  assert.equal(resolveChangedFrom({ changedOnly: false, stagedOnly: false, changedFromArgument: "ARG", headParent: "PARENT", baselineSourceCommit: "BASE" }), "ARG");
  assert.equal(resolveChangedFrom({ changedOnly: false, stagedOnly: true, changedFromArgument: "ARG", headParent: "PARENT", baselineSourceCommit: "BASE" }), "HEAD");
});

test("invalid or incompatible complexity baseline source commits fail closed", () => {
  const baseline = JSON.parse(fs.readFileSync("scripts/checks/complexity-baseline.json", "utf8"));
  assert.throws(() => assertBaselineFresh({ ...baseline, sourceCommit: "f".repeat(40) }), /complexity baseline stale/);
  assert.throws(() => assertBaselineFresh({ ...baseline, sourceCommit: "not-a-commit" }), /sourceCommit/);
});

test("presentation-only JSX class changes do not trigger the substantial-change ratchet", () => {
  const parsed = parseChangedDiffText([
    "diff --git a/apps/web/src/fixture.ts b/apps/web/src/fixture.ts",
    "--- a/apps/web/src/fixture.ts",
    "+++ b/apps/web/src/fixture.ts",
    "@@ -3,2 +3,2 @@",
    '-  <div className="bg-slate-950 text-white">',
    '+  <div className="bg-white text-slate-950">',
  ].join("\n"));
  assert.equal(parsed.hunks.get("apps/web/src/fixture.ts")[0].styleOnly, true);
  const result = evaluateMetrics({
    metrics: [measuredMetric(23)],
    baseline: { entries: [{ metric: "complexity", path: "apps/web/src/fixture.ts", functionIdentity: "named:fixture#1", ceiling: 23 }] },
    changedRanges: parsed.ranges,
    changedHunks: parsed.hunks,
  });
  assert.equal(result.failures.length, 0);
});

test("style-only comparison remains order-independent with an explicit string comparator", () => {
  const parsed = parseChangedDiffText([
    "diff --git a/apps/web/src/fixture.ts b/apps/web/src/fixture.ts",
    "--- a/apps/web/src/fixture.ts",
    "+++ b/apps/web/src/fixture.ts",
    "@@ -3,2 +3,2 @@",
    '-  <div className="bg-beta text-white">',
    '-  <div className="bg-alpha text-black">',
    '+  <div className="bg-alpha text-black">',
    '+  <div className="bg-beta text-white">',
  ].join("\n"));
  assert.equal(parsed.hunks.get("apps/web/src/fixture.ts")[0].styleOnly, true);
});

test("H: a new React function above target and within blockAbove is REVIEW", () => {
  const result = evaluateMetrics({
    metrics: [measuredMetric(21, "named:newFunction#1")],
    baseline: { entries: [] },
    changedRanges: changedBodyRange(),
  });
  assert.equal(result.failures.length, 0);
  assert.equal(result.reviews.length, 1);
});

test("body-only changed line intersects the full AST function range", () => {
  const source = "function fixture() {\n  const first = 1;\n  return first;\n}";
  const metadata = createFunctionMetadataResolver("fixture.ts", source)(1, "Function 'fixture'");
  assert.deepEqual(metadata, { functionIdentity: "named:fixture#1", startLine: 1, endLine: 4 });
  assert.equal(intersectsChangedFunction(new Map([["apps/web/src/fixture.ts", [{ start: 3, end: 3 }]]]), "apps/web/src/fixture.ts", metadata.startLine, metadata.endLine), true);
});

test("MJS utilise le parser JavaScript tout en conservant l'identité et les lignes v2", () => {
  const metadata = listFunctionMetadata("scripts/reports/fixture.mjs", "export function fixture(value) {\n  return value ? value : 0;\n}");
  assert.deepEqual(metadata.map(({ functionIdentity, line, functionStartLine, functionEndLine }) => ({ functionIdentity, line, functionStartLine, functionEndLine })), [
    { functionIdentity: "named:fixture#1", line: 1, functionStartLine: 1, functionEndLine: 3 },
  ]);
});

test("the complexity producer includes CommonJS runtime sources and rejects unsupported JavaScript formats", () => {
  assert.equal(isComplexitySourcePath("apps/mobile/scripts/maestro-runtime-config.cjs"), true);
  assert.equal(isComplexitySourcePath("apps/mobile/scripts/maestro-runtime-config.ts"), true);
  assert.equal(isComplexitySourcePath("apps/mobile/scripts/maestro-runtime-config.js"), true);
  assert.equal(isComplexitySourcePath("apps/mobile/scripts/maestro-runtime-config.jsx"), true);
  assert.equal(isComplexitySourcePath("apps/mobile/scripts/maestro-runtime-config.json"), false);
  assert.equal(isComplexitySourcePath("apps/mobile/vendor/map/index.ts"), false);
  assert.equal(isComplexitySourcePath("apps/mobile/features/map/index.ts"), true);
  assert.deepEqual(listFunctionMetadata("apps/mobile/scripts/maestro-runtime-config.cjs", "function resolve(config) { return config; } module.exports = { resolve };" )
    .map(({ functionIdentity, line, functionStartLine, functionEndLine }) => ({ functionIdentity, line, functionStartLine, functionEndLine })),
  [{ functionIdentity: "named:resolve#1", line: 1, functionStartLine: 1, functionEndLine: 1 }]);
});

test("test filename forms are classified as tests by both quality owners", () => {
  const files = [
    "src/lib/route.test.ts",
    "src/lib/route.test.tsx",
    "src/lib/route.spec.ts",
    "src/lib/route.spec.tsx",
    "src/lib/route.test.helpers.ts",
    "src/lib/route.test.harness.ts",
    "src/lib/route.test.cleanup-scenario.ts",
  ];
  for (const file of files) {
    assert.equal(classifyFileKind(file), "test", file);
    assert.equal(classifyTopHeavyFileKind(file), "test", file);
    assert.equal(classifyComplexityCategory(file), "tests", file);
  }
});

test("test directory markers are explicit while similarly named runtime paths stay runtime", () => {
  assert.equal(classifyFileKind("scripts/tests/fixture.ts"), "test");
  assert.equal(classifyFileKind("scripts/__tests__/fixture.ts"), "test");
  assert.equal(classifyFileKind("scripts/test-helper.ts"), "runtime");
  assert.equal(classifyFileKind("scripts/test-data/fixture.ts"), "runtime");
});

test("complexity baseline metrics never own file length", () => {
  const baseline = JSON.parse(fs.readFileSync("scripts/checks/complexity-baseline.json", "utf8"));
  assert.ok(baseline.entries.length > 0);
  const metricCounts = baseline.entries.reduce((counts, entry) => ({ ...counts, [entry.metric]: (counts[entry.metric] ?? 0) + 1 }), {});
  assert.deepEqual(Object.keys(metricCounts).sort(), ["complexity", "functionLength"]);
  assert.ok(metricCounts.complexity > 0);
  assert.ok(metricCounts.functionLength > 0);
  assert.equal(metricCounts.complexity + metricCounts.functionLength, baseline.entries.length);
  assert.ok(baseline.entries.every((entry) => ["complexity", "functionLength"].includes(entry.metric)));
  assert.ok(baseline.entries.every((entry) => typeof entry.functionIdentity === "string"));
  assert.ok(baseline.entries.some((entry) => entry.path.startsWith("apps/mobile/")));
  assert.ok(baseline.entries.every((entry) => entry.path.startsWith("apps/web/") || entry.path.startsWith("apps/mobile/")));
});

test("mobile files use the shared complexity categories and canonical paths", () => {
  assert.equal(classifyComplexityCategory("apps/mobile/mobile-app.tsx"), "React/JSX");
  assert.equal(classifyComplexityCategory("apps/mobile/features/tracking/tracking-service.ts"), "runtime/services/orchestration");
  assert.equal(classifyComplexityCategory("apps/mobile/tasks/gps-task.ts"), "runtime/services/orchestration");
  assert.equal(classifyComplexityCategory("apps/mobile/tests/tracking-service.test.ts"), "tests");
});

test("no legacy ESLint exception ceilings remain", () => {
  const policy = fs.readFileSync("scripts/checks/complexity-policy.mjs", "utf8");
  const eslintConfig = fs.readFileSync("apps/web/eslint.config.mjs", "utf8");
  assert.doesNotMatch(policy, /LEGACY_EXCEPTION_CEILINGS/);
  assert.doesNotMatch(policy, /routeCalibrationTestFunctionLines/);
  assert.doesNotMatch(eslintConfig, /routeCalibrationTestFunctionLines/);
  const heavy = JSON.parse(fs.readFileSync("scripts/checks/heavy-files-baseline.json", "utf8"));
  const maxLines = new Map([...heavy.allowed, ...heavy.review].map((entry) => [entry.path, entry.maxLines]));
  assert.equal(maxLines.has("apps/web/src/lib/auth/api-authorization-contract.ts"), false);
  assert.equal(maxLines.has("apps/web/src/lib/route/route-calibration.ts"), false);
});

test("LINE_SHIFT_TEST: function identity is stable when lines are inserted before a legacy function", () => {
  const functionSource = "function legacyRoute(input) {\n  return input;\n}";
  const original = deriveFunctionIdentity("fixture.ts", functionSource, 1, "Function 'legacyRoute'");
  const shifted = deriveFunctionIdentity("fixture.ts", `\n\n${functionSource}`, 3, "Function 'legacyRoute'");
  assert.equal(original, shifted);
  assert.equal(baselineKey("complexity", "fixture.ts", original), baselineKey("complexity", "fixture.ts", shifted));
  assert.match(FUNCTION_IDENTITY_SCHEME, /line is diagnostic metadata only/);
});

test("LF_CRLF_IDENTITY_TEST: input.zones.map callback identity is cross-platform stable", () => {
  const lf = [
    "const result = input.zones",
    "  .map((zone) => zone.id);",
  ].join("\n");
  const crlf = lf.replaceAll("\n", "\r\n");
  assert.equal(
    deriveFunctionIdentity("fixture.ts", lf, 2),
    deriveFunctionIdentity("fixture.ts", crlf, 2),
  );
});

test("WHITESPACE_IDENTITY_TEST: syntax-only whitespace does not change a multiline callee identity", () => {
  const compact = [
    "const result = input.zones",
    "  .map((zone) => zone.id);",
  ].join("\n");
  const spaced = [
    "const result = input.zones",
    "          . map ( (zone) => zone.id );",
  ].join("\n");
  assert.equal(
    deriveFunctionIdentity("fixture.ts", compact, 2),
    deriveFunctionIdentity("fixture.ts", spaced, 2),
  );
});

test("DISTINCT_CALLBACK_TEST: distinct callbacks in the same call context remain distinct", () => {
  const source = [
    "const result = input.zones.map(",
    "  (zone) => zone.id,",
    "  (zone) => zone.label,",
    ");",
  ].join("\n");
  const first = deriveFunctionIdentity("fixture.ts", source, 2);
  const second = deriveFunctionIdentity("fixture.ts", source, 3);
  assert.notEqual(first, second);
  assert.match(first, /:0:#1$/);
  assert.match(second, /:1:#1$/);
});

test("BASELINE_CURRENT_MAIN_TEST: baseline declares the current identity scheme and all measured entries", () => {
  const baseline = JSON.parse(fs.readFileSync("scripts/checks/complexity-baseline.json", "utf8"));
  assert.equal(FUNCTION_IDENTITY_SCHEME_VERSION, 2);
  assert.equal(baseline.functionIdentitySchemeVersion, FUNCTION_IDENTITY_SCHEME_VERSION);
  assert.ok(baseline.entries.length > 0);
  assert.ok(baseline.entries.some((entry) => entry.metric === "complexity"));
  assert.ok(baseline.entries.some((entry) => entry.metric === "functionLength"));
  assert.ok(baseline.entries.every((entry) => entry.path.startsWith("apps/web/") || entry.path.startsWith("apps/mobile/")));
  assert.doesNotThrow(() => validateBaselineShape(baseline));
});

test("malformed or stale baseline is rejected", () => {
  assert.throws(() => validateBaselineShape({ schemaVersion: 2, sourceCommit: "not-a-sha", entries: [] }), /sourceCommit/);
  assert.throws(() => validateBaselineShape({ schemaVersion: 2, sourceCommit: "a".repeat(40), functionIdentitySchemeVersion: 1, policyFingerprint: "wrong", entries: [] }), /identity scheme/);
  assert.throws(() => validateBaselineShape({ schemaVersion: 2, sourceCommit: "a".repeat(40), functionIdentitySchemeVersion: 2, policyFingerprint: "wrong", entries: [] }), /fingerprint/);
});

test("the runner evaluates selected TypeScript against an ancestor baseline", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "complexity-runner-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const git = temporaryRepositoryGit(root);
  const env = temporaryRepositoryEnvironment();
  git("init");
  git("-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "--allow-empty", "-m", "fixture");
  const sourceCommit = git("rev-parse", "HEAD");
  const baseline = JSON.parse(fs.readFileSync("scripts/checks/complexity-baseline.json", "utf8"));
  const baselinePath = path.join(root, "scripts/checks/complexity-baseline.json");
  fs.mkdirSync(path.dirname(baselinePath), { recursive: true });
  fs.writeFileSync(baselinePath, JSON.stringify({ ...baseline, sourceCommit, entries: [] }));
  const file = "apps/web/src/example.ts";
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  const moduleUrl = pathToFileURL(path.resolve("scripts/checks/check-complexity-policy.mjs")).href;
  const runner = path.join(root, "runner.mjs");
fs.writeFileSync(runner, `import { runComplexityPolicy } from ${JSON.stringify(moduleUrl)};
const result = await runComplexityPolicy({ selectedFiles: ["${file}", "scripts/outside.ts"] });
console.log(JSON.stringify({ status: result.status, files: result.sourceFiles, failures: result.result.failures,
  reviews: result.result.reviews, stale: result.result.stale, diagnostics: result.diagnostics, metrics: result.metrics.length }));`);
  const run = () => spawnSync(process.execPath, [runner], { cwd: root, env, encoding: "utf8" });
  const cli = () => spawnSync(process.execPath, [
    path.resolve("scripts/checks/check-complexity-policy.mjs"),
    "--changed-only", "--changed-from=HEAD", "--roots=apps/web/src",
  ], { cwd: root, env, encoding: "utf8" });
  fs.writeFileSync(path.join(root, file), "export function example(value: number) { return value > 0 ? 1 : 0; }\n");
  git("add", file);
  const success = run();
  assert.equal(success.status, 0, success.stderr);
  const measured = JSON.parse(success.stdout);
  assert.equal(measured.status, "PASS");
  assert.deepEqual(measured.files, [file]);
  assert.ok(measured.metrics >= 2);
  const passedCli = cli();
  assert.equal(passedCli.status, 0, passedCli.stderr);
  assert.match(passedCli.stdout, /PASS: new-code thresholds/);
  const reviewConditions = Array.from({ length: 20 }, (_, index) => `if (value === ${index}) return ${index};`).join("\n");
  fs.writeFileSync(path.join(root, file), `export function example(value: number) {\n${reviewConditions}\nreturn -1;\n}\n`);
  git("add", file);
  const review = run();
  assert.equal(review.status, 0, review.stderr);
  const reviewed = JSON.parse(review.stdout);
  assert.equal(reviewed.status, "PASS");
  assert.equal(reviewed.failures.length, 0);
  assert.ok(reviewed.reviews.some((entry) => entry.metric === "complexity" && entry.path === file));
  const reviewCli = cli();
  assert.equal(reviewCli.status, 0, reviewCli.stderr);
  assert.match(reviewCli.stdout, /REVIEW_REQUIRED: \d+ non-blocking review signals/);
  assert.match(reviewCli.stdout, /PASS: new-code thresholds/);
  const conditions = Array.from({ length: 25 }, (_, index) => `if (value === ${index}) return ${index};`).join("\n");
  fs.writeFileSync(path.join(root, file), `export function example(value: number) {\n${conditions}\nreturn -1;\n}\n`);
  const failure = run();
  assert.equal(failure.status, 0, failure.stderr);
  const blocked = JSON.parse(failure.stdout);
  assert.equal(blocked.status, "FAIL");
  assert.ok(blocked.failures.some((entry) => entry.metric === "complexity" && entry.path === file));
  const failedCli = cli();
  assert.equal(failedCli.status, 1, failedCli.stderr);
  assert.match(failedCli.stderr, /ratchet violations/);
  fs.writeFileSync(path.join(root, file), "export function broken(value: number { return value; }\n");
  const invalid = run();
  assert.equal(invalid.status, 0, invalid.stderr);
  const fatal = JSON.parse(invalid.stdout);
  assert.equal(fatal.status, "FAIL");
  assert.deepEqual(fatal.failures, []);
  assert.deepEqual(fatal.stale, []);
  assert.ok(fatal.diagnostics.some((entry) => entry.path === file && /Parsing error/.test(entry.message)));
  const fatalCli = cli();
  assert.equal(fatalCli.status, 1, fatalCli.stderr);
  assert.match(fatalCli.stderr, /ESLINT_DIAGNOSTICS/);
  assert.match(fatalCli.stderr, /example\.ts:\d+ Parsing error/);
  assert.doesNotMatch(fatalCli.stdout, /PASS: new-code thresholds/);
  fs.writeFileSync(baselinePath, JSON.stringify({ ...baseline, sourceCommit: "f".repeat(40), entries: [] }));
  const stale = run();
  assert.notEqual(stale.status, 0);
  assert.match(stale.stderr, /baseline stale/);
  const staleCli = cli();
  assert.equal(staleCli.status, 1);
  assert.match(staleCli.stderr, /baseline stale/);
});
