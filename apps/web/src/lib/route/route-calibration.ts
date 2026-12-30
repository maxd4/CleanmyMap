import {
  normalizeActionPreparationData,
} from "./route-operational";
import {
  normalizeVolunteerParticipation,
  resolveEffectiveVolunteerUnits,
} from "@/lib/actions/volunteer-participation";
import {
  finiteNonNegativeNullable,
  isPlausibleDuration,
  resolveCigaretteButtsProvenance,
  resolveMissingDatasetFields,
  resolveNullableParticipantsCount,
  resolveOperationalRouteDistanceKm,
  resolveWasteProvenance,
} from "./route-calibration-helpers";
import {
  isRouteCalibrationContext,
} from "./route-calibration-validation";
import { operationalRouteMatchesPlannerSnapshot } from "./route-provenance";
import { isCryptographicallyVerifiedPlannerSnapshotContext } from "./route-calibration-server-validation";
import { isActionRouteVersioning } from "./route-active-version";
import type {
  ApprovedActionForCalibration,
  RouteCalibrationContext,
  RouteCalibrationDataset as BaseRouteCalibrationDataset,
  RouteCalibrationDatasetEntry,
  RouteCalibrationSample,
} from "./route-calibration-types";
import { ROUTE_CALIBRATION_DATASET_VERSION } from "./route-calibration-contract";
import { assessRouteCalibrationReadiness } from "./route-calibration-helpers";

export {
  ROUTE_CALIBRATION_CONTEXT_VERSION,
  ROUTE_CLEANUP_DURATION_CONTRACT_VERSION,
} from "./route-calibration-contract";
export type {
  RouteCalibrationStatus,
} from "./route-calibration-contract";
export {
  isRouteCalibrationContext,
  isServerVerifiedPlannerSnapshotContext,
} from "./route-calibration-validation";
export {
  buildRouteCalibrationContext,
  buildRoutePlannerSnapshot,
  buildVerifiedRouteCalibrationContext,
} from "./route-calibration-context";
export { estimateRouteCleanupDuration } from "./route-calibration-duration";
export { preserveHistoricalRouteCalibrationContext } from "./route-calibration-history";
export type {
  ApprovedActionForCalibration,
  RouteCalibrationContext,
  RoutePlannerSnapshot,
  RouteCleanupDurationEstimate,
} from "./route-calibration-types";

export type RouteCalibrationDataset = BaseRouteCalibrationDataset & {
  version: typeof ROUTE_CALIBRATION_DATASET_VERSION;
};

export function buildCalibrationDataset(
  actions: readonly ApprovedActionForCalibration[],
  options: {
    independentValidationAvailable?: boolean;
    requireVerifiedPlannerProvenance?: boolean;
  } = {},
): RouteCalibrationDataset {
  const entries = actions.map((action) =>
    buildCalibrationDatasetEntry(action, options),
  );
  const samples = entries.flatMap((entry) => (entry.status === "included" ? [entry.sample] : []));
  return {
    version: ROUTE_CALIBRATION_DATASET_VERSION,
    entries,
    samples,
    exclusions: entries.flatMap((entry) => (entry.status === "excluded" ? [entry] : [])),
    readiness: assessRouteCalibrationReadiness({
      samples,
      runtimeHistoricalBridgeAvailable: samples.length > 0,
      independentValidationAvailable: options.independentValidationAvailable,
    }),
  };
}

function hasServerVerifiedActiveRoute(
  preparationData: ApprovedActionForCalibration["preparationData"],
): boolean {
  return Boolean(
    preparationData?.routeGeometryProvenance === "server_verified" &&
      isActionRouteVersioning(preparationData.routeVersioning) &&
      preparationData.routeVersioning.active.operationalRoute.routes.length > 0,
  );
}

function buildCalibrationDatasetEntry(
  action: ApprovedActionForCalibration,
  options: { requireVerifiedPlannerProvenance?: boolean },
): RouteCalibrationDatasetEntry {
  const preparation = prepareCalibrationDatasetEntry(action, options);
  if (preparation.status === "excluded") return preparation;
  return { status: "included", sample: buildCalibrationSample({ action, ...preparation }) };
}

type PreparedCalibrationEntry = Extract<RouteCalibrationDatasetEntry, { status: "excluded" }>
  | ({ status: "ready" } & CalibrationSamplePreparation);

function prepareCalibrationDatasetEntry(
  action: ApprovedActionForCalibration,
  options: { requireVerifiedPlannerProvenance?: boolean },
): PreparedCalibrationEntry {
  const context = resolveVerifiedCalibrationContext(action, options);
  if (context.status === "excluded") return context;
  return buildPreparedCalibrationEntry(action, context.context);
}

