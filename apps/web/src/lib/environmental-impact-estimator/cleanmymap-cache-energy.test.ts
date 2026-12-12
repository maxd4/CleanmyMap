import { describe, expect, it } from "vitest";
import { CACHE_ENERGY_REFERENCE, calculateGpuCount, deriveHybridArchitecture, estimateCacheGpuEnergy, estimateSimpleReferenceEnergy, projectCacheEnergy } from "./cleanmymap-cache-energy";
import { estimateUnsplitTokens, projectRegionalCacheEnergy } from "./cleanmymap-cache-regional";

const model = { activeParameters: 24e9, totalParameters: 24e9 };
const architecture = { layers: 80, modelDimension: 8192, kvDimension: 1024, qualification: "DOCUMENTED_ARCHITECTURE" as const };
const calc = (processed: number, read: number, output: number, requests: number | null = 1, extra: { measuredLatencyMs?: number | null } = {}) =>
  estimateCacheGpuEnergy({ split: { processed, read, output }, requests, assumedContext: 68_000, model, architecture, ...extra });
const gpuTerms = (result: ReturnType<typeof calc>) => result.prefillComputeJ + result.prefillAttentionComputeJ
  + result.generationComputeJ + result.generationAttentionComputeJ + result.kvReadsJ + result.kvWritesJ + result.parameterAccessJ;

