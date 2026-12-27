import {
  CIGARETTE_BUTTS_MASS_CONVERSION_VERSION,
  computeButtsCount,
  estimateButtsWeightKg,
  isCigaretteButtsMassConversionVersion,
} from "@/lib/impact/impact-terrain-2026";
import type { ActionMegotsCondition } from "@/lib/actions/types";
import {
  aggregateCigaretteButtsLots,
  calculateCigaretteButtsLot,
  calculateCigaretteButtsLotsTotalCount,
  estimateCigaretteButtsVolumeLiters,
  CIGARETTE_BUTTS_LOT_SOURCES,
  CIGARETTE_BUTTS_PER_VOLUME_LITER,
  CIGARETTE_BUTTS_PER_VOLUME_LITER_V1,
  CIGARETTE_BUTTS_PER_VOLUME_LITER_V2,
  CIGARETTE_BUTTS_PROVENANCES,
  CIGARETTE_BUTTS_VOLUME_CONVERSION_VERSION,
  CIGARETTE_BUTTS_VOLUME_CONVERSION_VERSION_V1,
  CIGARETTE_BUTTS_VOLUME_CONVERSION_VERSION_V2,
  CigaretteButtsLotsTotalLimitError,
  getCigaretteButtsLotsTotalLimitMessage,
  getCigaretteButtsVolumeFactor,
  isCigaretteButtsVolumeConversionVersion,
  MAX_CIGARETTE_BUTTS_COUNT,
  MAX_CIGARETTE_BUTTS_LOTS,
  projectCurrentCigaretteButts,
  isCigaretteButtsLotResultStructurallyValid,
  resolveCigaretteButtsLotsMassProvenance,
  resolveCigaretteButtsLotSnapshotStatus,
  resolveLotRecalculationStatus,
  type ActionCigaretteButtsMeasurements,
  type CigaretteButtsInputSource,
  type CigaretteButtsLotInput,
  type CigaretteButtsLotSource,
  type CigaretteButtsMeasurementInput,
  type CigaretteButtsProvenance,
  type CigaretteButtsRecalculationStatus,
  type RawCigaretteButtsMeasurementInput,
} from "./cigarette-butts-engine";
import {
  normalizeClearedCigaretteButtsMeasurements,
  type MeasurementClearFlags,
} from "./cigarette-butts-clearing";
import {
  canonicalInputSource,
  inferExplicitMeasurementFields,
  isScalarInputSource,
  normalizeCount,
  normalizeNullableNonNegative,
  readScalarSourceValue,
  resolveUserInputSource,
  sameMeasurementValue,
  toLotSource,
  type CigaretteButtsMeasurementField,
} from "./cigarette-butts-user-source";

export {
  aggregateCigaretteButtsLots,
  calculateCigaretteButtsLot,
  calculateCigaretteButtsLotsTotalCount,
  estimateCigaretteButtsVolumeLiters,
  CIGARETTE_BUTTS_LOT_SOURCES,
  CIGARETTE_BUTTS_PER_VOLUME_LITER,
  CIGARETTE_BUTTS_PER_VOLUME_LITER_V1,
  CIGARETTE_BUTTS_PER_VOLUME_LITER_V2,
  CIGARETTE_BUTTS_PROVENANCES,
  CIGARETTE_BUTTS_VOLUME_CONVERSION_VERSION,
  CIGARETTE_BUTTS_VOLUME_CONVERSION_VERSION_V1,
  CIGARETTE_BUTTS_VOLUME_CONVERSION_VERSION_V2,
  CigaretteButtsLotsTotalLimitError,
  getCigaretteButtsLotsTotalLimitMessage,
  getCigaretteButtsVolumeFactor,
  isCigaretteButtsVolumeConversionVersion,
  MAX_CIGARETTE_BUTTS_COUNT,
  MAX_CIGARETTE_BUTTS_LOTS,
  projectCurrentCigaretteButts,
  resolveCigaretteButtsLotsMassProvenance,
  resolveCigaretteButtsLotSnapshotStatus,
};

export type {
  ActionCigaretteButtsMeasurements,
  CigaretteButtsInputSource,
  CigaretteButtsLotInput,
  CigaretteButtsLotSource,
  CigaretteButtsLotResult,
  CigaretteButtsLotsSummary,
  CigaretteButtsMeasurementInput,
  CigaretteButtsProvenance,
  CigaretteButtsRecalculationStatus,
  RawCigaretteButtsMeasurementInput,
} from "./cigarette-butts-engine";

