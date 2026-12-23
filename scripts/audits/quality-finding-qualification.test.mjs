import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { findingId } from "../checks/dead-code-policy.mjs";
import { DUPLICATION_SCOPES } from "../checks/duplication-policy.mjs";
import { attachDuplicationBaselines, captureDuplicationBaselines, mergeQualityQualifications, qualifyQualityFinding,
  qualityDebtProgress, qualityExceptionReviews, reviewPathExceptions, summarizeQualityFindings } from "./quality-finding-qualification.mjs";
import { consolidateQualityResults, normalizeQualityFinding, qualifyNativeQualityResult } from "./quality-audit-producers.mjs";
import { qualityExportProjection } from "./quality-export-projection.mjs";
import { exportAuditArchive, verifyAuditArchive } from "./audit-export-archive.mjs";
import { createQualityIndexZip, readQualityIndexZipEntries } from "../reports/quality-index-zip.mjs";

test("native dead-code comparisons distinguish new, historical, justified and unqualified findings", () => {
  const old = { type: "exports", file: "a.ts", name: "old" };
  const kept = { type: "exports", file: "b.ts", name: "kept" };
  const added = { type: "exports", file: "c.ts", name: "added" };
  const result = {
    baseline: { findings: [old, kept].map((finding) => ({ ...finding, id: findingId(finding) })) },
    comparison: { newFindings: [added], keepJustifiedFindings: [kept], resolvedFindings: [] },
    justifications: { justifications: [{ id: findingId(kept), classification: "KEEP_JUSTIFIED",
      reason: "Public contract", evidence: "docs/contract.md", reviewedRef: "a".repeat(40) }] },
    currentFindings: [old, kept, added],
  };
  assert.deepEqual(qualifyQualityFinding(old, "dead-code", result), {
    baselineStatus: "HISTORICAL", policyImpact: "INFORMATIONAL", disposition: "ACTIONABLE", ratchetViolation: false, justificationRef: null,
  });
  assert.equal(qualifyQualityFinding(added, "dead-code", result).policyImpact, "BLOCKING");
  assert.equal(qualifyQualityFinding(kept, "dead-code", result).disposition, "JUSTIFIED");
  assert.match(qualifyQualityFinding(kept, "dead-code", result).justificationRef, /dead-code-justifications/);
  assert.equal(qualifyQualityFinding(old, "unknown").disposition, "UNCLASSIFIED");
  const counts = summarizeQualityFindings([old, kept, added].map((finding) => qualifyQualityFinding(finding, "dead-code", result)));
  assert.equal(counts.active, 2);
  assert.equal(counts.historicalActive, 1);
  assert.equal(counts.justified, 1);
  assert.equal(counts.new, 1);
  assert.equal(qualityDebtProgress(new Map([["dead-code", result]])).status, "NOT_MEASURED");
  const progress = qualityDebtProgress(new Map([["dead-code", { ...result, comparison: {
    ...result.comparison, baselineFresh: true, resolvedFindings: [{ id: "resolved" }, { id: findingId(kept) }],
  } }]]));
  assert.equal(progress.status, "PARTIAL");
  assert.equal(progress.nativeResolved[0].previouslyJustified, 1);
  assert.equal(qualifyNativeQualityResult("dead-code", result).qualityDebt.active, 2);
});

test("ratchets, exact exceptions, false positives and incomplete registries remain distinct", () => {
  const violation = { rule: "ratchetViolations", file: "a.ts" };
  const q = qualifyQualityFinding(violation, "top-heavy");
  assert.equal(q.baselineStatus, "HISTORICAL");
  assert.equal(q.ratchetViolation, true);
  assert.equal(q.policyImpact, "BLOCKING");
  const finding = { path: "a.ts", rule: "naming" };
  const exception = { ...finding, classification: "FALSE_POSITIVE", reason: "Detector misclassifies generated name",
    evidence: "docs/generation.md", reviewedRef: "b".repeat(40) };
  const accepted = (entry) => ({ qualityAcceptedExceptions: [{ ...finding, exception: entry }] });
  const fp = qualifyQualityFinding(finding, "file-naming", accepted(exception));
  assert.equal(fp.disposition, "FALSE_POSITIVE");
  assert.match(fp.justificationRef, /a.ts:naming/);
  assert.equal(qualifyQualityFinding(finding, "file-naming", accepted({ ...exception, path: "*.ts" })).disposition, "UNCLASSIFIED");
  assert.equal(qualifyQualityFinding(finding, "file-naming", accepted({ ...exception, evidence: "" })).disposition, "UNCLASSIFIED");
  assert.equal(qualifyQualityFinding({ ...finding, exception }, "file-naming").disposition, "UNCLASSIFIED");
  assert.deepEqual(reviewPathExceptions([exception, exception, { path: "*.ts", rule: "naming" },
    { path: "gone.ts", rule: "naming" }, { path: "b.ts", rule: "naming" }], [finding, { path: "b.ts", rule: "naming" }])
    .map((entry) => entry.status), ["DUPLICATE", "TOO_BROAD", "ORPHANED", "INCOMPLETE"]);
  assert.deepEqual(qualityExceptionReviews(new Map([["dead-code", { comparison: { staleKeepJustifications: [{ id: "gone" }] } }]])),
    [{ producer: "dead-code", status: "STALE", identity: "gone" }]);
  assert.equal(mergeQualityQualifications([fp, { ...fp, disposition: "UNCLASSIFIED", justificationRef: null }]).disposition, "UNCLASSIFIED");
});