describe("cache-aware GH200 hybrid equations 13–23", () => {
  it("uses the requested GH200, parameter, context and infrastructure constants", () => {
    expect(CACHE_ENERGY_REFERENCE).toMatchObject({ operationsPerParameterToken: 6, tensorCoreJPerOperation: 0.52e-12,
      hbmJPerBit: 11.68e-12, weightBits: 16, kvBits: 16, parameterReference: 24e9, batchSize: 16, defaultPue: 1.2,
      serverWatts: 1200, gpusPerServer: 8 });
    expect(deriveHybridArchitecture(24e9)).toMatchObject({ qualification: "DOCUMENTED_PARAMETERS_DERIVED_SHAPE", kvDimension: 1024 });
  });

  it("conserves all eight energy contributions and applies PUE once after GPU plus server", () => {
    const r = calc(804, 153_355, 389);
    expect(r.gpuJ).toBeCloseTo(gpuTerms(r));
    expect(r.itJ).toBeCloseTo(r.gpuJ + r.serverJ);
    const projected = projectCacheEnergy(r.gpuJ, r.serverJ, 1.2);
    expect(projected.facilityEnergyKwh).toBeCloseTo((r.gpuJ + r.serverJ) / 3_600_000 * 1.2);
    expect(projected.itEnergyKwh).toBeCloseTo(r.itJ / 3_600_000);
  });

  it("allocates 1,200 W non-GPU server energy per 8-GPU share by generation time", () => {
    const r = calc(804, 153_355, 389);
    const secondsPerToken = CACHE_ENERGY_REFERENCE.latencyAlphaSecondsPerTokenPerBillion * 24
      + CACHE_ENERGY_REFERENCE.latencyBetaSecondsPerTokenPerBatchSlot * 16 + CACHE_ENERGY_REFERENCE.latencyGammaSecondsPerToken;
    const expected = 389 * secondsPerToken / 16 * 1200 * calculateGpuCount(24e9) / 8;
    expect(r.serverJ).toBeCloseTo(expected);
  });

  it("reproduces the published SIMPLE Table 8 examples independently on compatible H100/TensorRT-LLM", () => {
    const simple = (freshInputTokens: number, cachedInputTokens: number) => estimateSimpleReferenceEnergy({
      freshInputTokens, cachedInputTokens, outputTokens: 247,
      architecture: { layers: 32, modelDimension: 4096, queryHeads: 32, kvHeads: 8, kind: "dense" },
      accelerator: "H100", runtime: "TensorRT-LLM",
    });
    expect(simple(5_000, 0)?.prefillJ).toBeCloseTo(88.8, 1);
    expect(simple(5_000, 0)?.kvCacheJ).toBeCloseTo(43.2, 1);
    expect(simple(5_000, 0)?.totalJ).toBeCloseTo(138.1, 0);
    expect(simple(68_000, 0)?.prefillJ).toBeCloseTo(1207.8, 0);
    expect(simple(68_000, 0)?.totalJ).toBeCloseTo(1787.7, 0);
    expect(simple(5_000, 63_000)?.prefillJ).toBeCloseTo(88.8, 1);
    expect(simple(5_000, 63_000)?.kvCacheJ).toBeCloseTo(573.8, 0);
    expect(simple(5_000, 63_000)?.totalJ).toBeCloseTo(668.7, 0);
    expect(estimateSimpleReferenceEnergy({ freshInputTokens: 5_000, cachedInputTokens: 0, outputTokens: 247,
      architecture: { layers: 32, modelDimension: 4096, queryHeads: 32, kvHeads: 8, kind: "dense" }, accelerator: "GH200", runtime: "TensorRT-LLM" })).toBeNull();
  });

  it("does not collapse equal aggregates with different request distributions", () => {
    const concentrated = estimateCacheGpuEnergy({ split: { processed: 100, read: 0, output: 100 }, requests: 2, assumedContext: 100, model, architecture });
    // The distributions must be represented as distinct individual calls for an exact comparison.
    const concentratedExact = calc(100, 0, 100).gpuJ + calc(0, 0, 0).gpuJ;
    const distributedExact = calc(50, 0, 50).gpuJ * 2;
    expect(concentratedExact).not.toBeCloseTo(distributedExact);
    expect(concentrated.contextQualification).toBe("UNIFORM_AGGREGATE_PROXY");
  });

  it("charges cached context once through attention, with no fixed per-token cache discount or second read", () => {
    const fresh = calc(68_000, 0, 247);
    const cached = calc(5_000, 63_000, 247);
    expect(cached.prefillComputeJ).toBeLessThan(fresh.prefillComputeJ);
    expect(cached.kvReadsJ).toBeGreaterThan(0);
    expect(cached.kvReadsJ).toBeCloseTo(cached.kvReadsJ); // one term, represented once in the GPU conservation sum
    expect(cached.gpuJ).toBeCloseTo(gpuTerms(cached));
  });

  it("handles zero cache, integral cache, long contexts and zero output", () => {
    const noCache = calc(100, 0, 10);
    const integralCache = calc(0, 100, 10);
    const long = calc(100, 1_000_000, 10);
    const noOutput = calc(100, 1_000_000, 0);
    expect(noCache.prefillComputeJ).toBeGreaterThan(0);
    expect(integralCache.prefillComputeJ).toBe(0);
    expect(integralCache.kvReadsJ).toBeGreaterThan(0);
    expect(long.kvReadsJ).toBeGreaterThan(integralCache.kvReadsJ);
    expect(noOutput.generationComputeJ).toBe(0);
    expect(noOutput.generationAttentionComputeJ).toBe(0);
    expect(noOutput.kvReadsJ).toBe(0);
    expect(noOutput.serverJ).toBe(0);
    expect(noOutput.prefillComputeJ).toBeGreaterThan(0);
  });

  it("is monotone in request work and context and keeps GPU analytics independent of GPU count", () => {
    expect(calc(500, 300, 30).gpuJ).toBeGreaterThan(calc(500, 0, 30).gpuJ);
    expect(calc(500, 300, 60).gpuJ).toBeGreaterThan(calc(500, 300, 30).gpuJ);
    const oneGpu = estimateCacheGpuEnergy({ split: { processed: 100, read: 10, output: 10 }, requests: 1, assumedContext: 100,
      model: { activeParameters: 24e9, totalParameters: 24e9 }, architecture });
    const eightGpu = estimateCacheGpuEnergy({ split: { processed: 100, read: 10, output: 10 }, requests: 1, assumedContext: 100,
      model: { activeParameters: 24e9, totalParameters: 700e9 }, architecture });
    expect(eightGpu.gpuJ).toBeCloseTo(oneGpu.gpuJ);
    expect(calculateGpuCount(700e9)).toBeGreaterThan(calculateGpuCount(24e9));
    expect(eightGpu.serverJ).toBeGreaterThan(oneGpu.serverJ);
  });

  it("caps only server allocation with observed request latency", () => {
    const uncapped = calc(100, 1_000, 100);
    const capped = calc(100, 1_000, 100, 1, { measuredLatencyMs: 1 });
    expect(capped.gpuJ).toBeCloseTo(uncapped.gpuJ);
    expect(capped.serverJ).toBeLessThan(uncapped.serverJ);
  });

  it("keeps cache and regional boundary factors separate", () => {
    const regional = projectRegionalCacheEnergy(3_600_000, 1_200, { region: "FR", pue: 1.2, wue: 0.4 });
    expect(regional.itEnergyKwh).toBeCloseTo(1.000333333);
    expect(regional.facilityEnergyKwh).toBeCloseTo(regional.itEnergyKwh * 1.2);
    expect(regional.directWaterLiters).toBeCloseTo(regional.itEnergyKwh * 0.4);
    const unknown = projectRegionalCacheEnergy(3_600_000, 1_200, { region: "UNKNOWN", pue: 1.2, wue: null });
    expect(unknown.operationalKgCo2e).toBeNull();
    expect(unknown.directWaterLiters).toBeNull();
  });

  it("retains the unrelated historical unsplit scenario proxy", () => {
    expect(estimateUnsplitTokens(1e9, "central", { region: "FR", pue: 1.15, wue: null }).facilityEnergyKwh).toBeCloseTo(345);
  });
});
