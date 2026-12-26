import type { UnifiedSourceHealth } from "@/lib/actions/unified-source/types";
import type { RouteDataLayers } from "./route-data-status";
import type { RouteStop } from "./route-contract";
import type { RoutePlanningMode } from "./route-planning-mode";
import {
  MAX_ROUTE_GUIDED_SECTOR_RADIUS_KM,
  MAX_ROUTE_GUIDED_WAYPOINTS_PER_GROUP,
  ROUTE_TERRITORIAL_GUIDED_LEGACY_VERSION,
  ROUTE_TERRITORIAL_GUIDED_VERSION,
  isRouteGuidedBudget,
  isRouteGuidedSector,
  isRoutePlannedWaypoint,
} from "./route-planning-mode";
import { routeDistanceKm } from "./route-planner-primitives";
import type { RoutePlannerOrigin } from "./route-planner";
import type { RoutePredictionSummary } from "./route-predicted-targets";
import type {
  RoutePlannerSnapshot,
  RoutePlannerSnapshotGroup,
} from "./route-calibration-types";
import { isCoordinate, isRouteGeometry } from "./route-geometry-validation";
import { isRouteOperationalBudget } from "./route-operational-budget-contract";
import { isPlannerWeatherContext } from "@/lib/weather/planner-weather";
import { sameStringSet } from "./route-calibration-helpers";
import { isRouteStartSelection } from "./route-start-location";
import { isRoutePollutionPotential } from "./route-pollution-potential";
import { isRoutePollutionRelevanceAssessment } from "./route-pollution-relevance";

export function isRoutePlannerSnapshot(
  value: unknown,
  expectedVersion?: string,
): value is RoutePlannerSnapshot {
  if (!value || typeof value !== "object") return false;
  const snapshot = value as Partial<RoutePlannerSnapshot>;
  const version = snapshot.version;
  if (typeof version !== "string" || !isSupportedSnapshotVersion(version)) {
    return false;
  }

  return (
    (expectedVersion === undefined || version === expectedVersion) &&
    SNAPSHOT_VALIDATORS[version as SupportedSnapshotVersion](snapshot)
  );
}

const SUPPORTED_SNAPSHOT_VERSIONS = [
  "route-planner-snapshot-v1",
] as const;
type SupportedSnapshotVersion = (typeof SUPPORTED_SNAPSHOT_VERSIONS)[number];

const SNAPSHOT_VALIDATORS: Record<
  SupportedSnapshotVersion,
  (snapshot: Partial<RoutePlannerSnapshot>) => boolean
> = {
  "route-planner-snapshot-v1": validateRoutePlannerSnapshotV1,
};

function isSupportedSnapshotVersion(value: string): boolean {
  return (SUPPORTED_SNAPSHOT_VERSIONS as readonly string[]).includes(value);
}

function validateRoutePlannerSnapshotV1(
  snapshot: Partial<RoutePlannerSnapshot>,
): boolean {
  return (
    isSnapshotIdentity(snapshot, "route-planner-snapshot-v1") &&
    isSnapshotModels(snapshot.modelVersions, snapshot, "route-planner-snapshot-v1") &&
    isSnapshotParameters(snapshot.parameters) &&
    isSnapshotSelections(snapshot) &&
    isSnapshotDistance(snapshot.distance) &&
    isRouteGeometry(snapshot.geometry) &&
    Array.isArray(snapshot.groups) &&
    isSnapshotGroups(
      snapshot.groups,
      snapshot.parameters,
      snapshot.selectedCandidateIds,
    ) &&
    isRoutePlannerSnapshotProvenance(snapshot.provenance) &&
    (snapshot.weatherContext === undefined || isPlannerWeatherContext(snapshot.weatherContext)) &&
    (snapshot.guidedBudget === undefined || isRouteGuidedBudget(snapshot.guidedBudget)) &&
    (snapshot.plannerWarnings === undefined || isStringArray(snapshot.plannerWarnings)) &&
    (snapshot.pollutionPotential === undefined || isRoutePollutionPotential(snapshot.pollutionPotential))
    && (snapshot.pollutionRelevance === undefined || isRoutePollutionRelevanceAssessment(snapshot.pollutionRelevance))
  );
}

function isSnapshotIdentity(
  snapshot: Partial<RoutePlannerSnapshot>,
  version: string,
): boolean {
  return (
    isIsoDate(snapshot.generatedAt) &&
    typeof snapshot.engineVersion === "string" &&
    snapshot.engineVersion.length > 0 &&
    (version === "route-planner-snapshot-v1"
      ? snapshot.cleanupWorkloadVersion === "route-cleanup-workload-v1"
      : false)
  );
}

