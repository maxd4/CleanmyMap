import { tokenCount, type TokenSplit } from "./cleanmymap-token-split";

/** Cache-aware analytical reference from Vartziotis et al., arXiv:2611.20873v1. */
export const CACHE_ENERGY_REFERENCE = Object.freeze({
  id: "cmm-vartziotis-cache-hybrid-gh200-v1",
  version: "2026.12-v1",
  evidence: "ANALYTICAL_MODEL_WITH_ARCHITECTURE_PROXY",
  source: "https://arxiv.org/html/2611.20873v1",
  sourceLocation: "Equations 13–23; Tables IX–XI; Appendix B-F",
  reviewedAt: "2026-12-13",
  operationsPerParameterToken: 6,
  tensorCoreJPerOperation: 0.52e-12,
  hbmJPerBit: 11.68e-12,
  weightBits: 16,
  kvBits: 16,
  parameterReference: 24e9,
  gamma0: 0.1,
  gammaExponent: 0.8,
  eta0: 1,
  etaScale: 0.8,
  etaExponent: 0.8,
  attentionBase: 1,
  attentionScale: 1.5,
  attentionExponent: 0.9,
  batchSize: 16,
  defaultPue: 1.2,
  serverWatts: 1200,
  gpusPerServer: 8,
  gpuMemoryBytes: 80e9,
  parameterMemoryMultiplier: 1.2,
  latencyAlphaSecondsPerTokenPerBillion: 6.785e-4,
  latencyBetaSecondsPerTokenPerBatchSlot: 3.119e-4,
  latencyGammaSecondsPerToken: 1.947e-2,
  layerWidthRatio: 80 / 8192,
  kvDimension: 1024,
  calibratedActiveParametersMin: 8e9,
  calibratedActiveParametersMax: 72e9,
} as const);

export const SIMPLE_REFERENCE = Object.freeze({
  id: "simple-h100-tensorrt-llm-v2",
  version: "2026.11-v2",
  source: "https://arxiv.org/html/2611.03330v2",
  sourceLocation: "Equation 22, Table 9; cache adaptation and Table 8",
  theta0: -1.866e-3,
  theta1: 3.308e-11,
  theta2: 1.041e-9,
  theta3: 2.020e-7,
} as const);

export const CONTEXT_SENSITIVITIES = [5_000, 68_000, 128_000] as const;

export type HybridModelParameters = Readonly<{
  activeParameters: number;
  totalParameters: number;
}>;
export type HybridArchitecture = Readonly<{
  layers: number;
  modelDimension: number;
  kvDimension: number;
  qualification: "DOCUMENTED_ARCHITECTURE" | "DOCUMENTED_PARAMETERS_DERIVED_SHAPE";
}>;
export type CacheEnergyInput = Readonly<{
  split: TokenSplit;
  requests: number | null;
  assumedContext: number;
  model: HybridModelParameters;
  architecture?: HybridArchitecture;
  measuredLatencyMs?: number | null;
}>;
export type CacheHybridComponents = Readonly<{
  prefillComputeJ: number;
  prefillAttentionComputeJ: number;
  generationComputeJ: number;
  generationAttentionComputeJ: number;
  kvReadsJ: number;
  kvWritesJ: number;
  parameterAccessJ: number;
  serverJ: number;
}>;
export type CacheGpuEstimate = CacheHybridComponents & Readonly<{
  gpuJ: number;
  itJ: number;
  requests: number;
  meanContext: number;
  contextQualification: "PER_REQUEST" | "UNIFORM_AGGREGATE_PROXY" | "HYPOTHETICAL_REQUEST_COUNT";
  outsideCalibrationRange: boolean;
  architecture: HybridArchitecture;
  parameters: HybridModelParameters;
}>;

const finiteNonNegative = (value: number) => Number.isFinite(value) && value >= 0;
const positive = (value: number) => Number.isFinite(value) && value > 0;

