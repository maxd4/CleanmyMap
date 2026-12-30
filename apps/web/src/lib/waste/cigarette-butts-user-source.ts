import type {
  ActionCigaretteButtsMeasurements,
  CigaretteButtsInputSource,
  CigaretteButtsLotSource,
  RawCigaretteButtsMeasurementInput,
} from "./cigarette-butts-engine";
import {
  resolveFallbackCigaretteButtsInputSource,
  resolveUnambiguousCigaretteButtsSourceReplacement,
} from "./cigarette-butts-clearing";

export type CigaretteButtsMeasurementField =
  "cigaretteButtsCount" | "cigaretteButtsMassKg" | "cigaretteButtsVolumeLiters";

type MeasurementChangeFlags = {
  readonly count: boolean;
  readonly mass: boolean;
  readonly volume: boolean;
};

export function normalizeNullableNonNegative(
  value: number | null | undefined,
): number | null {
  if (value === null || value === undefined) return null;
  return Number.isFinite(value) && value >= 0 ? value : null;
}

export function normalizeCount(
  value: number | null | undefined,
): number | null {
  const normalized = normalizeNullableNonNegative(value);
  return normalized === null ? null : Math.trunc(normalized);
}

export function canonicalInputSource(
  source: CigaretteButtsInputSource | undefined,
): CigaretteButtsInputSource | undefined {
  return source === "mass" ? "mass_kg" : source;
}

export function isScalarInputSource(
  source: CigaretteButtsInputSource | null | undefined,
): source is "count" | "mass" | "mass_kg" | "volume_l" {
  return (
    source === "count" ||
    source === "mass" ||
    source === "mass_kg" ||
    source === "volume_l"
  );
}

export function toLotSource(
  source: CigaretteButtsInputSource,
): CigaretteButtsLotSource {
  return source === "mass" ? "mass_kg" : (source as CigaretteButtsLotSource);
}

function resolveMeasurementChangeFlags(
  input: RawCigaretteButtsMeasurementInput,
  existing: ActionCigaretteButtsMeasurements,
): MeasurementChangeFlags {
  return {
    count:
      input.cigaretteButtsCount !== undefined &&
      normalizeCount(input.cigaretteButtsCount) !==
        existing.cigaretteButtsCount,
    mass:
      input.cigaretteButtsMassKg !== undefined &&
      normalizeNullableNonNegative(input.cigaretteButtsMassKg) !==
        existing.cigaretteButtsMassKg,
    volume:
      input.cigaretteButtsVolumeLiters !== undefined &&
      normalizeNullableNonNegative(input.cigaretteButtsVolumeLiters) !==
        existing.cigaretteButtsVolumeLiters,
  };
}

function didExplicitSourceValueChange(
  source: CigaretteButtsInputSource,
  changed: MeasurementChangeFlags,
): boolean {
  if (source === "count") return changed.count;
  if (source === "mass" || source === "mass_kg") return changed.mass;
  return changed.volume;
}

function wasPersistedSourceCleared(
  input: RawCigaretteButtsMeasurementInput,
  field: CigaretteButtsMeasurementField | null,
): boolean {
  if (field === "cigaretteButtsCount")
    return input.cigaretteButtsCount === null;
  if (field === "cigaretteButtsMassKg")
    return input.cigaretteButtsMassKg === null;
  return (
    field === "cigaretteButtsVolumeLiters" &&
    input.cigaretteButtsVolumeLiters === null
  );
}

export function readScalarSourceValue(
  input: RawCigaretteButtsMeasurementInput,
  field: CigaretteButtsMeasurementField | null,
): number | null {
  if (field === "cigaretteButtsCount")
    return normalizeCount(input.cigaretteButtsCount);
  if (field === "cigaretteButtsMassKg")
    return normalizeNullableNonNegative(input.cigaretteButtsMassKg);
  if (field === "cigaretteButtsVolumeLiters")
    return normalizeNullableNonNegative(input.cigaretteButtsVolumeLiters);
  return null;
}

