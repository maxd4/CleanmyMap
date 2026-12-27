import { projectMeetingPointFromGeometry } from "./route-operational-meeting-point";
export {
  getOperationalRouteMeetingPoint,
  MANUAL_MEETING_POINT_MAX_DISTANCE_METERS,
  projectMeetingPointFromGeometry,
} from "./route-operational-meeting-point";
import type { RouteCalibrationContext } from "./route-calibration";
import type { RoutePlannerProof } from "./route-planner-proof-contract";
import type {
  RouteGeometry,
  RouteStop,
  RouteTopology,
} from "./route-contract";
import {
  isCoordinate,
  isRouteGeometry,
  MAX_OPERATIONAL_ROUTE_LOOPS,
  MAX_PLANNER_TECHNICAL_STOPS,
} from "./route-geometry-validation";
import type {
  RouteGroupRoute,
  RouteGuidedRoutingAudit,
  RouteGuidedSegment,
  RouteOptions,
  RouteRecommendationResponse,
  RouteStartSelection,
} from "./route-response-contract";
import {
  isRouteGuidedBudget,
  isRouteGuidedSector,
  isRoutePlannedWaypoint,
  type RouteGuidedBudget,
  type RouteGuidedSector,
  type RoutePlannedWaypoint,
} from "./route-planning-mode";
import { isRouteStartSelection } from "./route-start-location";
import type { ActionPreparationData } from "@/lib/actions/types";
import { resolveRouteTargetDistance } from "@/lib/actions/route-target-distance";
import { normalizeActionPreparationContract } from "@/lib/actions/preparation-contract";
import type { RoutePlannerRiskContext } from "./route-risk-heatmap-contract";
import {
  isRoutePollutionPotential,
  type RoutePollutionPotential,
} from "./route-pollution-potential";
import {
  isRoutePollutionRelevanceAssessment,
  type RoutePollutionRelevanceAssessment,
} from "./route-pollution-relevance";

const OPERATIONAL_ROUTE_VERSION = "operational-route-v1" as const;

type OperationalRouteState = "planner_copy" | "edited";
export type OperationalRouteZoneKey = "departure" | "midpoint" | "arrival";

export type OperationalRouteZone = {
  label: string | null;
  coordinate: [number, number] | null;
  provenance?: "final_geometry_midpoint" | "manual_midpoint" | "legacy_midpoint";
};

type PlannerTechnicalStop = Pick<
  RouteStop,
  "id" | "label" | "latitude" | "longitude"
>;

type OperationalRouteLoop = {
  routeId: string;
  groupIndex: number;
  label?: string;
  volunteerCount?: number;
  geometry: RouteGeometry;
  /** Planner provenance only; never an observed or public marker source. */
  plannerTechnicalStops: PlannerTechnicalStop[];
  /** Guided planning context; separate from observed/predicted planner stops. */
  plannedSector?: RouteGuidedSector;
  plannedWaypoints?: RoutePlannedWaypoint[];
  guidedBudget?: RouteGuidedBudget;
  guidedSegments?: RouteGuidedSegment[];
  guidedRouting?: RouteGuidedRoutingAudit;
};

export type OperationalRoute = {
  version: typeof OPERATIONAL_ROUTE_VERSION;
  initializedAt: string;
  updatedAt: string;
  source: "planner";
  state: OperationalRouteState;
  plannerGroupCount: number;
  /** Historical rows omit this and are interpreted as closed loops. */
  routeTopology?: RouteTopology;
  /** Optional departure mode/provenance; omitted on historical routes. */
  startLocation?: RouteStartSelection;
  routes: OperationalRouteLoop[];
  zones: Record<OperationalRouteZoneKey, OperationalRouteZone>;
  /** Optional guided context added to the existing operational-route-v1 shape. */
  guidedBudget?: RouteGuidedBudget;
  plannerWarnings?: string[];
  /** Predictive provenance only; observed trip geometry remains separate. */
  plannerRiskContext?: RoutePlannerRiskContext;
  /** Relative theoretical pollution potential; historical scores are separate. */
  pollutionPotential?: RoutePollutionPotential;
  pollutionRelevance?: RoutePollutionRelevanceAssessment;
};

