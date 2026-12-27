import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { writeAuditArtifactFiles } from "./quality-audit-storage.mjs";

test("l'artefact summary.md documentaire énumère tous les documents des deux niveaux de revue", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "documentation-summary-artifact-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const report = {
    kind: "documentation-maintainability", status: "PASS", auditedHead: "a".repeat(40), runId: "summary-test",
    thresholds: { surveillance: 601, reviewRequired: 1_001, architectureReview: 1_501 },
    summary: { trackedDocuments: 2, surveillance: 0, reviewRequired: 1, architectureReview: 1 },
    documents: [
      { path: "documentation/current.md", lines: 1_001, level: "REVIEW_REQUIRED", lifecycle: { statuses: ["CURRENT"] }, internalLinks: { invalid: [], unverified: [], items: [] } },
      { path: "documentation/archive.md", lines: 1_501, level: "ARCHITECTURE_REVIEW", lifecycle: { statuses: ["HISTORY"] }, internalLinks: { invalid: [], unverified: [], items: [] } },
    ],
    contractReviews: [], contractInventory: { sqlMigrations: {}, excludedCandidateSources: { items: [] } },
  };
  const paths = { shaRoot: root, report: path.join(root, "report.json"), manifest: path.join(root, "manifest.json"), summary: path.join(root, "summary.md") };
  writeAuditArtifactFiles({ paths, report, manifest: { status: "PASS" }, summary: "generic summary" });
  const summary = fs.readFileSync(paths.summary, "utf8");
  assert.match(summary, /documentation\/current\.md: 1001 lignes/);
  assert.match(summary, /documentation\/archive\.md: 1501 lignes/);
  assert.doesNotMatch(summary, /generic summary/);
});
