import type { UnifiedSourceHealth } from "@/lib/actions/unified-source/types";
import type {
  RouteGeometry,
  RouteGeometryStep,
  RouteTopology,
} from "./route-contract";
import {
  allocateRouteDistances,
  type RouteDistanceAllocation,
} from "./route-distance-allocation";
import { PLANNER_WALKING_SPEED_KM_PER_HOUR } from "@/lib/actions/route-target-distance";
import {
  type PlannedRouteStop,
  type RoutePlannerOrigin,
  type RoutePlannerResult,
} from "./route-planner";
import type {
  RouteEventPressureContribution,
  RouteEventSignalContext,
  RouteEventTemporalAudit,
} from "./route-event-pressure";
import type { RouteEventCenteredContext } from "./route-event-centered";
import type {
  RouteGuidedBudget,
  RouteGuidedSector,
  RoutePlanningMode,
  RoutePlannedWaypoint,
} from "./route-planning-mode";
import type {
  RouteGuidedRoutingAudit,
  RouteGuidedSegment,
} from "./route-response-contract";
import type { ParisPressureAtPoint } from "@/lib/geo/paris-pressure-lookup";
import type { ParisPressureSnapshot } from "@/lib/geo/paris-pressure-contract";
import type {
  RoutePredictionSummary,
  RouteTargetEvidence,
  RouteRiskFocus,
} from "./route-predicted-targets";
import type { VolunteerAdditionalityResult } from "@/lib/geo/volunteer-additionality-contract";
import type { RoutePickupPreference } from "./route-pickup-preference";
import type { CleanupWorkload } from "./route-cleanup-workload";
import type { RouteOperationalBudget } from "./route-operational-budget";
import type { PlannerWeatherContext } from "@/lib/weather/planner-weather";
import type { RouteStartSelection } from "./route-response-contract";
import type {
  RouteObservedEnrichmentEvaluation,
  RouteObservedEnrichmentMetrics,
} from "./route-observed-enrichment";
import type { RoutePartitionAssignmentAudit } from "./route-group-partition";
import type { RouteRecentCleaningCooldownAudit } from "./route-recent-cleaning-cooldown";
import { buildSegments } from "./route-trace-segments";
import {
  EMPTY_EVENT_SIGNAL_CONTEXT,
  buildRouteTraceSelectedStops,
} from "./route-trace-selection";
export { buildRouteTraceSelectedStops } from "./route-trace-selection";

export type RouteTraceExclusionReason =
  | "not_admissible"
  | "unsafe_trained_only"
  | "unsafe_no_pickup"
  | "unsafe_missing_categories"
  | "unsafe_unknown_categories"
  | "travel_budget"
  | "source_unavailable";

export type RouteTraceCandidateSummary = {
  loaded: number;
  admissible: number;
  excluded: number;
  excludedByReason: Partial<Record<RouteTraceExclusionReason, number>>;
};

export type RouteTraceSelectedStop = {
  step: number;
  id: string;
  selectionSource: "planner_selection" | "observed_enrichment";
  enrichmentEvaluation?: RouteObservedEnrichmentEvaluation;
  partitionAssignment?: RoutePartitionAssignmentAudit;
  criteriaUsed: Array<
    | "priority_score"
    | "incremental_travel_cost"
    | "return_travel_cost"
    | "arrival_travel_cost"
  >;
  normalizedScoreComponents: {
    priority: number | null;
    travel: number | null;
  };
  combinedScore: number | null;
  pollutionPriority?: number;
  volunteerAdditionality?: number | null;
  finalPlannerContribution?: number | null;
  volunteerAdditionalityConfidence?: number | null;
  additionalityWeight?: number;
  additionality?: VolunteerAdditionalityResult;
  incrementalDistanceKm: number | null;
  incrementalTravelMinutes: number | null;
  cumulativeTravelMinutes: number | null;
  returnDistanceKm: number | null;
  returnTravelMinutes: number | null;
  loopDistanceKm: number | null;
  loopTravelMinutes: number | null;
  loopOperationalMinutes?: number | null;
  operationalBudget?: RouteOperationalBudget | null;
  budgetAfterReturnMinutes: number | null;
  budgetBeforeMinutes: number | null;
  budgetAfterMinutes: number | null;
  reason: string;
  eventContributions: RouteEventPressureContribution[];
  eventScoreContribution: number;
  parisPressure?: ParisPressureAtPoint | null;
  targetFamily?: "observed" | "predicted";
  evidence?: RouteTargetEvidence;
  cleanupWorkload: CleanupWorkload;
};

