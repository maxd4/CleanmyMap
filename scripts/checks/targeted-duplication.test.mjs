import assert from "node:assert/strict";
import test from "node:test";
import { duplicationScopesForFiles, projectDuplicationOccurrences } from "./targeted-duplication.mjs";

test("selected duplication retains cross-workspace peers and never attests global metrics", () => {
  const pair = { fingerprint: "abc", occurrenceA: { path: "apps/web/src/a.ts" }, occurrenceB: { path: "apps/mobile/a.ts" } };
  const other = { fingerprint: "def", occurrenceA: { path: "scripts/a.mjs" }, occurrenceB: { path: "scripts/b.mjs" } };
  const report = { qualificationBaselines: { runtime: ["abc"] },
    justificationReport: { status: "VALIDATED", classifications: { KEEP_INTENTIONAL: ["runtime:def"], NO_ACTION_NOISE: [] }, stale: [] },
    results: [{ scopeName: "runtime", occurrences: [pair, other], metrics: { lines: 20 },
      fingerprints: new Set(["abc", "def"]), comparison: { status: "FAIL", failures: ["new clone fingerprints detected (1)"] },
      execution: { status: "PASS" }, qualifiedNewFingerprints: ["def"] }] };
  assert.deepEqual(duplicationScopesForFiles(["apps/web/src/a.ts"]), ["runtime"]);
  assert.deepEqual(duplicationScopesForFiles([]), []);
  const projected = projectDuplicationOccurrences(report, ["apps/web/src/a.ts"]);
  assert.deepEqual(projected.results[0].occurrences, [pair]);
  assert.equal(projected.results[0].metrics, null);
  assert.equal(projected.results[0].fingerprints, null);
  assert.deepEqual(projected.qualificationBaselines, { runtime: ["abc"] });
  assert.deepEqual(projected.results[0].comparison, { status: "FAIL", failures: ["new clone fingerprints detected (1)"] });
  assert.deepEqual(projected.results[0].qualifiedNewFingerprints, []);
  assert.deepEqual(projected.results[0].applicationComparison, {
    status: "PASS", failures: [], diagnostics: [], measurementStatus: "PASS", measurementValid: true,
    newFingerprints: [], qualifiedNewFingerprints: [],
    transverse: { status: "FAIL", failures: ["new clone fingerprints detected (1)"] },
  });
  assert.equal(projected.justificationReport.status, "VALIDATED");
  assert.equal(projected.globalAttestation, false);
  assert.equal(projected.measurementStatus, "PARTIAL");
  assert.equal(projected.scope, "selected-occurrences");
});