export type PublicOperationalRoute = {
  routes: Array<{
    routeId: string;
    groupIndex: number;
    coordinates: [number, number][];
  }>;
};

export type PlannerActionHandoff = {
  /** Existing pre-action to enrich; absent means create a new one. */
  actionId?: string;
  operationalRoute: OperationalRoute;
  routeCalibrationContext: RouteCalibrationContext | null;
  plannerProof: RoutePlannerProof | null;
  /** Known editable pre-action fields; planner evidence stays in the context above. */
  preparationData?: ActionPreparationData;
  expiresAt: string;
};

function isRoutePlannerRiskContext(value: unknown): value is RoutePlannerRiskContext {
  if (!value || typeof value !== "object") return false;
  const context = value as Partial<RoutePlannerRiskContext>;
  return context.schemaVersion === "route-planner-risk-context-v1" &&
    (context.riskFocus === "all" || context.riskFocus === "waste" || context.riskFocus === "cigaretteButts") &&
    context.source === "materialized_pedestrian_risk_projection" &&
    (context.predictionStatus === "available" || context.predictionStatus === "partial" || context.predictionStatus === "unavailable") &&
    (context.modelVersion === null || typeof context.modelVersion === "string") &&
    (context.projectionKey === null || typeof context.projectionKey === "string") &&
    (context.projectionVersionId === null || typeof context.projectionVersionId === "string") &&
    (context.networkVersionId === null || typeof context.networkVersionId === "string") &&
    typeof context.consideredSegments === "number" && Number.isInteger(context.consideredSegments) && context.consideredSegments >= 0 &&
    typeof context.selectedSegments === "number" && Number.isInteger(context.selectedSegments) && context.selectedSegments >= 0 &&
    (context.generatedAt === null || isIsoDate(context.generatedAt));
}

export function createOperationalRouteFromRecommendation(
  recommendation: Pick<RouteRecommendationResponse, "generatedAt" | "groupCount" | "routeGeometry" | "plannerRiskContext" | "pollutionPotential" | "pollutionRelevance"> & {
    routeTopology?: RouteTopology;
    startLocation?: RouteStartSelection;
    stops: readonly RouteStop[];
    guidedBudget?: RouteGuidedBudget;
    trace?: { warnings: readonly string[] };
    groupRoutes: ReadonlyArray<Pick<RouteGroupRoute, "groupIndex" | "routeGeometry"> & Partial<Pick<RouteGroupRoute, "label" | "volunteerCount" | "plannedSector" | "plannedWaypoints" | "guidedBudget" | "guidedSegments" | "guidedRouting">> & {
      stops: readonly RouteStop[];
    }>;
  },
): OperationalRoute {
  const routes = recommendation.groupRoutes.length > 0
    ? recommendation.groupRoutes.map((group) => ({
        routeId: `planner-group-${group.groupIndex}`,
        groupIndex: group.groupIndex,
        ...(group.label ? { label: group.label } : {}),
        ...(group.volunteerCount !== undefined ? { volunteerCount: group.volunteerCount } : {}),
        geometry: structuredClone(group.routeGeometry),
        plannerTechnicalStops: group.stops.map(toPlannerTechnicalStop),
        ...(group.plannedSector ? { plannedSector: structuredClone(group.plannedSector) } : {}),
        ...(group.plannedWaypoints ? { plannedWaypoints: structuredClone(group.plannedWaypoints) } : {}),
        ...(group.guidedBudget ? { guidedBudget: structuredClone(group.guidedBudget) } : {}),
        ...(group.guidedSegments ? { guidedSegments: structuredClone(group.guidedSegments) } : {}),
        ...(group.guidedRouting ? { guidedRouting: structuredClone(group.guidedRouting) } : {}),
      }))
    : [{
        routeId: "planner-group-1",
        groupIndex: 1,
        geometry: structuredClone(recommendation.routeGeometry),
        plannerTechnicalStops: recommendation.stops.map(toPlannerTechnicalStop),
      }];

  const firstGeometry = routes[0]?.geometry ?? recommendation.routeGeometry;
  const firstMeetingPoint = routes.length === 1
    ? projectMeetingPointFromGeometry(firstGeometry)
    : null;
  return {
    version: OPERATIONAL_ROUTE_VERSION,
    initializedAt: recommendation.generatedAt,
    updatedAt: recommendation.generatedAt,
    source: "planner",
    state: "planner_copy",
    plannerGroupCount: recommendation.groupCount,
    ...(recommendation.routeTopology ? { routeTopology: recommendation.routeTopology } : {}),
    ...(recommendation.startLocation ? { startLocation: structuredClone(recommendation.startLocation) } : {}),
    routes,
    ...(recommendation.guidedBudget ? { guidedBudget: structuredClone(recommendation.guidedBudget) } : {}),
    ...(recommendation.trace?.warnings ? { plannerWarnings: [...recommendation.trace.warnings] } : {}),
    ...(recommendation.plannerRiskContext ? { plannerRiskContext: structuredClone(recommendation.plannerRiskContext) } : {}),
    ...(recommendation.pollutionPotential ? { pollutionPotential: structuredClone(recommendation.pollutionPotential) } : {}),
    ...(recommendation.pollutionRelevance ? { pollutionRelevance: structuredClone(recommendation.pollutionRelevance) } : {}),
    zones: {
      departure: {
        label: null,
        coordinate: firstGeometry.origin,
      },
      midpoint: {
        label: null,
        coordinate: firstMeetingPoint?.coordinates ?? null,
        ...(firstMeetingPoint ? { provenance: firstMeetingPoint.provenance } : {}),
      },
      arrival: {
        label: null,
        coordinate: firstGeometry.coordinates.at(-1) ?? firstGeometry.origin,
      },
    },
  };
}

