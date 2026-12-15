import { assessReferenceBatchMemory, CACHE_ENERGY_REFERENCE, estimateCacheGpuEnergy, projectCacheEnergy, resolveKvPrecisionBits, type CacheGpuEstimate, type CacheHybridComponents, type HybridArchitecture, type HybridAttentionMechanism, type HybridModelParameters, type ReferenceMemoryFit } from "./cleanmymap-cache-energy";
import { tokenCount, type TokenSplit } from "./cleanmymap-token-split";
import { findAiAcceleratorProfile, findAiModel, findAiModelArchitectureReference, listAiModelSelections } from "./model-catalog";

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
  architecture: ImportedDocumentedArchitecture | null;
  infrastructure: Readonly<{ region: string | null; accelerator: string | null; provider: string | null; acceleratorCount: number | null; batchSize: number | null; weightPrecisionBits: number | null; kvPrecisionBits: number | null }>;
}>;
export type ImportedDocumentedArchitecture = Readonly<Pick<HybridArchitecture, "layers" | "modelDimension" | "kvDimension" | "attentionMechanism" | "source"> & {
  queryProjectionDimension?: number;
  headDimension?: number;
  queryHeads?: number;
  kvHeads?: number;
  weightPrecisionBits?: number | null;
  kvPrecisionBits?: number | null;
  contextLengthTokens?: number | null;
  maxInputTokens?: number | null;
  maxOutputTokens?: number | null;
  modelVersion: string | null;
}>;
export type PhysicalInferenceInput = Omit<PhysicalInferenceRecord, "split" | "infrastructure" | "architecture" | "processedInputTokens" | "cacheReadTokens" | "outputTokens" | "cacheWriteTokens" | "outputVisibleTokens" | "outputReasoningTokens"> & Partial<Pick<PhysicalInferenceRecord, "cacheWriteTokens" | "outputVisibleTokens" | "outputReasoningTokens">> & {
  processedInputTokens?: number | null;
  cacheReadTokens?: number | null;
  outputTokens?: number | null;
  cacheWriteTokens?: number | null;
  outputVisibleTokens?: number | null;
  outputReasoningTokens?: number | null;
  region?: string | null;
  accelerator?: string | null;
  provider?: string | null;
  acceleratorCount?: number | null;
  batchSize?: number | null;
  weightPrecisionBits?: number | null;
  kvPrecisionBits?: number | null;
  architecture?: unknown;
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
  hardwareCapacityAssessments: readonly Readonly<{ inferenceId: string; accelerator: string | null; status: "FITS_THEORETICAL_LOWER_BOUND" | "EXCEEDS_PHYSICAL_CAPACITY" | "INDETERMINATE"; requiredBytes: number | null; availableBytes: number | null; source: string | null; reason: string }>[];
  memoryCapacityAssessments: readonly Readonly<{ inferenceId: string; status: ReferenceMemoryFit; kvCacheBytesAtReferenceBatch: number | null }>[];
  memoryCapacity: MemoryCapacitySummary;
  energy: Readonly<CacheHybridComponents & { gpuJ: number; itJ: number; facilityJ: number; memoryCapacity: MemoryCapacitySummary; importedAccelerators: readonly string[] }> | null;
  qualifications: readonly ("COMPLETE_RESULT" | "PARTIAL_RESULT" | "INCOMPLETE_COUNTERS" | "UNRESOLVED_ARCHITECTURE" | "MODEL_VERSION_MISMATCH" | "UNSUPPORTED_ATTENTION_ARCHITECTURE" | "UNSUPPORTED_REFERENCE_ATTENTION_GEOMETRY" | "IMPORT_CONTRADICTS_CANONICAL_ARCHITECTURE" | "IMPORTED_ARCHITECTURE_UNVERIFIED" | "CACHE_ONLY_UNMODELED" | "OUTSIDE_CALIBRATION_RANGE" | "OUTSIDE_CONTEXT_VALIDATION" | "REFERENCE_SHAPE_ASSUMPTION" | "REFERENCE_GH200_SUBSTITUTION" | "KV_PRECISION_REFERENCE_ASSUMPTION" | "KV_PRECISION_CONFLICTS_WITH_CONFIGURATION" | "KV_CAPACITY_EXCEEDS_WEIGHT_ONLY_REFERENCE" | "KV_CAPACITY_INDETERMINATE" | "HARDWARE_CAPACITY_EXCEEDS_PROFILE" | "HARDWARE_CAPACITY_UNVERIFIED" | "HYPOTHETICAL_REQUEST_COUNT" | "UNIFORM_AGGREGATE_PROXY")[];
}>;

type MemoryCapacitySummary = Readonly<{ checkedInferences: number; fitsWeightOnlyReference: number; exceedsWeightOnlyReference: number; indeterminateWeightOnlyReference: number; maxKvCacheBytesAtReferenceBatch: number | null }>;

