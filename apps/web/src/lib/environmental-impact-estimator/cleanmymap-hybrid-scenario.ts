import { resolveEcologitsReferenceIdentity } from "./ecologits-model-reference";
import { CACHE_ENERGY_REFERENCE, CONTEXT_SENSITIVITIES, deriveHybridArchitecture, emptyCacheComponents, estimateCacheGpuEnergy, type CacheGpuEstimate, type HybridArchitecture, type HybridModelParameters } from "./cleanmymap-cache-energy";
import { projectRegionalCacheEnergy, type CacheInfrastructure } from "./cleanmymap-cache-regional";
import { resolveHybridModelConfiguration } from "./cleanmymap-request-usage";
import { findAiModelArchitectureReference, listAiModelSelections } from "./model-catalog";
import { findAiModelContextLimits } from "./ai-model-context-limits";
import { resolveApplicationContextLimits, type AiApplicationId } from "./ai-application-context";
import type { TokenSplit } from "./cleanmymap-token-split";

export const AGENTIC_CONTEXT_SCENARIOS = CONTEXT_SENSITIVITIES;
export const HYBRID_BATCH_SCENARIOS = [4, 16, 64] as const;
export const HYBRID_PUE_SCENARIOS = [1.1, 1.2, 1.4] as const;
export const HYBRID_KV_PRECISION_SCENARIOS = [8, 16] as const;

export type HybridScenarioGroup = Readonly<{
  split: TokenSplit;
  requests: number | null;
  model: string | null;
  application?: AiApplicationId;
  /** Observed prompt token length for each request; output can stay aggregate. */
  requestContextTokens?: readonly number[];
  requestOutputTokens?: readonly number[];
  contextDistribution?: readonly Readonly<{ inputTokens: number; outputTokens: number | null; requests: number }>[];
}>;
type Bound = Readonly<{ model: HybridModelParameters; architecture: HybridArchitecture; usesReferenceShape: boolean }>;
type RowEstimate = CacheGpuEstimate & Readonly<{ groupIndex: number; modelId: string }>;
const ALLOWED_PROPRIETARY_REFERENCE_WARNINGS = new Set(["model-arch-not-released", "model-arch-multimodal"]);

function numericBounds(value: number | { min: number; max: number } | null): readonly [number, number] | null {
  if (typeof value === "number" && Number.isFinite(value) && value > 0) return [value, value];
  if (typeof value === "object" && value !== null && Number.isFinite(value.min) && Number.isFinite(value.max)
    && value.min > 0 && value.max >= value.min) return [value.min, value.max];
  return null;
}

type ProprietaryReferenceEligibility = Readonly<{
  eligible: boolean;
  active: readonly [number, number] | null;
  total: readonly [number, number] | null;
  warningCodes: readonly string[];
  limitations: readonly string[];
}>;

/** One policy for selector, calculation and result qualification. EcoLogits warnings stay visible. */
function proprietaryReferenceEligibility(modelName: string | null): ProprietaryReferenceEligibility {
  const unavailable = { eligible: false, active: null, total: null, warningCodes: [], limitations: [] } as const;
  if (!modelName || resolveHybridModelConfiguration(modelName, null)) return unavailable;
  const reference = findAiModelArchitectureReference(modelName);
  if (reference?.evidence !== "ECOLOGITS_REFERENCE" || reference.ecologitsReference?.exactVersion !== true) return unavailable;
  const resolved = resolveEcologitsReferenceIdentity(reference.ecologitsReference);
  if (resolved.status !== "RANGE_OR_WARNING") return unavailable;
  const { warningCodes } = resolved.architecture;
  const active = numericBounds(resolved.architecture.activeParametersBillion);
  const total = numericBounds(resolved.architecture.totalParametersBillion);
  const parametersValid = !!active && !!total && total[0] >= active[0] && total[1] >= active[1];
  const warningsQualified = warningCodes.includes("model-arch-not-released")
    && warningCodes.every(code => ALLOWED_PROPRIETARY_REFERENCE_WARNINGS.has(code));
  return { eligible: warningsQualified && parametersValid, active, total, warningCodes,
    limitations: resolved.provenance.limitations };
}