export function createPlannerActionPreparationData(
  recommendation: Pick<
    RouteRecommendationResponse,
    "origin" | "volunteers" | "actionMinutesEstimate" | "operationalBudget"
  >,
  options: Pick<RouteOptions, "scheduledStartAt" | "scheduledEndAt">,
): ActionPreparationData {
  const scheduledStartAt = options.scheduledStartAt;
  const scheduledEndAt = options.scheduledEndAt;
  const scheduledDate = scheduledStartAt?.slice(0, 10) ?? scheduledEndAt?.slice(0, 10);
  const scheduledTime = scheduledStartAt?.slice(11, 16);
  const actionMinutes =
    recommendation.actionMinutesEstimate ??
    recommendation.operationalBudget?.actionMinutes ??
    undefined;
  const departureLabel = `Coordonnées du départ : ${recommendation.origin.latitude.toFixed(6)}, ${recommendation.origin.longitude.toFixed(6)}`;
  const resolvedTarget = typeof actionMinutes === "number"
    ? resolveRouteTargetDistance({
        durationMinutes: actionMinutes,
        routeTargetDistanceSource: "derived",
      })
    : null;

  return {
    pointDeRendezVous: departureLabel,
    ...(scheduledDate ? { actionDate: scheduledDate } : {}),
    ...(scheduledTime ? { meetingTime: scheduledTime, departureTime: scheduledTime } : {}),
    ...(typeof actionMinutes === "number" ? { estimatedDurationMinutes: actionMinutes } : {}),
    ...(resolvedTarget
      ? {
          routeTargetDistanceKm: resolvedTarget.distanceKm,
          routeTargetDistanceSource: resolvedTarget.source,
          routeTargetDistancePolicyVersion: resolvedTarget.policyVersion,
        }
      : {}),
    volunteersExpected: recommendation.volunteers,
  };
}