export type RouteTraceSegment = {
  from: "origin" | string;
  to: "origin" | "arrival" | string;
  distanceKm: number | null;
  durationMinutes: number | null;
  measured: boolean;
  streetSteps: RouteGeometryStep[];
};

export type RouteFinalRoutingReconciliation = {
  stopsBefore: number;
  stopsAfter: number;
  excludedCandidateIds: string[];
  providerCalls: number;
  firstProviderMode: RouteGeometry["mode"] | null;
  finalGeometryMode: RouteGeometry["mode"];
  degraded: boolean;
  warning: string | null;
};

export type RouteMultiRouteTrace = {
  groupCount: number;
  volunteers: number;
  groups: Array<{
    groupIndex: number;
    label?: string;
    volunteerCount: number;
    candidateIds: string[];
    reservedCandidateIds: string[];
    distanceKm: number;
    durationMinutes: number;
    targetCount: number;
    selectedStops: RouteTraceSelectedStop[];
    routeMode: RouteGeometry["mode"];
    withinBudget: boolean;
    operationalBudget?: RouteOperationalBudget;
    guidedBudget?: RouteGuidedBudget;
    guidedSegments?: RouteGuidedSegment[];
    guidedRouting?: RouteGuidedRoutingAudit;
    plannedWaypoints?: RoutePlannedWaypoint[];
    plannedSector?: RouteGuidedSector;
  }>;
  metrics: {
    coverageGain: number;
    sharedTargetRatio: number;
    sharedDistanceKm: number | null;
    sharedDistanceRatio: number | null;
    networkOverlap?: number | null;
    cleaningCoverageOverlap?: number;
    balanceDistance: number;
    balanceDuration: number;
    balanceTargetCount: number;
    balanceVolunteerCount: number;
    networkDistanceMeasured: boolean;
    distanceAllocation?: RouteDistanceAllocation;
  };
  constraints: string[];
};

export type RouteRecommendationTrace = {
  isLoop: boolean;
  routeTopology: RouteTopology;
  engineVersion: string;
  planningMode: RoutePlanningMode;
  parameters: {
    travelBudgetMinutes: number;
    maxStops: number;
    priorityVsTravel: number;
    pickupPreference: RoutePickupPreference;
    effectiveRiskFocus: RouteRiskFocus;
    volunteers?: number;
    groupCount?: number;
  };
  origin: RoutePlannerOrigin;
  startLocation?: RouteStartSelection;
  candidates: RouteTraceCandidateSummary;
  selectedStops: RouteTraceSelectedStop[];
  ordering: {
    stopIds: string[];
    criteria: [
      "combined_score_desc",
      "priority_desc",
      "incremental_travel_asc",
      "id_lexicographic",
    ];
  };
  budget: {
    requestedMinutes: number;
    consumedMinutes: number;
    remainingMinutes: number;
  };
  loop: {
    isLoop: boolean;
    origin: RoutePlannerOrigin;
    returnDistanceKm: number;
    returnMinutes: number;
    budgetRemainingMinutes: number;
  };
  distance: {
    totalKm: number;
    segmentsTotalKm: number | null;
  };
  /** Omitted by legacy persisted traces; current builders always populate it. */
  distanceAllocation?: RouteDistanceAllocation;
  duration: {
    networkMinutes: number | null;
    estimatedMinutes: number | null;
    serviceMinutes: number | null;
    uncertaintyReserveMinutes: number | null;
    totalMinutes: number | null;
  };
  operationalBudget?: RouteOperationalBudget;
  routing: {
    provider: RouteGeometry["provider"];
    profile: RouteGeometry["profile"];
    mode: RouteGeometry["mode"];
    estimated: boolean;
    parameters: {
      walkingSpeedKmPerHour: 3;
      coordinateCount: number;
      budgetPrefixApplied: boolean;
    };
    opaqueProviderDecisions: string[];
    degradations: string[];
  };
  segments: RouteTraceSegment[];
  warnings: string[];
  approximations: string[];
  fallbacks: string[];
  eventSignal: {
    completedEventsConsidered: number;
    geolocatedCompletedEvents: number;
    eventsWithoutCoordinates: number;
    sourceAvailable: boolean;
    recentWindowDays: number;
    signalHorizonDays: number;
    spatialRadiusKm: number;
    maxScoreBoost: number;
    temporalAudit?: RouteEventTemporalAudit;
  };
  eventCentered: RouteEventCenteredContext | null;
  spatialPrior: {
    snapshotId: string;
    schemaVersion: ParisPressureSnapshot["schemaVersion"];
    geographicLevel: ParisPressureSnapshot["geographicLevel"];
    sourceStatus: Record<
      string,
      ParisPressureSnapshot["sources"][number]["status"]
    >;
    note: string;
  } | null;
  prediction?: RoutePredictionSummary | null;
  finalRoutingReconciliation: RouteFinalRoutingReconciliation;
  multiRoute: RouteMultiRouteTrace | null;
  weatherContext?: PlannerWeatherContext;
  recentCleaningCooldown?: RouteRecentCleaningCooldownAudit;
};

