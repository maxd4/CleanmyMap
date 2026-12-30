import {
  ACTION_DATA_MEASURE_LIMITS,
} from "@/lib/actions/quality/data-quality-types";
import type {
  ActionCigaretteButtsMeasurements,
  CigaretteButtsProvenance,
} from "@/lib/waste/cigarette-butts";
import type { ActionWasteMeasurementMethod } from "@/lib/waste/measurement";
import type { ActionVolunteerParticipation } from "@/lib/actions/volunteer-participation";
import type {
  ApprovedActionForCalibration,
  RouteCalibrationReadiness,
  RouteCalibrationReadinessReason,
  RouteCalibrationMeasurementProvenance,
  RouteCalibrationSample,
  RoutePlannerSnapshot,
} from "./route-calibration-types";
export { coverage, hasRepeatedKeyWithDifferentValue } from "./route-calibration-metrics";
import { coverage, hasRepeatedKeyWithDifferentValue } from "./route-calibration-metrics";

type OperationalRouteForCalibration = {
  routes: readonly { geometry: { distanceKm: number | null } }[];
};

export function resolveNullableParticipantsCount(
  participation: ActionVolunteerParticipation | null,
  legacyVolunteersCount: number | null,
): number | null {
  if (participation?.participantsCount !== null && participation?.participantsCount !== undefined) {
    return finiteNonNegativeNullable(participation.participantsCount)
      ? Math.trunc(participation.participantsCount)
      : null;
  }
  return finiteNonNegativeNullable(legacyVolunteersCount)
    ? Math.trunc(legacyVolunteersCount)
    : null;
}

export function resolveWasteProvenance(
  wasteKg: number | null,
  method: ActionWasteMeasurementMethod | null | undefined,
): RouteCalibrationMeasurementProvenance {
  if (!finiteNonNegativeNullable(wasteKg)) return "missing";
  if (method === "estimation_visuelle") return "estimated";
  if (method === "balance_suspendue" || method === "balance_au_sol") {
    return "measured";
  }
  return "unknown";
}

export function resolveCigaretteButtsProvenance(
  measurements: ActionCigaretteButtsMeasurements,
): CigaretteButtsProvenance | "missing" {
  if (measurements.cigaretteButtsCount !== null) {
    return measurements.cigaretteButtsCountProvenance;
  }
  if (measurements.cigaretteButtsMassKg !== null) {
    return measurements.cigaretteButtsMassProvenance;
  }
  if (measurements.cigaretteButtsVolumeLiters !== null) {
    return measurements.cigaretteButtsVolumeProvenance;
  }
  return "missing";
}

export function resolveOperationalRouteDistanceKm(operationalRoute: OperationalRouteForCalibration | null): number | null {
  if (!operationalRoute || operationalRoute.routes.length === 0) return null;
  const distances = operationalRoute.routes.map((route) => route.geometry.distanceKm);
  return distances.every((distance) => finiteNonNegativeNullable(distance))
    ? distances.reduce((total, distance) => total + distance, 0)
    : null;
}

export function resolveMissingDatasetFields(input: {
  action: ApprovedActionForCalibration;
  participantsCount: number | null;
  cigaretteButtsMeasurements: ActionCigaretteButtsMeasurements | null;
  plannerSnapshot: RoutePlannerSnapshot | null;
  operationalRoute: OperationalRouteForCalibration | null;
}): string[] {
  const missing: string[] = [];
  if (!finiteNonNegativeNullable(input.action.wasteKg)) missing.push("ordinaryWaste.wasteKg");
  const cigaretteButtsAvailable =
    finiteNonNegativeNullable(input.action.cigaretteButts) ||
    input.cigaretteButtsMeasurements?.cigaretteButtsCount != null;
  if (!cigaretteButtsAvailable) missing.push("cigaretteButts.count");
  if (!isPlausibleDuration(input.action.durationMinutes)) missing.push("durationMinutes");
  if (input.participantsCount === null) missing.push("participantsCount");
  if (!input.plannerSnapshot) missing.push("plannerSnapshot");
  if (!input.operationalRoute) missing.push("operationalRoute");
  if (!input.action.placeType && !input.action.preparationData?.placeType) {
    missing.push("placeType");
  }
  return missing;
}

export function isPlausibleDuration(value: number | null | undefined): value is number {
  return (
    finiteNonNegativeNullable(value) &&
    value <= ACTION_DATA_MEASURE_LIMITS.durationMinutesMax
  );
}

