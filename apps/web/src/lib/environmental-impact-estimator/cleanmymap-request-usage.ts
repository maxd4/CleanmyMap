import { CACHE_ENERGY_REFERENCE, estimateCacheGpuEnergy, projectCacheEnergy, type CacheHybridComponents, type HybridModelParameters } from "./cleanmymap-cache-energy";
import { tokenCount, type TokenSplit } from "./cleanmymap-token-split";
import { findAiModel, findAiModelArchitectureReference, listAiModelSelections } from "./model-catalog";

export type PhysicalInferenceRecord = Readonly<{
  inferenceId: string;
  timestamp: string | null;
  model: string | null;
  modelVersion: string | null;
  split: TokenSplit | null;
  processedInputTokens: number | null;
  cacheReadTokens: number | null;
  outputTokens: number | null;
  cacheWriteTokens: number | null;
  outputVisibleTokens: number | null;
  outputReasoningTokens: number | null;
  latencyMs: number | null;
  infrastructure: Readonly<{ region: string | null; accelerator: string | null; provider: string | null }>;
}>;
export type PhysicalInferenceInput = Omit<PhysicalInferenceRecord, "split" | "infrastructure" | "processedInputTokens" | "cacheReadTokens" | "outputTokens" | "cacheWriteTokens" | "outputVisibleTokens" | "outputReasoningTokens"> & Partial<Pick<PhysicalInferenceRecord, "cacheWriteTokens" | "outputVisibleTokens" | "outputReasoningTokens">> & {
  processedInputTokens?: number | null;
  cacheReadTokens?: number | null;
  outputTokens?: number | null;
  cacheWriteTokens?: number | null;
  outputVisibleTokens?: number | null;
  outputReasoningTokens?: number | null;
  region?: string | null;
  accelerator?: string | null;
  provider?: string | null;
};
export type PhysicalInferenceReport = Readonly<{
  records: readonly PhysicalInferenceRecord[];
  duplicatesIgnored: number;
  conflictingIds: readonly string[];
  unknownModelCount: number;
  unresolvedArchitectureCount: number;
  individualShare: number;
  aggregateEstimatedShare: number;
  nonCalculableShare: number;
  energyStatus: "COMPLETE" | "PARTIAL" | "NA";
  energy: Readonly<CacheHybridComponents & { gpuJ: number; itJ: number; facilityJ: number }> | null;
  qualifications: readonly ("COMPLETE_RESULT" | "PARTIAL_RESULT" | "INCOMPLETE_COUNTERS" | "UNRESOLVED_ARCHITECTURE" | "CACHE_ONLY_UNMODELED" | "OUTSIDE_CALIBRATION_RANGE" | "HYPOTHETICAL_REQUEST_COUNT" | "UNIFORM_AGGREGATE_PROXY")[];
}>;

const validTime = (value: string) => /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(value) && Number.isFinite(Date.parse(value));
const safeLabel = (v: unknown, limit = 200): string | null => typeof v === "string" && v.trim().length > 0 && v.length <= limit && !/[\x00-\x1f]/.test(v) ? v.trim() : null;
const safeCount = (v: unknown): number | null => v === null || v === undefined ? null : tokenCount(v);

/** Use only exact scalar architecture evidence already present in the model catalogue. */
export function resolveHybridModelParameters(modelName: string | null): HybridModelParameters | null {
  if (!modelName) return null;
  const model = findAiModel(modelName);
  const active = model?.architecture.activeParametersBillion;
  const total = model?.architecture.totalParametersBillion;
  if (typeof active === "number" && typeof total === "number" && active > 0 && total >= active) {
    return { activeParameters: active * 1e9, totalParameters: total * 1e9 };
  }
  const reference = findAiModelArchitectureReference(modelName);
  if (reference?.evidence === "EXTERNAL_DOCUMENTED") {
    return { activeParameters: reference.architecture.active * 1e9, totalParameters: reference.architecture.total * 1e9 };
  }
  // CMM hypotheses, ranges, conflicting sources and asymmetric models are not scalar facts.
  return null;
}

export function listHybridModelOptions(): readonly { id: string; name: string }[] {
  return listAiModelSelections().filter((model) => resolveHybridModelParameters(model.id) !== null)
    .map(({ id, name }) => ({ id, name }));
}

