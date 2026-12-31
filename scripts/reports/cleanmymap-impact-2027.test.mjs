import test from "node:test";
import assert from "node:assert/strict";
import { calculate, calculateCloudInfrastructure, calculateLunaReasoningDelta, checkReferences, geminiHeliumReference, historicalScenario150, scenario, tariffSnapshot } from "./cleanmymap-impact-2027.mjs";

test("updated 2027 scenario partitions, reasoning and reference qualification", () => {
  const references = checkReferences();
  assert.equal(references.length, 5);
  assert.equal(references.find(ref => ref.id === "gemini-helium-medium").status, "ASSUMPTION/PROXY");
  assert.equal(references.find(ref => ref.id === "gemini-helium-medium").upstream, "gemini-helium");
  assert.deepEqual(scenario.find(row => row.id === "gpt-6-luna").split, [0.96, 0.025, 0.015]);
  assert.equal(scenario.find(row => row.id === "gemini-helium-medium").volume, 22);
  const result = calculate();
  const totals = result.rows.reduce((a, r) => ({
    read: a.read + r.split.read, processed: a.processed + r.split.processed, output: a.output + r.split.output,
  }), { read: 0, processed: 0, output: 0 });
  assert.deepEqual(totals, { read: 142600000000, processed: 7060000000, output: 2340000000 });
  assert.equal(scenario.reduce((a, r) => a + r.volume, 0), 152);
  assert.equal(Math.round(result.low.kwh), 6155);
  assert.equal(Math.round(result.central.kwh), 10334);
  assert.equal(Math.round(result.high.kwh), 17103);
  assert.equal(Math.round(result.central.co2eKg), 3543);
  assert.equal(Math.round(result.central.frKg), 207);
  assert.equal(Math.round(result.central.waterL / 1000), 45);
  assert.equal(result.cachedUsd, 18147.5);
  assert.equal(result.uncachedUsd, 66870);
});

test("Luna Medium uses less energy and CO2e than High with the requested delta formula", () => {
  const delta = calculateLunaReasoningDelta();
  assert.equal(delta.formula, "(Medium - High) / High * 100");
  assert.deepEqual(delta.outputShare, { medium: 0.005, high: 0.015 });
  for (const bound of Object.values(delta.bounds)) {
    assert.ok(bound.mediumKwh < bound.highKwh);
    assert.ok(bound.mediumCo2eKg < bound.highCo2eKg);
    assert.equal(bound.energyPercent, (bound.mediumKwh - bound.highKwh) / bound.highKwh * 100);
    assert.equal(bound.co2ePercent, (bound.mediumCo2eKg - bound.highCo2eKg) / bound.highCo2eKg * 100);
    assert.ok(bound.energyPercent < 0);
    assert.ok(bound.co2ePercent < 0);
  }
  assert.ok(Math.abs(delta.bounds.central.energyPercent - -8.235176785222723) < 1e-10);
  assert.ok(Math.abs(delta.bounds.central.co2ePercent - -8.407776942412434) < 1e-10);
});

test("Gemini Helium is independently estimated from Google proxy bounds", () => {
  const item = scenario.find(row => row.id === "gemini-helium-medium");
  const row = calculate().rows.find(result => result.id === item.id);
  assert.equal(item.volume, 22);
  assert.equal(item.referenceType, "ASSUMPTION/PROXY");
  assert.deepEqual(item.legacyTests, ["gemini-3.8-flash", "gemini-3.1-pro"]);
  assert.equal(geminiHeliumReference.contextWindow, 1048576);
  assert.equal(geminiHeliumReference.outputMax, 65536);
  assert.deepEqual(geminiHeliumReference.apiThinkingLevels, ["MINIMAL", "LOW", "MEDIUM", "HIGH", "XHIGH"]);
  assert.deepEqual(geminiHeliumReference.antigravityThinkingLevels, ["LOW", "MEDIUM", "HIGH", "XHIGH"]);
  assert.equal(row.referenceType, "ASSUMPTION/PROXY");
  assert.deepEqual(row.endpoints.map(endpoint => endpoint.assumedTokensPerPrompt), [32000, 16000, 8000]);
  assert.deepEqual(row.endpoints.map(endpoint => endpoint.facilityEnergyKwh), [68.75, 330, 660]);
  assert.deepEqual(row.endpoints.map(endpoint => endpoint.co2eKg), [13.75, 41.25, 82.5]);
});

test("historical 150 billion scenario remains unchanged", () => {
  const result = calculate({ items: historicalScenario150 });
  assert.equal(historicalScenario150.reduce((sum, row) => sum + row.volume, 0), 150);
  assert.equal(Math.round(result.central.kwh), 19251);
  assert.equal(Math.round(result.central.usKg), 6738);
  assert.equal(result.cachedUsd, 17312.5);
});

test("cloud infrastructure has distinct monthly and project bounds", () => {
  const { rows, water, tags } = calculateCloudInfrastructure();
  assert.equal(water, "NA");
  assert.deepEqual(tags, ["OBSERVED", "DERIVED", "DECLARED", "ASSUMPTION", "PROXY", "NA"]);
  assert.deepEqual(rows.map(row => [Number(row.monthlyKWh.toFixed(5)), Number(row.projectKWh.toFixed(2))]), [[10.77, 86.16], [13.2075, 105.66], [16.09, 128.72]]);
  assert.deepEqual(rows.map(row => [Number(row.monthlyKgCo2e.toFixed(5)), Number(row.projectKgCo2e.toFixed(4))]), [[0.4254, 3.4032], [0.85256, 6.8205], [1.6118, 12.8944]]);
  for (const row of rows) {
    assert.equal(row.services.vercel.deploymentsPerMonth, 1);
    assert.ok(row.services.vercel.kWh < 0.1);
    assert.ok(row.services.vercel.kgCo2e < 0.05);
  }
  assert.deepEqual(rows.map(row => row.services.supabase.kWh), [10, 11.5, 13]);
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
  assert.ok(calculate().rows.filter(row => row.id !== "gemini-helium-medium")
    .every(row => row.endpoints.every(endpoint => endpoint.qualification.memoryFit === "MEAN_ESTIMATE_FIT")));
});

test("historical tariffs are fixed and documented limits enforced", () => {
  assert.deepEqual(tariffSnapshot["gpt-6-luna"], { read: 0.01, input: 0.1, output: 0.5 });
  assert.ok(Object.isFrozen(tariffSnapshot["gpt-6-luna"]));
  assert.throws(() => calculate({ context: 400001 }), /MODEL_CONTEXT_LIMIT_EXCEEDED/);
  assert.throws(() => calculate({ context: 0 }), /MODEL_CONTEXT_LIMIT_EXCEEDED/);
});