const validTime = (value: string) => /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(value) && Number.isFinite(Date.parse(value));
const safeLabel = (v: unknown, limit = 200): string | null => typeof v === "string" && v.trim().length > 0 && v.length <= limit && !/[\x00-\x1f]/.test(v) ? v.trim() : null;
const safeCount = (v: unknown): number | null => v === null || v === undefined ? null : tokenCount(v);
const optionalPositiveInteger = (value: unknown, error: string): number | null => {
  if (value === null || value === undefined) return null;
  if (!Number.isSafeInteger(value) || Number(value) < 1) throw new Error(error);
  return Number(value);
};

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

const supportedAttention = (value: string): value is "MHA" | "GQA" | "MQA" => value === "MHA" || value === "GQA" || value === "MQA";
function hasCompatibleGlobalHeadGeometry(attention: HybridAttentionMechanism, queryProjectionDimension: number, kvDimension: number,
  queryHeads?: number, kvHeads?: number, headDimension?: number): boolean {
  if (queryHeads === undefined || kvHeads === undefined || queryProjectionDimension % queryHeads !== 0
    || kvDimension % kvHeads !== 0 || queryProjectionDimension / queryHeads !== kvDimension / kvHeads
    || (headDimension !== undefined && (headDimension !== queryProjectionDimension / queryHeads || headDimension !== kvDimension / kvHeads))) return false;
  if (attention === "MHA") return kvHeads === queryHeads;
  if (attention === "GQA") return kvHeads > 1 && kvHeads < queryHeads && queryHeads % kvHeads === 0;
  return attention === "MQA" && kvHeads === 1;
}

function validOptionalTokenLimit(value: unknown): boolean {
  return value === undefined || value === null || (typeof value === "number" && Number.isSafeInteger(value) && value >= 1);
}

function validImportedArchitectureShape(raw: Record<string, unknown>, mechanisms: readonly string[]): raw is Record<string, unknown> & { source: string } {
  return Number.isSafeInteger(raw.layers) && Number.isSafeInteger(raw.modelDimension) && Number.isSafeInteger(raw.kvDimension)
    && Number(raw.layers) >= 1 && Number(raw.modelDimension) >= 1 && Number(raw.kvDimension) >= 1
    && typeof raw.source === "string" && raw.source.length <= 500 && mechanisms.includes(String(raw.attentionMechanism));
}

function parseImportedArchitecture(value: unknown): ImportedDocumentedArchitecture | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const mechanisms = ["MHA", "GQA", "MQA", "MLA", "SPARSE", "LOCAL", "HYBRID", "UNKNOWN"] as const;
  if (!validImportedArchitectureShape(raw, mechanisms)) return null;
  let source: URL;
  try { source = new URL(raw.source); } catch { return null; }
  if ((source.protocol !== "https:" && source.protocol !== "http:") || source.username || source.password) return null;
  const queryHeads = raw.queryHeads === undefined ? undefined : raw.queryHeads;
  const kvHeads = raw.kvHeads === undefined ? undefined : raw.kvHeads;
  const weightPrecisionBits = raw.weightPrecisionBits === undefined ? undefined : raw.weightPrecisionBits;
  const kvPrecisionBits = raw.kvPrecisionBits === undefined ? undefined : raw.kvPrecisionBits;
  const contextLengthTokens = raw.contextLengthTokens === undefined ? undefined : raw.contextLengthTokens;
  const maxInputTokens = raw.maxInputTokens === undefined ? undefined : raw.maxInputTokens;
  const maxOutputTokens = raw.maxOutputTokens === undefined ? undefined : raw.maxOutputTokens;
  const queryProjectionDimension = raw.queryProjectionDimension === undefined ? undefined : raw.queryProjectionDimension;
  const headDimension = raw.headDimension === undefined ? undefined : raw.headDimension;
  const validPrecision = (bits: unknown) => bits === undefined || bits === null
    || (typeof bits === "number" && Number.isSafeInteger(bits) && [4, 8, 16, 32].includes(bits));
  if ((queryHeads !== undefined && (!Number.isSafeInteger(queryHeads) || Number(queryHeads) < 1)) || (kvHeads !== undefined && (!Number.isSafeInteger(kvHeads) || Number(kvHeads) < 1))
    || (queryProjectionDimension !== undefined && (!Number.isSafeInteger(queryProjectionDimension) || Number(queryProjectionDimension) < 1))
    || (headDimension !== undefined && (!Number.isSafeInteger(headDimension) || Number(headDimension) < 1))
    || !validPrecision(weightPrecisionBits) || !validPrecision(kvPrecisionBits)
    || !validOptionalTokenLimit(contextLengthTokens) || !validOptionalTokenLimit(maxInputTokens)
    || !validOptionalTokenLimit(maxOutputTokens)) return null;
  return { layers: Number(raw.layers), modelDimension: Number(raw.modelDimension), kvDimension: Number(raw.kvDimension),
    ...(queryHeads === undefined ? {} : { queryHeads: Number(queryHeads) }), ...(kvHeads === undefined ? {} : { kvHeads: Number(kvHeads) }),
    ...(queryProjectionDimension === undefined ? {} : { queryProjectionDimension: Number(queryProjectionDimension) }), ...(headDimension === undefined ? {} : { headDimension: Number(headDimension) }),
    ...(weightPrecisionBits === undefined ? {} : { weightPrecisionBits: weightPrecisionBits === null ? null : Number(weightPrecisionBits) }),
    ...(kvPrecisionBits === undefined ? {} : { kvPrecisionBits: kvPrecisionBits === null ? null : Number(kvPrecisionBits) }),
    ...(contextLengthTokens === undefined ? {} : { contextLengthTokens: contextLengthTokens === null ? null : Number(contextLengthTokens) }),
    ...(maxInputTokens === undefined ? {} : { maxInputTokens: maxInputTokens === null ? null : Number(maxInputTokens) }),
    ...(maxOutputTokens === undefined ? {} : { maxOutputTokens: maxOutputTokens === null ? null : Number(maxOutputTokens) }),
    attentionMechanism: raw.attentionMechanism as ImportedDocumentedArchitecture["attentionMechanism"], source: source.href, modelVersion: safeLabel(raw.modelVersion, 100) };
}