function isSnapshotModels(
  models: RoutePlannerSnapshot["modelVersions"] | undefined,
  snapshot: Partial<RoutePlannerSnapshot>,
  version: string,
): boolean {
  return (
    Boolean(models) &&
    typeof models?.planner === "string" &&
    models.planner.length > 0 &&
    models.planner === snapshot.engineVersion &&
    (version === "route-planner-snapshot-v1" &&
      models.cleanupWorkload === "route-cleanup-workload-v1") &&
    models.cleanupWorkload === snapshot.cleanupWorkloadVersion &&
    (models.prediction === null || typeof models.prediction === "string") &&
    (models.duration === null || typeof models.duration === "string")
  );
}

function isSnapshotParameters(
  parameters: RoutePlannerSnapshot["parameters"] | undefined,
): boolean {
  return Boolean(parameters) &&
    hasValidSnapshotPlanningPreferences(parameters) &&
    hasValidSnapshotPlanningLimits(parameters);
}

function hasValidSnapshotPlanningPreferences(
  parameters: RoutePlannerSnapshot["parameters"] | undefined,
): boolean {
  return (parameters?.routeTopology === undefined ||
      parameters.routeTopology === "loop" || parameters.routeTopology === "open") &&
    isRoutePlannerOrigin(parameters?.origin) &&
    isRoutePlanningMode(parameters?.planningMode) &&
    ["balanced", "waste", "cigarette_butts"].includes(parameters?.pickupPreference ?? "") &&
    ["all", "waste", "cigaretteButts"].includes(parameters?.effectiveRiskFocus ?? "") &&
    (parameters?.startLocation === undefined || isRouteStartSelection(parameters.startLocation));
}

function hasValidSnapshotPlanningLimits(
  parameters: RoutePlannerSnapshot["parameters"] | undefined,
): boolean {
  return finiteNonNegative(parameters?.travelBudgetMinutes) &&
    finiteIntegerBetween(parameters?.maxStops, 1, 200) &&
    finiteNumberBetween(parameters?.priorityVsTravel, 0, 100) &&
    finiteIntegerBetween(parameters?.volunteers, 0, 500) &&
    finiteIntegerBetween(parameters?.groupCount, 1, 12);
}

function isSnapshotSelections(snapshot: Partial<RoutePlannerSnapshot>): boolean {
  const selected = snapshot.selectedCandidateIds;
  const observed = snapshot.observedCandidateIds;
  const predicted = snapshot.predictedCandidateIds;
  return (
    isStringArray(selected) &&
    isStringArray(observed) &&
    isStringArray(predicted) &&
    hasUniqueValues(selected) &&
    hasUniqueValues(observed) &&
    hasUniqueValues(predicted) &&
    areDisjoint(observed, predicted) &&
    sameStringSet([...observed, ...predicted], selected) &&
    Array.isArray(snapshot.selectedStops) &&
    snapshot.selectedStops.every(isRouteStop) &&
    hasUniqueValues(snapshot.selectedStops.map(({ id }) => id)) &&
    sameStringSet(snapshot.selectedStops.map(({ id }) => id), selected)
  );
}

function isSnapshotGroups(
  groups: unknown[],
  parameters: RoutePlannerSnapshot["parameters"] | undefined,
  selectedCandidateIds: string[] | undefined,
): boolean {
  if (!parameters || !selectedCandidateIds || groups.length !== parameters.groupCount) return false;
  if (!groups.every(isRoutePlannerSnapshotGroup)) return false;
  const typedGroups = groups as RoutePlannerSnapshotGroup[];
  const groupIndexes = typedGroups.map(({ groupIndex }) => groupIndex);
  const assignedCandidateIds = typedGroups.flatMap(({ candidateIds }) => candidateIds);
  return (
    sameNumberSet(groupIndexes, Array.from({ length: parameters.groupCount }, (_, index) => index + 1)) &&
    hasUniqueValues(assignedCandidateIds) &&
    assignedCandidateIds.every((candidateId) => selectedCandidateIds.includes(candidateId)) &&
    typedGroups.reduce((sum, group) => sum + group.volunteerCount, 0) === parameters.volunteers
  );
}

function isSnapshotDistance(
  distance: RoutePlannerSnapshot["distance"] | undefined,
): boolean {
  return (
    Boolean(distance) &&
    finiteNonNegative(distance?.totalKm) &&
    finiteNonNegative(distance?.travelMinutes) &&
    finiteNonNegative(distance?.returnDistanceKm) &&
    finiteNonNegative(distance?.returnMinutes)
  );
}