/** Accept only explicit inference identities and already disjoint token semantics. */
export function normalizePhysicalInference(input: PhysicalInferenceInput): PhysicalInferenceRecord {
  const inferenceId = safeLabel(input.inferenceId, 256);
  const model = safeLabel(input.model);
  if (!inferenceId || (input.timestamp !== null && !validTime(input.timestamp))) throw new Error("INVALID_INFERENCE_IDENTITY");
  const processed = safeCount(input.processedInputTokens);
  const read = safeCount(input.cacheReadTokens);
  const output = safeCount(input.outputTokens);
  const cacheWriteTokens = safeCount(input.cacheWriteTokens);
  const outputVisibleTokens = safeCount(input.outputVisibleTokens);
  const outputReasoningTokens = safeCount(input.outputReasoningTokens);
  if (processed !== null && cacheWriteTokens !== null && cacheWriteTokens > processed) throw new Error("INCONSISTENT_CACHE_WRITE");
  if (output !== null && outputReasoningTokens !== null && outputReasoningTokens > output) throw new Error("INCONSISTENT_REASONING");
  if (output !== null && outputVisibleTokens !== null && outputReasoningTokens !== null && outputVisibleTokens + outputReasoningTokens !== output) throw new Error("INCONSISTENT_OUTPUT_SPLIT");
  const split = processed === null || read === null || output === null ? null : { processed, read, output };
  const latencyMs = input.latencyMs === null ? null : input.latencyMs;
  if (latencyMs !== null && (!Number.isSafeInteger(latencyMs) || latencyMs < 0)) throw new Error("INVALID_LATENCY");
  return {
    inferenceId, timestamp: input.timestamp === null ? null : new Date(input.timestamp).toISOString(), model,
    modelVersion: safeLabel(input.modelVersion, 100), split, processedInputTokens: processed, cacheReadTokens: read, outputTokens: output,
    cacheWriteTokens, outputVisibleTokens, outputReasoningTokens, latencyMs,
    infrastructure: { region: safeLabel(input.region, 80), accelerator: safeLabel(input.accelerator, 100), provider: safeLabel(input.provider, 100) },
  };
}

/** Redacts to a strict metadata allowlist; request/response bodies and unknown keys never pass through. */
export function exportRedactedInferenceRecords(records: readonly PhysicalInferenceRecord[]): string {
  return JSON.stringify({ schema: "cmm-physical-inferences-v1", records: records.map((r) => ({
    inferenceId: r.inferenceId, timestamp: r.timestamp, model: r.model, modelVersion: r.modelVersion,
    processedInputTokens: r.processedInputTokens, cacheReadTokens: r.cacheReadTokens,
    cacheWriteTokens: r.cacheWriteTokens, outputTokens: r.outputTokens,
    outputVisibleTokens: r.outputVisibleTokens, outputReasoningTokens: r.outputReasoningTokens, latencyMs: r.latencyMs,
    region: r.infrastructure.region, accelerator: r.infrastructure.accelerator, provider: r.infrastructure.provider,
  })) });
}

