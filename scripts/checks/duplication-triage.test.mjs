import assert from "node:assert/strict";
import test from "node:test";
import {
  DUPLICATION_TRIAGE_CATEGORIES,
  buildDuplicationTriageReport,
  classifyJscpdClone,
  formatDuplicationTriageReport,
} from "./duplication-triage.mjs";

function clone(firstPath, secondPath, fragment = "function calculateValue() { return 1; }") {
  return {
    firstFile: { name: firstPath, start: 10, end: 18 },
    secondFile: { name: secondPath, start: 30, end: 38 },
    fragment,
    lines: 9,
    tokens: 90,
  };
}

test("classifies executable runtime clones as actionable", () => {
  const result = classifyJscpdClone(clone(
    "apps/web/src/lib/actions/first.ts",
    "apps/web/src/lib/actions/second.ts",
  ));
  assert.equal(result.category, "ACTIONABLE_RUNTIME");
});

test("classifies test and fixture repetitions as low value", () => {
  const result = classifyJscpdClone(clone(
    "apps/web/src/lib/actions/first.test.ts",
    "apps/web/src/lib/actions/second.test.ts",
  ));
  assert.equal(result.category, "TEST_FIXTURE_LOW_VALUE");
});

test("keeps same-file and E2E repetitions out of actionable runtime", () => {
  const sameFile = classifyJscpdClone(clone(
    "apps/web/src/lib/actions/repeated.ts",
    "apps/web/src/lib/actions/repeated.ts",
  ));
  const e2e = classifyJscpdClone(clone(
    "e2e/action-flow.mjs",
    "e2e/other-flow.mjs",
  ));
  assert.equal(sameFile.category, "TEST_FIXTURE_LOW_VALUE");
  assert.equal(e2e.category, "TEST_FIXTURE_LOW_VALUE");
});

test("classifies declarative constants and schema fragments", () => {
  const result = classifyJscpdClone(clone(
    "apps/web/src/lib/actions/first.data.ts",
    "apps/web/src/lib/actions/second.data.ts",
    "export const labels = {\n  first: 'Premier',\n  second: 'Second',\n};",
  ));
  assert.equal(result.category, "DECLARATIVE_OR_SCHEMA");
});

test("classifies SQL and generated files separately from runtime logic", () => {
  const result = classifyJscpdClone(clone(
    "maintenance/python/src/schema-a.sql",
    "maintenance/python/src/schema-b.sql",
  ));
  assert.equal(result.category, "SQL_OR_GENERATED");
  const generated = classifyJscpdClone(clone(
    "apps/web/src/generated/schema-a.ts",
    "apps/web/src/generated/schema-b.ts",
  ));
  assert.equal(generated.category, "SQL_OR_GENERATED");
});

test("high risk path precedence requires explicit review", () => {
  const result = classifyJscpdClone(clone(
    "apps/web/src/lib/auth/session.ts",
    "apps/web/src/lib/auth/session-restore.ts",
  ));
  assert.equal(result.category, "HIGH_RISK_CONTRACT");
});

test("reports exactly one category per clone and deterministic actionable top", () => {
  const report = buildDuplicationTriageReport({ duplicates: [
    clone("apps/web/src/lib/actions/a.ts", "apps/web/src/lib/actions/b.ts"),
    clone("apps/web/src/lib/actions/a.test.ts", "apps/web/src/lib/actions/b.test.ts"),
  ] }, { top: 1 });
  assert.deepEqual(Object.keys(report.counts), [...DUPLICATION_TRIAGE_CATEGORIES]);
  assert.equal(Object.values(report.counts).reduce((sum, count) => sum + count, 0), 2);
  assert.equal(report.actionableTop.length, 1);
  assert.match(formatDuplicationTriageReport(report), /ACTIONABLE_RUNTIME_TOP:/);
});

test("rejects malformed reports and invalid top limits", () => {
  assert.throws(() => buildDuplicationTriageReport({}), /duplicates is required/);
  assert.throws(() => buildDuplicationTriageReport({ duplicates: [] }, { top: -1 }), /non-negative integer/);
});
