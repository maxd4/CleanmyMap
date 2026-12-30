import type { ActionMegotsCondition } from "@/lib/actions/types";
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
  scalarMeasurementField,
  toLotSource,
  type CigaretteButtsMeasurementField,
} from "./cigarette-butts-user-source";
import {
  calculateCigaretteButtsMeasurementFromSource,
  normalizeCigaretteButtsMeasurements,
  resolveCondition,
} from "./cigarette-butts-lot-normalization";
import type {
  ActionCigaretteButtsMeasurements,
  CigaretteButtsInputSource,
  CigaretteButtsMeasurementInput,
  RawCigaretteButtsMeasurementInput,
} from "./cigarette-butts-engine";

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
      | "cigaretteButtsCount"
      | "cigaretteButtsMassKg"
      | "cigaretteButtsVolumeLiters"
    >;
    explicitMeasurementFields?: Array<
      | "cigaretteButtsCount"
      | "cigaretteButtsMassKg"
      | "cigaretteButtsVolumeLiters"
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
  const effectiveInput = mergeExistingMeasurementInput(
    input,
    existingMeasurements,
  );
  const clearFlags = readMeasurementClearFlags(input, existingMeasurements);
  const explicitMeasurementFields =
    options.explicitMeasurementFields ?? inferExplicitMeasurementFields(input);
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
  const explicitInputSource =
    effectiveInput.cigaretteButtsInputSource !== undefined ||
    (existingMeasurements !== null && existingMeasurements !== undefined);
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
  readonly existingMeasurements:
    ActionCigaretteButtsMeasurements | null | undefined;
  readonly inputSource: CigaretteButtsInputSource;
  readonly clearFlags: ReturnType<typeof readMeasurementClearFlags>;
  readonly explicitInputSource: boolean;
  readonly options: {
    preserveExplicitNulls?: boolean;
    explicitNullFields?: CigaretteButtsMeasurementField[];
  };
};

function scalarValuesMatchExisting(
  input: RawCigaretteButtsMeasurementInput,
  existing: ActionCigaretteButtsMeasurements,
): boolean {
  return (
    normalizeCount(input.cigaretteButtsCount) ===
      existing.cigaretteButtsCount &&
    normalizeNullableNonNegative(input.cigaretteButtsMassKg) ===
      existing.cigaretteButtsMassKg &&
    normalizeNullableNonNegative(input.cigaretteButtsVolumeLiters) ===
      existing.cigaretteButtsVolumeLiters
  );
}

function normalizedScalarInput(
  input: RawCigaretteButtsMeasurementInput,
  existing: ActionCigaretteButtsMeasurements | null | undefined,
  inputSource: CigaretteButtsInputSource,
): ActionCigaretteButtsMeasurements | null {
  const scalarSource = resolveScalarSource(inputSource);
  if (!scalarSource) return null;
  const scalarValue = readScalarSourceValue(
    input,
    scalarMeasurementField(scalarSource),
  );
  const scalarCondition = resolveCondition(input.cigaretteButtsCondition);
  const existingScalarSource = persistedScalarSource(existing);
  const sameValues = existing
    ? scalarValuesMatchExisting(input, existing)
    : false;
  const reusableExisting = reusablePersistedScalarMeasurement(
    existing,
    scalarSource,
    scalarCondition,
    existingScalarSource,
    sameValues,
  );
  if (reusableExisting) return reusableExisting;
  if (scalarValue === null || !scalarCondition) return null;

  const reuseHistoricalVersions =
    existing !== null &&
    existing !== undefined &&
    sameValues &&
    existingScalarSource === scalarSource;
  return calculateCigaretteButtsMeasurementFromSource({
    source: scalarSource,
    value: scalarValue,
    condition: scalarCondition,
    volumeConversionVersion: reuseHistoricalVersions
      ? existing.cigaretteButtsVolumeConversionFormulaVersion
      : undefined,
    massConversionVersion: reuseHistoricalVersions
      ? existing.cigaretteButtsConversionFormulaVersion
      : undefined,
  });
}

function persistedScalarSource(
  existing: ActionCigaretteButtsMeasurements | null | undefined,
): ReturnType<typeof toLotSource> | null {
  const source = inferCigaretteButtsInputSource(existing);
  return isScalarInputSource(source) ? toLotSource(source) : null;
}

function resolveScalarSource(
  source: CigaretteButtsInputSource,
): ReturnType<typeof toLotSource> | null {
  if (!isScalarInputSource(source)) return null;
  return toLotSource(source);
}