export function updateOperationalRouteZone(
  operationalRoute: OperationalRoute,
  zone: OperationalRouteZoneKey,
  patch: Partial<OperationalRouteZone>,
): OperationalRoute {
  const nextZone = {
    ...structuredClone(operationalRoute.zones[zone]),
    ...patch,
  };
  if (zone === "midpoint" && "coordinate" in patch && patch.coordinate !== operationalRoute.zones.midpoint.coordinate) {
    nextZone.provenance = patch.coordinate === null
      ? undefined
      : patch.provenance ?? "manual_midpoint";
  }
  return {
    ...structuredClone(operationalRoute),
    updatedAt: new Date().toISOString(),
    state: "edited",
    zones: {
      ...structuredClone(operationalRoute.zones),
      [zone]: {
        ...nextZone,
      },
    },
  };
}

export function removeOperationalRouteLoop(
  operationalRoute: OperationalRoute,
  routeId: string,
): OperationalRoute {
  const routes = operationalRoute.routes.filter((route) => route.routeId !== routeId);
  const midpoint = operationalRoute.zones.midpoint;
  const nextMidpoint = routes.length === 1 &&
    (midpoint.provenance === "final_geometry_midpoint" || midpoint.coordinate === null)
    ? projectMeetingPointFromGeometry(routes[0]!.geometry)
    : routes.length > 1
      ? null
      : midpoint.provenance === "final_geometry_midpoint"
        ? null
        : midpoint;
  const nextMidpointCoordinate = nextMidpoint && "coordinates" in nextMidpoint
    ? nextMidpoint.coordinates
    : nextMidpoint?.coordinate ?? null;
  return {
    ...structuredClone(operationalRoute),
    updatedAt: new Date().toISOString(),
    state: "edited",
    routes,
    zones: {
      ...structuredClone(operationalRoute.zones),
      midpoint: {
        ...structuredClone(operationalRoute.zones.midpoint),
        coordinate: nextMidpointCoordinate,
        ...(nextMidpoint ? { provenance: nextMidpoint.provenance } : { provenance: undefined }),
      },
    },
  };
}

/** Current editable loop count; it is deliberately distinct from plannerGroupCount. */
export function getOperationalRouteLoopCount(
  operationalRoute: OperationalRoute,
): number | null {
  return operationalRoute.routes.length > 0 ? operationalRoute.routes.length : null;
}

/** Public map segments intentionally omit planner technical stops. */
export function getPublicOperationalRouteSegments(
  operationalRoute: OperationalRoute | PublicOperationalRoute | null | undefined,
): Array<{ routeId: string; groupIndex: number; coordinates: [number, number][] }> {
  return (operationalRoute?.routes ?? [])
    .map((route) => {
      const candidate = route as {
        routeId?: unknown;
        groupIndex?: unknown;
        coordinates?: unknown;
        geometry?: { coordinates?: unknown };
      };
      const coordinates = Array.isArray(candidate.coordinates)
        ? candidate.coordinates
        : candidate.geometry?.coordinates;
      const groupIndex = candidate.groupIndex;
      if (
        typeof candidate.routeId !== "string" ||
        typeof groupIndex !== "number" ||
        !Number.isInteger(groupIndex) ||
        groupIndex < 1 ||
        groupIndex > 12 ||
        !Array.isArray(coordinates)
      ) {
        return null;
      }
      const normalized = coordinates.filter(
        (coordinate): coordinate is [number, number] =>
          Array.isArray(coordinate) &&
          coordinate.length >= 2 &&
          typeof coordinate[0] === "number" &&
          Number.isFinite(coordinate[0]) &&
          coordinate[0] >= -90 &&
          coordinate[0] <= 90 &&
          typeof coordinate[1] === "number" &&
          Number.isFinite(coordinate[1]) &&
          coordinate[1] >= -180 &&
          coordinate[1] <= 180,
      ).map(([latitude, longitude]) => [latitude, longitude] as [number, number]);
      return normalized.length >= 2
        ? { routeId: candidate.routeId, groupIndex, coordinates: normalized }
        : null;
    })
    .filter((segment): segment is { routeId: string; groupIndex: number; coordinates: [number, number][] } => segment !== null);
}