/**
 * Calculates all scalar equivalents from the one source the user entered.
 * The lot engine remains the sole owner of mass/count conversions; volume is
 * the inverse of the same versioned volume proxy used by volume lots.
 */
export function calculateCigaretteButtsMeasurementFromSource(input: {
  source: CigaretteButtsLotSource;
  value: number;
  condition: ActionMegotsCondition;
  volumeConversionVersion?: string | null;
  massConversionVersion?: string | null;
}): ActionCigaretteButtsMeasurements {
  const result = calculateCigaretteButtsLot({
    id: "scalar-cigarette-butts",
    source: input.source,
    value: input.value,
    condition: input.condition,
  }, {
    volumeConversionVersion: input.volumeConversionVersion,
    massConversionVersion: input.massConversionVersion,
  });
  const volumeConversionVersion = input.volumeConversionVersion ??
    result.volumeConversionFormulaVersion ?? CIGARETTE_BUTTS_VOLUME_CONVERSION_VERSION;
  const volumeLiters = input.source === "volume_l"
    ? input.value
    : estimateCigaretteButtsVolumeLiters(result.count, volumeConversionVersion);
  return {
    cigaretteButtsCount: result.count,
    cigaretteButtsMassKg: result.massKg,
    cigaretteButtsVolumeLiters: volumeLiters,
    cigaretteButtsCondition: input.condition,
    cigaretteButtsCountProvenance: result.countProvenance,
    cigaretteButtsMassProvenance: result.massProvenance,
    cigaretteButtsVolumeProvenance: input.source === "volume_l" ? "measured" : "volume_converted",
    cigaretteButtsConversionFormulaVersion: result.massConversionFormulaVersion,
    cigaretteButtsInputSource: input.source,
    cigaretteButtsVolumeConversionFormulaVersion: volumeConversionVersion,
    cigaretteButtsRecalculationStatus: "recalculable",
  };
}

function resolveProvenance(
  value: CigaretteButtsProvenance | undefined,
  fallback: CigaretteButtsProvenance,
): CigaretteButtsProvenance {
  return value && CIGARETTE_BUTTS_PROVENANCES.includes(value) ? value : fallback;
}

function resolveCondition(
  value: ActionMegotsCondition | null | undefined,
): ActionMegotsCondition | null {
  return value === "propre" || value === "humide" || value === "mouille"
    ? value
    : null;
}

/**
 * Normalizes raw cigarette-butt measurements without replacing an explicit
 * value by a derived one. Missing count/mass derivation is opt-in so legacy
 * payloads cannot silently acquire a new measurement.
 */
export function normalizeCigaretteButtsMeasurements(
  input: CigaretteButtsMeasurementInput,
): ActionCigaretteButtsMeasurements {
  if (input.cigaretteButtsLots !== undefined && input.cigaretteButtsLots !== null) {
    return normalizeMeasurementsFromLots(input.cigaretteButtsLots, input, input);
  }

  let count = normalizeCount(input.cigaretteButtsCount);
  let massKg = normalizeNullableNonNegative(input.cigaretteButtsMassKg);
  const volumeLiters = normalizeNullableNonNegative(
    input.cigaretteButtsVolumeLiters,
  );
  const condition = resolveCondition(input.cigaretteButtsCondition);
  let countProvenance = resolveProvenance(
    input.cigaretteButtsCountProvenance,
    count === null ? "unknown" : "counted",
  );
  let massProvenance = resolveProvenance(
    input.cigaretteButtsMassProvenance,
    massKg === null ? "unknown" : "measured",
  );
  const volumeProvenance = resolveProvenance(
    input.cigaretteButtsVolumeProvenance,
    volumeLiters === null ? "unknown" : "measured",
  );
  let conversionFormulaVersion = input.cigaretteButtsConversionFormulaVersion ?? null;

  if (input.deriveMissingFromMassOrCount && condition) {
    if (count === null && massKg !== null) {
      count = computeButtsCount(massKg, condition);
      countProvenance = "weight_converted";
      conversionFormulaVersion = CIGARETTE_BUTTS_MASS_CONVERSION_VERSION;
    } else if (massKg === null && count !== null) {
      massKg = estimateButtsWeightKg(count, condition);
      massProvenance = "weight_converted";
      conversionFormulaVersion = CIGARETTE_BUTTS_MASS_CONVERSION_VERSION;
    }
  }

  const canonicalSource = canonicalInputSource(input.cigaretteButtsInputSource);
  return {
    cigaretteButtsCount: count,
    cigaretteButtsMassKg: massKg,
    cigaretteButtsVolumeLiters: volumeLiters,
    cigaretteButtsCondition: condition,
    cigaretteButtsCountProvenance: countProvenance,
    cigaretteButtsMassProvenance: massProvenance,
    cigaretteButtsVolumeProvenance: volumeProvenance,
    cigaretteButtsConversionFormulaVersion: conversionFormulaVersion,
    ...(canonicalSource !== undefined ? { cigaretteButtsInputSource: canonicalSource } : {}),
    ...(input.cigaretteButtsVolumeConversionFormulaVersion !== undefined
      ? { cigaretteButtsVolumeConversionFormulaVersion: input.cigaretteButtsVolumeConversionFormulaVersion }
      : {}),
    cigaretteButtsRecalculationStatus: resolveLegacyRecalculationStatus({
      count,
      massKg,
      volumeLiters,
      condition,
      countProvenance,
      massProvenance,
      conversionFormulaVersion,
    }),
  };
}