type CanonicalHybridGeometry = Readonly<{
  version: string | null;
  architecture: HybridArchitecture;
}>;

function canonicalHybridGeometry(modelName: string): CanonicalHybridGeometry | null {
  const catalog = findAiModel(modelName);
  const reference = findAiModelArchitectureReference(modelName);
  const exactShape = catalog?.architecture.cacheEnergyArchitecture;
  if (exactShape) return { version: catalog.version, architecture: {
    layers: exactShape.layers, modelDimension: exactShape.modelDimension,
    queryProjectionDimension: exactShape.queryHeads * exactShape.headDimension, headDimension: exactShape.headDimension,
    kvDimension: exactShape.kvHeads * exactShape.headDimension, queryHeads: exactShape.queryHeads, kvHeads: exactShape.kvHeads,
    contextLengthTokens: exactShape.contextLengthTokens, kvPrecisionBits: exactShape.kvPrecisionBits,
    maxInputTokens: exactShape.maxInputTokens, maxOutputTokens: exactShape.maxOutputTokens,
    attentionMechanism: exactShape.attentionMechanism, qualification: "DOCUMENTED_ARCHITECTURE", source: exactShape.source,
  } };
  const configuration = catalog?.architecture.documentedConfiguration
    ?? (reference?.evidence === "EXTERNAL_DOCUMENTED" ? reference.configuration : undefined);
  if (!configuration) return null;
  const referenceVersion = reference?.evidence === "EXTERNAL_DOCUMENTED" ? reference.version ?? null : null;
  const referenceSource = reference?.evidence === "EXTERNAL_DOCUMENTED" ? reference.source : undefined;
  const queryProjectionDimension = configuration.queryProjectionDimension
    ?? (configuration.queryHeads !== null && configuration.headDimension !== null ? configuration.queryHeads * configuration.headDimension : null);
  const kvDimension = configuration.kvCacheDimension
    ?? (configuration.kvHeads !== null && configuration.headDimension !== null ? configuration.kvHeads * configuration.headDimension : null);
  if (configuration.layers === null || configuration.modelDimension === null || configuration.queryHeads === null
    || configuration.kvHeads === null || configuration.headDimension === null || queryProjectionDimension === null || kvDimension === null) {
    return { version: catalog?.version ?? referenceVersion, architecture: {
      layers: configuration.layers ?? 0, modelDimension: configuration.modelDimension ?? 0,
      queryProjectionDimension: queryProjectionDimension ?? undefined, headDimension: configuration.headDimension ?? undefined,
      kvDimension: kvDimension ?? 0, queryHeads: configuration.queryHeads ?? undefined, kvHeads: configuration.kvHeads ?? undefined,
      contextLengthTokens: configuration.contextLengthTokens, kvPrecisionBits: configuration.kvPrecisionBits,
      maxInputTokens: configuration.maxInputTokens, maxOutputTokens: configuration.maxOutputTokens,
      attentionMechanism: configuration.attention, qualification: "DOCUMENTED_ARCHITECTURE",
      source: catalog?.verifiableSources[0] ?? referenceSource,
    } };
  }
  return { version: catalog?.version ?? referenceVersion, architecture: {
    layers: configuration.layers, modelDimension: configuration.modelDimension, queryProjectionDimension,
    headDimension: configuration.headDimension, kvDimension, queryHeads: configuration.queryHeads, kvHeads: configuration.kvHeads,
    contextLengthTokens: configuration.contextLengthTokens, kvPrecisionBits: configuration.kvPrecisionBits,
    maxInputTokens: configuration.maxInputTokens, maxOutputTokens: configuration.maxOutputTokens,
    attentionMechanism: configuration.attention, qualification: "DOCUMENTED_ARCHITECTURE",
    source: catalog?.verifiableSources[0] ?? referenceSource,
  } };
}

function isVartziotisTransposableGeometry(architecture: HybridArchitecture): boolean {
  const queryProjectionDimension = architecture.queryProjectionDimension ?? architecture.modelDimension;
  return supportedAttention(architecture.attentionMechanism)
    && queryProjectionDimension === architecture.modelDimension
    && hasCompatibleGlobalHeadGeometry(architecture.attentionMechanism, queryProjectionDimension, architecture.kvDimension,
      architecture.queryHeads, architecture.kvHeads, architecture.headDimension);
}