export function finiteNonNegativeNullable(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

type ReadinessInput = {
  samples: readonly RouteCalibrationSample[];
  runtimeHistoricalBridgeAvailable?: boolean;
  independentValidationAvailable?: boolean;
};

type ReadinessSignals = {
  samples: readonly RouteCalibrationSample[];
  sampleCount: number;
  wasteSamples: RouteCalibrationSample[];
  buttsSamples: RouteCalibrationSample[];
  plannerSnapshotSamples: RouteCalibrationSample[];
  workloadSignatures: Set<string>;
  wasteValues: Set<number | null>;
  buttsValues: Set<number | null>;
  volunteerValues: Set<number>;
  placeTypes: Set<string>;
  volunteerCompositions: Set<string>;
  repeatedWorkloadWithDifferentVolunteers: boolean;
  repeatedVolunteersWithDifferentWorkload: boolean;
};

export function assessRouteCalibrationReadiness(input: ReadinessInput): RouteCalibrationReadiness {
  const signals = collectReadinessSignals(input.samples);
  const reasons = resolveReadinessReasons(signals, input);
  return {
    calibrationStatus: reasons.length === 0 ? "ready" : "data_insufficient",
    reasons,
    sampleCount: signals.sampleCount,
    axisCoverage: {
      ordinaryWaste: coverage(signals.wasteSamples.length, signals.sampleCount),
      cigaretteButts: coverage(signals.buttsSamples.length, signals.sampleCount),
    },
    diversity: {
      ordinaryWaste: signals.wasteValues.size,
      cigaretteButts: signals.buttsValues.size,
      placeTypes: signals.placeTypes.size,
      volunteerCompositions: signals.volunteerCompositions.size,
      historicalWorkloads: signals.workloadSignatures.size,
    },
    plannerSnapshotCoverage: coverage(signals.plannerSnapshotSamples.length, signals.sampleCount),
  };
}

function collectReadinessSignals(samples: readonly RouteCalibrationSample[]): ReadinessSignals {
  const wasteSamples = samples.filter((sample) => sample.wasteKg !== null);
  const buttsSamples = samples.filter((sample) => sample.cigaretteButts !== null);
  const plannerSnapshotSamples = samples.filter((sample) => sample.plannerSnapshot !== null);
  const workloadSignatures = new Set(samples.map((sample) => JSON.stringify(sample.historicalWorkload)));
  const wasteValues = new Set(wasteSamples.map((sample) => sample.wasteKg));
  const buttsValues = new Set(buttsSamples.map((sample) => sample.cigaretteButts));
  const volunteerValues = new Set(samples.map((sample) => sample.volunteersPresent)
    .filter((value): value is number => value !== null));
  const placeTypes = new Set(samples.map((sample) => sample.placeType)
    .filter((value): value is string => Boolean(value)));
  const volunteerCompositions = collectVolunteerCompositions(samples);
  return {
    samples, sampleCount: samples.length, wasteSamples, buttsSamples, plannerSnapshotSamples,
    workloadSignatures, wasteValues, buttsValues, volunteerValues, placeTypes, volunteerCompositions,
    repeatedWorkloadWithDifferentVolunteers: hasRepeatedKeyWithDifferentValue(
      samples, (sample) => JSON.stringify(sample.historicalWorkload), (sample) => String(sample.volunteersPresent)),
    repeatedVolunteersWithDifferentWorkload: hasRepeatedKeyWithDifferentValue(
      samples, (sample) => String(sample.volunteersPresent), (sample) => JSON.stringify(sample.historicalWorkload)),
  };
}

function collectVolunteerCompositions(samples: readonly RouteCalibrationSample[]): Set<string> {
  const unknown = JSON.stringify({ childrenCount: null, adultCount: null, retiredCount: null });
  return new Set(samples.map((sample) => JSON.stringify({
    childrenCount: sample.volunteers.childrenCount,
    adultCount: sample.volunteers.adultCount,
    retiredCount: sample.volunteers.retiredCount,
  })).filter((value) => value !== unknown));
}

function resolveReadinessReasons(
  signals: ReadinessSignals,
  input: ReadinessInput,
): RouteCalibrationReadinessReason[] {
  const reasons: RouteCalibrationReadinessReason[] = [];
  addSampleCoverageReasons(signals, reasons);
  addDiversityReasons(signals, reasons);
  if (!input.runtimeHistoricalBridgeAvailable) reasons.push("historical_runtime_bridge_missing");
  if (signals.plannerSnapshotSamples.length < signals.sampleCount) reasons.push("planner_snapshot_coverage_insufficient");
  if (!input.independentValidationAvailable) reasons.push("independent_validation_unavailable");
  return reasons;
}

function addSampleCoverageReasons(signals: ReadinessSignals, reasons: RouteCalibrationReadinessReason[]): void {
  if (signals.sampleCount === 0) reasons.push("no_samples");
  if (signals.wasteSamples.length === 0) reasons.push("ordinary_waste_has_no_coverage");
  else if (signals.wasteValues.size < 2) reasons.push("ordinary_waste_has_no_variation");
  if (signals.buttsSamples.length === 0) reasons.push("cigarette_butts_has_no_coverage");
  else if (signals.buttsValues.size < 2) reasons.push("cigarette_butts_has_no_variation");
}

function addDiversityReasons(signals: ReadinessSignals, reasons: RouteCalibrationReadinessReason[]): void {
  if (signals.placeTypes.size < 2) reasons.push("place_type_has_no_diversity");
  if (signals.volunteerCompositions.size < 2) reasons.push("volunteer_composition_has_no_diversity");
  if (signals.workloadSignatures.size < 2) reasons.push("workload_has_no_diversity");
  const dissociable = signals.repeatedWorkloadWithDifferentVolunteers
    && signals.repeatedVolunteersWithDifferentWorkload && signals.volunteerValues.size >= 2;
  if (!dissociable) reasons.push("workload_and_volunteers_are_not_dissociable");
}

export function sameStringSet(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value) => right.includes(value));
}