function normalizeMeasurementsFromLots(
  lots: CigaretteButtsLotInput[],
  persisted?: Pick<
    ActionCigaretteButtsMeasurements,
    "cigaretteButtsLotResults" | "cigaretteButtsLotsSummary"
  >,
  fallbackInput?: CigaretteButtsMeasurementInput,
): ActionCigaretteButtsMeasurements {
  const persistedSnapshot = isPersistedCigaretteButtsLotSnapshotForInputs(lots, persisted);
  if (!persistedSnapshot && hasPersistedLotSnapshot(persisted)) {
    return preserveUnrecalculableLotSnapshot(lots, persisted, fallbackInput ?? {});
  }
  const aggregated = persistedSnapshot
    ? {
        lots: lots.map((lot) => ({ ...lot, id: lot.id.trim() })),
        results: persisted.cigaretteButtsLotResults!,
        summary: persisted.cigaretteButtsLotsSummary!,
      }
    : aggregateCigaretteButtsLots(lots);
  const { summary } = aggregated;
  const hasLots = aggregated.lots.length > 0;
  const countProvenance = !hasLots
    ? "unknown"
    : summary.estimatedCount === 0
      ? "counted"
      : summary.countedCount === 0
        ? aggregated.results.every((result) => result.source === "volume_l")
          ? "volume_converted"
          : "weight_converted"
        : "estimated";
  const lotMassProvenance = !hasLots
    ? "unknown"
    : resolveCigaretteButtsLotsMassProvenance(aggregated.results);
  const massProvenance = lotMassProvenance === "estimated"
    ? "weight_converted"
    : lotMassProvenance;
  const formulaVersions = new Set(
    aggregated.results.flatMap((result) => [
      result.massConversionFormulaVersion,
      result.volumeConversionFormulaVersion,
    ]).filter((version): version is string => Boolean(version)),
  );
  const hasVolumeLot = aggregated.results.some(
    (result) => result.source === "volume_l",
  );
  return {
    cigaretteButtsCount: hasLots ? summary.totalCount : null,
    cigaretteButtsMassKg: hasLots ? summary.totalMassKg : null,
    cigaretteButtsVolumeLiters: hasVolumeLot
      ? summary.totalVolumeLiters
      : null,
    cigaretteButtsCondition: hasLots
      ? aggregated.results[0]?.condition ?? null
      : null,
    cigaretteButtsCountProvenance: countProvenance,
    cigaretteButtsMassProvenance: massProvenance,
    cigaretteButtsVolumeProvenance: hasVolumeLot
      ? "measured"
      : "unknown",
    cigaretteButtsConversionFormulaVersion:
      formulaVersions.size === 1 ? [...formulaVersions][0]! : null,
    cigaretteButtsRecalculationStatus: resolveLotRecalculationStatus(
      aggregated.results,
    ),
    cigaretteButtsLots: aggregated.lots,
    cigaretteButtsLotResults: aggregated.results,
    cigaretteButtsLotsSummary: summary,
  };
}