function importedContradictsCanonical(imported: ImportedDocumentedArchitecture, canonical: HybridArchitecture): boolean {
  return imported.attentionMechanism !== canonical.attentionMechanism
    || imported.layers !== canonical.layers || imported.modelDimension !== canonical.modelDimension || imported.kvDimension !== canonical.kvDimension
    || (imported.queryProjectionDimension !== undefined && imported.queryProjectionDimension !== (canonical.queryProjectionDimension ?? canonical.modelDimension))
    || (imported.headDimension !== undefined && imported.headDimension !== canonical.headDimension)
    || (imported.queryHeads !== undefined && imported.queryHeads !== canonical.queryHeads)
    || (imported.kvHeads !== undefined && imported.kvHeads !== canonical.kvHeads);
}

export function resolveHybridModelConfiguration(modelName: string | null, modelVersion: string | null, importedArchitecture?: ImportedDocumentedArchitecture | null): { model: HybridModelParameters; architecture: HybridArchitecture } | null {
  const model = resolveHybridModelParameters(modelName);
  if (!model || !modelName) return null;
  const catalog = findAiModel(modelName);
  if (modelVersion && catalog && modelVersion !== catalog.version) return null;
  const canonical = canonicalHybridGeometry(modelName);
  if (canonical) {
    if (modelVersion && canonical.version && modelVersion !== canonical.version) return null;
    if (importedArchitecture) {
      if (!modelVersion || importedArchitecture.modelVersion !== modelVersion || importedContradictsCanonical(importedArchitecture, canonical.architecture)) return null;
    }
    return isVartziotisTransposableGeometry(canonical.architecture) ? { model, architecture: canonical.architecture } : null;
  }
  if (!importedArchitecture || !modelVersion || importedArchitecture.modelVersion !== modelVersion || !supportedAttention(importedArchitecture.attentionMechanism)) return null;
  const queryProjectionDimension = importedArchitecture.queryProjectionDimension ?? importedArchitecture.modelDimension;
  if (!hasCompatibleGlobalHeadGeometry(importedArchitecture.attentionMechanism, queryProjectionDimension, importedArchitecture.kvDimension,
    importedArchitecture.queryHeads, importedArchitecture.kvHeads, importedArchitecture.headDimension)
    || queryProjectionDimension !== importedArchitecture.modelDimension) return null;
  return { model, architecture: { layers: importedArchitecture.layers, modelDimension: importedArchitecture.modelDimension,
    queryProjectionDimension, headDimension: importedArchitecture.headDimension, kvDimension: importedArchitecture.kvDimension,
    queryHeads: importedArchitecture.queryHeads, kvHeads: importedArchitecture.kvHeads,
    contextLengthTokens: importedArchitecture.contextLengthTokens, kvPrecisionBits: importedArchitecture.kvPrecisionBits,
    attentionMechanism: importedArchitecture.attentionMechanism,
    qualification: "IMPORTED_METADATA_UNVERIFIED", source: importedArchitecture.source } };
}

function hasNonTransposableDocumentedProjection(modelName: string | null, modelVersion: string | null): boolean {
  if (!modelName) return false;
  const canonical = canonicalHybridGeometry(modelName);
  if (!canonical || (modelVersion && canonical.version && modelVersion !== canonical.version)) return false;
  const { modelDimension, queryProjectionDimension } = canonical.architecture;
  return supportedAttention(canonical.architecture.attentionMechanism) && queryProjectionDimension !== undefined
    && queryProjectionDimension !== modelDimension;
}

function importContradictsCanonicalGeometry(record: PhysicalInferenceRecord): boolean {
  if (!record.model || !record.modelVersion || !record.architecture) return false;
  const canonical = canonicalHybridGeometry(record.model);
  return canonical !== null && (canonical.version === null || canonical.version === record.modelVersion)
    && importedContradictsCanonical(record.architecture, canonical.architecture);
}

export function listHybridModelOptions(): readonly { id: string; name: string }[] {
  return listAiModelSelections().filter((model) => resolveHybridModelConfiguration(model.id, model.version) !== null)
    .map(({ id, name }) => ({ id, name }));
}

