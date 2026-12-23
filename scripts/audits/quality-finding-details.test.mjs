import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { consolidateQualityResults, normalizeQualityFinding, producerFindings, qualifyNativeQualityResult } from "./quality-audit-producers.mjs";
import { qualityCsvValue, qualityExportProjection, QUALITY_FINDING_CSV_COLUMNS } from "./quality-export-projection.mjs";
import { exportAuditArchive, verifyAuditArchive } from "./audit-export-archive.mjs";
import { readQualityIndexZipEntries } from "../reports/quality-index-zip.mjs";

const documentation = {
  documents: [{ path: "documentation/example.md", level: "REVIEW_REQUIRED", lines: 1120, bytes: 9000,
    lifecycle: "CURRENT", headingCount: 24, sections: [{ title: "Usage" }] }],
  thresholds: { reviewRequired: 1001, architectureReview: 1501 },
};

test("document findings retain native evidence and their previous identity", () => {
  const [raw] = producerFindings("documentation-maintainability", documentation);
  const native = qualifyNativeQualityResult("documentation-maintainability", documentation);
  const consolidated = consolidateQualityResults(new Map([["documentation-maintainability", documentation]]), ["documentation-maintainability"]);
  const [finding] = consolidated.findings;
  const legacy = normalizeQualityFinding({ file: raw.file, rule: raw.rule, level: raw.level }, "documentation-maintainability", [raw.file]);
  assert.equal(finding.id, legacy.id);
  assert.deepEqual(native.qualityFindings, consolidated.findings);
  assert.equal(finding.measuredValue, 1120);
  assert.equal(finding.threshold, 1001);
  assert.equal(finding.finding.lifecycle, "CURRENT");
  assert.deepEqual(finding.finding.sections, [{ title: "Usage" }]);
  assert.equal(finding.informationStatus.line, "NOT_APPLICABLE");
  assert.equal(finding.informationStatus.symbol, "NOT_APPLICABLE");
  assert.equal(finding.severity, null);
});

test("folder, graph, clone and global metrics retain their distinct evidence", () => {
  const folder = { path: "scripts/audits", signals: [{ id: "SIZE", evidence: { value: 40, threshold: 30 } }],
    review: { reason: "Several independent signals require review" } };
  const structure = normalizeQualityFinding(folder, "structure", [folder.path]);
  assert.equal(structure.folder, folder.path);
  assert.equal(structure.message, folder.review.reason);
  assert.equal(structure.informationStatus.threshold, "NOT_APPLICABLE");
  assert.deepEqual(structure.finding.signals, folder.signals);
  const cycle = normalizeQualityFinding({ kind: "runtime", files: ["a.ts", "b.ts"] }, "cycles", ["a.ts", "b.ts"]);
  assert.match(cycle.message, /a\.ts.*b\.ts/);
  assert.equal(cycle.rule, "DEPENDENCY_CYCLE");
  const clone = normalizeQualityFinding({ fingerprint: "abc", occurrenceA: { path: "a.ts", startLine: 3 },
    occurrenceB: { path: "b.ts", startLine: 8 } }, "duplication", ["a.ts", "b.ts"]);
  assert.equal(clone.line, 3);
  assert.match(clone.message, /a\.ts.*b\.ts/);
  const metric = normalizeQualityFinding({ code: "COVERAGE_BELOW_TARGET", scope: "web", metric: "branches", value: 0, threshold: 80 }, "coverage", []);
  assert.equal(metric.measuredValue, 0);
  assert.equal(metric.informationStatus.file, "NOT_APPLICABLE");
  assert.match(metric.message, /branches.*0.*80/);
});