export function isOperationalRoute(value: unknown): value is OperationalRoute {
  if (!value || typeof value !== "object") return false;
  const route = value as Partial<OperationalRoute>;
  return (
    route.version === OPERATIONAL_ROUTE_VERSION &&
    isIsoDate(route.initializedAt) &&
    isIsoDate(route.updatedAt) &&
    route.source === "planner" &&
    (route.state === "planner_copy" || route.state === "edited") &&
    isIntegerBetween(route.plannerGroupCount, 1, 12) &&
    (route.routeTopology === undefined || route.routeTopology === "loop" || route.routeTopology === "open") &&
    (route.startLocation === undefined || isRouteStartSelection(route.startLocation)) &&
    Array.isArray(route.routes) &&
    route.routes.length <= MAX_OPERATIONAL_ROUTE_LOOPS &&
    hasUniqueRoutePropertyValues(route.routes, "routeId") &&
    hasUniqueRoutePropertyValues(route.routes, "groupIndex") &&
    route.routes.every(isOperationalRouteLoop) &&
    isOperationalRouteZones(route.zones) &&
    (route.guidedBudget === undefined || isRouteGuidedBudget(route.guidedBudget)) &&
    (route.plannerWarnings === undefined || (Array.isArray(route.plannerWarnings) && route.plannerWarnings.every((warning) => typeof warning === "string"))) &&
    (route.plannerRiskContext === undefined || isRoutePlannerRiskContext(route.plannerRiskContext)) &&
    (route.pollutionPotential === undefined || isRoutePollutionPotential(route.pollutionPotential)) &&
    (route.pollutionRelevance === undefined || isRoutePollutionRelevanceAssessment(route.pollutionRelevance))
  );
}

export function isLegacyActualRoute(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const route = value as Partial<LegacyOperationalRoute>;
  return (
    route.version === "actual-route-v1" &&
    isIsoDate(route.initializedAt) &&
    route.source === "planner" &&
    isIntegerBetween(route.plannerGroupCount, 1, 12) &&
    Array.isArray(route.routes) &&
    route.routes.length <= MAX_OPERATIONAL_ROUTE_LOOPS &&
    hasUniqueRoutePropertyValues(route.routes, "routeId") &&
    hasUniqueRoutePropertyValues(route.routes, "groupIndex") &&
    route.routes.every(isLegacyActualRouteLoop) &&
    isOperationalRouteZones(route.zones)
  );
}

export type LegacyOperationalRoute = {
  version: "actual-route-v1";
  initializedAt: string;
  source: "planner";
  plannerGroupCount: number;
  routes: Array<{
    routeId: string;
    groupIndex: number;
    geometry: RouteGeometry;
    technicalStops: PlannerTechnicalStop[];
  }>;
  zones: Record<OperationalRouteZoneKey, OperationalRouteZone>;
};

export function normalizeOperationalRoute(value: unknown): OperationalRoute | null {
  if (isOperationalRoute(value)) return structuredClone(value);
  if (!isLegacyActualRoute(value)) return null;
  const legacy = value as LegacyOperationalRoute;
  return {
    version: OPERATIONAL_ROUTE_VERSION,
    initializedAt: legacy.initializedAt,
    updatedAt: legacy.initializedAt,
    source: "planner",
    state: "planner_copy",
    plannerGroupCount: legacy.plannerGroupCount,
    routeTopology: "loop",
    routes: legacy.routes.map((route) => ({
      routeId: route.routeId,
      groupIndex: route.groupIndex,
      geometry: structuredClone(route.geometry),
      plannerTechnicalStops: route.technicalStops.map(toPlannerTechnicalStop),
    })),
    zones: structuredClone(legacy.zones),
  };
}