function assessHardwareCapacity(record: PhysicalInferenceRecord) {
  const accelerator = record.infrastructure.accelerator;
  if (!accelerator && record.infrastructure.acceleratorCount === null) return null;
  const profile = findAiAcceleratorProfile(accelerator);
  const unknown = (reason: string) => ({ inferenceId: record.inferenceId, accelerator, status: "INDETERMINATE" as const,
    requiredBytes: null, availableBytes: null, source: profile?.source ?? null, reason });
  if (!profile || profile.memoryBytesPerAccelerator === null) return unknown("No versioned memory-capacity profile matches the imported accelerator label.");
  if (record.infrastructure.acceleratorCount === null) return unknown("Accelerator count is missing; the profile is per device and cannot establish total available memory.");
  if (record.infrastructure.batchSize === null || record.split === null) return unknown("Batch size or token counters are missing; KV cache capacity cannot be checked.");
  const model = resolveHybridModelParameters(record.model);
  const architecture = resolveHybridModelConfiguration(record.model, record.modelVersion, record.architecture);
  if (!model || !architecture) return unknown("A version-matched supported global-attention architecture and parameter count are required for a KV-capacity calculation.");
  const reference = findAiModelArchitectureReference(record.model);
  const catalog = findAiModel(record.model);
  const configWeightBits = reference?.evidence === "EXTERNAL_DOCUMENTED" ? reference.configuration?.weightPrecisionBits
    : catalog?.architecture.cacheEnergyArchitecture?.weightPrecisionBits;
  const weightBits = record.infrastructure.weightPrecisionBits ?? record.architecture?.weightPrecisionBits ?? configWeightBits ?? null;
  let kvBits: number;
  try {
    const effective = resolveImportedKvPrecision(record, architecture.architecture);
    if (effective === null) return unknown("KV precision is not documented for this deployment.");
    kvBits = effective;
  }
  catch (error) {
    if (error instanceof Error && error.message === "KV_PRECISION_CONFLICTS_WITH_DOCUMENTED_CONFIGURATION") {
      return unknown("Imported KV precision contradicts the documented architecture precision.");
    }
    throw error;
  }
  if (weightBits === null || kvBits === null) return unknown("Weight or KV precision is not documented for this deployment; physical fit remains unknown.");
  const contextTokens = record.split.processed + record.split.read + record.split.output;
  const weightBytes = model.totalParameters * weightBits / 8;
  const kvBytes = 2 * architecture.architecture.layers * architecture.architecture.kvDimension
    * contextTokens * record.infrastructure.batchSize * kvBits / 8;
  const requiredBytes = Math.ceil(weightBytes + kvBytes);
  const availableBytes = profile.memoryBytesPerAccelerator * record.infrastructure.acceleratorCount;
  if (![requiredBytes, availableBytes].every(Number.isSafeInteger)) return unknown("Capacity inputs exceed safe numeric bounds.");
  return { inferenceId: record.inferenceId, accelerator, status: requiredBytes <= availableBytes ? "FITS_THEORETICAL_LOWER_BOUND" as const : "EXCEEDS_PHYSICAL_CAPACITY" as const,
    requiredBytes, availableBytes, source: profile.source, reason: `Theoretical weights plus KV cache (${weightBits}-bit weights, ${kvBits}-bit KV, batch ${record.infrastructure.batchSize}, context ${contextTokens}); omits activations, workspaces, fragmentation and runtime overhead.` };
}

function resolveImportedKvPrecision(record: PhysicalInferenceRecord, architecture: HybridArchitecture): number | null {
  const documentedOrImported = resolveKvPrecisionBits(architecture.kvPrecisionBits, record.architecture?.kvPrecisionBits, null);
  return resolveKvPrecisionBits(documentedOrImported, record.infrastructure.kvPrecisionBits, null);
}

function hasKvPrecisionConflict(record: PhysicalInferenceRecord, configuration = resolveHybridModelConfiguration(record.model, record.modelVersion, record.architecture)): boolean {
  if (!configuration) return false;
  try {
    resolveImportedKvPrecision(record, configuration.architecture);
    return false;
  } catch (error) {
    if (error instanceof Error && error.message === "KV_PRECISION_CONFLICTS_WITH_DOCUMENTED_CONFIGURATION") return true;
    throw error;
  }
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
  const acceleratorCount = optionalPositiveInteger(input.acceleratorCount, "INVALID_ACCELERATOR_COUNT");
  const batchSize = optionalPositiveInteger(input.batchSize, "INVALID_BATCH_SIZE");
  const weightPrecisionBits = input.weightPrecisionBits === null || input.weightPrecisionBits === undefined ? null : optionalPositiveInteger(input.weightPrecisionBits, "INVALID_WEIGHT_PRECISION");
  const kvPrecisionBits = input.kvPrecisionBits === null || input.kvPrecisionBits === undefined ? null : optionalPositiveInteger(input.kvPrecisionBits, "INVALID_KV_PRECISION");
  if (weightPrecisionBits !== null && ![4, 8, 16, 32].includes(weightPrecisionBits)) throw new Error("INVALID_WEIGHT_PRECISION");
  if (kvPrecisionBits !== null && ![4, 8, 16, 32].includes(kvPrecisionBits)) throw new Error("INVALID_KV_PRECISION");
  const latencyMs = input.latencyMs === null ? null : input.latencyMs;
  if (latencyMs !== null && (!Number.isSafeInteger(latencyMs) || latencyMs < 0)) throw new Error("INVALID_LATENCY");
  return {
    inferenceId, timestamp: input.timestamp === null ? null : new Date(input.timestamp).toISOString(), model,
    modelVersion: safeLabel(input.modelVersion, 100), split, processedInputTokens: processed, cacheReadTokens: read, outputTokens: output,
    cacheWriteTokens, outputVisibleTokens, outputReasoningTokens, latencyMs,
    architecture: (() => {
      const imported = parseImportedArchitecture(input.architecture);
      if (!imported) return null;
      return { ...imported, weightPrecisionBits: imported.weightPrecisionBits ?? weightPrecisionBits,
        kvPrecisionBits: imported.kvPrecisionBits ?? kvPrecisionBits };
    })(),
    infrastructure: { region: safeLabel(input.region, 80), accelerator: safeLabel(input.accelerator, 100), provider: safeLabel(input.provider, 100), acceleratorCount, batchSize, weightPrecisionBits, kvPrecisionBits },
  };
}