export type BuildRouteRecommendationTraceInput = {
  engineVersion: string;
  planningMode?: RoutePlanningMode;
  origin: RoutePlannerOrigin;
  startLocation?: RouteStartSelection;
  routeTopology?: RouteTopology;
  arrival?: RoutePlannerOrigin;
  travelBudgetMinutes: number;
  maxStops: number;
  priorityVsTravel: number;
  pickupPreference?: RoutePickupPreference;
  effectiveRiskFocus?: RouteRiskFocus;
  candidateSummary: RouteTraceCandidateSummary;
  plannerResult: RoutePlannerResult;
  selectedStops: PlannedRouteStop[];
  routeGeometry: RouteGeometry;
  distanceAllocation?: RouteDistanceAllocation;
  consumedTravelMinutes: number;
  budgetPrefixApplied: boolean;
  sourceHealth: UnifiedSourceHealth;
  eventSignalContext?: RouteEventSignalContext;
  eventCenteredContext?: RouteEventCenteredContext | null;
  observedEnrichment?: RouteObservedEnrichmentMetrics;
  spatialPrior?: RouteRecommendationTrace["spatialPrior"];
  predictionSummary?: RoutePredictionSummary | null;
  finalRoutingReconciliation?: RouteFinalRoutingReconciliation;
  volunteers?: number;
  groupCount?: number;
  multiRoute?: RouteMultiRouteTrace | null;
  operationalBudget?: RouteOperationalBudget;
  weatherContext?: PlannerWeatherContext;
  recentCleaningCooldown?: RouteRecentCleaningCooldownAudit;
};

function buildEventSignalTrace(
  context: RouteEventSignalContext,
): RouteRecommendationTrace["eventSignal"] {
  return {
    completedEventsConsidered: context.completedEventsConsidered,
    geolocatedCompletedEvents: context.geolocatedCompletedEvents,
    eventsWithoutCoordinates: context.eventsWithoutCoordinates,
    sourceAvailable: context.sourceAvailable,
    recentWindowDays: 16,
    signalHorizonDays: 56,
    spatialRadiusKm: 2,
    maxScoreBoost: 20,
    ...(context.temporalAudit ? { temporalAudit: structuredClone(context.temporalAudit) } : {}),
  };
}

function recentCleaningCooldownTrace(
  input: BuildRouteRecommendationTraceInput,
): Pick<RouteRecommendationTrace, "recentCleaningCooldown"> {
  return input.recentCleaningCooldown
    ? { recentCleaningCooldown: structuredClone(input.recentCleaningCooldown) }
    : {};
}

function round(value: number): number {
  return Number(value.toFixed(2));
}