function resolveLegacyRecalculationStatus(params: {
  count: number | null;
  massKg: number | null;
  volumeLiters: number | null;
  condition: ActionMegotsCondition | null;
  countProvenance: CigaretteButtsProvenance;
  massProvenance: CigaretteButtsProvenance;
  conversionFormulaVersion: string | null;
}): CigaretteButtsRecalculationStatus {
  const hasSource =
    params.count !== null || params.massKg !== null || params.volumeLiters !== null;
  if (!hasSource) return "not_applicable";
  if (params.countProvenance === "counted" && params.massProvenance === "measured") {
    return "not_applicable";
  }
  const hasRecomputableDerivedValue =
    params.condition !== null &&
    isCigaretteButtsMassConversionVersion(params.conversionFormulaVersion) &&
    ((params.massProvenance === "measured" &&
      params.countProvenance === "weight_converted" &&
      params.massKg !== null) ||
      (params.countProvenance === "counted" &&
        params.massProvenance === "weight_converted" &&
        params.count !== null));
  return hasRecomputableDerivedValue ? "recalculable" : "not_recalculable";
}

export function isPersistedCigaretteButtsLotSnapshotForInputs(
  lots: CigaretteButtsLotInput[],
  persisted: Pick<
    ActionCigaretteButtsMeasurements,
    "cigaretteButtsLotResults" | "cigaretteButtsLotsSummary"
  > | undefined,
): persisted is Required<
  Pick<
    ActionCigaretteButtsMeasurements,
    "cigaretteButtsLotResults" | "cigaretteButtsLotsSummary"
  >
> {
  const results = persisted?.cigaretteButtsLotResults;
  const summary = persisted?.cigaretteButtsLotsSummary;
  if (!results || !summary || results.length !== lots.length) return false;
  if (!Number.isFinite(summary.totalCount) || summary.totalCount < 0) return false;
  if (summary.totalMassKg !== null &&
    (!Number.isFinite(summary.totalMassKg) || summary.totalMassKg < 0)) return false;
  if (!Number.isFinite(summary.measuredMassKg) || summary.measuredMassKg < 0) return false;
  if (summary.estimatedMassKg !== null &&
    (!Number.isFinite(summary.estimatedMassKg) || summary.estimatedMassKg < 0)) return false;
  return lots.every((lot, index) => {
    const result = results[index];
    if (!result) return false;
    return isCigaretteButtsLotResultStructurallyValid(lot, result);
  });
}

function hasPersistedLotSnapshot(
  persisted: Pick<
    ActionCigaretteButtsMeasurements,
    "cigaretteButtsLotResults" | "cigaretteButtsLotsSummary"
  > | undefined,
): boolean {
  return persisted?.cigaretteButtsLotResults !== undefined ||
    persisted?.cigaretteButtsLotsSummary !== undefined;
}

type HistoricalLotResults = NonNullable<ActionCigaretteButtsMeasurements["cigaretteButtsLotResults"]>;

function resolveHistoricalLotFormulaVersion(
  results: HistoricalLotResults,
  fallbackVersion: string | null | undefined,
): string | null {
  const versions = new Set(results.flatMap((result) => [
    result.massConversionFormulaVersion,
    result.volumeConversionFormulaVersion,
  ]).filter((version): version is string => Boolean(version)));
  if (versions.size !== 1) return fallbackVersion ?? null;
  return versions.values().next().value ?? fallbackVersion ?? null;
}

function resolveHistoricalLotCondition(
  results: HistoricalLotResults,
  lots: readonly CigaretteButtsLotInput[],
  fallback: CigaretteButtsMeasurementInput["cigaretteButtsCondition"],
): ActionMegotsCondition | null {
  return results[0]?.condition ?? lots[0]?.condition ?? resolveCondition(fallback);
}

function resolveHistoricalLotProvenance(
  lots: readonly CigaretteButtsLotInput[],
  results: HistoricalLotResults,
  massKg: number | null,
  fallback: CigaretteButtsMeasurementInput,
): Pick<ActionCigaretteButtsMeasurements,
  "cigaretteButtsCountProvenance" | "cigaretteButtsMassProvenance" | "cigaretteButtsVolumeProvenance" | "cigaretteButtsRecalculationStatus"