export function requiresProprietaryReferenceShape(modelName: string | null): boolean {
  return proprietaryReferenceEligibility(modelName).eligible;
}

function modelBounds(modelName: string | null, allowReferenceShape: boolean): readonly [Bound, Bound] | null {
  if (!modelName) return null;
  const documented = resolveHybridModelConfiguration(modelName, null);
  if (documented) {
    const bound = { model: documented.model, architecture: documented.architecture, usesReferenceShape: false };
    return [bound, bound];
  }
  if (!allowReferenceShape) return null;
  const eligibility = proprietaryReferenceEligibility(modelName);
  const { active, total } = eligibility;
  if (!eligibility.eligible || !active || !total) return null;
  const makeBound = (index: 0 | 1): Bound => {
    const activeParameters = active[index] * 1e9;
    return { model: { activeParameters, totalParameters: total[index] * 1e9 },
      architecture: deriveHybridArchitecture(activeParameters), usesReferenceShape: true };
  };
  const low = makeBound(0);
  const high = makeBound(1);
  return [low, high];
}

export function listHybridScenarioModelOptions(): readonly Readonly<{ id: string; name: string; requiresReferenceShape: boolean; warningCodes: readonly string[] }>[] {
  const options: Array<{ id: string; name: string; requiresReferenceShape: boolean; warningCodes: readonly string[] }> = [];
  for (const { id, name } of listAiModelSelections()) {
    if (resolveHybridModelConfiguration(id, null)) { options.push({ id, name, requiresReferenceShape: false, warningCodes: [] }); continue; }
    const eligibility = proprietaryReferenceEligibility(id);
    if (eligibility.eligible) options.push({ id, name, requiresReferenceShape: true, warningCodes: eligibility.warningCodes });
  }
  return options;
}

function runBound(
  groups: readonly HybridScenarioGroup[], boundIndex: 0 | 1, options: {
    contextTokens: number; contextFillRatio: number | null; batchSize: number; kvPrecisionBits: number; infra: CacheInfrastructure; allowReferenceShape: boolean;
  },
): { rows: readonly RowEstimate[]; evaluated: readonly RowEstimate[]; reasons: readonly string[]; memoryFailures: readonly number[] } {
  const rows: RowEstimate[] = [];
  const evaluated: RowEstimate[] = [];
  const reasons = new Set<string>();
  const memoryFailures: number[] = [];
  for (const [groupIndex, group] of groups.entries()) {
    if (group.split.read > 0 && group.split.output === 0) { reasons.add("CACHE_ONLY_WITHOUT_GENERATION"); continue; }
    const bounds = modelBounds(group.model, options.allowReferenceShape);
    const rawBound = bounds?.[boundIndex];
    const modelLimits = findAiModelContextLimits(group.model);
    const appId = group.application ?? "api";
    const { override: appOverride } = resolveApplicationContextLimits(group.model ?? "", appId);
    const modelWindowAllowed = appId === "api" && modelLimits?.scope !== "PROVIDER_DEPLOYMENT";
    const effectiveWindow = appOverride?.contextWindowTokens ?? (modelWindowAllowed ? modelLimits?.contextWindowTokens ?? null : null);
    const bound = rawBound ? { ...rawBound, architecture: { ...rawBound.architecture,
      contextLengthTokens: effectiveWindow,
      maxInputTokens: appOverride?.maxInputTokens ?? (modelWindowAllowed ? modelLimits?.maxInputTokens ?? null : null),
      maxOutputTokens: appOverride?.maxOutputTokens ?? (modelWindowAllowed ? modelLimits?.maxOutputTokens ?? null : null),
    } } : null;
    if (!bound) { reasons.add("MODEL_OR_ARCHITECTURE_UNAVAILABLE"); continue; }
    if (options.contextFillRatio !== null && effectiveWindow === null) { reasons.add("CONTEXT_WINDOW_UNAVAILABLE"); continue; }
    const groupRequests = group.requests ?? group.requestContextTokens?.length
      ?? group.contextDistribution?.reduce((sum, bin) => sum + bin.requests, 0) ?? null;
    const assumedContext = options.contextFillRatio !== null && effectiveWindow !== null
      ? Math.max(1, Math.floor(effectiveWindow * options.contextFillRatio)) : options.contextTokens;
    try {
      const estimate = estimateCacheGpuEnergy({ ...group, requests: groupRequests, ...bound, assumedContext,
        batchSize: options.batchSize, kvPrecisionBits: bound.architecture.kvPrecisionBits ?? options.kvPrecisionBits,
        importedAccelerator: CACHE_ENERGY_REFERENCE.referenceAccelerator });
      const row = { ...estimate, groupIndex, modelId: group.model ?? "unknown" };
      evaluated.push(row);
      if (!estimate.memoryCapacity.scenarioBatchFits) {
        reasons.add("MEMORY_CAPACITY_EXCEEDED"); memoryFailures.push(groupIndex); continue;
      }
      rows.push(row);
    } catch (error) {
      const reason = error instanceof Error ? error.message : "SCENARIO_UNAVAILABLE";
      reasons.add(reason);
    }
  }
  return { rows, evaluated, reasons: [...reasons], memoryFailures };
}

