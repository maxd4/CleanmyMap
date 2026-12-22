import assert from "node:assert/strict";
import test from "node:test";
import { duplicationScopesForFiles, projectDuplicationOccurrences } from "./targeted-duplication.mjs";

test("selected duplication retains cross-workspace peers and never attests global metrics", () => {
  const pair = { fingerprint: "abc", occurrenceA: { path: "apps/web/src/a.ts" }, occurrenceB: { path: "apps/mobile/a.ts" } };
  const other = { fingerprint: "def", occurrenceA: { path: "scripts/a.mjs" }, occurrenceB: { path: "scripts/b.mjs" } };
  const report = { results: [{ scopeName: "runtime", occurrences: [pair, other], metrics: { lines: 20 } }] };
  assert.deepEqual(duplicationScopesForFiles(["apps/web/src/a.ts"]), ["runtime"]);
  assert.deepEqual(duplicationScopesForFiles([]), []);
  const projected = projectDuplicationOccurrences(report, ["apps/web/src/a.ts"]);
  assert.deepEqual(projected.results[0].occurrences, [pair]);
  assert.equal(projected.results[0].metrics, null);
  assert.equal(projected.globalAttestation, false);
  assert.equal(projected.measurementStatus, "PARTIAL");
});