/** Appendix B-F: keep the Llama-3-70B layer/width ratio, then fit N ≈ 12 L d². */
export function deriveHybridArchitecture(activeParameters: number): HybridArchitecture {
  if (!positive(activeParameters)) throw new Error("INVALID_ACTIVE_PARAMETERS");
  const ratio = CACHE_ENERGY_REFERENCE.layerWidthRatio;
  const continuousDimension = Math.cbrt(activeParameters / (12 * ratio));
  const layers = Math.max(1, Math.round(continuousDimension * ratio));
  const modelDimension = Math.sqrt(activeParameters / (12 * layers));
  const values = [layers, modelDimension, CACHE_ENERGY_REFERENCE.kvDimension];
  if (!values.every(positive)) throw new Error("INVALID_DERIVED_ARCHITECTURE");
  return { layers, modelDimension, kvDimension: CACHE_ENERGY_REFERENCE.kvDimension, qualification: "DOCUMENTED_PARAMETERS_DERIVED_SHAPE" };
}

function validateModel(model: HybridModelParameters) {
  if (!positive(model.activeParameters) || !positive(model.totalParameters) || model.activeParameters > model.totalParameters) {
    throw new Error("INVALID_MODEL_PARAMETERS");
  }
}

function requestCount(input: CacheEnergyInput): number {
  const { split, requests, assumedContext } = input;
  const tokens = split.processed + split.read + split.output;
  if (requests !== null) {
    tokenCount(requests);
    if (tokens > 0 && requests === 0) throw new Error("INVALID_REQUEST_COUNT");
    return requests;
  }
  if (tokens === 0) return 0;
  const context = split.processed + split.read;
  return Math.max(1, Math.ceil(context > 0 ? context / assumedContext : split.output / 247));
}

function sumGeneratedAttentionPairs(output: number, requests: number): number {
  if (requests === 0) return 0;
  const base = Math.floor(output / requests);
  const remainder = output % requests;
  return (requests - remainder) * base * (base - 1) / 2 + remainder * (base + 1) * base / 2;
}