function buildTraceNotes(
  input: BuildRouteRecommendationTraceInput,
  eventSignalContext: RouteEventSignalContext,
  finalRoutingReconciliation: RouteFinalRoutingReconciliation,
): { fallbacks: string[]; approximations: string[]; warnings: string[] } {
  const fallbacks: string[] = [];
  const approximations: string[] = [];
  const warnings = [
    ...input.sourceHealth.warnings,
    ...eventSignalContext.warnings,
  ];
  if (input.origin.source === "approximate_saved_area") {
    approximations.push("origine = centre approximatif de la zone enregistrée");
  }
  if (input.routeGeometry.mode === "fallback") {
    fallbacks.push("fallback_route_geometry");
    approximations.push("distance et durée de déplacement estimées à 3 km/h");
  }
  if (input.budgetPrefixApplied) {
    fallbacks.push("budget_compatible_prefix");
    warnings.push(
      "La route initiale a été réduite au préfixe compatible avec le budget.",
    );
  }
  if (finalRoutingReconciliation.degraded) {
    fallbacks.push("final_routing_reconciliation_degraded");
    if (finalRoutingReconciliation.warning)
      warnings.push(finalRoutingReconciliation.warning);
  }
  if (input.routeGeometry.mode === "network") {
    warnings.push(
      "Le choix précis du tracé routier et les mesures de ses segments sont fournis par le fournisseur externe.",
    );
  }
  if (eventSignalContext.eventsWithoutCoordinates > 0) {
    warnings.push(
      `${eventSignalContext.eventsWithoutCoordinates} événement(s) terminé(s) sans coordonnées n’ont pas influencé la proximité.`,
    );
  }
  if (!eventSignalContext.sourceAvailable)
    fallbacks.push("event_signal_unavailable");
  return { fallbacks, approximations, warnings };
}

function buildTraceMovementDetails(
  input: BuildRouteRecommendationTraceInput,
  routeTopology: RouteTopology,
  segments: RouteTraceSegment[],
  segmentsTotalKm: number | null,
  consumedMinutes: number,
  fallbacks: string[],
): Pick<
  RouteRecommendationTrace,
  | "loop"
  | "distance"
  | "distanceAllocation"
  | "duration"
  | "routing"
  | "segments"
> {
  const { routeGeometry } = input;
  return {
    loop: {
      isLoop: routeTopology === "loop",
      origin: { ...input.origin },
      returnDistanceKm: routeGeometry.returnLeg?.distanceKm ?? 0,
      returnMinutes: routeGeometry.returnLeg?.estimatedMinutes ?? 0,
      budgetRemainingMinutes: Math.max(
        0,
        input.travelBudgetMinutes - consumedMinutes,
      ),
    },
    distance: { totalKm: routeGeometry.distanceKm, segmentsTotalKm },
    distanceAllocation:
      input.distanceAllocation ??
      allocateRouteDistances(
        [routeGeometry],
        routeTopology,
        input.arrival !== undefined,
      ),
    duration: {
      networkMinutes:
        routeGeometry.mode === "network" ? routeGeometry.durationMinutes : null,
      estimatedMinutes:
        routeGeometry.mode === "fallback"
          ? routeGeometry.durationMinutes
          : null,
      serviceMinutes: input.operationalBudget?.serviceMinutes ?? null,
      uncertaintyReserveMinutes:
        input.operationalBudget?.uncertaintyReserveMinutes ?? null,
      totalMinutes: input.operationalBudget?.totalMinutes ?? null,
    },
    routing: {
      provider: routeGeometry.provider,
      profile: routeGeometry.profile,
      mode: routeGeometry.mode,
      estimated: routeGeometry.estimated,
      parameters: {
        walkingSpeedKmPerHour: PLANNER_WALKING_SPEED_KM_PER_HOUR,
        coordinateCount: routeGeometry.coordinates.length,
        budgetPrefixApplied: input.budgetPrefixApplied,
      },
      opaqueProviderDecisions:
        routeGeometry.mode === "network"
          ? [
              "choix du tracé routier et mesures réseau déterminés par le fournisseur externe",
            ]
          : [],
      degradations: [...fallbacks],
    },
    segments,
  };
}