function sumRows(rows: readonly RowEstimate[], infra: CacheInfrastructure) {
  const components = rows.reduce((sum, row) => {
    for (const key of Object.keys(sum) as (keyof typeof sum)[]) sum[key] += row[key];
    return sum;
  }, { ...emptyCacheComponents() });
  const gpuJ = rows.reduce((sum, row) => sum + row.gpuJ, 0);
  const physical = projectRegionalCacheEnergy(gpuJ, components.serverJ, infra);
  return { ...components, gpuJ, physical, rows };
}

export const geometricMeanEnergyBounds = (low: number | null, high: number | null): number | null =>
  low === null || high === null ? null : Math.sqrt(low * high);

export function estimateCleanMyMapHybridScenario(input: {
  groups: readonly HybridScenarioGroup[];
  contextTokens: number;
  batchSize: number;
  kvPrecisionBits: number;
  infrastructure: CacheInfrastructure;
  allowAgenticContextHypothesis: boolean;
  allowProprietaryReferenceShape: boolean;
  contextFillRatio?: number | null;
}) {
  if (input.contextFillRatio != null && (!Number.isFinite(input.contextFillRatio) || input.contextFillRatio <= 0 || input.contextFillRatio > 1)) throw new Error("INVALID_CONTEXT_FILL_RATIO");
  const resolvedRequests = (group: HybridScenarioGroup) => group.requests ?? group.requestContextTokens?.length
    ?? group.contextDistribution?.reduce((sum, bin) => sum + bin.requests, 0) ?? null;
  const hasUnknownRequestCount = input.groups.some(group => resolvedRequests(group) === null);
  const contextNotQualified = hasUnknownRequestCount && !input.allowAgenticContextHypothesis;
  const groups = input.groups.filter(group => resolvedRequests(group) !== null || input.allowAgenticContextHypothesis);
  const options = { contextTokens: input.contextTokens, contextFillRatio: input.contextFillRatio ?? null, batchSize: input.batchSize, kvPrecisionBits: input.kvPrecisionBits,
    infra: input.infrastructure, allowReferenceShape: input.allowProprietaryReferenceShape };
  const lowRows = runBound(groups, 0, options);
  const highRows = runBound(groups, 1, options);
  const rowsCount = input.groups.length;
  const lowByGroup = new Map(lowRows.rows.map(row => [row.groupIndex, row]));
  const highByGroup = new Map(highRows.rows.map(row => [row.groupIndex, row]));
  const candidateIndices = new Set([...lowByGroup.keys(), ...highByGroup.keys(), ...lowRows.memoryFailures, ...highRows.memoryFailures]);
  const calculableIndices = [...candidateIndices].filter(index => lowByGroup.has(index) && highByGroup.has(index));
  const selectedLow = calculableIndices.map(index => lowByGroup.get(index)!);
  const selectedHigh = calculableIndices.map(index => highByGroup.get(index)!);
  const low = sumRows(selectedLow, input.infrastructure);
  const high = sumRows(selectedHigh, input.infrastructure);
  const calculableCount = calculableIndices.length;
  const skippedCount = rowsCount - calculableCount;
  const status = calculableCount === 0 ? "NA" : skippedCount > 0 ? "PARTIAL" : "COMPLETE";
  const center = {
    gpuJ: geometricMeanEnergyBounds(low.gpuJ, high.gpuJ),
    serverJ: geometricMeanEnergyBounds(low.serverJ, high.serverJ),
    itKwh: geometricMeanEnergyBounds(low.physical.itEnergyKwh, high.physical.itEnergyKwh),
    siteKwh: geometricMeanEnergyBounds(low.physical.facilityEnergyKwh, high.physical.facilityEnergyKwh),
    franceKgCo2e: geometricMeanEnergyBounds(low.physical.franceKgCo2e, high.physical.franceKgCo2e),
    usaKgCo2e: geometricMeanEnergyBounds(low.physical.usaKgCo2e, high.physical.usaKgCo2e),
    operationalKgCo2e: geometricMeanEnergyBounds(low.physical.operationalKgCo2e, high.physical.operationalKgCo2e),
    directWaterLiters: geometricMeanEnergyBounds(low.physical.directWaterLiters, high.physical.directWaterLiters),
    indirectWaterLiters: geometricMeanEnergyBounds(low.physical.indirectWaterLiters, high.physical.indirectWaterLiters),
  };
  const evaluatedByGroup = new Map<number, RowEstimate>();
  for (const row of [...lowRows.evaluated, ...highRows.evaluated]) evaluatedByGroup.set(row.groupIndex, row);
  const memoryChecked = [...candidateIndices].filter(index => evaluatedByGroup.has(index)).length;
  const memoryFits = [...candidateIndices].filter(index => {
    const endpoints = [...lowRows.evaluated, ...highRows.evaluated].filter(row => row.groupIndex === index);
    return endpoints.length === 2 && endpoints.every(row => row.memoryCapacity.scenarioBatchFits);
  }).length;
  const includedRows = [...selectedLow, ...selectedHigh];
  const referenceShapesUsed = includedRows.some(row => row.architecture.qualification === "EXPLICIT_LLAMA_REFERENCE_SHAPE");
  const proprietaryReferences = [...new Set(includedRows.filter(row => row.architecture.qualification === "EXPLICIT_LLAMA_REFERENCE_SHAPE").map(row => row.modelId))]
    .map(modelId => ({ modelId, ...proprietaryReferenceEligibility(modelId) }));
  const kvPrecisionAssumed = input.groups.some(group => {
    const bounds = modelBounds(group.model, input.allowProprietaryReferenceShape);
    return !bounds || bounds[0].architecture.kvPrecisionBits == null;
  });
  const kvPrecisionBitsUsed = [...new Set(input.groups.flatMap(group => {
    const bounds = modelBounds(group.model, input.allowProprietaryReferenceShape);
    return bounds ? [bounds[0].architecture.kvPrecisionBits ?? input.kvPrecisionBits] : [];
  }))];
  return { status, low, high, center, rowsCount, calculableCount, skippedCount, contextNotQualified,
    reasons: [...new Set([...lowRows.reasons, ...highRows.reasons, ...(contextNotQualified ? ["CONTEXT_DISTRIBUTION_NOT_DECLARED"] : [])])],
    usesReferenceShape: referenceShapesUsed,
    proprietaryReferenceWarnings: proprietaryReferences.flatMap(reference => reference.warningCodes.map(code => ({ modelId: reference.modelId, code }))),
    proprietaryReferenceLimitations: proprietaryReferences.flatMap(reference => reference.limitations),
    proprietaryReferenceTextOnly: referenceShapesUsed,
    usesArchitecturalRange: low.rows.some((row, index) => row.parameters.activeParameters !== high.rows[index]?.parameters.activeParameters
      || row.parameters.totalParameters !== high.rows[index]?.parameters.totalParameters),
    assumedContextTokens: hasUnknownRequestCount && input.allowAgenticContextHypothesis && input.contextFillRatio == null ? input.contextTokens : null,
    assumedBatchSize: input.batchSize, assumedKvPrecisionBits: kvPrecisionAssumed ? input.kvPrecisionBits : null,
    kvPrecisionAssumed, kvPrecisionBitsUsed,
    extrapolations: {
      size: [...low.rows, ...high.rows].some(row => row.extrapolations.parameterSize),
      context: [...low.rows, ...high.rows].some(row => row.extrapolations.contextLength),
      architecture: [...low.rows, ...high.rows].some(row => row.extrapolations.architecture),
      hardware: [...low.rows, ...high.rows].some(row => row.extrapolations.hardware),
    },
    memory: { fitsAtScenarioBatch: memoryFits,
      checked: memoryChecked,
      maxKvBytes: Math.max(0, ...[...lowRows.evaluated, ...highRows.evaluated].map(row => row.memoryCapacity.kvCacheBytesAtScenarioBatch)),
      batchSize: input.batchSize, kvPrecisionBits: kvPrecisionBitsUsed },
    requestCount: low.rows.reduce((sum, row) => sum + row.requests, 0),
    contextFillRatio: hasUnknownRequestCount && input.allowAgenticContextHypothesis ? input.contextFillRatio ?? null : null,
    contextLimitSources: [...new Map(input.groups.flatMap(group => {
      const context = findAiModelContextLimits(group.model);
      const app = resolveApplicationContextLimits(group.model ?? "", group.application ?? "api");
      const canUseModelWindow = (group.application ?? "api") === "api" && context?.scope !== "PROVIDER_DEPLOYMENT";
      const source = app.override?.source ?? context?.source ?? null;
      if (!source) return [];
      return [[`${group.model}:${group.application ?? "api"}`, { modelId: group.model, application: group.application ?? "api",
        modelVersion: app.override?.modelVersion ?? context?.modelVersion ?? null,
        scope: app.override ? "APPLICATION_OVERRIDE" : context?.scope ?? "UNAVAILABLE",
        applied: Boolean(app.override || (canUseModelWindow && context)),
        contextWindowTokens: app.override?.contextWindowTokens ?? (canUseModelWindow ? context?.contextWindowTokens ?? null : null),
        documentedContextWindowTokens: app.override?.contextWindowTokens ?? context?.contextWindowTokens ?? null,
        maxInputTokens: app.override?.maxInputTokens ?? (canUseModelWindow ? context?.maxInputTokens ?? null : null),
        maxOutputTokens: app.override?.maxOutputTokens ?? (canUseModelWindow ? context?.maxOutputTokens ?? null : null),
        source, sourceVersion: app.override?.sourceVersion ?? context?.sourceVersion ?? "unknown",
        reviewedOn: context?.reviewedOn ?? "2026-12-14", applicationBehavior: app.policy?.behavior ?? "" }]];
    })).values()],
    contextUsageQualification: [...new Set([...low.rows, ...high.rows].map(row => row.contextQualification))],
    uniformDistribution: [...low.rows, ...high.rows].some(row => row.contextQualification === "UNIFORM_AGGREGATE_PROXY"),
    hypotheticalRequestCount: [...low.rows, ...high.rows].some(row => row.contextQualification === "HYPOTHETICAL_REQUEST_COUNT"),
  } as const;
}