function isRoutePlannerSnapshotGroup(
  value: unknown,
): value is RoutePlannerSnapshotGroup {
  if (!value || typeof value !== "object") return false;
  const group = value as Partial<RoutePlannerSnapshotGroup>;
  return (
    finiteIntegerBetween(group.groupIndex, 1, 12) &&
    finiteIntegerBetween(group.volunteerCount, 0, 500) &&
    isStringArray(group.candidateIds) &&
    isStringArray(group.reservedCandidateIds) &&
    finiteIntegerBetween(group.targetCount, 0, 200) &&
    finiteNonNegative(group.travelDistanceKm) &&
    finiteNonNegative(group.travelMinutes) &&
    finiteNonNegative(group.travelBudgetMinutes) &&
    typeof group.withinBudget === "boolean" &&
    isRouteGeometry(group.routeGeometry) &&
    (group.operationalBudget === null || isRouteOperationalBudget(group.operationalBudget)) &&
    (group.label === undefined || isNonEmptyString(group.label)) &&
    (group.plannedSector === undefined || isRouteGuidedSector(group.plannedSector)) &&
    (group.plannedWaypoints === undefined || (
      group.plannedWaypoints.length <= MAX_ROUTE_GUIDED_WAYPOINTS_PER_GROUP &&
      group.plannedWaypoints.every(isRoutePlannedWaypoint) &&
      group.plannedWaypoints.every((waypoint, index) => waypoint.order === index)
    )) &&
    (group.guidedBudget === undefined || isRouteGuidedBudget(group.guidedBudget)) &&
    (group.guidedSegments === undefined || group.guidedSegments.every(isRouteGuidedSegment)) &&
    (group.guidedRouting === undefined || isRouteGuidedRoutingAudit(group.guidedRouting))
  );
}

function isRouteGuidedSegment(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const segment = value as Record<string, unknown>;
  return (
    segment.kind === "origin-link" || segment.kind === "collection"
  ) &&
    (segment.fromWaypointId === null || typeof segment.fromWaypointId === "string") &&
    (segment.toWaypointId === null || typeof segment.toWaypointId === "string") &&
    finiteNonNegative(segment.distanceKm) &&
    finiteNonNegative(segment.estimatedMinutes) &&
    typeof segment.estimated === "boolean";
}

function isRouteGuidedRoutingAudit(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const audit = value as Record<string, unknown>;
  const budget = audit.budget as Record<string, unknown> | undefined;
  const guidedBudget = isRouteGuidedBudget(budget) ? budget : null;
  return (
    (audit.availability === "network" || audit.availability === "fallback-estimated") &&
    typeof audit.loopVerified === "boolean" &&
    typeof audit.originVerified === "boolean" &&
    typeof audit.waypointOrderVerified === "boolean" &&
    isStringArray(audit.waypointIds) &&
    (audit.sectorDeviationKm === null || finiteNonNegative(audit.sectorDeviationKm)) &&
    typeof audit.sectorWithinBounds === "boolean" &&
    (audit.sectorStatus === undefined || audit.sectorStatus === "within" || audit.sectorStatus === "outside" || audit.sectorStatus === "unknown") &&
    (audit.sectorStatus !== "unknown" || (audit.sectorDeviationKm === null && audit.sectorWithinBounds === false)) &&
    (audit.sectorStatus !== "within" || (audit.sectorDeviationKm !== null && audit.sectorWithinBounds === true)) &&
    (audit.sectorStatus !== "outside" || (audit.sectorDeviationKm !== null && audit.sectorWithinBounds === false)) &&
    (audit.warning === null || typeof audit.warning === "string") &&
    Boolean(budget) &&
    guidedBudget !== null &&
    finiteNonNegative((budget as Record<string, unknown>).travelMinutes) &&
    finiteNonNegative((budget as Record<string, unknown>).collectionMinutesAvailable) &&
    typeof (budget as Record<string, unknown>).withinBudget === "boolean"
  );
}

function isRoutePlannerSnapshotProvenance(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const provenance = value as Partial<RoutePlannerSnapshot["provenance"]>;
  const sourceHealth = provenance.sourceHealth;
  const dataLayers = provenance.dataLayers;
  const prediction = provenance.prediction;
  return (
    ["complete", "empty", "partial", "unavailable"].includes(
      provenance.dataStatus ?? "",
    ) &&
    isDataLayers(dataLayers) &&
    isSourceHealth(sourceHealth) &&
    isPredictionSummary(prediction)
  );
}

function isDataLayers(dataLayers: RouteDataLayers | undefined): boolean {
  return (
    Boolean(dataLayers) &&
    ["complete", "empty", "partial", "unavailable"].includes(
      dataLayers?.observed ?? "",
    ) &&
    ["available", "partial", "unavailable"].includes(
      dataLayers?.prediction ?? "",
    ) &&
    ["ok", "empty", "degraded"].includes(dataLayers?.recommendation ?? "")
  );
}

