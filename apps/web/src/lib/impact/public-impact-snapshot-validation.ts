import { MEGOTS_CONDITIONS } from "./impact-terrain-2026";
import type { PublicLandingActionAggregation } from "@/lib/accueil/action-participant-aggregation";

export type PublicImpactSnapshotPayload = {
  period: {
    fromDate: string;
    toDate: string;
    timezone: "UTC";
  };
  generatedAt: string;
  methodologyVersion: string;
  projectionVersion?: string;
  resultsContractVersion: string;
  kpis: PublicLandingActionAggregation;
  aggregates: {
    visibleActions: number;
    distinctLocations: number;
  };
  provenance: {
    sourceRpc:
      | "public.load_public_landing_action_summary_incremental"
      | "public.load_public_landing_action_summary";
    sourceMode?: "incremental" | "rebuild";
    scope: {
      actionType: "action";
      status: "approved";
      visibility: "visible";
      excludesTestDemoData: true;
      floorDate: string;
    };
    calculationDomain: readonly string[];
  };
};

export function isValidPublicImpactSnapshotPayload(
  value: unknown,
): value is PublicImpactSnapshotPayload {
  return isValidPublicImpactSnapshotEnvelope(
    value,
    isValidPublicImpactKpiStructure,
  );
}

function isValidPublicImpactSnapshotEnvelope(
  value: unknown,
  validateKpis: (value: unknown) => boolean,
): value is PublicImpactSnapshotPayload {
  if (!isRecord(value)) return false;
  const payload = value as Partial<PublicImpactSnapshotPayload>;
  return isValidPayloadMetadata(payload) && isValidSnapshotProvenance(payload.provenance)
    && isRecord(payload.kpis) && validateKpis(payload.kpis)
    && isValidPublicImpactAggregateStructure(payload.aggregates);
}

type UnknownRecord = Record<string, unknown>;

function isRecord(value: unknown): value is UnknownRecord {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  return true;
}

function isFiniteNonNegativeNumber(value: unknown): value is number {
  if (typeof value !== "number") return false;
  if (!Number.isFinite(value) || value < 0) return false;
  return true;
}

function isNullableFiniteNonNegativeNumber(value: unknown): value is number | null {
  if (value === null) return true;
  return isFiniteNonNegativeNumber(value);
}

function isValidPayloadMetadata(payload: Partial<PublicImpactSnapshotPayload>): boolean {
  return Boolean(payload.period && isValidPeriod(payload.period)
    && typeof payload.generatedAt === "string"
    && typeof payload.methodologyVersion === "string"
    && (payload.projectionVersion === undefined || typeof payload.projectionVersion === "string")
    && typeof payload.resultsContractVersion === "string");
}

function isValidPeriod(period: PublicImpactSnapshotPayload["period"] | undefined): boolean {
  return Boolean(period && typeof period.fromDate === "string"
    && typeof period.toDate === "string" && period.timezone === "UTC");
}

function isValidSnapshotProvenance(value: PublicImpactSnapshotPayload["provenance"] | undefined): boolean {
  if (!value) return false;
  const validSourceRpc = value.sourceRpc === "public.load_public_landing_action_summary_incremental"
    || value.sourceRpc === "public.load_public_landing_action_summary";
  const validSourceMode = value.sourceMode === undefined || value.sourceMode === "incremental" || value.sourceMode === "rebuild";
  if (!validSourceRpc || !validSourceMode) return false;
  return isValidSnapshotScope(value.scope) && Array.isArray(value.calculationDomain)
    && value.calculationDomain.every((entry) => typeof entry === "string");
}

function isValidSnapshotScope(value: PublicImpactSnapshotPayload["provenance"]["scope"] | undefined): boolean {
  return Boolean(value && value.actionType === "action" && value.status === "approved"
    && value.visibility === "visible" && value.excludesTestDemoData === true
    && typeof value.floorDate === "string");
}

function hasFiniteNonNegativeFields(
  value: UnknownRecord,
  fields: readonly string[],
): boolean {
  return fields.every((field) => isFiniteNonNegativeNumber(value[field]));
}