function resolveVerifiedCalibrationContext(
  action: ApprovedActionForCalibration,
  options: { requireVerifiedPlannerProvenance?: boolean },
): { status: "ready"; context: RouteCalibrationContext } | Extract<RouteCalibrationDatasetEntry, { status: "excluded" }> {
  if (action.status !== "approved") return { status: "excluded", actionId: action.id, reason: "not_approved" };
  const context = action.preparationData?.routeCalibrationContext;
  if (!context) return { status: "excluded", actionId: action.id, reason: "missing_historical_context" };
  if (!isRouteCalibrationContext(context)) return { status: "excluded", actionId: action.id, reason: "invalid_historical_context" };
  const requireVerified = options.requireVerifiedPlannerProvenance ?? true;
  if (requireVerified && !isCryptographicallyVerifiedPlannerSnapshotContext(context)) {
    return { status: "excluded", actionId: action.id, reason: "unverified_historical_context" };
  }
  return { status: "ready", context };
}

function buildPreparedCalibrationEntry(
  action: ApprovedActionForCalibration,
  context: CalibrationSamplePreparation["context"],
): PreparedCalibrationEntry {
  const plannerSnapshot = context.plannerSnapshot ? structuredClone(context.plannerSnapshot) : null;
  const preparationData = action.preparationData ? normalizeActionPreparationData(action.preparationData) : null;
  const operationalRoute = preparationData?.operationalRoute ? structuredClone(preparationData.operationalRoute) : null;
  const mismatch = operationalRoute && plannerSnapshot && !hasServerVerifiedActiveRoute(preparationData)
    && !operationalRouteMatchesPlannerSnapshot(operationalRoute, plannerSnapshot);
  if (mismatch) return { status: "excluded", actionId: action.id, reason: "operational_route_snapshot_mismatch" };
  return { status: "ready", context, plannerSnapshot, preparationData, operationalRoute };
}


type CalibrationSamplePreparation = {
  context: RouteCalibrationContext;
  plannerSnapshot: RouteCalibrationSample["plannerSnapshot"];
  preparationData: ApprovedActionForCalibration["preparationData"] | null;
  operationalRoute: RouteCalibrationSample["operationalRoute"];
};

type CalibrationSampleInput = CalibrationSamplePreparation & { action: ApprovedActionForCalibration };

type VolunteerFacts = {
  volunteerData: RouteCalibrationSample["volunteers"];
  participantsCount: number | null;
  effectiveVolunteerUnits: number | null;
};

type MeasurementFacts = {
  ordinaryWasteProvenance: RouteCalibrationSample["ordinaryWaste"]["provenance"];
  cigaretteButtsMeasurements: RouteCalibrationSample["cigaretteButtsMeasurement"]["measurements"];
  cigaretteButtsProvenance: RouteCalibrationSample["cigaretteButtsMeasurement"]["provenance"];
  durationMinutes: number | null;
  missing: string[];
};

function buildCalibrationSample(input: CalibrationSampleInput): RouteCalibrationSample {
  const volunteers = resolveVolunteerFacts(input);
  const measurements = resolveMeasurementFacts(input, volunteers.participantsCount);
  return {
    actionId: input.action.id,
    historicalWorkload: input.context.candidates.map((candidate) => ({
      candidateId: candidate.candidateId,
      family: candidate.family,
      cleanupWorkload: structuredClone(candidate.cleanupWorkload),
    })),
    volunteersPresent: volunteers.participantsCount,
    durationMinutes: measurements.durationMinutes,
    wasteKg: finiteNonNegativeNullable(input.action.wasteKg) ? input.action.wasteKg : null,
    cigaretteButts: resolveSampleButtCount(input.action, measurements.cigaretteButtsMeasurements),
    actionDate: input.action.actionDate,
    locationLabel: input.action.locationLabel,
    plannerSnapshot: input.plannerSnapshot,
    operationalRoute: input.operationalRoute,
    placeType: input.action.placeType ?? input.preparationData?.placeType ?? null,
    distance: buildSampleDistance(input),
    duration: buildSampleDuration(measurements.durationMinutes),
    ordinaryWaste: buildOrdinaryWaste(input.action, measurements.ordinaryWasteProvenance),
    cigaretteButtsMeasurement: buildButtsMeasurement(input.action, measurements),
    volunteers: volunteers.volunteerData,
    participantsCount: volunteers.participantsCount,
    effectiveVolunteerUnits: volunteers.effectiveVolunteerUnits,
    contractVersions: buildContractVersions(input, volunteers.volunteerData, measurements),
    quality: buildSampleQuality(input.action, measurements),
  };
}

function resolveVolunteerFacts(input: CalibrationSampleInput): VolunteerFacts {
  const volunteerInput = input.action.volunteerParticipation
    ?? input.preparationData?.volunteerParticipation
    ?? null;
  const normalized = volunteerInput ? normalizeVolunteerParticipation(volunteerInput) : null;
  const volunteerData = normalized ?? {
    childrenCount: null,
    adultCount: null,
    retiredCount: null,
    participantsCount: null,
    effectiveVolunteerUnits: null,
    effectiveVolunteerUnitsFormulaVersion: null,
  };
  return {
    volunteerData,
    participantsCount: resolveNullableParticipantsCount(normalized, input.action.volunteersCount),
    effectiveVolunteerUnits: resolveEffectiveVolunteerUnits(normalized),
  };
}