> {
  const hasOnlyCountLots = lots.length > 0 && lots.every((lot) => lot.source === "count");
  const hasVolumeLot = lots.some((lot) => lot.source === "volume_l");
  const hasDerivedLot = lots.some((lot) => lot.source !== "count");
  return {
    cigaretteButtsCountProvenance: hasOnlyCountLots ? "counted" : "unknown",
    cigaretteButtsMassProvenance: results.length === 0 && massKg !== null
      ? resolveProvenance(fallback.cigaretteButtsMassProvenance, "unknown")
      : "unknown",
    cigaretteButtsVolumeProvenance: hasVolumeLot
      ? resolveProvenance(fallback.cigaretteButtsVolumeProvenance, "measured")
      : "unknown",
    cigaretteButtsRecalculationStatus: hasDerivedLot ? "not_recalculable" : "not_applicable",
  };
}

function preserveUnrecalculableLotSnapshot(
  lots: CigaretteButtsLotInput[],
  persisted: Pick<
    ActionCigaretteButtsMeasurements,
    "cigaretteButtsLotResults" | "cigaretteButtsLotsSummary"
  > | undefined,
  fallbackInput: CigaretteButtsMeasurementInput,
): ActionCigaretteButtsMeasurements {
  const normalizedLots = lots.map((lot) => ({ ...lot, id: lot.id.trim() }));
  const results = persisted?.cigaretteButtsLotResults ?? [];
  const summary = persisted?.cigaretteButtsLotsSummary;
  const count = summary?.totalCount ?? normalizeCount(fallbackInput.cigaretteButtsCount);
  const massKg = summary
    ? summary.totalMassKg
    : normalizeNullableNonNegative(fallbackInput.cigaretteButtsMassKg);
  const provenance = resolveHistoricalLotProvenance(normalizedLots, results, massKg, fallbackInput);
  return {
    cigaretteButtsCount: count,
    cigaretteButtsMassKg: massKg,
    cigaretteButtsVolumeLiters: normalizedLots.some((lot) => lot.source === "volume_l")
      ? summary?.totalVolumeLiters ?? normalizeNullableNonNegative(fallbackInput.cigaretteButtsVolumeLiters)
      : null,
    cigaretteButtsCondition: resolveHistoricalLotCondition(results, normalizedLots, fallbackInput.cigaretteButtsCondition),
    ...provenance,
    cigaretteButtsConversionFormulaVersion: resolveHistoricalLotFormulaVersion(
      results,
      fallbackInput.cigaretteButtsConversionFormulaVersion,
    ),
    cigaretteButtsLots: normalizedLots,
    cigaretteButtsLotResults: results,
    cigaretteButtsLotsSummary: summary,
  };
}

/**
 * Resolves ordinary user input on the server. Provenance and formula version
 * are deliberately not read from the input: they are assigned from the raw
 * measurements and the canonical conversion rule here.
 */
export function normalizeCigaretteButtsMeasurementsFromUserInput(
  input: RawCigaretteButtsMeasurementInput,
  options: {
    preserveExplicitNulls?: boolean;
    explicitNullFields?: Array<
      "cigaretteButtsCount" | "cigaretteButtsMassKg" | "cigaretteButtsVolumeLiters"
    >;
    explicitMeasurementFields?: Array<
      "cigaretteButtsCount" | "cigaretteButtsMassKg" | "cigaretteButtsVolumeLiters"
    >;
    /** Persisted server metadata used to protect historical provenance. */
    existingMeasurements?: ActionCigaretteButtsMeasurements | null;
  } = {},
): ActionCigaretteButtsMeasurements {
  if (input.cigaretteButtsLots !== undefined) {
    return normalizeCigaretteButtsMeasurements({
      cigaretteButtsLots: input.cigaretteButtsLots ?? [],
    });
  }

  const existingMeasurements = options.existingMeasurements;
  const effectiveInput = mergeExistingMeasurementInput(input, existingMeasurements);
  const clearFlags = readMeasurementClearFlags(input, existingMeasurements);
  const explicitMeasurementFields = options.explicitMeasurementFields ??
    inferExplicitMeasurementFields(input);
  const inputSource = resolveUserInputSource(
    effectiveInput,
    existingMeasurements,
    inferCigaretteButtsInputSource,
    explicitMeasurementFields,
  );
  const cleared = normalizeClearedCigaretteButtsMeasurements(
    effectiveInput,
    existingMeasurements,
    clearFlags,
    normalizeCigaretteButtsMeasurements,
    inferCigaretteButtsInputSource,
    inputSource,
  );
  if (cleared) return cleared;
  const explicitInputSource = hasExplicitInputSource(effectiveInput, existingMeasurements);
  return normalizeResolvedUserInput({
    rawInput: input,
    effectiveInput,
    existingMeasurements,
    inputSource,
    clearFlags,
    explicitInputSource,
    options,
  });
}