function reusablePersistedScalarMeasurement(
  existing: ActionCigaretteButtsMeasurements | null | undefined,
  scalarSource: ReturnType<typeof toLotSource> | null,
  scalarCondition: ActionMegotsCondition | null,
  existingScalarSource: ReturnType<typeof toLotSource> | null,
  sameValues: boolean,
): ActionCigaretteButtsMeasurements | null {
  if (
    !existing ||
    !scalarSource ||
    scalarCondition !== existing.cigaretteButtsCondition ||
    !sameValues ||
    existingScalarSource !== scalarSource
  ) {
    return null;
  }
  return existing;
}

function normalizeResolvedUserInput(
  context: ResolvedUserInput,
): ActionCigaretteButtsMeasurements {
  const scalar = normalizedScalarInput(
    context.effectiveInput,
    context.existingMeasurements,
    context.inputSource,
  );
  if (scalar) return scalar;
  const sourceSpecificInput = buildSourceSpecificInput(
    context.effectiveInput,
    context.inputSource,
    context.explicitInputSource,
  );
  const normalized = normalizeCigaretteButtsMeasurements(
    buildCanonicalMeasurementInput(sourceSpecificInput),
  );
  preserveHistoricalMeasurementProvenance(
    normalized,
    context.existingMeasurements,
    context.inputSource,
    context.clearFlags,
    context.explicitInputSource,
  );
  return applyExplicitMeasurementNulls(
    normalized,
    context.rawInput,
    context.options,
  );
}

function buildCanonicalMeasurementInput(
  input: RawCigaretteButtsMeasurementInput & {
    deriveMissingFromMassOrCount: boolean;
  },
): CigaretteButtsMeasurementInput {
  const measurementInput: CigaretteButtsMeasurementInput = {
    deriveMissingFromMassOrCount: input.deriveMissingFromMassOrCount,
  };
  const fields = [
    "cigaretteButtsCount",
    "cigaretteButtsMassKg",
    "cigaretteButtsVolumeLiters",
    "cigaretteButtsCondition",
  ] as const;
  for (const field of fields) {
    if (input[field] !== undefined) {
      Object.assign(measurementInput, { [field]: input[field] });
    }
  }
  return measurementInput;
}

function mergeExistingMeasurementInput(
  input: RawCigaretteButtsMeasurementInput,
  existing: ActionCigaretteButtsMeasurements | null | undefined,
): RawCigaretteButtsMeasurementInput {
  if (!existing) return input;
  const merged: RawCigaretteButtsMeasurementInput = { ...input };
  const fields = [
    "cigaretteButtsCount",
    "cigaretteButtsMassKg",
    "cigaretteButtsVolumeLiters",
    "cigaretteButtsCondition",
  ] as const;
  for (const field of fields) {
    if (merged[field] === undefined) {
      Object.assign(merged, { [field]: existing[field] });
    }
  }
  return merged;
}

function readMeasurementClearFlags(
  input: RawCigaretteButtsMeasurementInput,
  existing: ActionCigaretteButtsMeasurements | null | undefined,
): MeasurementClearFlags {
  const measurements = [
    ["count", input.cigaretteButtsCount, existing?.cigaretteButtsCount],
    ["mass", input.cigaretteButtsMassKg, existing?.cigaretteButtsMassKg],
    [
      "volume",
      input.cigaretteButtsVolumeLiters,
      existing?.cigaretteButtsVolumeLiters,
    ],
  ] as const;
  const cleared = new Set(
    measurements
      .filter(
        ([, current, previous]) =>
          existing !== null &&
          existing !== undefined &&
          current === null &&
          previous !== null,
      )
      .map(([field]) => field),
  );
  return {
    countExplicitlyCleared: cleared.has("count"),
    massExplicitlyCleared: cleared.has("mass"),
    volumeExplicitlyCleared: cleared.has("volume"),
    volumeClearRequested:
      existing !== null &&
      existing !== undefined &&
      input.cigaretteButtsVolumeLiters === null,
  };
}

function buildSourceSpecificInput(
  input: RawCigaretteButtsMeasurementInput,
  source: CigaretteButtsInputSource,
  explicit: boolean,
): RawCigaretteButtsMeasurementInput & {
  deriveMissingFromMassOrCount: boolean;
} {
  const measurements = {
    cigaretteButtsCount: input.cigaretteButtsCount,
    cigaretteButtsMassKg: input.cigaretteButtsMassKg,
    cigaretteButtsVolumeLiters: input.cigaretteButtsVolumeLiters,
    cigaretteButtsCondition: input.cigaretteButtsCondition,
  };
  if (!explicit) return { ...measurements, deriveMissingFromMassOrCount: true };
  const clearedField =
    source === "count"
      ? "cigaretteButtsMassKg"
      : source === "mass" || source === "mass_kg"
        ? "cigaretteButtsCount"
        : null;
  if (clearedField) {
    return {
      ...measurements,
      [clearedField]: null,
      deriveMissingFromMassOrCount: true,
    };
  }
  return { ...measurements, deriveMissingFromMassOrCount: false };
}