/** Redacts to a strict metadata allowlist; request/response bodies and unknown keys never pass through. */
export function exportRedactedInferenceRecords(records: readonly PhysicalInferenceRecord[]): string {
  return JSON.stringify({ schema: "cmm-physical-inferences-v1", records: records.map((r) => ({
    inferenceId: r.inferenceId, timestamp: r.timestamp, model: r.model, modelVersion: r.modelVersion,
    processedInputTokens: r.processedInputTokens, cacheReadTokens: r.cacheReadTokens,
    cacheWriteTokens: r.cacheWriteTokens, outputTokens: r.outputTokens,
    outputVisibleTokens: r.outputVisibleTokens, outputReasoningTokens: r.outputReasoningTokens, latencyMs: r.latencyMs, architecture: r.architecture,
    region: r.infrastructure.region, accelerator: r.infrastructure.accelerator, provider: r.infrastructure.provider,
    acceleratorCount: r.infrastructure.acceleratorCount, batchSize: r.infrastructure.batchSize,
    weightPrecisionBits: r.infrastructure.weightPrecisionBits, kvPrecisionBits: r.infrastructure.kvPrecisionBits,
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
    const configuration = resolveHybridModelConfiguration(record.model, record.modelVersion, record.architecture);
    return configuration ? [{ record, ...configuration, split: record.split }] : [];
  });
  const memoryCapacityAssessments = records.map((record) => {
    const model = resolveHybridModelParameters(record.model);
    const configuration = resolveHybridModelConfiguration(record.model, record.modelVersion, record.architecture);
    const assessment = model && configuration && !hasKvPrecisionConflict(record, configuration) ? assessReferenceBatchMemory({ model, architecture: configuration.architecture,
      processedInputTokens: record.processedInputTokens, cacheReadTokens: record.cacheReadTokens,
      outputTokens: record.outputTokens, kvPrecisionBits: resolveImportedKvPrecision(record, configuration.architecture) }) : null;
    return { inferenceId: record.inferenceId, status: assessment?.status ?? "INDETERMINATE" as const,
      kvCacheBytesAtReferenceBatch: assessment?.kvCacheBytesAtReferenceBatch ?? null };
  });
  const energyRows: { inferenceId: string; estimate: CacheGpuEstimate | null; reason?: string }[] = [];
  for (const { record, model, architecture, split } of usable) {
    if (hasKvPrecisionConflict(record, { model, architecture })) {
      energyRows.push({ inferenceId: record.inferenceId, estimate: null, reason: "KV_PRECISION_CONFLICTS_WITH_DOCUMENTED_CONFIGURATION" });
      continue;
    }
    try {
      energyRows.push({ inferenceId: record.inferenceId, estimate: estimateCacheGpuEnergy({
        split, requests: 1, assumedContext: 68_000, model, architecture, measuredLatencyMs: record.latencyMs,
        requestContextTokens: [split.processed + split.read], requestOutputTokens: [split.output],
        batchSize: record.infrastructure.batchSize ?? undefined,
        kvPrecisionBits: resolveImportedKvPrecision(record, architecture) ?? undefined,
        importedAccelerator: record.infrastructure.accelerator,
      }) });
    } catch (error) {
      if (!(error instanceof Error)) throw error;
      if (error.message === "CONTEXT_EXCEEDS_MODEL_LIMIT" || error.message === "MODEL_INPUT_LIMIT_EXCEEDED"
        || error.message === "MODEL_OUTPUT_LIMIT_EXCEEDED" || error.message === "KV_PRECISION_CONFLICTS_WITH_DOCUMENTED_CONFIGURATION") {
        energyRows.push({ inferenceId: record.inferenceId, estimate: null, reason: error.message });
        continue;
      }
      throw error;
    }
  }
  const memoryCapacity: MemoryCapacitySummary = { checkedInferences: memoryCapacityAssessments.length,
    fitsWeightOnlyReference: memoryCapacityAssessments.filter(item => item.status === "COMPATIBLE").length,
    exceedsWeightOnlyReference: memoryCapacityAssessments.filter(item => item.status === "EXCEEDS").length,
    indeterminateWeightOnlyReference: memoryCapacityAssessments.filter(item => item.status === "INDETERMINATE").length,
    maxKvCacheBytesAtReferenceBatch: (() => {
      const available = memoryCapacityAssessments.map(item => item.kvCacheBytesAtReferenceBatch).filter((value): value is number => value !== null);
      return available.length ? Math.max(...available) : null;
    })() };
  const qualifications = new Set<PhysicalInferenceReport["qualifications"][number]>();
  if (records.some(record => record.split === null)) qualifications.add("INCOMPLETE_COUNTERS");
  if (records.some(record => record.split !== null && resolveHybridModelParameters(record.model) === null)) qualifications.add("UNRESOLVED_ARCHITECTURE");
  if (records.some(record => record.split !== null && resolveHybridModelParameters(record.model) !== null
    && !resolveHybridModelConfiguration(record.model, record.modelVersion, record.architecture))) qualifications.add("UNRESOLVED_ARCHITECTURE");
  if (records.some(record => hasKvPrecisionConflict(record))) qualifications.add("KV_PRECISION_CONFLICTS_WITH_CONFIGURATION");
  if (records.some(record => {
    const configuration = resolveHybridModelConfiguration(record.model, record.modelVersion, record.architecture);
    return configuration !== null && !hasKvPrecisionConflict(record, configuration) && resolveImportedKvPrecision(record, configuration.architecture) === null;
  })) qualifications.add("KV_PRECISION_REFERENCE_ASSUMPTION");
  if (records.some(record => hasNonTransposableDocumentedProjection(record.model, record.modelVersion))) qualifications.add("UNSUPPORTED_REFERENCE_ATTENTION_GEOMETRY");
  if (records.some(importContradictsCanonicalGeometry)) qualifications.add("IMPORT_CONTRADICTS_CANONICAL_ARCHITECTURE");
  if (records.some(record => { const model = findAiModel(record.model); return Boolean(record.split && record.modelVersion && model && model.version !== record.modelVersion); })) qualifications.add("MODEL_VERSION_MISMATCH");
  if (records.some(record => record.architecture && !supportedAttention(record.architecture.attentionMechanism))) qualifications.add("UNSUPPORTED_ATTENTION_ARCHITECTURE");
  if (records.some(record => {
    const catalogued = findAiModel(record.model)?.architecture.documentedConfiguration;
    if (catalogued && !supportedAttention(catalogued.attention)) return true;
    if (!record.split) return false;
    const reference = findAiModelArchitectureReference(record.model);
    return (reference?.evidence === "EXTERNAL_DOCUMENTED" || reference?.evidence === "EXTERNAL_DOCUMENTED_ASYMMETRIC") && Boolean(reference.configuration)
      && !supportedAttention(reference.configuration!.attention);
  })) qualifications.add("UNSUPPORTED_ATTENTION_ARCHITECTURE");
  if (records.some((record) => resolveHybridModelConfiguration(record.model, record.modelVersion, record.architecture)
    ?.architecture.qualification === "IMPORTED_METADATA_UNVERIFIED")) qualifications.add("IMPORTED_ARCHITECTURE_UNVERIFIED");
  if (records.some(record => record.cacheReadTokens !== null && record.cacheReadTokens > 0 && record.outputTokens === 0)) qualifications.add("CACHE_ONLY_UNMODELED");
  const hardwareCapacityAssessments = records.map(assessHardwareCapacity).filter((assessment): assessment is NonNullable<typeof assessment> => assessment !== null);
  if (hardwareCapacityAssessments.some((assessment) => assessment.status === "EXCEEDS_PHYSICAL_CAPACITY")) qualifications.add("HARDWARE_CAPACITY_EXCEEDS_PROFILE");
  if (hardwareCapacityAssessments.some((assessment) => assessment.status === "INDETERMINATE")) qualifications.add("HARDWARE_CAPACITY_UNVERIFIED");
  if (memoryCapacity.exceedsWeightOnlyReference > 0) qualifications.add("KV_CAPACITY_EXCEEDS_WEIGHT_ONLY_REFERENCE");
  if (memoryCapacity.indeterminateWeightOnlyReference > 0) qualifications.add("KV_CAPACITY_INDETERMINATE");
  if (energyRows.some(row => row.estimate === null && row.reason !== "KV_PRECISION_CONFLICTS_WITH_DOCUMENTED_CONFIGURATION")) qualifications.add("OUTSIDE_CONTEXT_VALIDATION");
  if (energyRows.some(row => row.reason === "KV_PRECISION_CONFLICTS_WITH_DOCUMENTED_CONFIGURATION")) qualifications.add("KV_PRECISION_CONFLICTS_WITH_CONFIGURATION");
  const calculatedEnergyRows = energyRows.flatMap((row): CacheGpuEstimate[] => row.estimate === null ? [] : [row.estimate]);
  for (const row of calculatedEnergyRows) {
    if (row.outsideCalibrationRange) qualifications.add("OUTSIDE_CALIBRATION_RANGE");
    if (row.extrapolations.contextLength) qualifications.add("OUTSIDE_CONTEXT_VALIDATION");
    if (row.extrapolations.architecture) qualifications.add("REFERENCE_SHAPE_ASSUMPTION");
    if (row.extrapolations.hardware) qualifications.add("REFERENCE_GH200_SUBSTITUTION");
    if (row.contextQualification === "HYPOTHETICAL_REQUEST_COUNT") qualifications.add("HYPOTHETICAL_REQUEST_COUNT");
    if (row.contextQualification === "UNIFORM_AGGREGATE_PROXY") qualifications.add("UNIFORM_AGGREGATE_PROXY");
  }
  const empty: CacheHybridComponents = { prefillComputeJ: 0, prefillAttentionComputeJ: 0, generationComputeJ: 0,
    generationAttentionComputeJ: 0, kvReadsJ: 0, kvWritesJ: 0, parameterAccessJ: 0, serverJ: 0 };
  const energy = calculatedEnergyRows.length === 0 ? null : (() => {
    const components = calculatedEnergyRows.reduce((sum, row) => {
      for (const key of Object.keys(empty) as (keyof CacheHybridComponents)[]) sum[key] += row[key];
      return sum;
    }, { ...empty });
    const gpuJ = calculatedEnergyRows.reduce((sum, row) => sum + row.gpuJ, 0);
    const projection = projectCacheEnergy(gpuJ, components.serverJ, CACHE_ENERGY_REFERENCE.defaultPue);
    if (projection.facilityEnergyKwh === null) return null;
    return { ...components, gpuJ, itJ: gpuJ + components.serverJ,
      facilityJ: projection.facilityEnergyKwh * 3_600_000,
      memoryCapacity,
      importedAccelerators: [...new Set(usable.map(({ record }) => record.infrastructure.accelerator).filter((value): value is string => value !== null))].sort() };
  })();
  const total = records.length + conflicts.size + aggregateEstimatedCount;
  const individuallyCovered = calculatedEnergyRows.length;
  const nonCalculable = records.length - individuallyCovered + conflicts.size;
  const nonCalculableShare = total === 0 ? 0 : nonCalculable / total;
  const energyStatus = energy === null ? "NA" : nonCalculable === 0 && aggregateEstimatedCount === 0 ? "COMPLETE" : "PARTIAL";
  if (energyStatus === "COMPLETE") qualifications.add("COMPLETE_RESULT");
  if (energyStatus === "PARTIAL") qualifications.add("PARTIAL_RESULT");
  return { records, duplicatesIgnored, conflictingIds: [...conflicts].sort(), unknownModelCount: records.filter((r) => r.model === null).length,
    unresolvedArchitectureCount: records.filter((r) => r.split !== null && !resolveHybridModelConfiguration(r.model, r.modelVersion, r.architecture)).length,
    individualShare: total === 0 ? 0 : individuallyCovered / total,
    aggregateEstimatedShare: total === 0 ? 0 : aggregateEstimatedCount / total, memoryCapacityAssessments, memoryCapacity,
    nonCalculableShare, energyStatus, energy, hardwareCapacityAssessments, qualifications: [...qualifications] };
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
    return { inferenceId: r.inferenceId, timestamp: typeof r.timestamp === "string" ? r.timestamp : null, model: safeLabel(r.model), modelVersion: safeLabel(r.modelVersion, 100), architecture: r.architecture,
      processedInputTokens: safeCount(r.processedInputTokens), cacheReadTokens: safeCount(r.cacheReadTokens), outputTokens: safeCount(r.outputTokens),
      cacheWriteTokens: safeCount(r.cacheWriteTokens), outputVisibleTokens: safeCount(r.outputVisibleTokens), outputReasoningTokens: safeCount(r.outputReasoningTokens),
      latencyMs: r.latencyMs === null || r.latencyMs === undefined ? null : typeof r.latencyMs === "number" ? r.latencyMs : NaN, region: safeLabel(r.region, 80),
      accelerator: safeLabel(r.accelerator, 100), provider: safeLabel(r.provider, 100),
      acceleratorCount: optionalPositiveInteger(r.acceleratorCount, "INVALID_ACCELERATOR_COUNT"),
      batchSize: optionalPositiveInteger(r.batchSize, "INVALID_BATCH_SIZE"),
      weightPrecisionBits: r.weightPrecisionBits === null || r.weightPrecisionBits === undefined ? null : optionalPositiveInteger(r.weightPrecisionBits, "INVALID_WEIGHT_PRECISION"),
      kvPrecisionBits: r.kvPrecisionBits === null || r.kvPrecisionBits === undefined ? null : optionalPositiveInteger(r.kvPrecisionBits, "INVALID_KV_PRECISION") };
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
      latencyMs: getTraceLatency(candidate, derivedLatency),
      provider: safeLabel(candidate.provider_name, 100), region: safeLabel(candidate.region, 80), accelerator: safeLabel(candidate.accelerator, 100),
      ...getTraceHardwareMetadata(candidate), architecture: candidate.architecture,
    });
    if (rows.length > 20_000) throw new Error("TOO_MANY_INFERENCE_RECORDS");
  }
  return rows;
}

function getTraceLatency(candidate: Record<string, unknown>, derivedLatency: number | null): number | null {
  return candidate.latency_ms === undefined || candidate.latency_ms === null ? derivedLatency : safeCount(candidate.latency_ms);
}

function getTraceHardwareMetadata(candidate: Record<string, unknown>) {
  const read = (field: string, error: string) => candidate[field] === null || candidate[field] === undefined
    ? null : optionalPositiveInteger(candidate[field], error);
  return { acceleratorCount: read("accelerator_count", "INVALID_ACCELERATOR_COUNT"),
    batchSize: read("batch_size", "INVALID_BATCH_SIZE"),
    weightPrecisionBits: read("weight_precision_bits", "INVALID_WEIGHT_PRECISION"),
    kvPrecisionBits: read("kv_precision_bits", "INVALID_KV_PRECISION") };
}
