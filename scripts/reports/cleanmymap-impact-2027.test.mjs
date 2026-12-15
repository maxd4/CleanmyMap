import test from "node:test";
import assert from "node:assert/strict";
import { calculate, checkReferences, scenario, tariffSnapshot } from "./cleanmymap-impact-2027.mjs";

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
  assert.ok(calculate({ context: 32000 }).mathematical.central.kwh > baseline.central.kwh);
  assert.equal(calculate({ context: 32000 }).cachedUsd, baseline.cachedUsd);
});

test("memory exceedances remain mathematical only", () => {
  for (const [context, id, endpoint, expected] of [
    [32000, "gpt-5.4-mini", 0, 174.245888],
    [128000, "gpt-5.4-mini", 0, 293.783552],
    [128000, "gpt-6-luna", 1, 183.474688],
  ]) {
    const result = calculate({ context });
    const q = result.rows.find(r => r.id === id).endpoints[endpoint].qualification;
    assert.equal(q.memoryFit, "EXCEEDS");
    const m = q.memoryCapacity;
    assert.equal(m.allocatedGpuMemoryBytes / 1e9, 160);
    assert.ok(Math.abs((m.weightBytes + m.kvCacheBytesAtScenarioBatch) / 1e9 - expected) < 1e-6);
    assert.equal(result.central, null);
    assert.ok(result.mathematical.central.kwh > 0);
    assert.ok(q.extrapolations.contextLength);
    assert.equal(q.contextQualification, "HYPOTHETICAL_REQUEST_COUNT");
  }
  assert.deepEqual(calculate().compatible, [true, true]);
  assert.ok(calculate().rows.every(r => r.endpoints.every(e => e.qualification.memoryFit === "MEAN_ESTIMATE_FIT")));
});

test("historical tariffs are fixed and documented limits enforced", () => {
  assert.deepEqual(tariffSnapshot["gpt-6-luna"], { read: 0.01, input: 0.1, output: 0.5 });
  assert.ok(Object.isFrozen(tariffSnapshot["gpt-6-luna"]));
  assert.throws(() => calculate({ context: 400001 }), /MODEL_CONTEXT_LIMIT_EXCEEDED/);
  assert.throws(() => calculate({ context: 0 }), /MODEL_CONTEXT_LIMIT_EXCEEDED/);
});