/** Identical repeated records collapse by ID; contradictory records remain excluded and visible. */
export function estimatePhysicalInferences(inputs: readonly PhysicalInferenceInput[], aggregateEstimatedCount = 0): PhysicalInferenceReport {
  tokenCount(aggregateEstimatedCount);
  const byId = new Map<string, PhysicalInferenceRecord>();
  const conflicts = new Set<string>(); let duplicatesIgnored = 0;
  for (const raw of inputs) {
    const record = normalizePhysicalInference(raw); const previous = byId.get(record.inferenceId);
    if (!previous) byId.set(record.inferenceId, record);
    else if (JSON.stringify(previous) === JSON.stringify(record)) duplicatesIgnored += 1;
    else { conflicts.add(record.inferenceId); byId.delete(record.inferenceId); }
  }
  for (const id of conflicts) byId.delete(id);
  const records = [...byId.values()];
  const usable = records.flatMap((record) => {
    if (!record.split || (record.cacheReadTokens !== null && record.cacheReadTokens > 0 && record.outputTokens === 0)) return [];
    const model = resolveHybridModelParameters(record.model);
    return model ? [{ record, model, split: record.split }] : [];
  });
  const energyRows = usable.map(({ record, model, split }) => estimateCacheGpuEnergy({
    split, requests: 1, assumedContext: 68_000, model, measuredLatencyMs: record.latencyMs,
  }));
  const qualifications = new Set<PhysicalInferenceReport["qualifications"][number]>();
  if (records.some(record => record.split === null)) qualifications.add("INCOMPLETE_COUNTERS");
  if (records.some(record => record.split !== null && resolveHybridModelParameters(record.model) === null)) qualifications.add("UNRESOLVED_ARCHITECTURE");
  if (records.some(record => record.cacheReadTokens !== null && record.cacheReadTokens > 0 && record.outputTokens === 0)) qualifications.add("CACHE_ONLY_UNMODELED");
  for (const row of energyRows) {
    if (row.outsideCalibrationRange) qualifications.add("OUTSIDE_CALIBRATION_RANGE");
    if (row.contextQualification === "HYPOTHETICAL_REQUEST_COUNT") qualifications.add("HYPOTHETICAL_REQUEST_COUNT");
    if (row.contextQualification === "UNIFORM_AGGREGATE_PROXY") qualifications.add("UNIFORM_AGGREGATE_PROXY");
  }
  const empty: CacheHybridComponents = { prefillComputeJ: 0, prefillAttentionComputeJ: 0, generationComputeJ: 0,
    generationAttentionComputeJ: 0, kvReadsJ: 0, kvWritesJ: 0, parameterAccessJ: 0, serverJ: 0 };
  const energy = energyRows.length === 0 ? null : (() => {
    const components = energyRows.reduce((sum, row) => {
      for (const key of Object.keys(empty) as (keyof CacheHybridComponents)[]) sum[key] += row[key];
      return sum;
    }, { ...empty });
    const gpuJ = energyRows.reduce((sum, row) => sum + row.gpuJ, 0);
    const projection = projectCacheEnergy(gpuJ, components.serverJ, CACHE_ENERGY_REFERENCE.defaultPue);
    if (projection.facilityEnergyKwh === null) return null;
    return { ...components, gpuJ, itJ: gpuJ + components.serverJ,
      facilityJ: projection.facilityEnergyKwh * 3_600_000 };
  })();
  const total = records.length + conflicts.size + aggregateEstimatedCount;
  const individuallyCovered = usable.length;
  const nonCalculable = records.length - individuallyCovered + conflicts.size;
  const nonCalculableShare = total === 0 ? 0 : nonCalculable / total;
  const energyStatus = energy === null ? "NA" : nonCalculable === 0 && aggregateEstimatedCount === 0 ? "COMPLETE" : "PARTIAL";
  if (energyStatus === "COMPLETE") qualifications.add("COMPLETE_RESULT");
  if (energyStatus === "PARTIAL") qualifications.add("PARTIAL_RESULT");
  return { records, duplicatesIgnored, conflictingIds: [...conflicts].sort(), unknownModelCount: records.filter((r) => r.model === null).length,
    unresolvedArchitectureCount: records.filter((r) => r.split !== null && resolveHybridModelParameters(r.model) === null).length,
    individualShare: total === 0 ? 0 : individuallyCovered / total,
    aggregateEstimatedShare: total === 0 ? 0 : aggregateEstimatedCount / total,
    nonCalculableShare, energyStatus, energy, qualifications: [...qualifications] };
}

/** Parse only the explicit local redacted-export contract; never infer calls from turns or messages. */
export function parseRedactedInferenceExport(value: unknown): PhysicalInferenceInput[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("INVALID_INFERENCE_EXPORT");
  const root = value as Record<string, unknown>;
  if (root.schema !== "cmm-physical-inferences-v1" || !Array.isArray(root.records) || root.records.length > 20_000) throw new Error("INVALID_INFERENCE_EXPORT");
  return root.records.map((raw) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("INVALID_INFERENCE_RECORD");
    const r = raw as Record<string, unknown>;
    if (typeof r.inferenceId !== "string") throw new Error("INVALID_INFERENCE_IDENTITY");
    return { inferenceId: r.inferenceId, timestamp: typeof r.timestamp === "string" ? r.timestamp : null, model: safeLabel(r.model), modelVersion: safeLabel(r.modelVersion, 100),
      processedInputTokens: safeCount(r.processedInputTokens), cacheReadTokens: safeCount(r.cacheReadTokens), outputTokens: safeCount(r.outputTokens),
      cacheWriteTokens: safeCount(r.cacheWriteTokens), outputVisibleTokens: safeCount(r.outputVisibleTokens), outputReasoningTokens: safeCount(r.outputReasoningTokens),
      latencyMs: r.latencyMs === null || r.latencyMs === undefined ? null : typeof r.latencyMs === "number" ? r.latencyMs : NaN, region: safeLabel(r.region, 80),
      accelerator: safeLabel(r.accelerator, 100), provider: safeLabel(r.provider, 100) };
  });
}

