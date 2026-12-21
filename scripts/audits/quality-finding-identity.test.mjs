import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { consolidateQualityResults, normalizeQualityFinding, qualifyNativeQualityResult } from "./quality-audit-producers.mjs";
import { compareQualityIdentities, readQualityIdentityRenames } from "./quality-finding-identity.mjs";
import { qualityExportProjection } from "./quality-export-projection.mjs";
import { violationSignature } from "../checks/check-architecture-import-boundary.mjs";

const result = (findings) => ({ status: "PASS", measurementStatus: "MEASURED", findings });
const normalized = (finding, producer) => normalizeQualityFinding(finding, producer, [finding.file].filter(Boolean));

test("debt projections share their origin identity and retain both provenances", () => {
  const native = { file: "a.ts", ruleId: "sonarjs/nested-control-flow", line: 12, column: 3, message: "Review" };
  const results = new Map([
    ["maintainability", result([native, native])],
    ["debt-prioritization", result([{ ...native, source: "maintainability" }])],
  ]);
  const report = consolidateQualityResults(results, [...results.keys()]);
  assert.equal(report.findings.length, 1);
  assert.deepEqual(report.findings[0].sources, ["maintainability", "debt-prioritization"]);
  assert.equal(report.findings[0].provenance.length, 3);
  assert.equal(report.findings[0].provenance[2].originProducer, "maintainability");
  assert.deepEqual(report.identitySummary, { consolidated: 1, rawOccurrences: 3, projections: 1, collisions: 0 });
  assert.equal(report.findings[0].id, normalized(native, "maintainability").id);
  assert.equal(qualifyNativeQualityResult("debt-prioritization", results.get("debt-prioritization")).qualityFindings[0].defectId, report.findings[0].defectId);
  assert.deepEqual(qualityExportProjection(report).summary.identitySummary, report.identitySummary);
});

test("native signatures survive presentation changes while independent occurrences remain separate", () => {
  const first = { file: "a.ts", ruleId: "rule/a", line: 10, column: 1, message: "Old" };
  const changed = { ...first, message: "New", severity: "warning", thresholdTarget: 5 };
  const otherRule = { ...first, ruleId: "rule/b" };
  const otherColumn = { ...first, column: 9 };
  const report = consolidateQualityResults(new Map([["maintainability", result([first, changed, otherRule, otherColumn])]]), ["maintainability"]);
  assert.equal(report.findings.length, 3);
  assert.equal(normalized(first, "maintainability").defectId, normalized(changed, "maintainability").defectId);
  assert.notEqual(normalized(first, "maintainability").id, normalized(changed, "maintainability").id);
  assert.equal(report.findings[0].legacyIds.length, 2);
});

test("a legacy identity collision does not erase independent policy violations", () => {
  const finding = { file: "a.ts", rule: "R", signature: "native-signature", line: 3 };
  const report = consolidateQualityResults(new Map([
    ["architecture-boundary", result([finding])], ["other", result([finding])],
  ]), ["architecture-boundary", "other"]);
  assert.equal(report.findings.length, 2);
  assert.equal(new Set(report.findings.map((entry) => entry.id)).size, 2);
  assert.equal(report.identitySummary.collisions, 1);
  assert.ok(report.diagnostics.some((entry) => entry.reason === "FINDING_ID_COLLISION"));
  assert.ok(report.findings.every((entry) => entry.legacyIds.length === 1));
});

test("clone pairs retain occurrence identity and native fingerprints", () => {
  const a = { path: "a.ts", startLine: 1, endLine: 8 };
  const b = { path: "b.ts", startLine: 4, endLine: 11 };
  const clone = { scope: "runtime", fingerprint: "native", occurrenceA: a, occurrenceB: b };
  const reversed = { ...clone, occurrenceA: b, occurrenceB: a };
  const distinct = { ...clone, occurrenceB: { ...b, startLine: 20, endLine: 27 } };
  assert.equal(normalized(clone, "duplication").defectId, normalized(reversed, "duplication").defectId);
  assert.notEqual(normalized(clone, "duplication").defectId, normalized(distinct, "duplication").defectId);
});

test("historical comparison follows only Git-proven renames and rejects ambiguous matches", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "quality-identity-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const git = (...args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  git("init");
  git("config", "user.name", "Test");
  git("config", "user.email", "test@example.invalid");
  fs.writeFileSync(path.join(root, "old.ts"), "export const example = 1;\n");
  git("add", "old.ts"); git("commit", "-m", "base");
  const base = git("rev-parse", "HEAD");
  git("mv", "old.ts", "new.ts"); git("commit", "-m", "rename");
  const candidate = git("rev-parse", "HEAD");
  const renames = readQualityIdentityRenames(root, base, candidate);
  const previous = normalized({ file: "old.ts", type: "exports", name: "example" }, "dead-code");
  const current = normalized({ file: "new.ts", type: "exports", name: "example" }, "dead-code");
  const { defectId, identityBasis, ...legacy } = previous;
  assert.ok(defectId && identityBasis);
  assert.equal(compareQualityIdentities([previous], [current]).matched.length, 0);
  assert.equal(compareQualityIdentities([previous], [current], renames).matched[0].renamed, true);
  assert.equal(compareQualityIdentities([legacy], [current], renames).matched[0].previous, defectId);
  assert.deepEqual(compareQualityIdentities([], [current]).added, [current.defectId]);
  assert.equal(compareQualityIdentities([previous], [current, current], renames).ambiguous.length, 1);
  assert.throws(() => readQualityIdentityRenames(root, "HEAD", candidate), /INVALID_IDENTITY_REFS/);
  const edge = { rule: "DOMAIN_TO_UI", from: "old.ts", to: "ui.ts", kind: "import", sourceKind: "runtime" };
  const moved = { ...edge, from: "new.ts" };
  const oldBoundary = normalized({ ...edge, signature: violationSignature(edge.rule, edge) }, "architecture-boundary");
  const newBoundary = normalized({ ...moved, signature: violationSignature(moved.rule, moved) }, "architecture-boundary");
  assert.equal(compareQualityIdentities([oldBoundary], [newBoundary], renames).matched.length, 1);
});

test("native cycle and complexity signatures follow proven path changes", () => {
  const renames = new Map([["old.ts", "new.ts"]]);
  const edge = { from: "old.ts", to: "other.ts", kind: "import", sourceKind: "runtime" };
  const cycle = { kind: "runtime", files: ["old.ts", "other.ts"], edges: [edge] };
  const movedCycle = { ...cycle, files: ["new.ts", "other.ts"], edges: [{ ...edge, from: "new.ts" }] };
  assert.equal(compareQualityIdentities([normalized(cycle, "cycles")], [normalized(movedCycle, "cycles")], renames).matched.length, 1);
  const metric = { metric: "cognitive", path: "old.ts", functionIdentity: "f", key: "cognitive:old.ts:f" };
  const movedMetric = { ...metric, path: "new.ts", key: "cognitive:new.ts:f" };
  assert.equal(compareQualityIdentities([normalized(metric, "complexity")], [normalized(movedMetric, "complexity")], renames).matched.length, 1);
  assert.deepEqual(compareQualityIdentities([{ id: "legacy" }], [{}, { id: "legacy" }]).matched,
    [{ previous: "legacy", current: "legacy", renamed: false }]);
  assert.equal(compareQualityIdentities([{ id: "missing" }], []).unmatched[0], "missing");
});
