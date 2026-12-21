import { describe, expect, it } from "vitest";
import { assessReferenceBatchMemory, CACHE_ENERGY_REFERENCE, calculateGpuCount, deriveHybridArchitecture, estimateCacheGpuEnergy, estimateSimpleReferenceEnergy, projectCacheEnergy } from "./cleanmymap-cache-energy";
import { estimateUnsplitTokens, projectRegionalCacheEnergy } from "./cleanmymap-cache-regional";

const model = { activeParameters: 24e9, totalParameters: 24e9 };
const architecture = { layers: 80, modelDimension: 8192, kvDimension: 1024, attentionMechanism: "GQA" as const, qualification: "DOCUMENTED_ARCHITECTURE" as const };
const calc = (processed: number, read: number, output: number, requests: number | null = 1, extra: { measuredLatencyMs?: number | null } = {}) =>
  estimateCacheGpuEnergy({ split: { processed, read, output }, requests, assumedContext: 68_000, model, architecture, ...extra });
const gpuTerms = (result: ReturnType<typeof calc>) => result.prefillComputeJ + result.prefillAttentionComputeJ
  + result.generationComputeJ + result.generationAttentionComputeJ + result.kvReadsJ + result.kvWritesJ + result.parameterAccessJ;

describe("cache-aware GH200 hybrid equations 13–22", () => {
  it("uses the requested GH200, parameter, context and infrastructure constants", () => {
    expect(CACHE_ENERGY_REFERENCE).toMatchObject({ operationsPerParameterToken: 6, tensorCoreJPerOperation: 0.52e-12,
      hbmJPerBit: 11.68e-12, weightBits: 16, kvBits: 16, parameterReference: 24e9, batchSize: 16, defaultPue: 1.2,
      serverWatts: 1200, gpusPerServer: 8 });
    expect(deriveHybridArchitecture(24e9)).toMatchObject({ qualification: "EXPLICIT_LLAMA_REFERENCE_SHAPE", kvDimension: 1024 });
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
      architecture: { layers: 32, modelDimension: 4096, queryHeads: 32, kvHeads: 8, kind: "dense", attentionMechanism: "GQA" },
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
      architecture: { layers: 32, modelDimension: 4096, queryHeads: 32, kvHeads: 8, kind: "dense", attentionMechanism: "GQA" }, accelerator: "GH200", runtime: "TensorRT-LLM" })).toBeNull();
  });

  it("refuses Vartziotis attention equations when query projection width differs from d_model", () => {
    expect(() => estimateCacheGpuEnergy({
      split: { processed: 100, read: 20, output: 10 }, requests: 1, assumedContext: 32_000,
      model: { activeParameters: 3.3e9, totalParameters: 30.5e9 },
      architecture: { layers: 48, modelDimension: 2048, queryProjectionDimension: 4096, headDimension: 128,
        kvDimension: 512, queryHeads: 32, kvHeads: 4, attentionMechanism: "GQA", qualification: "DOCUMENTED_ARCHITECTURE" },
    })).toThrow("UNSUPPORTED_REFERENCE_ATTENTION_GEOMETRY");
  });

  it("does not hide unexpected invalid-model errors in the independent memory assessment", () => {
    expect(() => assessReferenceBatchMemory({ model: { activeParameters: 0, totalParameters: 0 }, architecture,
      processedInputTokens: 10, cacheReadTokens: 0, outputTokens: 2 })).toThrow("INVALID_MODEL_PARAMETERS");
  });

  it("does not collapse equal aggregates with different request distributions", () => {
    const concentrated = estimateCacheGpuEnergy({ split: { processed: 100, read: 0, output: 100 }, requests: 2, assumedContext: 100, model, architecture });
    // The distributions must be represented as distinct individual calls for an exact comparison.
    const concentratedExact = calc(100, 0, 100).gpuJ + calc(0, 0, 0).gpuJ;
    const distributedExact = calc(50, 0, 50).gpuJ * 2;
    expect(concentratedExact).not.toBeCloseTo(distributedExact);
    expect(concentrated.contextQualification).toBe("UNIFORM_AGGREGATE_PROXY");
  });

  it("uses request-level context and output pairs before aggregate reconstruction", () => {
    const exact = estimateCacheGpuEnergy({ split: { processed: 100, read: 0, output: 20 }, requests: 2, assumedContext: 100, model,
      architecture: { ...architecture, contextLengthTokens: 100, maxInputTokens: 80, maxOutputTokens: 20 },
      requestContextTokens: [20, 80], requestOutputTokens: [20, 0] });
    const aggregate = estimateCacheGpuEnergy({ split: { processed: 100, read: 0, output: 20 }, requests: 2, assumedContext: 100, model, architecture });
    expect(exact).toMatchObject({ meanContext: 50, maximumObservedInputContext: 80, contextQualification: "PER_REQUEST" });
    expect(exact.kvReadsJ).toBeLessThan(aggregate.kvReadsJ);
    expect(() => estimateCacheGpuEnergy({ split: { processed: 100, read: 0, output: 20 }, requests: 2, assumedContext: 100, model,
      architecture: { ...architecture, maxInputTokens: 79 }, requestContextTokens: [20, 80], requestOutputTokens: [20, 0] })).toThrow("MODEL_INPUT_LIMIT_EXCEEDED");
    expect(() => estimateCacheGpuEnergy({ split: { processed: 100, read: 0, output: 20 }, requests: 2, assumedContext: 100, model,
      architecture: { ...architecture, contextLengthTokens: 79 }, requestContextTokens: [20, 80], requestOutputTokens: [20, 0] })).toThrow("CONTEXT_EXCEEDS_MODEL_LIMIT");
    expect(() => estimateCacheGpuEnergy({ split: { processed: 100, read: 0, output: 20 }, requests: 2, assumedContext: 100, model,
      architecture: { ...architecture, maxOutputTokens: 9 }, requestContextTokens: [20, 80], requestOutputTokens: [20, 0] })).toThrow("MODEL_OUTPUT_LIMIT_EXCEEDED");
    expect(() => estimateCacheGpuEnergy({ split: { processed: 100, read: 0, output: 20 }, requests: 2, assumedContext: 100, model, architecture,
      requestContextTokens: [20, 70] })).toThrow("INVALID_REQUEST_CONTEXT_DISTRIBUTION");
  });

  it("rejects every demonstrated context bound when output detail is missing or partial", () => {
    expect(() => estimateCacheGpuEnergy({ split: { processed: 100, read: 0, output: 20 }, requests: 2, assumedContext: 100, model,
      architecture: { ...architecture, contextLengthTokens: 79 }, requestContextTokens: [20, 80] }))
      .toThrow("CONTEXT_EXCEEDS_MODEL_LIMIT");
    expect(() => estimateCacheGpuEnergy({ split: { processed: 60, read: 0, output: 30 }, requests: 2, assumedContext: 100, model,
      architecture: { ...architecture, contextLengthTokens: 40 },
      contextDistribution: [{ inputTokens: 30, outputTokens: 20, requests: 1 }, { inputTokens: 30, outputTokens: null, requests: 1 }] }))
      .toThrow("CONTEXT_EXCEEDS_MODEL_LIMIT");
    expect(() => estimateCacheGpuEnergy({ split: { processed: 60, read: 0, output: 30 }, requests: 2, assumedContext: 100, model,
      architecture: { ...architecture, contextLengthTokens: 40 },
      contextDistribution: [{ inputTokens: 50, outputTokens: null, requests: 1 }, { inputTokens: 10, outputTokens: 30, requests: 1 }] }))
      .toThrow("CONTEXT_EXCEEDS_MODEL_LIMIT");
  });

  it("qualifies observed maximum sequence memory separately from mean estimates", () => {
    const partial = estimateCacheGpuEnergy({ split: { processed: 1_000, read: 0, output: 10 }, requests: 2, assumedContext: 1_000, model, architecture,
      requestContextTokens: [10, 990] });
    expect(partial.memoryCapacity.qualification).toBe("INCOMPLETE_OBSERVATION");
    expect(partial.memoryCapacity.scenarioBatchFits).toBeNull();
    expect(partial.memoryCapacity.referenceBatchFits).toBeNull();
    expect(partial.memoryCapacity.estimatedMeanScenarioBatchFits).toBe(true);
    const complete = estimateCacheGpuEnergy({ split: { processed: 1_000, read: 0, output: 10 }, requests: 2, assumedContext: 1_000, model, architecture,
      requestContextTokens: [10, 990], requestOutputTokens: [0, 10] });
    expect(complete.memoryCapacity.qualification).toBe("OBSERVED_MAX_SEQUENCE");
    expect(complete.memoryCapacity.scenarioBatchFits).toBe(true);
    expect(complete.memoryCapacity.referenceBatchFits).toBe(true);
    expect(complete.memoryCapacity.kvCacheBytesPerSequence).toBeGreaterThan(partial.memoryCapacity.kvCacheBytesPerSequence);

    const skewed = estimateCacheGpuEnergy({ split: { processed: 23_010, read: 0, output: 0 }, requests: 2, assumedContext: 23_000,
      model: { activeParameters: 8e9, totalParameters: 8e9 }, architecture,
      requestContextTokens: [10, 23_000], requestOutputTokens: [0, 0], batchSize: 16 });
    expect(skewed.memoryCapacity.estimatedMeanScenarioBatchFits).toBe(true);
    expect(skewed.memoryCapacity.scenarioBatchFits).toBe(false);
    expect(skewed.memoryCapacity.referenceBatchFits).toBe(false);
  });

  it("reconstructs mean input context from volume and requests and validates observed histograms", () => {
    const aggregate = estimateCacheGpuEnergy({ split: { processed: 600, read: 400, output: 100 }, requests: 5,
      assumedContext: 32_000, model, architecture });
    expect(aggregate.meanContext).toBe(200);
    expect(aggregate.contextQualification).toBe("UNIFORM_AGGREGATE_PROXY");
    const histogram = estimateCacheGpuEnergy({ split: { processed: 600, read: 400, output: 100 }, requests: null,
      assumedContext: 32_000, model, architecture,
      contextDistribution: [{ inputTokens: 200, outputTokens: 20, requests: 2 }, { inputTokens: 200, outputTokens: 20, requests: 3 }] });
    expect(histogram).toMatchObject({ requests: 5, meanContext: 200, contextQualification: "OBSERVED_DISTRIBUTION" });
    const partialHistogram = estimateCacheGpuEnergy({ split: { processed: 600, read: 400, output: 100 }, requests: null,
      assumedContext: 32_000, model, architecture,
      contextDistribution: [{ inputTokens: 200, outputTokens: 20, requests: 2 }, { inputTokens: 200, outputTokens: null, requests: 3 }] });
    expect(partialHistogram).toMatchObject({ requests: 5, contextQualification: "OBSERVED_DISTRIBUTION" });
    expect(() => estimateCacheGpuEnergy({ split: { processed: 600, read: 400, output: 100 }, requests: 6,
      assumedContext: 32_000, model, architecture,
      contextDistribution: [{ inputTokens: 200, outputTokens: 20, requests: 5 }] })).toThrow("REQUEST_CONTEXT_COUNT_MISMATCH");
    expect(() => estimateCacheGpuEnergy({ split: { processed: 600, read: 400, output: 100 }, requests: null,
      assumedContext: 32_000, model, architecture,
      contextDistribution: [{ inputTokens: 200, outputTokens: 51, requests: 2 }, { inputTokens: 200, outputTokens: null, requests: 3 }] }))
      .toThrow("CONTEXT_HISTOGRAM_TOTAL_MISMATCH");
  });

  it("charges cached context once through attention, with no fixed per-token cache discount or second read", () => {
    const fresh = calc(68_000, 0, 247);
    const cached = calc(5_000, 63_000, 247);
    expect(cached.prefillComputeJ).toBeLessThan(fresh.prefillComputeJ);
    expect(cached.kvReadsJ).toBeGreaterThan(0);
    expect(cached.kvReadsJ).toBeCloseTo(2318.3873418461185, 6);
    expect(cached.gpuJ).toBeCloseTo(gpuTerms(cached));
  });

  it("requires explicit compatible attention even when scalar parameters are valid", () => {
    expect(() => estimateCacheGpuEnergy({ split: { processed: 1, read: 1, output: 1 }, requests: 1, assumedContext: 100, model,
      architecture: { ...architecture, attentionMechanism: "MLA" } })).toThrow("UNSUPPORTED_ATTENTION_ARCHITECTURE");
  });

  it("validates head geometry independently from the scalar parameter counts", () => {
    expect(() => estimateCacheGpuEnergy({ split: { processed: 1, read: 1, output: 1 }, requests: 1, assumedContext: 100, model,
      architecture: { ...architecture, queryHeads: 64, kvHeads: 64 } })).toThrow("INCOMPATIBLE_ATTENTION_HEADS");
    expect(() => estimateCacheGpuEnergy({ split: { processed: 1, read: 1, output: 1 }, requests: 1, assumedContext: 100, model,
      architecture: { ...architecture, queryHeads: 64, kvHeads: 8, kvDimension: 512 } })).toThrow("INCOMPATIBLE_ATTENTION_HEADS");
  });

  it("keeps Vartziotis's typical Table II token vector as an independent Llama-3.1-70B numeric case", () => {
    const vector = estimateCacheGpuEnergy({ split: { processed: 804, read: 153_355, output: 389 }, requests: 1, assumedContext: 68_000,
      model: { activeParameters: 70.55e9, totalParameters: 70.55e9 }, measuredLatencyMs: null,
      architecture: { layers: 80, modelDimension: 8192, kvDimension: 1024, attentionMechanism: "GQA", qualification: "DOCUMENTED_ARCHITECTURE" },
      importedAccelerator: "GH200" });
    expect(vector).toMatchObject({ prefillComputeJ: 176.973264, prefillAttentionComputeJ: 84.47694565539841,
      generationComputeJ: 85.625124, generationAttentionComputeJ: 81.8479755165696, kvReadsJ: 26395.637373803635,
      kvWritesJ: 0.10576534398786913, parameterAccessJ: 9.045001483960476, serverJ: 1055.0930878124998,
      gpuJ: 26833.71144980355, itJ: 27888.80453761605 });
    expect(vector.hardwareScenario).toEqual({ referenceAccelerator: "GH200", importedAccelerator: "GH200", usesGh200ReferenceSubstitution: false });
    expect(vector.memoryCapacity.referenceBatchFits).toBe(false);
    expect(vector.extrapolations).toMatchObject({ parameterSize: false, contextLength: true, architecture: false, hardware: false });
    expect(vector.itJ / 3600 * 1.2).toBeCloseTo(9.29626817920535, 10);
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

  it("keeps independent regional quantities and rejects invalid infrastructure", () => {
    const partial = projectRegionalCacheEnergy(3_600_000, 0, { region: "AO", pue: 1, wue: 0 });
    expect(partial.operationalKgCo2e).toBeGreaterThan(0);
    expect(partial.directWaterLiters).toBe(0);
    expect(partial.indirectWaterLiters).toBeNull();
    const missingPue = estimateUnsplitTokens(1_000, "low", { region: "DE", pue: null, wue: null });
    expect(missingPue.itEnergyKwh).toBeGreaterThan(0);
    expect(missingPue.facilityEnergyKwh).toBeNull();
    expect(missingPue.operationalKgCo2e).toBeNull();
    expect(missingPue.indirectWaterLiters).toBeNull();
    expect(() => estimateUnsplitTokens(1, "high", { region: "DE", pue: 0, wue: null })).toThrow("INVALID_PUE");
    expect(() => projectRegionalCacheEnergy(1, 0, { region: "DE", pue: 1, wue: -1 })).toThrow("INVALID_WUE");
  });
});