function isValidActionDistribution(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.every(
      (entry) =>
        isRecord(entry) &&
        typeof entry.key === "string" &&
        entry.key.length > 0 &&
        typeof entry.category === "string" &&
        entry.category.length > 0 &&
        isFiniteNonNegativeNumber(entry.count),
    )
  );
}

function isValidClassificationWarnings(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.every(
      (entry) =>
        isRecord(entry) &&
        typeof entry.code === "string" &&
        entry.code.length > 0 &&
        isFiniteNonNegativeNumber(entry.count),
    )
  );
}

function isValidStreetCleaningSavings(value: unknown): boolean {
  return (
    isRecord(value) &&
    hasFiniteNonNegativeFields(value, [
      "wasteKg",
      "durationMinutes",
      "actionHours",
      "massEstimateEuros",
      "timeEstimateEuros",
      "lowerBoundEuros",
      "upperBoundEuros",
    ])
  );
}

function isValidConditionLabel(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const hasBothLanguages = typeof value.fr === "string" && typeof value.en === "string";
  return hasBothLanguages;
}

function isKnownMassProvenance(value: unknown): boolean {
  const known = value === "measured" || value === "estimated" || value === "mixed" || value === "unknown";
  return known;
}

function isStringArray(value: unknown): boolean {
  if (!Array.isArray(value)) return false;
  return value.every((entry) => typeof entry === "string");
}

function isValidConditionName(value: string): boolean {
  const known = MEGOTS_CONDITIONS.includes(value as (typeof MEGOTS_CONDITIONS)[number]);
  return known;
}

function isValidImpactTerrainConditionEntry(value: unknown): boolean {
  if (!isRecord(value) || typeof value.condition !== "string") return false;
  return isValidConditionName(value.condition) && isValidConditionLabel(value.label)
    && isFiniteNonNegativeNumber(value.count)
    && isNullableFiniteNonNegativeNumber(value.estimatedWeightKg)
    && isKnownMassProvenance(value.massProvenance)
    && isStringArray(value.conversionVersions);
}

function isValidImpactTerrainResults(value: unknown): boolean {
  if (!isRecord(value)) {
    return false;
  }

  return (
    hasFiniteNonNegativeFields(value, [
      "wasteKg",
      "wasteKnownActions",
      "wasteCoverageRate",
      "wasteBagsEquivalent",
      "wasteMechanicalBicyclesEquivalent",
      "buttsTotal",
      "qualifiedButtsTotal",
      "unqualifiedButtsTotal",
      "buttsDistanceMeters",
      "co2eKg",
      "co2eGrams",
      "co2CarKilometers",
      "co2ParisMoscowCarTrips",
      "co2ParisNewYorkFlightShares",
      "waterLiters",
      "waterOlympicPools",
      "waterFrenchPersonYears",
    ]) &&
    Array.isArray(value.buttsByCondition) &&
    value.buttsByCondition.every(isValidImpactTerrainConditionEntry) &&
    isNullableFiniteNonNegativeNumber(value.estimatedButtsWeightKg) &&
    (value.buttsMassProvenance === null ||
      value.buttsMassProvenance === "measured" ||
      value.buttsMassProvenance === "estimated" ||
      value.buttsMassProvenance === "mixed" ||
      value.buttsMassProvenance === "unknown") &&
    Array.isArray(value.buttsMassConversionVersions) &&
    value.buttsMassConversionVersions.every(
      (version) => typeof version === "string",
    )
  );
}

function isValidHistoricalImpactTerrainConditionEntry(
  value: unknown,
): boolean {
  if (!isRecord(value) || typeof value.condition !== "string") return false;
  return isValidConditionName(value.condition) && isValidConditionLabel(value.label)
    && isFiniteNonNegativeNumber(value.count) && isValidHistoricalConditionMetadata(value);
}

