import assert from "node:assert/strict";
import test from "node:test";
import { check, compareModels, compareNamedRecords, isUnavailableNpmVersion, resolveInstalledPackageVersion, validateReleaseTarget, versionFromTag } from "./ecologits-maintenance.mjs";

test("release resolution requires an exact npm version and matching GitHub tag", () => {
  assert.equal(versionFromTag("ecologits-v3.1.0"), "3.1.0");
  assert.equal(versionFromTag("main"), null);
  assert.doesNotThrow(() => validateReleaseTarget("3.1.0", "3.1.0", "ecologits-v3.1.0"));
  assert.throws(() => validateReleaseTarget("9.9.9", undefined, "ecologits-v9.9.9"), /not installable/);
  assert.throws(() => validateReleaseTarget("3.1.0", "3.1.0", "ecologits-v3.1.1"), /does not identify/);
  assert.equal(isUnavailableNpmVersion(new Error("GET registry failed with HTTP 404")), true);
  assert.equal(isUnavailableNpmVersion(new Error("network timeout")), false);
  assert.deepEqual(resolveInstalledPackageVersion({ receiptVersion: "3.1.0", lockVersion: "3.1.0", runtimeVersion: "3.1.0" }), {
    effective: "3.1.0", receiptMatches: true, runtimeMatchesLock: true,
  });
  assert.equal(resolveInstalledPackageVersion({ receiptVersion: "3.1.0", lockVersion: "3.1.0", runtimeVersion: "3.0.0" }).runtimeMatchesLock, false);
});

test("model comparison reports additions, removals, architecture, warning and deployment changes", () => {
  const before = { aliases: [], models: [
    { provider: "p", name: "old", architecture: { type: "dense" }, warnings: null, deployment: { tps: null } },
    { provider: "p", name: "changed", architecture: { type: "dense" }, warnings: null, deployment: { tps: null } },
  ] };
  const after = { aliases: [{ alias: "new" }], models: [
    { provider: "p", name: "new", architecture: { type: "moe" }, warnings: null, deployment: { tps: 4 } },
    { provider: "p", name: "changed", architecture: { type: "moe" }, warnings: ["model-arch-not-released"], deployment: { tps: 5 } },
  ] };
  const report = compareModels(before, after);
  assert.deepEqual(report.added, ["p/new"]);
  assert.deepEqual(report.removed, ["p/old"]);
  assert.deepEqual(report.modified, ["p/changed"]);
  assert.deepEqual(report.changedFields.map(({ field }) => field), ["architecture", "warnings", "deployment"]);
  assert.equal(report.aliasesBefore, 0);
  assert.equal(report.aliasesAfter, 1);
});

test("factor comparison reports the changed electricity region and exact prior/current value", () => {
  assert.deepEqual(compareNamedRecords(
    { electricity_mixes: [{ name: "CAF", gwp: 0 }, { name: "USA", gwp: 0.4 }] },
    { electricity_mixes: [{ name: "CAF", gwp: 0.024 }, { name: "USA", gwp: 0.4 }] },
    "electricity_mixes",
  ), { added: [], removed: [], modified: [{ name: "CAF", before: { name: "CAF", gwp: 0 }, after: { name: "CAF", gwp: 0.024 } }] });
});

test("network failures remain explicit errors and cannot appear as a successful current check", async (t) => {
  const originalFetch = globalThis.fetch;
  t.after(() => { globalThis.fetch = originalFetch; });
  globalThis.fetch = async () => { throw new Error("offline fixture"); };
  await assert.rejects(check(), /offline fixture/);
});