type ResolvedUserInput = {
  readonly rawInput: RawCigaretteButtsMeasurementInput;
  readonly effectiveInput: RawCigaretteButtsMeasurementInput;
  readonly existingMeasurements: ActionCigaretteButtsMeasurements | null | undefined;
  readonly inputSource: CigaretteButtsInputSource;
  readonly clearFlags: ReturnType<typeof readMeasurementClearFlags>;
  readonly explicitInputSource: boolean;
  readonly options: {
    preserveExplicitNulls?: boolean;
    explicitNullFields?: CigaretteButtsMeasurementField[];
  };
};

function scalarFieldForLotSource(source: CigaretteButtsLotSource): CigaretteButtsMeasurementField {
  if (source === "count") return "cigaretteButtsCount";
  if (source === "mass_kg") return "cigaretteButtsMassKg";
  return "cigaretteButtsVolumeLiters";
}

function scalarValuesMatchExisting(
  input: RawCigaretteButtsMeasurementInput,
  existing: ActionCigaretteButtsMeasurements,
): boolean {
  return sameMeasurementValue(normalizeCount(input.cigaretteButtsCount), existing.cigaretteButtsCount) &&
    sameMeasurementValue(normalizeNullableNonNegative(input.cigaretteButtsMassKg), existing.cigaretteButtsMassKg) &&
    sameMeasurementValue(normalizeNullableNonNegative(input.cigaretteButtsVolumeLiters), existing.cigaretteButtsVolumeLiters);
}

function canReusePersistedScalarMeasurement(
  existing: ActionCigaretteButtsMeasurements | null | undefined,
  scalarSource: CigaretteButtsLotSource | null,
  scalarCondition: ActionMegotsCondition | null,
  existingScalarSource: CigaretteButtsLotSource | null,
  sameValues: boolean,
): boolean {
  return Boolean(existing && scalarSource && scalarCondition === existing.cigaretteButtsCondition &&
    sameValues && existingScalarSource === scalarSource);
}

function normalizedScalarInput(
  input: RawCigaretteButtsMeasurementInput,
  existing: ActionCigaretteButtsMeasurements | null | undefined,
  inputSource: CigaretteButtsInputSource,
): ActionCigaretteButtsMeasurements | null {
  const scalarSource = isScalarInputSource(inputSource) ? toLotSource(inputSource) : null;
  const scalarValue = scalarSource
    ? readScalarSourceValue(input, scalarFieldForLotSource(scalarSource))
    : null;
  const scalarCondition = resolveCondition(input.cigaretteButtsCondition);
  const existingSource = inferCigaretteButtsInputSource(existing);
  const existingScalarSource = isScalarInputSource(existingSource) ? toLotSource(existingSource) : null;
  const sameValues = existing ? scalarValuesMatchExisting(input, existing) : false;
  if (existing && canReusePersistedScalarMeasurement(existing, scalarSource, scalarCondition, existingScalarSource, sameValues)) {
    return existing;
  }
  if (!scalarSource || scalarValue === null || !scalarCondition) return null;

  const reuseHistoricalVersions = existing !== null && existing !== undefined &&
    sameValues && existingScalarSource === scalarSource;
  return calculateCigaretteButtsMeasurementFromSource({
    source: scalarSource,
    value: scalarValue,
    condition: scalarCondition,
    volumeConversionVersion: reuseHistoricalVersions ? existing.cigaretteButtsVolumeConversionFormulaVersion : undefined,
    massConversionVersion: reuseHistoricalVersions ? existing.cigaretteButtsConversionFormulaVersion : undefined,
  });
}

function normalizeResolvedUserInput(context: ResolvedUserInput): ActionCigaretteButtsMeasurements {
  const scalar = normalizedScalarInput(context.effectiveInput, context.existingMeasurements, context.inputSource);
  if (scalar) return scalar;
  const sourceSpecificInput = buildSourceSpecificInput(
    context.effectiveInput,
    context.inputSource,
    context.explicitInputSource,
  );
  const normalized = normalizeCigaretteButtsMeasurements({
    cigaretteButtsCount: sourceSpecificInput.cigaretteButtsCount,
    cigaretteButtsMassKg: sourceSpecificInput.cigaretteButtsMassKg,
    cigaretteButtsVolumeLiters: sourceSpecificInput.cigaretteButtsVolumeLiters,
    cigaretteButtsCondition: sourceSpecificInput.cigaretteButtsCondition,
    deriveMissingFromMassOrCount: sourceSpecificInput.deriveMissingFromMassOrCount,
  });
  preserveHistoricalMeasurementProvenance(
    normalized,
    context.existingMeasurements,
    context.inputSource,
    context.clearFlags,
    context.explicitInputSource,
  );
  return applyExplicitMeasurementNulls(normalized, context.rawInput, context.options);
}