/** Codex trace records are accepted only when they carry an explicit inference_call_id. */
export function parseCodexInferenceTraceJsonl(text: string): PhysicalInferenceInput[] {
  if (new TextEncoder().encode(text).byteLength > 50_000_000) throw new Error("INFERENCE_LOG_TOO_LARGE");
  const rows: PhysicalInferenceInput[] = [];
  for (const [index, line] of text.split(/\r?\n/).entries()) {
    if (!line.trim()) continue;
    let raw: unknown;
    try { raw = JSON.parse(line) as unknown; } catch { throw new Error(`INVALID_JSONL_LINE_${index + 1}`); }
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const root = raw as Record<string, unknown>;
    const call = (root.inference_call ?? (root.payload && typeof root.payload === "object" && !Array.isArray(root.payload) ? (root.payload as Record<string, unknown>).inference_call : undefined)) as Record<string, unknown> | undefined;
    const candidate = call ?? root;
    const rawInferenceId = candidate.inference_call_id ?? candidate.inferenceId;
    if (rawInferenceId !== undefined && rawInferenceId !== null && typeof rawInferenceId !== "string") throw new Error("INVALID_INFERENCE_IDENTITY");
    const inferenceId = safeLabel(rawInferenceId, 256);
    if (!inferenceId) continue;
    const usage = candidate.usage && typeof candidate.usage === "object" && !Array.isArray(candidate.usage) ? candidate.usage as Record<string, unknown> : null;
    if (!usage) continue;
    const input = safeCount(usage.input_tokens);
    const cached = safeCount(usage.cached_input_tokens);
    const write = safeCount(usage.cache_write_input_tokens);
    const output = safeCount(usage.output_tokens);
    const reasoning = safeCount(usage.reasoning_output_tokens);
    if ((input !== null && cached !== null && cached > input) || (write !== null && input !== null && cached !== null && write > input - cached) || (reasoning !== null && output !== null && reasoning > output)) throw new Error("INCONSISTENT_INFERENCE_COUNTERS");
    const execution = candidate.execution && typeof candidate.execution === "object" && !Array.isArray(candidate.execution) ? candidate.execution as Record<string, unknown> : null;
    const startMs = safeCount(execution?.started_at_unix_ms);
    const endMs = safeCount(execution?.ended_at_unix_ms);
    const rawTimestamp = candidate.timestamp ?? candidate.started_at ?? candidate.created_at;
    const timestampCandidate = typeof rawTimestamp === "string" ? rawTimestamp : startMs === null ? null : new Date(startMs).toISOString();
    const timestamp = timestampCandidate !== null && validTime(timestampCandidate) ? timestampCandidate : null;
    const derivedLatency = startMs !== null && endMs !== null && endMs >= startMs ? endMs - startMs : null;
    const model = safeLabel(candidate.model);
    rows.push({
      inferenceId, timestamp, model, modelVersion: safeLabel(candidate.model_version, 100),
      processedInputTokens: input === null || cached === null ? null : input - cached, cacheReadTokens: cached, cacheWriteTokens: write, outputTokens: output,
      outputReasoningTokens: reasoning, outputVisibleTokens: reasoning === null || output === null ? null : output - reasoning,
      latencyMs: candidate.latency_ms === undefined || candidate.latency_ms === null ? derivedLatency : safeCount(candidate.latency_ms),
      provider: safeLabel(candidate.provider_name, 100), region: safeLabel(candidate.region, 80), accelerator: safeLabel(candidate.accelerator, 100),
    });
    if (rows.length > 20_000) throw new Error("TOO_MANY_INFERENCE_RECORDS");
  }
  return rows;
}