/** Equations 13–23. Aggregates use an explicit uniform, independent token distribution. */
export function estimateCacheGpuEnergy(input: CacheEnergyInput): CacheGpuEstimate {
  const { split, assumedContext, model } = input;
  tokenCount(split.processed); tokenCount(split.read); tokenCount(split.output); tokenCount(assumedContext);
  if (assumedContext < 1) throw new Error("INVALID_CONTEXT");
  validateModel(model);
  const architecture = input.architecture ?? deriveHybridArchitecture(model.activeParameters);
  if (![architecture.layers, architecture.modelDimension, architecture.kvDimension].every(positive)) throw new Error("INVALID_ARCHITECTURE");
  const n = requestCount(input);
  const fresh = split.processed;
  const output = split.output;
  const context = fresh + split.read;
  const meanContext = n === 0 ? 0 : context / n;
  const active = model.activeParameters;
  const activeBillions = active / 1e9;
  const ratio = active / CACHE_ENERGY_REFERENCE.parameterReference;
  const gamma = CACHE_ENERGY_REFERENCE.gamma0 * ratio ** CACHE_ENERGY_REFERENCE.gammaExponent;
  const eta = CACHE_ENERGY_REFERENCE.eta0 + CACHE_ENERGY_REFERENCE.etaScale * ratio ** CACHE_ENERGY_REFERENCE.etaExponent;
  const attentionScale = CACHE_ENERGY_REFERENCE.attentionBase + CACHE_ENERGY_REFERENCE.attentionScale * ratio ** CACHE_ENERGY_REFERENCE.attentionExponent;
  const { layers, modelDimension, kvDimension } = architecture;
  const kvBitsPerToken = 2 * layers * kvDimension * CACHE_ENERGY_REFERENCE.kvBits;
  const attentionPositions = output * meanContext + sumGeneratedAttentionPairs(output, n);
  // T_fresh and T_ctx are distributed independently only in aggregate proxy mode.
  const prefillAttentionProducts = n === 0 ? 0 : fresh * meanContext;
  const computeFactor = CACHE_ENERGY_REFERENCE.tensorCoreJPerOperation;
  const memoryFactor = CACHE_ENERGY_REFERENCE.hbmJPerBit * eta;

  const prefillComputeJ = computeFactor * CACHE_ENERGY_REFERENCE.operationsPerParameterToken * active * fresh;
  const prefillAttentionComputeJ = computeFactor * 2 * layers * modelDimension * prefillAttentionProducts;
  const generationComputeJ = computeFactor * CACHE_ENERGY_REFERENCE.operationsPerParameterToken * active * output;
  const generationAttentionComputeJ = computeFactor * 4 * layers * modelDimension * attentionPositions;
  // Cached KV entries have no separate read charge: their reads are contained in A(T_ctx).
  const kvReadsJ = memoryFactor * attentionScale * kvBitsPerToken * attentionPositions;
  const kvWritesJ = memoryFactor * kvBitsPerToken * (fresh + output);
  const parameterAccessJ = memoryFactor * CACHE_ENERGY_REFERENCE.weightBits * active * gamma * n;

  const outputPerTokenSeconds = CACHE_ENERGY_REFERENCE.latencyAlphaSecondsPerTokenPerBillion * activeBillions
    + CACHE_ENERGY_REFERENCE.latencyBetaSecondsPerTokenPerBatchSlot * CACHE_ENERGY_REFERENCE.batchSize
    + CACHE_ENERGY_REFERENCE.latencyGammaSecondsPerToken;
  let generationSeconds = output * outputPerTokenSeconds;
  if (n === 1 && input.measuredLatencyMs !== undefined && input.measuredLatencyMs !== null) {
    if (!finiteNonNegative(input.measuredLatencyMs)) throw new Error("INVALID_MEASURED_LATENCY");
    generationSeconds = Math.min(generationSeconds, input.measuredLatencyMs / 1000);
  } else if (n > 1) {
    // Sum the cap per uniformly distributed output cohort; no aggregate wall time is assumed.
    const base = Math.floor(output / n);
    const remainder = output % n;
    generationSeconds = (n - remainder) * base * outputPerTokenSeconds + remainder * (base + 1) * outputPerTokenSeconds;
  }
  const gpuCount = calculateGpuCount(model.totalParameters);
  const serverJ = generationSeconds / CACHE_ENERGY_REFERENCE.batchSize * CACHE_ENERGY_REFERENCE.serverWatts
    * gpuCount / CACHE_ENERGY_REFERENCE.gpusPerServer;
  const gpuJ = prefillComputeJ + prefillAttentionComputeJ + generationComputeJ + generationAttentionComputeJ
    + kvReadsJ + kvWritesJ + parameterAccessJ;
  const itJ = gpuJ + serverJ;
  const components = [prefillComputeJ, prefillAttentionComputeJ, generationComputeJ, generationAttentionComputeJ,
    kvReadsJ, kvWritesJ, parameterAccessJ, serverJ, gpuJ, itJ];
  if (!components.every(finiteNonNegative)) throw new Error("NON_FINITE_ENERGY");
  return {
    prefillComputeJ, prefillAttentionComputeJ, generationComputeJ, generationAttentionComputeJ,
    kvReadsJ, kvWritesJ, parameterAccessJ, serverJ, gpuJ, itJ, requests: n, meanContext,
    contextQualification: input.requests === null ? "HYPOTHETICAL_REQUEST_COUNT" : n <= 1 ? "PER_REQUEST" : "UNIFORM_AGGREGATE_PROXY",
    outsideCalibrationRange: active < CACHE_ENERGY_REFERENCE.calibratedActiveParametersMin || active > CACHE_ENERGY_REFERENCE.calibratedActiveParametersMax,
    architecture, parameters: model,
  };
}