test("boundary exceptions require the native registry validation and exact signature", () => {
  const finding = { signature: "edge", from: "a.ts", to: "b.ts" };
  const exception = { signature: "edge", id: "edge-id", reason: "Public boundary", reviewedRef: "a".repeat(40) };
  const boundary = { historicalExceptions: [exception], registryValidation: [], newViolations: [], reintroduced: [] };
  assert.equal(qualifyQualityFinding(finding, "architecture-boundary", { boundary }).disposition, "JUSTIFIED");
  assert.equal(qualifyQualityFinding(finding, "architecture-boundary", { boundary: { ...boundary, registryValidation: [{}] } }).disposition, "UNCLASSIFIED");
  assert.equal(qualifyQualityFinding(finding, "architecture-boundary", { boundary: { ...boundary, reintroduced: [finding] } }).policyImpact, "BLOCKING");
});

test("duplication uses stable validated native baseline bytes and preserves stale exceptions", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "quality-baselines-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const directory = path.join(root, "scripts/checks");
  fs.mkdirSync(directory, { recursive: true });
  for (const scope of Object.keys(DUPLICATION_SCOPES)) {
    const name = scope === "fixtures/data" ? "data" : scope;
    fs.writeFileSync(path.join(directory, `duplication-${name}-baseline.json`), JSON.stringify({ version: 1, fingerprints: { old: 1 } }));
  }
  const before = captureDuplicationBaselines(root);
  const result = { results: [{ scopeName: "runtime", execution: { status: "PASS" }, fingerprints: new Set(["old", "new"]) }],
    justificationReport: { classifications: { KEEP_INTENTIONAL: ["runtime:old"] }, stale: [] } };
  const qualified = attachDuplicationBaselines(result, before, captureDuplicationBaselines(root));
  assert.equal(qualifyQualityFinding({ scope: "runtime", fingerprint: "old" }, "duplication", qualified).disposition, "JUSTIFIED");
  assert.equal(qualifyQualityFinding({ scope: "runtime", fingerprint: "old" }, "duplication", qualified).ratchetViolation, false);
  assert.equal(qualifyQualityFinding({ scope: "runtime", fingerprint: "new" }, "duplication", qualified).baselineStatus, "NEW");
  const changed = { ...before, runtime: Buffer.from("changed") };
  assert.equal(attachDuplicationBaselines(result, before, changed).qualificationBaselines, undefined);
  assert.equal(qualifyQualityFinding({ scope: "runtime", fingerprint: "new" }, "duplication", result).baselineStatus, "UNKNOWN");
});

test("consolidated debt stays active on PASS and projections agree with verified ZIP", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "quality-debt-export-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const finding = { file: "a.ts", rule: "rule", classification: "HISTORICAL_DEBT" };
  const historical = { ...finding, rule: "ACTIVE_DEBT" };
  const results = new Map([
    ["complexity", { status: "PASS", measurementStatus: "MEASURED", findings: [historical] }],
    ["maintainability", { status: "PASS", measurementStatus: "MEASURED", findings: [historical, finding] }],
    ["coverage", { status: "SKIPPED_BY_POLICY", measurementStatus: "NOT_MEASURED", reason: "MISSING" }],
  ]);
  const report = consolidateQualityResults(results, [...results.keys()]);
  assert.equal(report.findings.length, 2);
  assert.equal(report.debt.active, 2);
  assert.equal(report.debt.rawOccurrences, 3);
  assert.equal(report.completeness, "PARTIAL");
  assert.equal(normalizeQualityFinding(finding, "maintainability", ["a.ts"]).id,
    report.findings.find((row) => row.rule === "rule").id);
  const projection = qualityExportProjection(report);
  assert.equal(projection.summary.debt.active, 2);
  assert.match(projection.csv, /baselineStatus,policyImpact,disposition,ratchetViolation,justificationRef/);
  assert.match(projection.markdown, /Dette et non-régression/);
  const file = path.join(root, "artifacts/profile-all--report.json");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(report));
  const archive = exportAuditArchive({ root, identity: "quality-all", command: "npm run audit:quality --",
    args: ["all"], candidate: { sha: "a".repeat(40) }, files: [file], startedAt: "2026-01-01", durationMs: 1, exitCode: 0 });
  const bytes = fs.readFileSync(archive.path);
  assert.equal(verifyAuditArchive(bytes).projection.findingCount, 2);
  const entries = readQualityIndexZipEntries(bytes);
  assert.equal(JSON.parse(entries.get("audit-export/summary.json")).debt.active, 2);
  assert.equal(JSON.parse(entries.get("audit-export/findings.json")).length, 2);
  const manifest = JSON.parse(entries.get("manifest.json"));
  const summary = JSON.parse(entries.get("audit-export/summary.json"));
  summary.debt.active = 0;
  const altered = Buffer.from(JSON.stringify(summary));
  entries.set("audit-export/summary.json", altered);
  Object.assign(manifest.files.find((entry) => entry.path === "audit-export/summary.json"), {
    bytes: altered.length, sha256: createHash("sha256").update(altered).digest("hex"),
  });
  entries.set("manifest.json", Buffer.from(JSON.stringify(manifest)));
  const tampered = createQualityIndexZip([...entries].map(([name, data]) => ({ name, data })));
  assert.throws(() => verifyAuditArchive(tampered), /COUNT_MISMATCH/);
  assert.equal(qualityExportProjection(null).summary.debt, null);
});
