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
  estimateCigaretteButtsVolumeLiters,
  CIGARETTE_BUTTS_PROVENANCES,
  CIGARETTE_BUTTS_VOLUME_CONVERSION_VERSION,
  resolveCigaretteButtsLotsMassProvenance,
  resolveLotRecalculationStatus,
  type ActionCigaretteButtsMeasurements,
  type CigaretteButtsLotInput,
  type CigaretteButtsLotSource,
  type CigaretteButtsMeasurementInput,
  type CigaretteButtsProvenance,
  type CigaretteButtsRecalculationStatus,
} from "./cigarette-butts-engine";
import {
  canonicalInputSource,
  normalizeCount,
  normalizeNullableNonNegative,
} from "./cigarette-butts-user-source";
import { isPersistedCigaretteButtsLotSnapshotForInputs } from "./cigarette-butts-lot-snapshot";

export function calculateCigaretteButtsMeasurementFromSource(input: {
  source: CigaretteButtsLotSource;
  value: number;
  condition: ActionMegotsCondition;
  volumeConversionVersion?: string | null;
  massConversionVersion?: string | null;
}): ActionCigaretteButtsMeasurements {
  const result = calculateCigaretteButtsLot(
    {
      id: "scalar-cigarette-butts",
      source: input.source,
      value: input.value,
      condition: input.condition,
    },
    {
      volumeConversionVersion: input.volumeConversionVersion,
      massConversionVersion: input.massConversionVersion,
    },
  );
  const volumeConversionVersion =
    input.volumeConversionVersion ??
    result.volumeConversionFormulaVersion ??
    CIGARETTE_BUTTS_VOLUME_CONVERSION_VERSION;
  const volumeLiters =
    input.source === "volume_l"
      ? input.value
      : estimateCigaretteButtsVolumeLiters(
          result.count,
          volumeConversionVersion,
        );
  return {
    cigaretteButtsCount: result.count,
    cigaretteButtsMassKg: result.massKg,
    cigaretteButtsVolumeLiters: volumeLiters,
    cigaretteButtsCondition: input.condition,
    cigaretteButtsCountProvenance: result.countProvenance,
    cigaretteButtsMassProvenance: result.massProvenance,
    cigaretteButtsVolumeProvenance:
      input.source === "volume_l" ? "measured" : "volume_converted",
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
  return value && CIGARETTE_BUTTS_PROVENANCES.includes(value)
    ? value
    : fallback;
}

export function resolveCondition(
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
  if (
    input.cigaretteButtsLots !== undefined &&
    input.cigaretteButtsLots !== null
  ) {
    return normalizeMeasurementsFromLots(
      input.cigaretteButtsLots,
      input,
      input,
    );
  }

  return normalizeScalarMeasurements(input);
}

type NormalizedScalarMeasurements = {
  count: number | null;
  massKg: number | null;
  volumeLiters: number | null;
  condition: ActionMegotsCondition | null;
  countProvenance: CigaretteButtsProvenance;
  massProvenance: CigaretteButtsProvenance;
  volumeProvenance: CigaretteButtsProvenance;
  conversionFormulaVersion: string | null;
};

function normalizeScalarMeasurements(
  input: CigaretteButtsMeasurementInput,
): ActionCigaretteButtsMeasurements {
  const values = initialScalarMeasurements(input);
  const derivedValues = deriveMissingScalarValue(input, values);
  const canonicalSource = canonicalInputSource(input.cigaretteButtsInputSource);
  return {
    cigaretteButtsCount: derivedValues.count,
    cigaretteButtsMassKg: derivedValues.massKg,
    cigaretteButtsVolumeLiters: derivedValues.volumeLiters,
    cigaretteButtsCondition: derivedValues.condition,
    cigaretteButtsCountProvenance: derivedValues.countProvenance,
    cigaretteButtsMassProvenance: derivedValues.massProvenance,
    cigaretteButtsVolumeProvenance: derivedValues.volumeProvenance,
    cigaretteButtsConversionFormulaVersion:
      derivedValues.conversionFormulaVersion,
    ...(canonicalSource !== undefined
      ? { cigaretteButtsInputSource: canonicalSource }
      : {}),
    ...(input.cigaretteButtsVolumeConversionFormulaVersion !== undefined
      ? {
          cigaretteButtsVolumeConversionFormulaVersion:
            input.cigaretteButtsVolumeConversionFormulaVersion,
        }
      : {}),
    cigaretteButtsRecalculationStatus:
      resolveLegacyRecalculationStatus(derivedValues),
  };
}

function initialScalarMeasurements(
  input: CigaretteButtsMeasurementInput,
): NormalizedScalarMeasurements {
  const count = normalizeCount(input.cigaretteButtsCount);
  const massKg = normalizeNullableNonNegative(input.cigaretteButtsMassKg);
  const volumeLiters = normalizeNullableNonNegative(
    input.cigaretteButtsVolumeLiters,
  );
  return {
    count,
    massKg,
    volumeLiters,
    condition: resolveCondition(input.cigaretteButtsCondition),
    countProvenance: resolveProvenance(
      input.cigaretteButtsCountProvenance,
      count === null ? "unknown" : "counted",
    ),
    massProvenance: resolveProvenance(
      input.cigaretteButtsMassProvenance,
      massKg === null ? "unknown" : "measured",
    ),
    volumeProvenance: resolveProvenance(
      input.cigaretteButtsVolumeProvenance,
      volumeLiters === null ? "unknown" : "measured",
    ),
    conversionFormulaVersion:
      input.cigaretteButtsConversionFormulaVersion ?? null,
  };
}

function deriveMissingScalarValue(
  input: CigaretteButtsMeasurementInput,
  values: NormalizedScalarMeasurements,
): NormalizedScalarMeasurements {
  if (!input.deriveMissingFromMassOrCount || !values.condition) return values;
  if (values.count === null && values.massKg !== null) {
    return {
      ...values,
      count: computeButtsCount(values.massKg, values.condition),
      countProvenance: "weight_converted",
      conversionFormulaVersion: CIGARETTE_BUTTS_MASS_CONVERSION_VERSION,
    };
  }
  if (values.massKg === null && values.count !== null) {
    return {
      ...values,
      massKg: estimateButtsWeightKg(values.count, values.condition),
      massProvenance: "weight_converted",
      conversionFormulaVersion: CIGARETTE_BUTTS_MASS_CONVERSION_VERSION,
    };
  }
  return values;
}

function normalizeMeasurementsFromLots(
  lots: CigaretteButtsLotInput[],
  persisted?: Pick<
    ActionCigaretteButtsMeasurements,
    "cigaretteButtsLotResults" | "cigaretteButtsLotsSummary"
  >,
  fallbackInput?: CigaretteButtsMeasurementInput,
): ActionCigaretteButtsMeasurements {
  if (isPersistedCigaretteButtsLotSnapshotForInputs(lots, persisted)) {
    const normalizedLots = lots.map((lot) => ({ ...lot, id: lot.id.trim() }));
    return normalizeAggregatedLotValues(
      normalizedLots,
      persisted.cigaretteButtsLotResults,
      persisted.cigaretteButtsLotsSummary,
    );
  }
  if (
    persisted?.cigaretteButtsLotResults !== undefined ||
    persisted?.cigaretteButtsLotsSummary !== undefined
  ) {
    return preserveUnrecalculableLotSnapshot(
      lots,
      persisted,
      fallbackInput ?? {},
    );
  }
  const aggregated = aggregateCigaretteButtsLots(lots);
  return normalizeAggregatedLotValues(
    aggregated.lots,
    aggregated.results,
    aggregated.summary,
  );
}

function normalizeAggregatedLotValues(
  lots: CigaretteButtsLotInput[],
  results: NonNullable<
    ActionCigaretteButtsMeasurements["cigaretteButtsLotResults"]
  >,
  summary: NonNullable<
    ActionCigaretteButtsMeasurements["cigaretteButtsLotsSummary"]
  >,
): ActionCigaretteButtsMeasurements {
  const hasLots = lots.length > 0;
  const provenance = resolveAggregatedLotProvenance(lots, results, summary);
  const formulaVersion = resolveAggregatedLotFormulaVersion(results);
  const hasVolumeLot = results.some((result) => result.source === "volume_l");
  return {
    cigaretteButtsCount: hasLots ? summary.totalCount : null,
    cigaretteButtsMassKg: hasLots ? summary.totalMassKg : null,
    cigaretteButtsVolumeLiters: hasVolumeLot ? summary.totalVolumeLiters : null,
    cigaretteButtsCondition: hasLots ? (results[0]?.condition ?? null) : null,
    cigaretteButtsCountProvenance: provenance.count,
    cigaretteButtsMassProvenance: provenance.mass,
    cigaretteButtsVolumeProvenance: provenance.volume,
    cigaretteButtsConversionFormulaVersion: formulaVersion,
    cigaretteButtsRecalculationStatus: resolveLotRecalculationStatus(results),
    cigaretteButtsLots: lots,
    cigaretteButtsLotResults: results,
    cigaretteButtsLotsSummary: summary,
  };
}

function resolveAggregatedLotProvenance(
  lots: CigaretteButtsLotInput[],
  results: NonNullable<
    ActionCigaretteButtsMeasurements["cigaretteButtsLotResults"]
  >,
  summary: NonNullable<
    ActionCigaretteButtsMeasurements["cigaretteButtsLotsSummary"]
  >,
): {
  count: CigaretteButtsProvenance;
  mass: CigaretteButtsProvenance;
  volume: CigaretteButtsProvenance;
} {
  let count: CigaretteButtsProvenance = "unknown";
  if (lots.length > 0 && summary.estimatedCount === 0) {
    count = "counted";
  } else if (lots.length > 0 && summary.countedCount === 0) {
    count = results.every((result) => result.source === "volume_l")
      ? "volume_converted"
      : "weight_converted";
  } else if (lots.length > 0) {
    count = "estimated";
  }

  const mass =
    lots.length === 0
      ? "unknown"
      : resolveCigaretteButtsLotsMassProvenance(results);
  const hasVolumeLot = results.some((result) => result.source === "volume_l");
  return {
    count,
    mass: mass === "estimated" ? "weight_converted" : mass,
    volume: hasVolumeLot ? "measured" : "unknown",
  };
}

function resolveAggregatedLotFormulaVersion(
  results: NonNullable<
    ActionCigaretteButtsMeasurements["cigaretteButtsLotResults"]
  >,
): string | null {
  const versions = new Set(
    results
      .flatMap((result) => [
        result.massConversionFormulaVersion,
        result.volumeConversionFormulaVersion,
      ])
      .filter((version): version is string => Boolean(version)),
  );
  if (versions.size !== 1) return null;
  return versions.values().next().value ?? null;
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
  const hasScalarMeasurement =
    params.count !== null ||
    params.massKg !== null ||
    params.volumeLiters !== null;
  if (!hasScalarMeasurement) return "not_applicable";
  if (
    params.countProvenance === "counted" &&
    params.massProvenance === "measured"
  ) {
    return "not_applicable";
  }
  return isDerivedValueRecomputable(params)
    ? "recalculable"
    : "not_recalculable";
}

function isDerivedValueRecomputable(params: {
  count: number | null;
  massKg: number | null;
  condition: ActionMegotsCondition | null;
  countProvenance: CigaretteButtsProvenance;
  massProvenance: CigaretteButtsProvenance;
  conversionFormulaVersion: string | null;
}): boolean {
  if (
    params.condition === null ||
    !isCigaretteButtsMassConversionVersion(params.conversionFormulaVersion)
  ) {
    return false;
  }
  const countFromMeasuredMass =
    params.massProvenance === "measured" &&
    params.countProvenance === "weight_converted" &&
    params.massKg !== null;
  const massFromCount =
    params.countProvenance === "counted" &&
    params.massProvenance === "weight_converted" &&
    params.count !== null;
  return countFromMeasuredMass || massFromCount;
}

type HistoricalLotResults = NonNullable<
  ActionCigaretteButtsMeasurements["cigaretteButtsLotResults"]
>;

function resolveHistoricalLotFormulaVersion(
  results: HistoricalLotResults,
  fallbackVersion: string | null | undefined,
): string | null {
  const versions = new Set(
    results
      .flatMap((result) => [
        result.massConversionFormulaVersion,
        result.volumeConversionFormulaVersion,
      ])
      .filter((version): version is string => Boolean(version)),
  );
  if (versions.size !== 1) return fallbackVersion ?? null;
  return versions.values().next().value ?? fallbackVersion ?? null;
}

function resolveHistoricalLotProvenance(
  lots: readonly CigaretteButtsLotInput[],
  results: HistoricalLotResults,
  massKg: number | null,
  fallback: CigaretteButtsMeasurementInput,
): Pick<
  ActionCigaretteButtsMeasurements,
  | "cigaretteButtsCountProvenance"
  | "cigaretteButtsMassProvenance"
  | "cigaretteButtsVolumeProvenance"
  | "cigaretteButtsRecalculationStatus"
> {
  const hasOnlyCountLots =
    lots.length > 0 && lots.every((lot) => lot.source === "count");
  const hasVolumeLot = lots.some((lot) => lot.source === "volume_l");
  const hasDerivedLot = lots.some((lot) => lot.source !== "count");
  return {
    cigaretteButtsCountProvenance: hasOnlyCountLots ? "counted" : "unknown",
    cigaretteButtsMassProvenance:
      results.length === 0 && massKg !== null
        ? resolveProvenance(fallback.cigaretteButtsMassProvenance, "unknown")
        : "unknown",
    cigaretteButtsVolumeProvenance: hasVolumeLot
      ? resolveProvenance(fallback.cigaretteButtsVolumeProvenance, "measured")
      : "unknown",
    cigaretteButtsRecalculationStatus: hasDerivedLot
      ? "not_recalculable"
      : "not_applicable",
  };
}

function preserveUnrecalculableLotSnapshot(
  lots: CigaretteButtsLotInput[],
  persisted:
    | Pick<
        ActionCigaretteButtsMeasurements,
        "cigaretteButtsLotResults" | "cigaretteButtsLotsSummary"
      >
    | undefined,
  fallbackInput: CigaretteButtsMeasurementInput,
): ActionCigaretteButtsMeasurements {
  const normalizedLots = lots.map((lot) => ({ ...lot, id: lot.id.trim() }));
  const results = persisted?.cigaretteButtsLotResults ?? [];
  const summary = persisted?.cigaretteButtsLotsSummary;
  const count =
    summary?.totalCount ?? normalizeCount(fallbackInput.cigaretteButtsCount);
  const massKg = summary
    ? summary.totalMassKg
    : normalizeNullableNonNegative(fallbackInput.cigaretteButtsMassKg);
  const provenance = resolveHistoricalLotProvenance(
    normalizedLots,
    results,
    massKg,
    fallbackInput,
  );
  return {
    cigaretteButtsCount: count,
    cigaretteButtsMassKg: massKg,
    cigaretteButtsVolumeLiters: normalizedLots.some(
      (lot) => lot.source === "volume_l",
    )
      ? (summary?.totalVolumeLiters ??
        normalizeNullableNonNegative(fallbackInput.cigaretteButtsVolumeLiters))
      : null,
    cigaretteButtsCondition:
      results[0]?.condition ??
      normalizedLots[0]?.condition ??
      resolveCondition(fallbackInput.cigaretteButtsCondition),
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