function mergeExistingMeasurementInput(
  input: RawCigaretteButtsMeasurementInput,
  existing: ActionCigaretteButtsMeasurements | null | undefined,
): RawCigaretteButtsMeasurementInput {
  if (!existing) return input;
  return {
    ...input,
    cigaretteButtsCount: input.cigaretteButtsCount !== undefined ? input.cigaretteButtsCount : existing.cigaretteButtsCount,
    cigaretteButtsMassKg: input.cigaretteButtsMassKg !== undefined ? input.cigaretteButtsMassKg : existing.cigaretteButtsMassKg,
    cigaretteButtsVolumeLiters: input.cigaretteButtsVolumeLiters !== undefined ? input.cigaretteButtsVolumeLiters : existing.cigaretteButtsVolumeLiters,
    cigaretteButtsCondition: input.cigaretteButtsCondition !== undefined ? input.cigaretteButtsCondition : existing.cigaretteButtsCondition,
  };
}

function readMeasurementClearFlags(
  input: RawCigaretteButtsMeasurementInput,
  existing: ActionCigaretteButtsMeasurements | null | undefined,
): MeasurementClearFlags {
  return {
    countExplicitlyCleared: Boolean(existing && input.cigaretteButtsCount === null && existing.cigaretteButtsCount !== null),
    massExplicitlyCleared: Boolean(existing && input.cigaretteButtsMassKg === null && existing.cigaretteButtsMassKg !== null),
    volumeExplicitlyCleared: Boolean(existing && input.cigaretteButtsVolumeLiters === null && existing.cigaretteButtsVolumeLiters !== null),
    volumeClearRequested: Boolean(existing && input.cigaretteButtsVolumeLiters === null),
  };
}

function hasExplicitInputSource(
  input: RawCigaretteButtsMeasurementInput,
  existing: ActionCigaretteButtsMeasurements | null | undefined,
): boolean {
  return input.cigaretteButtsInputSource !== undefined || existing !== null && existing !== undefined;
}

function buildSourceSpecificInput(
  input: RawCigaretteButtsMeasurementInput,
  source: CigaretteButtsInputSource,
  explicit: boolean,
): RawCigaretteButtsMeasurementInput & { deriveMissingFromMassOrCount: boolean } {
  if (!explicit) return { ...input, deriveMissingFromMassOrCount: true };
  if (source === "mass" || source === "mass_kg") return { ...input, cigaretteButtsCount: null, deriveMissingFromMassOrCount: true };
  if (source === "count") return { ...input, cigaretteButtsMassKg: null, deriveMissingFromMassOrCount: true };
  return { ...input, deriveMissingFromMassOrCount: false };
}

function preserveHistoricalMeasurementProvenance(
  normalized: ActionCigaretteButtsMeasurements,
  existing: ActionCigaretteButtsMeasurements | null | undefined,
  inputSource: CigaretteButtsInputSource,
  flags: MeasurementClearFlags,
  explicitInputSource: boolean,
): void {
  if (existing && !flags.volumeClearRequested && normalized.cigaretteButtsVolumeLiters === existing.cigaretteButtsVolumeLiters) {
    normalized.cigaretteButtsVolumeProvenance = existing.cigaretteButtsVolumeProvenance;
    normalized.cigaretteButtsVolumeConversionFormulaVersion =
      existing.cigaretteButtsVolumeConversionFormulaVersion;
  }
  if (existing && inputSource === "unknown" && sameCountAndMass(normalized, existing)) {
    normalized.cigaretteButtsCountProvenance = existing.cigaretteButtsCountProvenance;
    normalized.cigaretteButtsMassProvenance = existing.cigaretteButtsMassProvenance;
    normalized.cigaretteButtsConversionFormulaVersion = existing.cigaretteButtsConversionFormulaVersion;
  } else if (inputSource === "unknown" && explicitInputSource) {
    normalized.cigaretteButtsCountProvenance = "unknown";
    normalized.cigaretteButtsMassProvenance = "unknown";
    normalized.cigaretteButtsConversionFormulaVersion = null;
  }
}

