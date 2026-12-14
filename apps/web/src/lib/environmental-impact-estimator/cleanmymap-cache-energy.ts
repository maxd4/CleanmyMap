import { tokenCount, type TokenSplit } from "./cleanmymap-token-split";

/** Cache-aware analytical reference from Vartziotis et al., arXiv:2611.20873v1. */
export const CACHE_ENERGY_REFERENCE = Object.freeze({
  id: "cmm-vartziotis-cache-hybrid-gh200-v1",
  version: "2026.12-v1",
  evidence: "ANALYTICAL_MODEL_WITH_ARCHITECTURE_PROXY",
  source: "https://arxiv.org/html/2611.20873v1",
  sourceLocation: "Equations 13–22; Tables IX–XI; Appendix B-F",
  excludedEquation: "Equation 23 allocates embodied carbon and is outside this energy-only engine.",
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
  calibratedFreshTokensMax: 500,
  calibratedOutputTokensMax: 500,
  referenceAccelerator: "GH200",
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

/** Editable CleanMyMap agentic context assumptions; callers must opt in explicitly. */
export const CONTEXT_SENSITIVITIES = [32_000, 128_000, 256_000] as const;

export type HybridModelParameters = Readonly<{
  activeParameters: number;
  totalParameters: number;
}>;
export type HybridAttentionMechanism = "MHA" | "GQA" | "MQA" | "MLA" | "SPARSE" | "LOCAL" | "HYBRID" | "COMPRESSED" | "SLIDING_WINDOW" | "LOCAL_GLOBAL_HYBRID" | "LINEAR" | "UNKNOWN";
export type HybridArchitecture = Readonly<{
  layers: number;
  /** Transformer hidden width (d_model) used by the Vartziotis attention equations. */
  modelDimension: number;
  /** Query projection width = query heads × head dimension; distinct from hidden width. */
  queryProjectionDimension?: number;
  headDimension?: number;
  kvDimension: number;
  queryHeads?: number;
  kvHeads?: number;
  contextLengthTokens?: number | null;
  maxInputTokens?: number | null;
  maxOutputTokens?: number | null;
  kvPrecisionBits?: number | null;
  attentionMechanism: HybridAttentionMechanism;
  qualification: "DOCUMENTED_ARCHITECTURE" | "IMPORTED_METADATA_UNVERIFIED" | "EXPLICIT_LLAMA_REFERENCE_SHAPE";
  source?: string;
}>;
export type CacheEnergyInput = Readonly<{
  split: TokenSplit;
  requests: number | null;
  /** Observed prompt length for each request; output tokens remain aggregate unless requestOutputTokens is supplied. */
  requestContextTokens?: readonly number[];
  requestOutputTokens?: readonly number[];
  /** Aggregated observed histogram. Its bins must partition the supplied aggregate input/output counters. */
  contextDistribution?: readonly Readonly<{ inputTokens: number; outputTokens: number | null; requests: number }>[];
  assumedContext: number;
  model: HybridModelParameters;
  architecture: HybridArchitecture;
  /** Explicit scenario assumption. Defaults to the unchanged Vartziotis reference value. */
  batchSize?: number;
  /** Explicit scenario assumption when deployment KV precision is not documented. */
  kvPrecisionBits?: number;
  measuredLatencyMs?: number | null;
  importedAccelerator?: string | null;
}>;
export type CacheEnergyExtrapolations = Readonly<{
  parameterSize: boolean;
  contextLength: boolean;
  architecture: boolean;
  hardware: boolean;
}>;
export type CacheMemoryCapacity = Readonly<{
  weightBytes: number;
  kvCacheBytesPerSequence: number;
  kvCacheBytesAtReferenceBatch: number;
  kvCacheBytesAtScenarioBatch: number;
  gpuCountForWeightOnlyReference: number;
  allocatedGpuMemoryBytes: number;
  referenceBatchFits: boolean | null;
  estimatedMeanReferenceBatchFits: boolean;
  /** null means available averages cannot establish memory compatibility for observed sequences. */
  scenarioBatchFits: boolean | null;
  estimatedMeanScenarioBatchFits: boolean;
  qualification: "OBSERVED_MAX_SEQUENCE" | "MEAN_SEQUENCE_ESTIMATE" | "INCOMPLETE_OBSERVATION";
  scenarioBatchSize: number;
  kvPrecisionBits: number;
}>;
export type ReferenceMemoryFit = "COMPATIBLE" | "EXCEEDS" | "INDETERMINATE";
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
  maximumObservedInputContext: number | null;
  batchSize: number;
  kvPrecisionBits: number;
  contextQualification: "PER_REQUEST" | "PER_REQUEST_INPUT_WITH_AGGREGATE_OUTPUT" | "OBSERVED_DISTRIBUTION" | "UNIFORM_AGGREGATE_PROXY" | "HYPOTHETICAL_REQUEST_COUNT";
  outsideCalibrationRange: boolean;
  architecture: HybridArchitecture;
  parameters: HybridModelParameters;
  extrapolations: CacheEnergyExtrapolations;
  memoryCapacity: CacheMemoryCapacity;
  hardwareScenario: Readonly<{ referenceAccelerator: "GH200"; importedAccelerator: string | null; usesGh200ReferenceSubstitution: boolean }>;
}>;

const finiteNonNegative = (value: number) => Number.isFinite(value) && value >= 0;
const positive = (value: number) => Number.isFinite(value) && value > 0;

/** Explicit Appendix B-F reference scenario; callers must opt into this assumed Llama-3-70B shape. */
export function deriveHybridArchitecture(activeParameters: number): HybridArchitecture {
  if (!positive(activeParameters)) throw new Error("INVALID_ACTIVE_PARAMETERS");
  const ratio = CACHE_ENERGY_REFERENCE.layerWidthRatio;
  const continuousDimension = Math.cbrt(activeParameters / (12 * ratio));
  const layers = Math.max(1, Math.round(continuousDimension * ratio));
  const modelDimension = Math.sqrt(activeParameters / (12 * layers));
  const values = [layers, modelDimension, CACHE_ENERGY_REFERENCE.kvDimension];
  if (!values.every(positive)) throw new Error("INVALID_DERIVED_ARCHITECTURE");
  return { layers, modelDimension, kvDimension: CACHE_ENERGY_REFERENCE.kvDimension, attentionMechanism: "GQA", qualification: "EXPLICIT_LLAMA_REFERENCE_SHAPE",
    source: "Explicit Llama-3-70B reference-shape scenario from arXiv:2611.20873v1 Appendix B-F; not a model identity resolution." };
}

function validateModel(model: HybridModelParameters) {
  if (!positive(model.activeParameters) || !positive(model.totalParameters) || model.activeParameters > model.totalParameters) {
    throw new Error("INVALID_MODEL_PARAMETERS");
  }
}

function validateCacheArchitecture(architecture: HybridArchitecture) {
  if (![architecture.layers, architecture.modelDimension, architecture.kvDimension].every(positive)) throw new Error("INVALID_ARCHITECTURE");
  if (!( ["MHA", "GQA", "MQA"] as const).includes(architecture.attentionMechanism as "MHA" | "GQA" | "MQA")) throw new Error("UNSUPPORTED_ATTENTION_ARCHITECTURE");
  if ((architecture.attentionMechanism === "MHA" && architecture.kvDimension !== architecture.modelDimension)
    || (architecture.attentionMechanism !== "MHA" && architecture.kvDimension >= architecture.modelDimension)) throw new Error("INVALID_KV_DIMENSION");
  if ((architecture.queryHeads !== undefined && !Number.isSafeInteger(architecture.queryHeads))
    || (architecture.kvHeads !== undefined && !Number.isSafeInteger(architecture.kvHeads))) throw new Error("INVALID_ATTENTION_HEADS");
  if ((architecture.queryProjectionDimension !== undefined && !positive(architecture.queryProjectionDimension))
    || (architecture.headDimension !== undefined && !positive(architecture.headDimension))) throw new Error("INVALID_ATTENTION_DIMENSION");
  const queryProjectionDimension = architecture.queryProjectionDimension ?? architecture.modelDimension;
  if (queryProjectionDimension !== architecture.modelDimension) throw new Error("UNSUPPORTED_REFERENCE_ATTENTION_GEOMETRY");
  if (architecture.queryHeads !== undefined && architecture.kvHeads !== undefined) {
    const { queryHeads, kvHeads } = architecture;
    if (queryHeads < 1 || kvHeads < 1 || kvHeads > queryHeads
      || queryProjectionDimension % queryHeads !== 0 || architecture.kvDimension % kvHeads !== 0
      || queryProjectionDimension / queryHeads !== architecture.kvDimension / kvHeads
      || (architecture.headDimension !== undefined && (architecture.headDimension !== queryProjectionDimension / queryHeads
        || architecture.headDimension !== architecture.kvDimension / kvHeads))
      || (architecture.attentionMechanism === "MHA" && queryHeads !== kvHeads)
      || (architecture.attentionMechanism === "GQA" && (kvHeads >= queryHeads || queryHeads % kvHeads !== 0))
      || (architecture.attentionMechanism === "MQA" && kvHeads !== 1)) throw new Error("INCOMPATIBLE_ATTENTION_HEADS");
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
  return Math.max(1, Math.ceil(tokens / assumedContext));
}

function sumGeneratedAttentionPairs(output: number, requests: number): number {
  if (requests === 0) return 0;
  const base = Math.floor(output / requests);
  const remainder = output % requests;
  return (requests - remainder) * base * (base - 1) / 2 + remainder * (base + 1) * base / 2;
}

/** Resolve the effective KV precision once and reject disagreement with documented architecture metadata. */
export function resolveKvPrecisionBits(architectureBits: number | null | undefined, importedBits: number | null | undefined, fallbackBits: number | null = CACHE_ENERGY_REFERENCE.kvBits): number | null {
  if (architectureBits != null && ![4, 8, 16, 32].includes(architectureBits)) throw new Error("INVALID_KV_PRECISION");
  if (importedBits != null && ![4, 8, 16, 32].includes(importedBits)) throw new Error("INVALID_KV_PRECISION");
  if (importedBits != null && architectureBits != null && importedBits !== architectureBits) {
    throw new Error("KV_PRECISION_CONFLICTS_WITH_DOCUMENTED_CONFIGURATION");
  }
  return architectureBits ?? importedBits ?? fallbackBits;
}

function scenarioPrecisionAndBatch(input: CacheEnergyInput): { batchSize: number; kvPrecisionBits: number } {
  const batchSize = input.batchSize ?? CACHE_ENERGY_REFERENCE.batchSize;
  const kvPrecisionBits = resolveKvPrecisionBits(input.architecture.kvPrecisionBits, input.kvPrecisionBits);
  if (kvPrecisionBits === null) throw new Error("INVALID_KV_PRECISION");
  tokenCount(batchSize);
  if (batchSize < 1) throw new Error("INVALID_BATCH_SIZE");
  return { batchSize, kvPrecisionBits };
}

function calculateMemoryCapacity(input: Readonly<{
  model: HybridModelParameters; architecture: HybridArchitecture; meanSequenceLength: number;
  maximumObservedSequenceLength: number | null; batchSize: number; kvPrecisionBits: number;
}>): CacheMemoryCapacity {
  const { model, architecture, meanSequenceLength, maximumObservedSequenceLength, batchSize, kvPrecisionBits } = input;
  const kvBitsPerToken = 2 * architecture.layers * architecture.kvDimension * kvPrecisionBits;
  const weightBytes = CACHE_ENERGY_REFERENCE.parameterMemoryMultiplier * model.totalParameters * CACHE_ENERGY_REFERENCE.weightBits / 8;
  const meanKvCacheBytesPerSequence = kvBitsPerToken * meanSequenceLength / 8;
  const observedKvCacheBytesPerSequence = maximumObservedSequenceLength === null ? null : kvBitsPerToken * maximumObservedSequenceLength / 8;
  const kvCacheBytesPerSequence = observedKvCacheBytesPerSequence ?? meanKvCacheBytesPerSequence;
  const kvCacheBytesAtReferenceBatch = kvCacheBytesPerSequence * CACHE_ENERGY_REFERENCE.batchSize;
  const kvCacheBytesAtScenarioBatch = kvCacheBytesPerSequence * batchSize;
  const gpuCount = calculateGpuCount(model.totalParameters);
  const allocatedGpuMemoryBytes = gpuCount * CACHE_ENERGY_REFERENCE.gpuMemoryBytes;
  const estimatedMeanReferenceBatchFits = weightBytes + meanKvCacheBytesPerSequence * CACHE_ENERGY_REFERENCE.batchSize <= allocatedGpuMemoryBytes;
  const estimatedMeanScenarioBatchFits = weightBytes + meanKvCacheBytesPerSequence * batchSize <= allocatedGpuMemoryBytes;
  return {
    weightBytes, kvCacheBytesPerSequence, kvCacheBytesAtReferenceBatch, kvCacheBytesAtScenarioBatch,
    gpuCountForWeightOnlyReference: gpuCount, allocatedGpuMemoryBytes,
    referenceBatchFits: observedKvCacheBytesPerSequence !== null
      ? weightBytes + kvCacheBytesAtReferenceBatch <= allocatedGpuMemoryBytes
      : estimatedMeanReferenceBatchFits ? null : false,
    estimatedMeanReferenceBatchFits,
    scenarioBatchFits: observedKvCacheBytesPerSequence !== null
      ? weightBytes + kvCacheBytesAtScenarioBatch <= allocatedGpuMemoryBytes
      : estimatedMeanScenarioBatchFits ? null : false,
    estimatedMeanScenarioBatchFits,
    qualification: observedKvCacheBytesPerSequence !== null ? "OBSERVED_MAX_SEQUENCE"
      : "INCOMPLETE_OBSERVATION",
    scenarioBatchSize: batchSize, kvPrecisionBits,
  };
}

/** A known-counter lower bound can prove exceedance; it can establish fit only when all counters are known. */
export function assessReferenceBatchMemory(input: Readonly<{
  model: HybridModelParameters; architecture: HybridArchitecture;
  processedInputTokens: number | null; cacheReadTokens: number | null; outputTokens: number | null;
  kvPrecisionBits?: number | null;
}>): Readonly<{ status: ReferenceMemoryFit; kvCacheBytesAtReferenceBatch: number | null }> {
  const counters = [input.processedInputTokens, input.cacheReadTokens, input.outputTokens];
  if (counters.some(value => value !== null && (!Number.isSafeInteger(value) || value < 0))) {
    return { status: "INDETERMINATE", kvCacheBytesAtReferenceBatch: null };
  }
  const knownSequenceLength = counters.reduce<number>((sum, value) => sum + (value ?? 0), 0);
  if (!Number.isSafeInteger(knownSequenceLength)) return { status: "INDETERMINATE", kvCacheBytesAtReferenceBatch: null };
  let kvPrecisionBits: number;
  try {
    const resolved = resolveKvPrecisionBits(input.architecture.kvPrecisionBits, input.kvPrecisionBits);
    if (resolved === null) return { status: "INDETERMINATE", kvCacheBytesAtReferenceBatch: null };
    kvPrecisionBits = resolved;
  }
  catch (error) {
    if (error instanceof Error && error.message === "KV_PRECISION_CONFLICTS_WITH_DOCUMENTED_CONFIGURATION") {
      return { status: "INDETERMINATE", kvCacheBytesAtReferenceBatch: null };
    }
    throw error;
  }
  validateModel(input.model);
  validateCacheArchitecture(input.architecture);
  const capacity = calculateMemoryCapacity({ model: input.model, architecture: input.architecture,
    meanSequenceLength: knownSequenceLength, maximumObservedSequenceLength: knownSequenceLength,
    batchSize: CACHE_ENERGY_REFERENCE.batchSize, kvPrecisionBits });
  const complete = counters.every(value => value !== null);
  const fits = capacity.referenceBatchFits === true;
  return { status: !fits ? "EXCEEDS" : complete ? "COMPATIBLE" : "INDETERMINATE",
    kvCacheBytesAtReferenceBatch: capacity.kvCacheBytesAtReferenceBatch };
}

function resolveObservedContext(input: CacheEnergyInput) {
  const { split, requests } = input;
  const distribution = input.contextDistribution;
  const requestContextTokens = input.requestContextTokens;
  const requestOutputTokens = input.requestOutputTokens;
  const derivedRequestCount = requestContextTokens?.length ?? (distribution ? distribution.reduce((sum, bin) => sum + bin.requests, 0) : null);
  const count = derivedRequestCount ?? requestCount(input);
  if (requests !== null && derivedRequestCount !== null && requests !== derivedRequestCount) throw new Error("REQUEST_CONTEXT_COUNT_MISMATCH");
  if (requestOutputTokens && (requestOutputTokens.length !== count || requestOutputTokens.some(value => !Number.isSafeInteger(value) || value < 0))) throw new Error("INVALID_REQUEST_OUTPUT_DISTRIBUTION");
  if (requestContextTokens && (requestContextTokens.some(value => !Number.isSafeInteger(value) || value < 0)
    || requestContextTokens.reduce((sum, value) => sum + value, 0) !== split.processed + split.read)) throw new Error("INVALID_REQUEST_CONTEXT_DISTRIBUTION");
  if (requestOutputTokens && requestOutputTokens.reduce((sum, value) => sum + value, 0) !== split.output) throw new Error("REQUEST_OUTPUT_TOTAL_MISMATCH");
  if (distribution && distribution.some(bin => !Number.isSafeInteger(bin.requests) || bin.requests < 1
    || !Number.isSafeInteger(bin.inputTokens) || bin.inputTokens < 0
    || (bin.outputTokens !== null && (!Number.isSafeInteger(bin.outputTokens) || bin.outputTokens < 0)))) throw new Error("INVALID_CONTEXT_HISTOGRAM");
  const knownHistogramOutput = distribution?.reduce((sum, bin) => sum + (bin.outputTokens ?? 0) * bin.requests, 0) ?? 0;
  const completeHistogramOutput = distribution?.every(bin => bin.outputTokens !== null) ?? false;
  if (distribution && (distribution.reduce((sum, bin) => sum + bin.inputTokens * bin.requests, 0) !== split.processed + split.read
    || knownHistogramOutput > split.output
    || (completeHistogramOutput && knownHistogramOutput !== split.output))) throw new Error("CONTEXT_HISTOGRAM_TOTAL_MISMATCH");
  const context = split.processed + split.read;
  const output = split.output;
  const meanContext = count === 0 ? 0 : requestContextTokens ? context / count
    : distribution ? distribution.reduce((sum, bin) => sum + bin.inputTokens * bin.requests, 0) / count : context / count;
  const meanSequenceLength = count === 0 ? 0 : (context + output) / count;
  const maximumObservedInputContext = requestContextTokens ? requestContextTokens.reduce((maximum, value) => Math.max(maximum, value), 0)
    : distribution ? distribution.reduce((maximum, bin) => Math.max(maximum, bin.inputTokens), 0) : null;
  const knownOutputs = distribution?.flatMap(bin => bin.outputTokens === null ? [] : [bin.outputTokens]) ?? [];
  const maximumObservedOutput = requestOutputTokens ? requestOutputTokens.reduce((maximum, value) => Math.max(maximum, value), 0)
    : distribution ? (knownOutputs.length ? Math.max(...knownOutputs) : null) : null;
  const observedCombinedMaximum = requestContextTokens && requestOutputTokens
    ? requestContextTokens.reduce((maximum, tokens, index) => Math.max(maximum, tokens + requestOutputTokens[index]!), 0)
    : distribution ? distribution.reduce((maximum, bin) => bin.outputTokens === null ? maximum
      : Math.max(maximum, bin.inputTokens + bin.outputTokens), 0) : null;
  const maximumObservedSequenceLength = requestContextTokens && requestOutputTokens
    ? observedCombinedMaximum
    : distribution?.every(bin => bin.outputTokens !== null)
      ? distribution.reduce((maximum, bin) => Math.max(maximum, bin.inputTokens + (bin.outputTokens ?? 0)), 0) : null;
  const contextQualification = requestContextTokens && requestOutputTokens ? "PER_REQUEST"
    : requestContextTokens ? "PER_REQUEST_INPUT_WITH_AGGREGATE_OUTPUT"
      : distribution ? "OBSERVED_DISTRIBUTION" : requests === null ? "HYPOTHETICAL_REQUEST_COUNT" : "UNIFORM_AGGREGATE_PROXY" as CacheGpuEstimate["contextQualification"];
  return { count, context, output, meanContext, meanSequenceLength, maximumObservedInputContext, maximumObservedOutput,
    observedCombinedMaximum, maximumObservedSequenceLength, requestContextTokens, requestOutputTokens, contextQualification };
}

/** Energy equations 13–22. Equation 23 is embodied carbon and is outside this engine. Aggregates use an explicit uniform distribution. */
export function estimateCacheGpuEnergy(input: CacheEnergyInput): CacheGpuEstimate {
  const { split, assumedContext, model } = input;
  tokenCount(split.processed); tokenCount(split.read); tokenCount(split.output); tokenCount(assumedContext);
  if (assumedContext < 1) throw new Error("INVALID_CONTEXT");
  validateModel(model);
  const { batchSize, kvPrecisionBits } = scenarioPrecisionAndBatch(input);
  const architecture = input.architecture;
  validateCacheArchitecture(architecture);
  const { count: n, context, output, meanContext, meanSequenceLength, maximumObservedInputContext, maximumObservedOutput,
    observedCombinedMaximum, maximumObservedSequenceLength, requestContextTokens, requestOutputTokens, contextQualification } = resolveObservedContext(input);
  const fresh = split.processed;
  if (architecture.maxInputTokens != null && (maximumObservedInputContext !== null
    ? maximumObservedInputContext > architecture.maxInputTokens : n > 0 && meanContext > architecture.maxInputTokens)) throw new Error("MODEL_INPUT_LIMIT_EXCEEDED");
  if (architecture.maxOutputTokens != null && (maximumObservedOutput !== null
    ? maximumObservedOutput > architecture.maxOutputTokens : n > 0 && output > architecture.maxOutputTokens * n)) throw new Error("MODEL_OUTPUT_LIMIT_EXCEEDED");
  if (architecture.contextLengthTokens != null) {
    if ((maximumObservedInputContext !== null && maximumObservedInputContext > architecture.contextLengthTokens)
      || (maximumObservedOutput !== null && maximumObservedOutput > architecture.contextLengthTokens)
      || (observedCombinedMaximum !== null && observedCombinedMaximum > architecture.contextLengthTokens)
      || meanSequenceLength > architecture.contextLengthTokens) throw new Error("CONTEXT_EXCEEDS_MODEL_LIMIT");
  }
  const active = model.activeParameters;
  const activeBillions = active / 1e9;
  const ratio = active / CACHE_ENERGY_REFERENCE.parameterReference;
  const gamma = CACHE_ENERGY_REFERENCE.gamma0 * ratio ** CACHE_ENERGY_REFERENCE.gammaExponent;
  const eta = CACHE_ENERGY_REFERENCE.eta0 + CACHE_ENERGY_REFERENCE.etaScale * ratio ** CACHE_ENERGY_REFERENCE.etaExponent;
  const attentionScale = CACHE_ENERGY_REFERENCE.attentionBase + CACHE_ENERGY_REFERENCE.attentionScale * ratio ** CACHE_ENERGY_REFERENCE.attentionExponent;
  const { layers, modelDimension, kvDimension } = architecture;
  const kvBitsPerToken = 2 * layers * kvDimension * kvPrecisionBits;
  const attentionPositions = requestContextTokens && requestOutputTokens
    ? requestContextTokens.reduce((sum, tokens, index) => sum + tokens * requestOutputTokens[index]! + requestOutputTokens[index]! * (requestOutputTokens[index]! - 1) / 2, 0)
    : input.contextDistribution?.every(bin => bin.outputTokens !== null)
      ? input.contextDistribution.reduce((sum, bin) => { const out = bin.outputTokens ?? 0; return sum + bin.requests * (bin.inputTokens * out + out * (out - 1) / 2); }, 0)
      : output * meanContext + sumGeneratedAttentionPairs(output, n);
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
    + CACHE_ENERGY_REFERENCE.latencyBetaSecondsPerTokenPerBatchSlot * batchSize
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
  const serverJ = generationSeconds / batchSize * CACHE_ENERGY_REFERENCE.serverWatts
    * gpuCount / CACHE_ENERGY_REFERENCE.gpusPerServer;
  const gpuJ = prefillComputeJ + prefillAttentionComputeJ + generationComputeJ + generationAttentionComputeJ
    + kvReadsJ + kvWritesJ + parameterAccessJ;
  const itJ = gpuJ + serverJ;
  const components = [prefillComputeJ, prefillAttentionComputeJ, generationComputeJ, generationAttentionComputeJ,
    kvReadsJ, kvWritesJ, parameterAccessJ, serverJ, gpuJ, itJ];
  if (!components.every(finiteNonNegative)) throw new Error("NON_FINITE_ENERGY");
  const memoryCapacity = calculateMemoryCapacity({ model, architecture, meanSequenceLength, maximumObservedSequenceLength,
    batchSize, kvPrecisionBits });
  const importedAccelerator = typeof input.importedAccelerator === "string" && input.importedAccelerator.trim() ? input.importedAccelerator.trim() : null;
  const extrapolations = {
    parameterSize: active < CACHE_ENERGY_REFERENCE.calibratedActiveParametersMin || active > CACHE_ENERGY_REFERENCE.calibratedActiveParametersMax,
    contextLength: split.read > 0 || context > CACHE_ENERGY_REFERENCE.calibratedFreshTokensMax || output > CACHE_ENERGY_REFERENCE.calibratedOutputTokensMax,
    architecture: architecture.qualification !== "DOCUMENTED_ARCHITECTURE",
    hardware: importedAccelerator?.toLowerCase() !== CACHE_ENERGY_REFERENCE.referenceAccelerator.toLowerCase(),
  };
  return {
    prefillComputeJ, prefillAttentionComputeJ, generationComputeJ, generationAttentionComputeJ,
    kvReadsJ, kvWritesJ, parameterAccessJ, serverJ, gpuJ, itJ, requests: n, meanContext, maximumObservedInputContext, batchSize, kvPrecisionBits,
    contextQualification,
    outsideCalibrationRange: extrapolations.parameterSize,
    architecture, parameters: model,
    extrapolations,
    memoryCapacity: { ...memoryCapacity, qualification: maximumObservedSequenceLength !== null ? "OBSERVED_MAX_SEQUENCE"
      : contextQualification === "UNIFORM_AGGREGATE_PROXY" || contextQualification === "HYPOTHETICAL_REQUEST_COUNT"
        ? "MEAN_SEQUENCE_ESTIMATE" : "INCOMPLETE_OBSERVATION" },
    hardwareScenario: { referenceAccelerator: CACHE_ENERGY_REFERENCE.referenceAccelerator, importedAccelerator,
      usesGh200ReferenceSubstitution: extrapolations.hardware },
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
  architecture: Readonly<{ layers: number; modelDimension: number; queryHeads: number; kvHeads: number; kind: "dense" | "moe"; attentionMechanism: HybridAttentionMechanism }>;
  accelerator: "H100" | string;
  runtime: "TensorRT-LLM" | string;
}>;

/** Published SIMPLE comparison (H100/TensorRT-LLM only); it never replaces the hybrid result. */
export function estimateSimpleReferenceEnergy(input: SimpleReferenceInput): { prefillJ: number; kvCacheJ: number; nextTokenJ: number; totalJ: number } | null {
  const { freshInputTokens: fresh, cachedInputTokens: cached, outputTokens: output, architecture: arch } = input;
  for (const value of [fresh, cached, output]) tokenCount(value);
  if (input.accelerator !== "H100" || input.runtime !== "TensorRT-LLM" || arch.kind !== "dense"
    || !( ["MHA", "GQA", "MQA"] as const).includes(arch.attentionMechanism as "MHA" | "GQA" | "MQA")
    || !positive(arch.layers) || !positive(arch.modelDimension) || !positive(arch.queryHeads)
    || !positive(arch.kvHeads) || arch.kvHeads > arch.queryHeads
    || (arch.attentionMechanism === "MHA" && arch.kvHeads !== arch.queryHeads)
    || (arch.attentionMechanism === "GQA" && (arch.kvHeads <= 1 || arch.kvHeads >= arch.queryHeads))
    || (arch.attentionMechanism === "MQA" && arch.kvHeads !== 1)) return null;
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