export function normalizeActionPreparationData<T extends {
  operationalRoute?: OperationalRoute;
  actualRoute?: unknown;
  /** Legacy read compatibility only; removed before any normalized persistence. */
  creatorRole?: unknown;
  routeVersioning?: { active?: { operationalRoute?: unknown } };
}>(data: T): Omit<T, "actualRoute" | "operationalRoute" | "creatorRole"> & { operationalRoute?: OperationalRoute } {
  // Historical rows may still contain preparation_data.creatorRole. Keep the
  // read type compatible, but never carry that removed field into a normalized
  // object that can be persisted by an update or geometry workflow.
  const sanitizedData = { ...data } as T & {
    creatorRole?: unknown;
  };
  delete sanitizedData.creatorRole;
  const { actualRoute, operationalRoute, ...restWithLegacy } = sanitizedData;
  const rest = restWithLegacy as Omit<T, "actualRoute" | "operationalRoute" | "creatorRole">;
  const activeRoute = normalizeOperationalRoute(data.routeVersioning?.active?.operationalRoute);
  const normalized = activeRoute ?? operationalRoute ?? normalizeOperationalRoute(actualRoute);
  return normalizeActionPreparationContract({
    ...rest,
    ...(normalized ? { operationalRoute: normalized } : {}),
  }) as Omit<T, "actualRoute" | "operationalRoute" | "creatorRole"> & { operationalRoute?: OperationalRoute };
}

function toPlannerTechnicalStop(stop: RouteStop | PlannerTechnicalStop): PlannerTechnicalStop {
  return {
    id: stop.id,
    label: stop.label,
    latitude: stop.latitude,
    longitude: stop.longitude,
  };
}

function isOperationalRouteLoop(value: unknown): value is OperationalRouteLoop {
  if (!value || typeof value !== "object") return false;
  const route = value as Partial<OperationalRouteLoop>;
  return (
    typeof route.routeId === "string" &&
    route.routeId.length > 0 &&
    isIntegerBetween(route.groupIndex, 1, 12) &&
    isRouteGeometry(route.geometry) &&
    Array.isArray(route.plannerTechnicalStops) &&
    route.plannerTechnicalStops.length <= MAX_PLANNER_TECHNICAL_STOPS &&
    route.plannerTechnicalStops.every(isPlannerTechnicalStop) &&
    (route.label === undefined || (typeof route.label === "string" && route.label.length > 0)) &&
    (route.volunteerCount === undefined || (Number.isInteger(route.volunteerCount) && route.volunteerCount > 0 && route.volunteerCount <= 500)) &&
    (route.plannedSector === undefined || isRouteGuidedSector(route.plannedSector)) &&
    (route.plannedWaypoints === undefined || (Array.isArray(route.plannedWaypoints) && route.plannedWaypoints.every(isRoutePlannedWaypoint))) &&
    (route.guidedBudget === undefined || isRouteGuidedBudget(route.guidedBudget)) &&
    (route.guidedSegments === undefined || (Array.isArray(route.guidedSegments) && route.guidedSegments.every(isRouteGuidedSegment))) &&
    (route.guidedRouting === undefined || isRouteGuidedRoutingAudit(route.guidedRouting))
  );
}

function isRouteGuidedSegment(value: unknown): value is RouteGuidedSegment {
  if (!value || typeof value !== "object") return false;
  const segment = value as Partial<RouteGuidedSegment>;
  return (
    (segment.kind === "origin-link" || segment.kind === "collection") &&
    (segment.fromWaypointId === null || typeof segment.fromWaypointId === "string") &&
    (segment.toWaypointId === null || typeof segment.toWaypointId === "string") &&
    typeof segment.distanceKm === "number" && Number.isFinite(segment.distanceKm) && segment.distanceKm >= 0 &&
    typeof segment.estimatedMinutes === "number" && Number.isFinite(segment.estimatedMinutes) && segment.estimatedMinutes >= 0 &&
    typeof segment.estimated === "boolean"
  );
}