function applyExplicitMeasurementNulls(
  normalized: ActionCigaretteButtsMeasurements,
  input: RawCigaretteButtsMeasurementInput,
  options: { preserveExplicitNulls?: boolean; explicitNullFields?: Array<"cigaretteButtsCount" | "cigaretteButtsMassKg" | "cigaretteButtsVolumeLiters"> },
): ActionCigaretteButtsMeasurements {
  if (!options.preserveExplicitNulls && !options.explicitNullFields?.length) return normalized;
  const result = { ...normalized };
  let hadExplicitNull = false;
  const shouldPreserve = (field: "cigaretteButtsCount" | "cigaretteButtsMassKg" | "cigaretteButtsVolumeLiters") => input[field] === null && (options.preserveExplicitNulls || options.explicitNullFields?.includes(field));
  if (shouldPreserve("cigaretteButtsCount")) { result.cigaretteButtsCount = null; result.cigaretteButtsCountProvenance = "unknown"; hadExplicitNull = true; }
  if (shouldPreserve("cigaretteButtsMassKg")) { result.cigaretteButtsMassKg = null; result.cigaretteButtsMassProvenance = "unknown"; hadExplicitNull = true; }
  if (shouldPreserve("cigaretteButtsVolumeLiters")) { result.cigaretteButtsVolumeLiters = null; result.cigaretteButtsVolumeProvenance = "unknown"; }
  if (hadExplicitNull) result.cigaretteButtsConversionFormulaVersion = null;
  return result;
}

function sameCountAndMass(
  left: Pick<ActionCigaretteButtsMeasurements, "cigaretteButtsCount" | "cigaretteButtsMassKg">,
  right: Pick<ActionCigaretteButtsMeasurements, "cigaretteButtsCount" | "cigaretteButtsMassKg">,
): boolean {
  return (
    sameMeasurementValue(left.cigaretteButtsCount, right.cigaretteButtsCount) &&
    sameMeasurementValue(left.cigaretteButtsMassKg, right.cigaretteButtsMassKg)
  );
}

export function hasCigaretteButtsMeasurement(
  measurements: Pick<RawCigaretteButtsMeasurementInput, "cigaretteButtsCount" | "cigaretteButtsMassKg" | "cigaretteButtsVolumeLiters" | "cigaretteButtsLots"> | null | undefined,
): boolean {
  if (!measurements) return false;
  if (measurements.cigaretteButtsLots !== undefined) return Boolean(measurements.cigaretteButtsLots?.length);
  return [measurements.cigaretteButtsCount, measurements.cigaretteButtsMassKg, measurements.cigaretteButtsVolumeLiters]
    .some((value) => value !== null && value !== undefined);
}

export function inferCigaretteButtsInputSource(
  measurements: ActionCigaretteButtsMeasurements | null | undefined,
): CigaretteButtsInputSource {
  if (!measurements) return null;
  if (measurements.cigaretteButtsLots !== undefined) return null;

  if (measurements.cigaretteButtsInputSource !== undefined && measurements.cigaretteButtsInputSource !== null) {
    return canonicalInputSource(measurements.cigaretteButtsInputSource) ?? null;
  }

  const hasCount = measurements.cigaretteButtsCount !== null;
  const hasMass = measurements.cigaretteButtsMassKg !== null;
  const hasVolume = measurements.cigaretteButtsVolumeLiters !== null;
  if (!hasCount && !hasMass && !hasVolume) return null;

  if (
    hasVolume &&
    measurements.cigaretteButtsVolumeProvenance === "measured" &&
    measurements.cigaretteButtsCountProvenance === "volume_converted"
  ) {
    return "volume_l";
  }

  if (
    hasCount &&
    measurements.cigaretteButtsCountProvenance === "counted" &&
    measurements.cigaretteButtsMassProvenance === "weight_converted"
  ) {
    return "count";
  }
  if (
    hasMass &&
    measurements.cigaretteButtsMassProvenance === "measured" &&
    measurements.cigaretteButtsCountProvenance === "weight_converted"
  ) {
    return "mass";
  }

  // A pair with two independently observed values, or an older record without
  // enough provenance, must not be rewritten by a later condition change.
  return "unknown";
}

export {
  CIGARETTE_BUTTS_MASS_CONVERSION_VERSION,
};