function isSourceHealth(sourceHealth: UnifiedSourceHealth | undefined): boolean {
  return (
    Boolean(sourceHealth) &&
    typeof sourceHealth?.partial === "boolean" &&
    isStringArray(sourceHealth?.failedSources) &&
    isStringArray(sourceHealth?.availableSources) &&
    Array.isArray(sourceHealth?.warnings) &&
    sourceHealth.warnings.every((warning) => typeof warning === "string")
  );
}

function isPredictionSummary(
  prediction: RoutePredictionSummary | null | undefined,
): boolean {
  return (
    prediction === null ||
    (typeof prediction === "object" &&
      ["available", "partial", "unavailable"].includes(prediction.status ?? "") &&
      (prediction.modelVersion === null || typeof prediction.modelVersion === "string") &&
      isStringArray(prediction.selectedCandidateIds))
  );
}

function isRouteStop(value: unknown): value is RouteStop {
  if (!value || typeof value !== "object") return false;
  const stop = value as Partial<RouteStop>;
  return (
    isNonEmptyString(stop.id) &&
    typeof stop.label === "string" &&
    isCoordinate([stop.latitude, stop.longitude]) &&
    finiteNonNegative(stop.segmentKm) &&
    finiteNonNegative(stop.estimatedMinutes) &&
    typeof stop.priorityReason === "string" &&
    finiteNumberBetween(stop.score, 0, 100)
  );
}

function isRoutePlannerOrigin(value: unknown): value is RoutePlannerOrigin {
  if (!value || typeof value !== "object") return false;
  const origin = value as Partial<RoutePlannerOrigin>;
  return (
    finiteNumberBetween(origin.latitude, -90, 90) &&
    finiteNumberBetween(origin.longitude, -180, 180) &&
    ["browser", "map", "address", "gps", "planner", "approximate_saved_area"].includes(origin.source ?? "")
  );
}

export function isRoutePlanningMode(value: unknown): value is RoutePlanningMode {
  if (!value || typeof value !== "object") return false;
  const mode = value as Partial<RoutePlanningMode>;
  if (mode.type === "free") return true;
  if (mode.type === "event-centered") return isNonEmptyString(mode.eventId);
  if (mode.type !== "territorial-guided" ||
    (mode.version !== ROUTE_TERRITORIAL_GUIDED_LEGACY_VERSION &&
      mode.version !== ROUTE_TERRITORIAL_GUIDED_VERSION)) {
    return false;
  }
  if (mode.version === ROUTE_TERRITORIAL_GUIDED_VERSION && !isRouteGuidedBudget(mode.budget)) {
    return false;
  }
  const groups = mode.groups;
  return Array.isArray(groups) && groups.length > 0 && groups.length <= 12 && groups.every((group) => {
    if (!group || typeof group !== "object") return false;
    const sector = group.sector;
    const waypoints = group.waypoints;
    if (!sector || typeof sector !== "object" || !isCoordinate([
      sector.center?.latitude,
      sector.center?.longitude,
    ]) ||
      !finiteNumberBetween(sector.radiusKm, Number.MIN_VALUE, MAX_ROUTE_GUIDED_SECTOR_RADIUS_KM) ||
      !Array.isArray(waypoints) || waypoints.length < 1 || waypoints.length > MAX_ROUTE_GUIDED_WAYPOINTS_PER_GROUP) {
      return false;
    }
    if (group.label !== undefined && !isNonEmptyString(group.label)) return false;
    if (group.volunteerCount !== undefined &&
      !finiteIntegerBetween(group.volunteerCount, 1, 500)) return false;
    return waypoints.every((waypoint) =>
      Boolean(waypoint) &&
      typeof waypoint === "object" &&
      isNonEmptyString(waypoint.id) &&
      typeof waypoint.label === "string" &&
      isCoordinate([waypoint.latitude, waypoint.longitude]),
    ) && waypoints.every((waypoint) =>
      routeDistanceKm(sector.center, waypoint) <= sector.radiusKm,
    );
  });
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isNonEmptyString);
}

function hasUniqueValues(values: readonly string[]): boolean {
  return new Set(values).size === values.length;
}

function areDisjoint(left: readonly string[], right: readonly string[]): boolean {
  const rightSet = new Set(right);
  return left.every((value) => !rightSet.has(value));
}

function sameNumberSet(left: readonly number[], right: readonly number[]): boolean {
  return left.length === right.length && left.every((value) => right.includes(value));
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function finiteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function finiteNonNegative(value: unknown): value is number {
  return finiteNumber(value) && value >= 0;
}

function finiteIntegerBetween(
  value: unknown,
  minimum: number,
  maximum: number,
): value is number {
  return finiteNumber(value) && Number.isInteger(value) && value >= minimum && value <= maximum;
}

function finiteNumberBetween(
  value: unknown,
  minimum: number,
  maximum: number,
): value is number {
  return finiteNumber(value) && value >= minimum && value <= maximum;
}

function isIsoDate(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && !Number.isNaN(Date.parse(value));
}