export function calculateGpuCount(totalParameters: number): number {
  if (!positive(totalParameters)) throw new Error("INVALID_TOTAL_PARAMETERS");
  const modelBytes = CACHE_ENERGY_REFERENCE.parameterMemoryMultiplier * totalParameters * CACHE_ENERGY_REFERENCE.weightBits / 8;
  const minimumGpus = Math.max(1, Math.ceil(modelBytes / CACHE_ENERGY_REFERENCE.gpuMemoryBytes));
  return 2 ** Math.ceil(Math.log2(minimumGpus));
}

export type SimpleReferenceInput = Readonly<{
  freshInputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
  architecture: Readonly<{ layers: number; modelDimension: number; queryHeads: number; kvHeads: number; kind: "dense" | "moe" }>;
  accelerator: "H100" | string;
  runtime: "TensorRT-LLM" | string;
}>;

/** Published SIMPLE comparison (H100/TensorRT-LLM only); it never replaces the hybrid result. */
export function estimateSimpleReferenceEnergy(input: SimpleReferenceInput): { prefillJ: number; kvCacheJ: number; nextTokenJ: number; totalJ: number } | null {
  const { freshInputTokens: fresh, cachedInputTokens: cached, outputTokens: output, architecture: arch } = input;
  for (const value of [fresh, cached, output]) tokenCount(value);
  if (input.accelerator !== "H100" || input.runtime !== "TensorRT-LLM" || arch.kind !== "dense"
    || !positive(arch.layers) || !positive(arch.modelDimension) || !positive(arch.queryHeads)
    || !positive(arch.kvHeads) || arch.kvHeads > arch.queryHeads) return null;
  const context = fresh + cached;
  const kvRatio = arch.kvHeads / arch.queryHeads;
  const prefillJ = SIMPLE_REFERENCE.theta1 * arch.modelDimension ** 2 * arch.layers * fresh;
  const kvCacheJ = SIMPLE_REFERENCE.theta2 * arch.modelDimension * arch.layers * kvRatio
    * (context * output + output ** 2 / 2);
  const nextTokenJ = (SIMPLE_REFERENCE.theta0 + SIMPLE_REFERENCE.theta3 * arch.modelDimension * arch.layers) * output;
  const totalJ = prefillJ + kvCacheJ + nextTokenJ;
  if (![prefillJ, kvCacheJ, nextTokenJ, totalJ].every(Number.isFinite) || totalJ < 0) throw new Error("NON_FINITE_SIMPLE_REFERENCE");
  return { prefillJ, kvCacheJ, nextTokenJ, totalJ };
}

/** Applies PUE once, after GPU and non-GPU server energy have both been added. */
export function projectCacheEnergy(gpuJ: number, serverJ: number, pue: number | null) {
  if (![gpuJ, serverJ].every(finiteNonNegative)) throw new Error("INVALID_IT_ENERGY");
  if (pue !== null && (!Number.isFinite(pue) || pue < 1 || pue > 5)) throw new Error("INVALID_PUE");
  const gpuKwh = gpuJ / 3_600_000;
  const serverKwh = serverJ / 3_600_000;
  const itEnergyKwh = gpuKwh + serverKwh;
  const facilityEnergyKwh = pue === null ? null : itEnergyKwh * pue;
  if (facilityEnergyKwh !== null && !Number.isFinite(facilityEnergyKwh)) throw new Error("NON_FINITE_ENERGY");
  return { gpuKwh, serverKwh, itEnergyKwh, facilityEnergyKwh };
}

export function emptyCacheComponents(): CacheHybridComponents {
  return { prefillComputeJ: 0, prefillAttentionComputeJ: 0, generationComputeJ: 0,
    generationAttentionComputeJ: 0, kvReadsJ: 0, kvWritesJ: 0, parameterAccessJ: 0, serverJ: 0 };
}
