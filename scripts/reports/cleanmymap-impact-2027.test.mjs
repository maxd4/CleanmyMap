import test from "node:test";
import assert from "node:assert/strict";
import { calculate, checkReferences, scenario } from "./cleanmymap-impact-2027.mjs";

test("2027 scenario partitions and reference bounds", () => {
  assert.equal(checkReferences().length, 5);
  const result = calculate();
  const totals = result.rows.reduce((a, r) => ({
    read: a.read + r.split.read, processed: a.processed + r.split.processed, output: a.output + r.split.output,
  }), { read: 0, processed: 0, output: 0 });
  assert.deepEqual(totals, { read: 141800000000, processed: 6880000000, output: 1320000000 });
  assert.equal(scenario.reduce((a, r) => a + r.volume, 0), 150);
  assert.equal(Math.round(result.low.kwh), 11830);
  assert.equal(Math.round(result.central.kwh), 19251);
  assert.equal(Math.round(result.high.kwh), 31327);
  assert.equal(Math.round(result.central.frKg), 385);
  assert.equal(Math.round(result.central.waterL / 1000), 87);
  assert.equal(result.cachedUsd, 17312.5);
  assert.equal(result.uncachedUsd, 64910);
  assert.equal(result.uncachedUsd - result.cachedUsd, 47597.5);
});

test("cache and context sensitivities retain the same output volume", () => {
  const baseline = calculate();
  const noCache = calculate({ cacheFraction: 0 });
  assert.equal(noCache.cachedUsd, noCache.uncachedUsd);
  assert.ok(noCache.central.kwh > baseline.central.kwh);
  assert.ok(calculate({ context: 32000 }).central.kwh > baseline.central.kwh);
  assert.equal(calculate({ context: 32000 }).cachedUsd, baseline.cachedUsd);
});