function buildTraceParameters(
  input: BuildRouteRecommendationTraceInput,
): RouteRecommendationTrace["parameters"] {
  return {
    travelBudgetMinutes: input.travelBudgetMinutes,
    maxStops: input.maxStops,
    priorityVsTravel: input.priorityVsTravel,
    pickupPreference: input.pickupPreference ?? "balanced",
    effectiveRiskFocus:
      input.effectiveRiskFocus ?? input.predictionSummary?.riskFocus ?? "all",
    ...(input.volunteers !== undefined ? { volunteers: input.volunteers } : {}),
    ...(input.groupCount !== undefined ? { groupCount: input.groupCount } : {}),
  };
}

function finalRoutingReconciliationForTrace(
  input: BuildRouteRecommendationTraceInput,
): RouteFinalRoutingReconciliation {
  return (
    input.finalRoutingReconciliation ?? {
      stopsBefore: input.selectedStops.length,
      stopsAfter: input.selectedStops.length,
      excludedCandidateIds: [],
      providerCalls: input.routeGeometry.mode === "network" ? 1 : 0,
      firstProviderMode: input.routeGeometry.mode,
      finalGeometryMode: input.routeGeometry.mode,
      degraded: false,
      warning: null,
    }
  );
}

export function buildRouteRecommendationTrace(
  input: BuildRouteRecommendationTraceInput,
): RouteRecommendationTrace {
  const eventSignalContext =
    input.eventSignalContext ?? EMPTY_EVENT_SIGNAL_CONTEXT;
  const routeTopology =
    input.routeTopology ?? (input.routeGeometry.isLoop ? "loop" : "open");
  const orderingCriteria = input.plannerResult.audit?.orderingCriteria ?? [
    "combined_score_desc",
    "priority_desc",
    "incremental_travel_asc",
    "id_lexicographic",
  ];
  const selectedStops = buildRouteTraceSelectedStops({
    plannerResult: input.plannerResult,
    selectedStops: input.selectedStops,
    eventSignalContext,
    routeTopology,
    observedEnrichment: input.observedEnrichment,
  });
  const finalRoutingReconciliation = finalRoutingReconciliationForTrace(input);

  const { fallbacks, approximations, warnings } = buildTraceNotes(
    input,
    eventSignalContext,
    finalRoutingReconciliation,
  );

  const segments = buildSegments(
    input.origin,
    input.selectedStops,
    input.routeGeometry,
  );
  const consumedMinutes = Math.max(0, input.consumedTravelMinutes);
  const knownSegmentDistances = segments.map(({ distanceKm }) => distanceKm);
  const segmentsTotalKm = knownSegmentDistances.every(
    (distanceKm): distanceKm is number => distanceKm !== null,
  )
    ? round(
        knownSegmentDistances.reduce(
          (total, distanceKm) => total + distanceKm,
          0,
        ),
      )
    : null;

  return {
    engineVersion: input.engineVersion,
    isLoop: routeTopology === "loop",
    routeTopology,
    planningMode: input.planningMode ?? { type: "free" },
    parameters: buildTraceParameters(input),
    origin: { ...input.origin },
    ...(input.startLocation
      ? { startLocation: structuredClone(input.startLocation) }
      : {}),
    candidates: input.candidateSummary,
    selectedStops,
    ordering: {
      stopIds: input.selectedStops.map(({ candidate }) => candidate.id),
      criteria: orderingCriteria,
    },
    budget: {
      requestedMinutes: input.travelBudgetMinutes,
      consumedMinutes,
      remainingMinutes: Math.max(
        0,
        input.travelBudgetMinutes - consumedMinutes,
      ),
    },
    operationalBudget: input.operationalBudget,
    ...buildTraceMovementDetails(
      input,
      routeTopology,
      segments,
      segmentsTotalKm,
      consumedMinutes,
      fallbacks,
    ),
    warnings: [...new Set(warnings)],
    approximations,
    fallbacks,
    eventSignal: buildEventSignalTrace(eventSignalContext),
    eventCentered: input.eventCenteredContext ?? null,
    spatialPrior: input.spatialPrior ?? null,
    prediction: input.predictionSummary ?? null,
    finalRoutingReconciliation,
    multiRoute: input.multiRoute ?? null,
    ...recentCleaningCooldownTrace(input),
    ...(input.weatherContext
      ? { weatherContext: structuredClone(input.weatherContext) }
      : {}),
  };
}