function preserveHistoricalMeasurementProvenance(
  normalized: ActionCigaretteButtsMeasurements,
  existing: ActionCigaretteButtsMeasurements | null | undefined,
  inputSource: CigaretteButtsInputSource,
  flags: MeasurementClearFlags,
  explicitInputSource: boolean,
): void {
  if (
    existing &&
    !flags.volumeClearRequested &&
    normalized.cigaretteButtsVolumeLiters ===
      existing.cigaretteButtsVolumeLiters
  ) {
    normalized.cigaretteButtsVolumeProvenance =
      existing.cigaretteButtsVolumeProvenance;
    normalized.cigaretteButtsVolumeConversionFormulaVersion =
      existing.cigaretteButtsVolumeConversionFormulaVersion;
  }
  const sameCount =
    normalized.cigaretteButtsCount === existing?.cigaretteButtsCount;
  const sameMass =
    normalized.cigaretteButtsMassKg === existing?.cigaretteButtsMassKg;
  if (existing && inputSource === "unknown" && sameCount && sameMass) {
    normalized.cigaretteButtsCountProvenance =
      existing.cigaretteButtsCountProvenance;
    normalized.cigaretteButtsMassProvenance =
      existing.cigaretteButtsMassProvenance;
    normalized.cigaretteButtsConversionFormulaVersion =
      existing.cigaretteButtsConversionFormulaVersion;
  } else if (inputSource === "unknown" && explicitInputSource) {
    normalized.cigaretteButtsCountProvenance = "unknown";
    normalized.cigaretteButtsMassProvenance = "unknown";
    normalized.cigaretteButtsConversionFormulaVersion = null;
  }
}

function applyExplicitMeasurementNulls(
  normalized: ActionCigaretteButtsMeasurements,
  input: RawCigaretteButtsMeasurementInput,
  options: {
    preserveExplicitNulls?: boolean;
    explicitNullFields?: Array<
      | "cigaretteButtsCount"
      | "cigaretteButtsMassKg"
      | "cigaretteButtsVolumeLiters"
    >;
  },
): ActionCigaretteButtsMeasurements {
  if (!options.preserveExplicitNulls && !options.explicitNullFields?.length)
    return normalized;
  const result = { ...normalized };
  let hadExplicitNull = false;
  const fields = [
    "cigaretteButtsCount",
    "cigaretteButtsMassKg",
    "cigaretteButtsVolumeLiters",
  ] as const;
  for (const field of fields) {
    const shouldPreserve =
      input[field] === null &&
      (options.preserveExplicitNulls ||
        options.explicitNullFields?.includes(field));
    if (!shouldPreserve) continue;
    if (field === "cigaretteButtsCount") {
      result.cigaretteButtsCount = null;
      result.cigaretteButtsCountProvenance = "unknown";
      hadExplicitNull = true;
    } else if (field === "cigaretteButtsMassKg") {
      result.cigaretteButtsMassKg = null;
      result.cigaretteButtsMassProvenance = "unknown";
      hadExplicitNull = true;
    } else {
      result.cigaretteButtsVolumeLiters = null;
      result.cigaretteButtsVolumeProvenance = "unknown";
    }
  }
  if (hadExplicitNull) result.cigaretteButtsConversionFormulaVersion = null;
  return result;
}

export function hasCigaretteButtsMeasurement(
  measurements:
    | Pick<
        RawCigaretteButtsMeasurementInput,
        | "cigaretteButtsCount"
        | "cigaretteButtsMassKg"
        | "cigaretteButtsVolumeLiters"
        | "cigaretteButtsLots"
      >
    | null
    | undefined,
): boolean {
  if (!measurements) return false;
  if (measurements.cigaretteButtsLots !== undefined)
    return Boolean(measurements.cigaretteButtsLots?.length);
  return [
    measurements.cigaretteButtsCount,
    measurements.cigaretteButtsMassKg,
    measurements.cigaretteButtsVolumeLiters,
  ].some((value) => value !== null && value !== undefined);
}

export function inferCigaretteButtsInputSource(
  measurements: ActionCigaretteButtsMeasurements | null | undefined,
): CigaretteButtsInputSource {
  if (!measurements) return null;
  if (measurements.cigaretteButtsLots !== undefined) return null;

  if (
    measurements.cigaretteButtsInputSource !== undefined &&
    measurements.cigaretteButtsInputSource !== null
  ) {
    return canonicalInputSource(measurements.cigaretteButtsInputSource) ?? null;
  }

  return inferSourceFromPersistedProvenance(measurements);
}

function inferSourceFromPersistedProvenance(
  measurements: ActionCigaretteButtsMeasurements,
): CigaretteButtsInputSource {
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