function isValidHistoricalConditionMetadata(value: UnknownRecord): boolean {
  const weightIsValid = value.estimatedWeightKg === undefined || isNullableFiniteNonNegativeNumber(value.estimatedWeightKg);
  const provenanceIsValid = value.massProvenance === undefined || isKnownMassProvenance(value.massProvenance);
  const versionsAreValid = value.conversionVersions === undefined || isStringArray(value.conversionVersions);
  return weightIsValid && provenanceIsValid && versionsAreValid;
}

function isValidHistoricalImpactOptionalFields(value: UnknownRecord): boolean {
  const knownActionsValid = value.wasteKnownActions === undefined || isFiniteNonNegativeNumber(value.wasteKnownActions);
  const coverageValid = value.wasteCoverageRate === undefined || isFiniteNonNegativeNumber(value.wasteCoverageRate);
  const provenanceValid = value.buttsMassProvenance === undefined || value.buttsMassProvenance === null
    || isKnownMassProvenance(value.buttsMassProvenance);
  const versionsValid = value.buttsMassConversionVersions === undefined || isStringArray(value.buttsMassConversionVersions);
  return knownActionsValid && coverageValid && provenanceValid && versionsValid;
}

function isValidHistoricalImpactTerrainResults(value: unknown): boolean {
  if (!isRecord(value)) {
    return false;
  }

  return (
    isValidHistoricalImpactOptionalFields(value) &&
    hasFiniteNonNegativeFields(value, [
      "wasteKg",
      "wasteBagsEquivalent",
      "wasteMechanicalBicyclesEquivalent",
      "buttsTotal",
      "qualifiedButtsTotal",
      "unqualifiedButtsTotal",
      "buttsDistanceMeters",
      "co2eKg",
      "co2eGrams",
      "co2CarKilometers",
      "co2ParisMoscowCarTrips",
      "co2ParisNewYorkFlightShares",
      "waterLiters",
      "waterOlympicPools",
      "waterFrenchPersonYears",
    ]) &&
    Array.isArray(value.buttsByCondition) &&
    value.buttsByCondition.every(isValidHistoricalImpactTerrainConditionEntry) &&
    isNullableFiniteNonNegativeNumber(value.estimatedButtsWeightKg)
  );
}

function isValidPublicImpactKpiStructure(value: unknown): boolean {
  return isValidPublicImpactKpiStructureWithImpactTerrain(
    value,
    isValidImpactTerrainResults,
  );
}

function isValidPublicImpactKpiStructureWithImpactTerrain(
  value: unknown,
  validateImpactTerrain: (value: unknown) => boolean,
): boolean {
  if (!isRecord(value)) {
    return false;
  }

  const optionalNumericFields = [
    "actionsCount",
    "wasteKnownActions",
    "wasteCoverageRate",
    "participantsKnownActions",
    "participantsUnknownActions",
  ];

  return (
    isFiniteNonNegativeNumber(value.participantsTotal) &&
    isFiniteNonNegativeNumber(value.totalDurationMinutes) &&
    isFiniteNonNegativeNumber(value.totalDurationHours) &&
    isValidActionDistribution(value.actionDistribution) &&
    isValidClassificationWarnings(value.classificationWarnings) &&
    isValidStreetCleaningSavings(value.streetCleaningSavings) &&
    validateImpactTerrain(value.impactTerrain) &&
    optionalNumericFields.every(
      (field) =>
        value[field] === undefined || isFiniteNonNegativeNumber(value[field]),
    )
  );
}

function isValidHistoricalPublicImpactKpiStructure(value: unknown): boolean {
  return isValidPublicImpactKpiStructureWithImpactTerrain(
    value,
    isValidHistoricalImpactTerrainResults,
  );
}

export function isValidHistoricalPublicImpactSnapshotPayload(
  value: unknown,
): value is PublicImpactSnapshotPayload {
  return isValidPublicImpactSnapshotEnvelope(
    value,
    isValidHistoricalPublicImpactKpiStructure,
  );
}

function isValidPublicImpactAggregateStructure(value: unknown): boolean {
  return (
    isRecord(value) &&
    isFiniteNonNegativeNumber(value.visibleActions) &&
    isFiniteNonNegativeNumber(value.distinctLocations)
  );
}