function isRouteGuidedRoutingAudit(value: unknown): value is RouteGuidedRoutingAudit {
  if (!value || typeof value !== "object") return false;
  const audit = value as Partial<RouteGuidedRoutingAudit>;
  const budget = audit.budget;
  return (
    (audit.availability === "network" || audit.availability === "fallback-estimated") &&
    typeof audit.loopVerified === "boolean" &&
    typeof audit.originVerified === "boolean" &&
    typeof audit.waypointOrderVerified === "boolean" &&
    Array.isArray(audit.waypointIds) && audit.waypointIds.every((id) => typeof id === "string") &&
    (audit.sectorDeviationKm === null || (typeof audit.sectorDeviationKm === "number" && Number.isFinite(audit.sectorDeviationKm) && audit.sectorDeviationKm >= 0)) &&
    typeof audit.sectorWithinBounds === "boolean" &&
    (audit.sectorStatus === undefined || audit.sectorStatus === "within" || audit.sectorStatus === "outside" || audit.sectorStatus === "unknown") &&
    (audit.sectorStatus !== "unknown" || (audit.sectorDeviationKm === null && audit.sectorWithinBounds === false)) &&
    (audit.sectorStatus !== "within" || (audit.sectorDeviationKm !== null && audit.sectorWithinBounds === true)) &&
    (audit.sectorStatus !== "outside" || (audit.sectorDeviationKm !== null && audit.sectorWithinBounds === false)) &&
    (audit.warning === null || typeof audit.warning === "string") &&
    Boolean(budget) && isRouteGuidedBudget(budget) &&
    typeof budget?.travelMinutes === "number" && Number.isFinite(budget.travelMinutes) && budget.travelMinutes >= 0 &&
    typeof budget?.collectionMinutesAvailable === "number" && Number.isFinite(budget.collectionMinutesAvailable) && budget.collectionMinutesAvailable >= 0 &&
    typeof budget?.withinBudget === "boolean"
  );
}

function isLegacyActualRouteLoop(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const route = value as LegacyOperationalRoute["routes"][number];
  return (
    typeof route.routeId === "string" &&
    route.routeId.length > 0 &&
    isIntegerBetween(route.groupIndex, 1, 12) &&
    isRouteGeometry(route.geometry) &&
    Array.isArray(route.technicalStops) &&
    route.technicalStops.length <= MAX_PLANNER_TECHNICAL_STOPS &&
    route.technicalStops.every(isPlannerTechnicalStop)
  );
}

function isPlannerTechnicalStop(value: unknown): value is PlannerTechnicalStop {
  if (!value || typeof value !== "object") return false;
  const stop = value as Partial<PlannerTechnicalStop>;
  return (
    typeof stop.id === "string" &&
    stop.id.length > 0 &&
    typeof stop.label === "string" &&
    typeof stop.latitude === "number" &&
    typeof stop.longitude === "number" &&
    isCoordinate([stop.latitude, stop.longitude])
  );
}

function isOperationalRouteZones(value: unknown): value is OperationalRoute["zones"] {
  if (!value || typeof value !== "object") return false;
  const zones = value as Partial<OperationalRoute["zones"]>;
  return [zones.departure, zones.midpoint, zones.arrival].every(isOperationalRouteZone);
}

function isOperationalRouteZone(value: unknown): value is OperationalRouteZone {
  if (!value || typeof value !== "object") return false;
  const zone = value as Partial<OperationalRouteZone>;
  return (
    (zone.label === null || typeof zone.label === "string") &&
    (zone.coordinate === null || isCoordinate(zone.coordinate)) &&
    (zone.provenance === undefined ||
      zone.provenance === "final_geometry_midpoint" ||
      zone.provenance === "manual_midpoint" ||
      zone.provenance === "legacy_midpoint")
  );
}

function hasUniqueRoutePropertyValues(
  routes: readonly unknown[],
  property: "routeId" | "groupIndex",
): boolean {
  const values = new Set<unknown>();
  for (const route of routes) {
    if (!route || typeof route !== "object") return false;
    const value = (route as Record<string, unknown>)[property];
    if (values.has(value)) return false;
    values.add(value);
  }
  return true;
}

function isIntegerBetween(value: unknown, minimum: number, maximum: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= minimum && value <= maximum;
}

function isIsoDate(value: unknown): value is string {
  return typeof value === "string" && !Number.isNaN(new Date(value).getTime());
}