function isExplicitSourceReplacementAllowed(
  source: CigaretteButtsInputSource,
  persistedSource: CigaretteButtsInputSource,
  sourceValueChanged: boolean,
  sourceWasSubmitted: boolean,
  persistedSourceWasCleared: boolean,
  persistedField: CigaretteButtsMeasurementField | null,
  sourceField: CigaretteButtsMeasurementField | null,
  sourceValue: number | null,
  replacementCandidates: readonly CigaretteButtsInputSource[],
): boolean {
  if (!isScalarInputSource(source) || sourceValue === null) return false;
  const samePersistedSource =
    canonicalInputSource(persistedSource) === canonicalInputSource(source);
  const clearedDifferentSource =
    sourceWasSubmitted &&
    persistedSourceWasCleared &&
    persistedField !== sourceField;
  const candidateMatch =
    replacementCandidates.length === 0 ||
    (replacementCandidates.length === 1 &&
      replacementCandidates[0] === canonicalInputSource(source));
  return (
    (sourceValueChanged || samePersistedSource || clearedDifferentSource) &&
    candidateMatch
  );
}

function resolveExplicitScalarSource(
  input: RawCigaretteButtsMeasurementInput,
  persistedSource: CigaretteButtsInputSource,
  explicitFields: readonly CigaretteButtsMeasurementField[],
  changed: MeasurementChangeFlags,
  replacementCandidates: readonly CigaretteButtsInputSource[],
): CigaretteButtsInputSource | null {
  const explicitSource = input.cigaretteButtsInputSource;
  if (!isScalarInputSource(explicitSource)) return null;
  const sourceField = scalarMeasurementField(explicitSource);
  const sourceWasSubmitted =
    sourceField !== null && explicitFields.includes(sourceField);
  const persistedField = scalarMeasurementField(persistedSource);
  const allowed = isExplicitSourceReplacementAllowed(
    explicitSource,
    persistedSource,
    didExplicitSourceValueChange(explicitSource, changed),
    sourceWasSubmitted,
    wasPersistedSourceCleared(input, persistedField),
    persistedField,
    sourceField,
    readScalarSourceValue(input, sourceField),
    replacementCandidates,
  );
  return allowed ? explicitSource : null;
}

function resolveChangedInputSource(
  input: RawCigaretteButtsMeasurementInput,
  persistedSource: CigaretteButtsInputSource,
  changed: MeasurementChangeFlags,
  replacementCandidates: readonly CigaretteButtsInputSource[],
): CigaretteButtsInputSource {
  if (replacementCandidates.length === 1)
    return replacementCandidates[0] ?? persistedSource;
  if (replacementCandidates.length > 1) return persistedSource;
  if (changed.count || changed.mass || changed.volume) {
    return resolveFallbackCigaretteButtsInputSource(
      input.cigaretteButtsInputSource,
      persistedSource,
      changed.count,
      changed.mass,
      changed.volume,
    );
  }
  return persistedSource;
}

export function resolveUserInputSource(
  input: RawCigaretteButtsMeasurementInput,
  existingMeasurements: ActionCigaretteButtsMeasurements | null | undefined,
  inferInputSource: (
    measurements: ActionCigaretteButtsMeasurements | null | undefined,
  ) => CigaretteButtsInputSource,
  explicitMeasurementFields: readonly CigaretteButtsMeasurementField[] = [],
): CigaretteButtsInputSource {
  if (!existingMeasurements)
    return input.cigaretteButtsInputSource ?? "unknown";

  const persistedSource = inferInputSource(existingMeasurements);
  const changed = resolveMeasurementChangeFlags(input, existingMeasurements);
  const replacementCandidates =
    resolveUnambiguousCigaretteButtsSourceReplacement(
      persistedSource,
      input,
      explicitMeasurementFields,
      changed.count,
      changed.mass,
      changed.volume,
    );
  const explicitSource = resolveExplicitScalarSource(
    input,
    persistedSource,
    explicitMeasurementFields,
    changed,
    replacementCandidates,
  );
  if (explicitSource) return explicitSource;

  // A condition-only edit follows persisted provenance; ambiguous history ignores a payload hint.
  return resolveChangedInputSource(
    input,
    persistedSource,
    changed,
    replacementCandidates,
  );
}

export function inferExplicitMeasurementFields(
  input: RawCigaretteButtsMeasurementInput,
): CigaretteButtsMeasurementField[] {
  const fields = [
    "cigaretteButtsCount",
    "cigaretteButtsMassKg",
    "cigaretteButtsVolumeLiters",
  ] as const;
  return fields.filter((field): field is CigaretteButtsMeasurementField =>
    Object.prototype.hasOwnProperty.call(input, field),
  );
}

export function scalarMeasurementField(
  source: CigaretteButtsInputSource,
): CigaretteButtsMeasurementField | null {
  if (source === "count") return "cigaretteButtsCount";
  if (source === "mass" || source === "mass_kg") return "cigaretteButtsMassKg";
  if (source === "volume_l") return "cigaretteButtsVolumeLiters";
  return null;
}