test("native structural findings keep folder locations without file attribution", (t) => {
  const folder = { path: "scripts/audits", root: "scripts", signals: [{ id: "SIZE", evidence: { value: 40, threshold: 30 } }],
    review: { required: true, reason: "Several independent signals require review" } };
  const nativeResult = { foldersRequiringReview: [folder] };
  const [native] = producerFindings("structure", nativeResult);
  const legacyIdentity = normalizeQualityFinding({ ...native, file: native.path }, "structure", [native.path]);
  const unrelatedFolder = { ...folder, path: "apps/web/src/unrelated" };
  const report = consolidateQualityResults(new Map([
    ["structure", { foldersRequiringReview: [native, unrelatedFolder] }],
    ["dead-code", { currentFindings: [{ file: "scripts/audits/finding.mjs", type: "exports", name: "unused" }] }],
  ]), ["structure", "dead-code"], { targeted: true, files: ["scripts/audits/finding.mjs"] });
  assert.equal(report.findings.length, 2);
  const structural = report.findings.find((finding) => finding.sources.includes("structure"));
  const fileFinding = report.findings.find((finding) => finding.sources.includes("dead-code"));
  assert.ok(structural);
  assert.equal(structural.id, legacyIdentity.id);
  assert.equal(structural.folder, "scripts/audits");
  assert.equal(structural.file, null);
  assert.equal(structural.informationStatus.file, "NOT_APPLICABLE");
  assert.deepEqual(structural.locations, ["scripts/audits"]);
  assert.equal(fileFinding.file, "scripts/audits/finding.mjs");
  assert.equal(fileFinding.folder, null);
  assert.equal(fileFinding.informationStatus.file, "AVAILABLE");

  const projection = qualityExportProjection(report);
  assert.deepEqual(projection.summary.priorityFiles, [["scripts/audits/finding.mjs", 1]]);
  assert.ok(projection.csv.includes('"scripts/audits"'));
  assert.match(projection.csv, /"scripts\/audits\/finding\.mjs"/);
  const json = JSON.parse(JSON.stringify(projection.findings));
  assert.equal(json.find((finding) => finding.sources.includes("structure")).folder, "scripts/audits");
  assert.equal(json.find((finding) => finding.sources.includes("structure")).file, null);

  const root = fs.mkdtempSync(path.join(os.tmpdir(), "quality-structure-details-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const reportPath = path.join(root, "artifacts/quality/structure--report.json");
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, JSON.stringify(report));
  const archive = exportAuditArchive({ root, identity: "quality-structure", command: "audit", args: ["structure"],
    candidate: { sha: "a".repeat(40), tree: "b".repeat(40), worktree: "CLEAN" },
    startedAt: "2026-01-01T00:00:00.000Z", durationMs: 42, exitCode: 0, qualityReport: reportPath,
    files: [reportPath], metadata: { executionStatus: "PASS", policyStatus: "PASS", completeness: "COMPLETE" } });
  const entries = readQualityIndexZipEntries(fs.readFileSync(archive.path));
  const zipFindings = JSON.parse(entries.get("audit-export/findings.json").toString("utf8"));
  const zipStructural = zipFindings.find((finding) => finding.sources.includes("structure"));
  assert.equal(zipStructural.folder, "scripts/audits");
  assert.equal(zipStructural.file, null);
  assert.match(entries.get("audit-export/findings.csv").toString("utf8"), /scripts\/audits/);
});

test("missing and unknown fields remain distinct without invented measurements", () => {
  const absent = normalizeQualityFinding({ message: "No evidence supplied" }, "custom", []);
  const unknown = normalizeQualityFinding({ message: "Read failed", value: null, threshold: null }, "custom", []);
  assert.equal(absent.informationStatus.measuredValue, "ABSENT");
  assert.equal(unknown.informationStatus.measuredValue, "UNKNOWN");
  assert.equal(unknown.informationStatus.threshold, "UNKNOWN");
  assert.equal(unknown.measuredValue, null);
  assert.equal(unknown.file, null);
});

test("canonical ZIP preserves details in JSON and CSV", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "quality-details-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const report = consolidateQualityResults(new Map([["documentation-maintainability", documentation]]), ["documentation-maintainability"]);
  const projection = qualityExportProjection(report);
  assert.ok(projection.csv.startsWith(QUALITY_FINDING_CSV_COLUMNS.join(",") + "\n"));
  assert.ok(projection.csv.includes("1120"));
  assert.equal(qualityCsvValue("=unsafe"), "'=unsafe");
  const reportPath = path.join(root, "artifacts/quality/documentation--report.json");
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, JSON.stringify(report));
  const archive = exportAuditArchive({ root, identity: "quality-documentation-maintainability", command: "audit",
    args: ["documentation-maintainability"], candidate: { sha: "a".repeat(40), tree: "b".repeat(40), worktree: "CLEAN" },
    startedAt: "2026-01-01T00:00:00.000Z", durationMs: 42, exitCode: 0, qualityReport: reportPath, files: [reportPath],
    metadata: { executionStatus: "PASS", policyStatus: "PASS", completeness: "COMPLETE" } });
  const bytes = fs.readFileSync(archive.path);
  verifyAuditArchive(bytes);
  const entries = readQualityIndexZipEntries(bytes);
  const findings = JSON.parse(entries.get("audit-export/findings.json").toString("utf8"));
  assert.equal(findings[0].finding.lifecycle, "CURRENT");
  assert.equal(findings[0].threshold, 1001);
  assert.match(entries.get("audit-export/findings.csv").toString("utf8"), /informationStatus/);
});
