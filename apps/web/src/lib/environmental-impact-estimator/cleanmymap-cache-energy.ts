import { tokenCount, tokenTotal, type TokenSplit } from "./cleanmymap-token-split";

/** Exploratory approximation derived from SIMPLE Table 8; not the SIMPLE implementation. */
export const CACHE_ENERGY_REFERENCE = Object.freeze({
  id: "cmm-cache-context-llama31-8b-h100-v1",
  version: "2026.12-v1",
  evidence: "HYPOTHESIS_PROXY_UNCALIBRATED",
  source: "https://arxiv.org/abs/2611.03330",
  sourceLocation: "Table 8, Llama 3.1 8B / NVIDIA H100; modelled agentic scenarios",
  reviewedAt: "2026-12-11",
  prefillJPerToken: 88.8 / 5000,
  generationJPerToken: 6.1 / 247,
  attentionJPerTokenPair: 573.8 / (68000 * 247 + 247 * 246 / 2),
  referenceContext: 68000,
  referenceOutput: 247,
} as const);
export const CONTEXT_SENSITIVITIES = [5000, 68000, 128000] as const;
export type CacheEnergyInput = {
  split: TokenSplit;
  /** One request, or an observed aggregate request count. Null means hypothetical reconstruction. */
  requests: number | null;
  assumedContext: number;
};
export type CacheGpuEstimate = {
  prefillJ: number; attentionJ: number; generationJ: number; gpuJ: number;
  requests: number; meanInput: number; meanOutput: number;
  contextQualification: "PER_REQUEST" | "UNIFORM_AGGREGATE_PROXY" | "HYPOTHETICAL_REQUEST_COUNT";
  outsideReference: boolean;
  incompleteCacheOnly: boolean;
};
export function estimateCacheGpuEnergy({ split, requests, assumedContext }: CacheEnergyInput): CacheGpuEstimate {
  const total = tokenTotal(split);
  tokenCount(assumedContext);
  if (assumedContext < 1) throw new Error("INVALID_CONTEXT");
  if (requests !== null) tokenCount(requests);
  if (total > 0 && requests === 0) throw new Error("INVALID_REQUEST_COUNT");
  const input = split.processed + split.read;
  const n = requests ?? (total === 0 ? 0 : Math.max(1, Math.ceil(input > 0 ? input / assumedContext : split.output / CACHE_ENERGY_REFERENCE.referenceOutput)));
  const meanInput = n === 0 ? 0 : input / n;
  const meanOutput = n === 0 ? 0 : split.output / n;
  // Aggregate cross-term assumes input and output are not correlated. It is not
  // reconstructed from observed requests. Exact only when n=1 (or zero activity).
  const q = n === 0 ? 0 : Math.floor(split.output / n);
  const rem = n === 0 ? 0 : split.output % n;
  const generatedPairs = n === 0 ? 0 : n * q * (q - 1) / 2 + rem * q;
  const prefillJ = CACHE_ENERGY_REFERENCE.prefillJPerToken * split.processed;
  const attentionJ = CACHE_ENERGY_REFERENCE.attentionJPerTokenPair * (meanInput * split.output + generatedPairs);
  const generationJ = CACHE_ENERGY_REFERENCE.generationJPerToken * split.output;
  const gpuJ = prefillJ + attentionJ + generationJ;
  if (![gpuJ, prefillJ, attentionJ, generationJ].every(v => Number.isFinite(v) && v >= 0)) throw new Error("NON_FINITE_ENERGY");
  return { prefillJ, attentionJ, generationJ, gpuJ, requests: n, meanInput, meanOutput,
    contextQualification: requests === null ? "HYPOTHETICAL_REQUEST_COUNT" : n <= 1 ? "PER_REQUEST" : "UNIFORM_AGGREGATE_PROXY",
    outsideReference: meanInput > CACHE_ENERGY_REFERENCE.referenceContext || meanOutput > CACHE_ENERGY_REFERENCE.referenceOutput,
    incompleteCacheOnly: split.read > 0 && split.output === 0 };
}
/** GPU is not the whole server. An explicit multiplier and PUE are required. */
export function projectCacheEnergy(gpuJ: number, gpuToIt: number | null, pue: number | null) {
  if (!Number.isFinite(gpuJ) || gpuJ < 0) throw new Error("INVALID_GPU_ENERGY");
  if (gpuToIt !== null && (!Number.isFinite(gpuToIt) || gpuToIt < 1 || gpuToIt > 10)) throw new Error("INVALID_GPU_TO_IT");
  if (pue !== null && (!Number.isFinite(pue) || pue < 1 || pue > 5)) throw new Error("INVALID_PUE");
  const gpuKwh = gpuJ / 3_600_000;
  const itEnergyKwh = gpuToIt === null ? null : gpuKwh * gpuToIt;
  const facilityEnergyKwh = itEnergyKwh === null || pue === null ? null : itEnergyKwh * pue;
  if ([itEnergyKwh, facilityEnergyKwh].some(v => v !== null && !Number.isFinite(v))) throw new Error("NON_FINITE_ENERGY");
  return { gpuKwh, itEnergyKwh, facilityEnergyKwh };
}