function resolveMeasurementFacts(
  input: CalibrationSampleInput,
  participantsCount: number | null,
): MeasurementFacts {
  const { action, plannerSnapshot, operationalRoute } = input;
  const cigaretteButtsMeasurements = action.cigaretteButtsMeasurements
    ? structuredClone(action.cigaretteButtsMeasurements)
    : null;
  return {
    ordinaryWasteProvenance: resolveWasteProvenance(action.wasteKg, action.wasteMeasurementMethod),
    cigaretteButtsMeasurements,
    cigaretteButtsProvenance: resolveButtsProvenance(action, cigaretteButtsMeasurements),
    durationMinutes: isPlausibleDuration(action.durationMinutes) ? action.durationMinutes : null,
    missing: resolveMissingDatasetFields({ action, participantsCount, cigaretteButtsMeasurements, plannerSnapshot, operationalRoute }),
  };
}

function resolveButtsProvenance(
  action: ApprovedActionForCalibration,
  measurements: MeasurementFacts["cigaretteButtsMeasurements"],
): MeasurementFacts["cigaretteButtsProvenance"] {
  if (measurements) return resolveCigaretteButtsProvenance(measurements);
  return action.cigaretteButts === null ? "missing" : "unknown";
}

function resolveSampleButtCount(
  action: ApprovedActionForCalibration,
  measurements: MeasurementFacts["cigaretteButtsMeasurements"],
): number | null {
  if (finiteNonNegativeNullable(action.cigaretteButts)) return action.cigaretteButts;
  return measurements?.cigaretteButtsCount ?? null;
}

function buildSampleDistance(input: CalibrationSampleInput): RouteCalibrationSample["distance"] {
  const plannerDistance = input.plannerSnapshot?.distance.totalKm;
  return {
    plannerRecommendedKm: finiteNonNegativeNullable(plannerDistance) ? plannerDistance : null,
    operationalRouteKm: resolveOperationalRouteDistanceKm(input.operationalRoute),
  };
}

function buildSampleDuration(minutes: number | null): RouteCalibrationSample["duration"] {
  return {
    totalMinutes: minutes,
    definition: "walking_plus_collection_sorting_weighing",
    source: minutes === null ? "missing" : "action.duration_minutes",
    components: { walkingMinutes: null, collectionMinutes: null, sortingMinutes: null, weighingMinutes: null },
  };
}

function buildOrdinaryWaste(
  action: ApprovedActionForCalibration,
  provenance: RouteCalibrationSample["ordinaryWaste"]["provenance"],
): RouteCalibrationSample["ordinaryWaste"] {
  return {
    wasteKg: finiteNonNegativeNullable(action.wasteKg) ? action.wasteKg : null,
    measurementMethod: action.wasteMeasurementMethod ?? null,
    provenance,
    breakdown: action.wasteBreakdown ? structuredClone(action.wasteBreakdown) : null,
  };
}

function buildButtsMeasurement(
  action: ApprovedActionForCalibration,
  facts: MeasurementFacts,
): RouteCalibrationSample["cigaretteButtsMeasurement"] {
  return {
    measurements: facts.cigaretteButtsMeasurements,
    legacyCount: facts.cigaretteButtsMeasurements ? null : action.cigaretteButts,
    provenance: facts.cigaretteButtsProvenance,
  };
}

function buildContractVersions(
  input: CalibrationSampleInput,
  volunteerData: RouteCalibrationSample["volunteers"],
  facts: MeasurementFacts,
): RouteCalibrationSample["contractVersions"] {
  return {
    routeCalibration: input.context.version,
    plannerSnapshot: input.plannerSnapshot?.version ?? null,
    operationalRoute: input.operationalRoute?.version ?? null,
    cleanupWorkload: input.context.cleanupWorkloadVersion,
    effectiveVolunteerUnits: volunteerData.effectiveVolunteerUnitsFormulaVersion,
    cigaretteButtsConversion: facts.cigaretteButtsMeasurements?.cigaretteButtsConversionFormulaVersion ?? null,
    dataQuality: input.action.dataQuality?.version ?? null,
  };
}

function buildSampleQuality(
  action: ApprovedActionForCalibration,
  facts: MeasurementFacts,
): RouteCalibrationSample["quality"] {
  const ordinaryWasteAvailable = finiteNonNegativeNullable(action.wasteKg);
  const cigaretteButtsAvailable = finiteNonNegativeNullable(action.cigaretteButts)
    || facts.cigaretteButtsMeasurements?.cigaretteButtsCount != null;
  return {
    status: resolveQualityStatus(facts.missing, ordinaryWasteAvailable, cigaretteButtsAvailable),
    ordinaryWasteAvailable,
    cigaretteButtsAvailable,
    missing: facts.missing,
    dataQuality: action.dataQuality ? structuredClone(action.dataQuality) : null,
  };
}

function resolveQualityStatus(missing: string[], wasteAvailable: boolean, buttsAvailable: boolean): RouteCalibrationSample["quality"]["status"] {
  if (missing.length === 0) return "complete";
  return wasteAvailable || buttsAvailable ? "partial" : "insufficient";
}
