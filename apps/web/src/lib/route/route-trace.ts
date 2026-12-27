import type { UnifiedSourceHealth } from "@/lib/actions/unified-source/types";
import type {
  RouteGeometry,
  RouteGeometryLeg,
  RouteGeometryStep,
  RouteTopology,
} from "./route-contract";
import { allocateRouteDistances, type RouteDistanceAllocation } from "./route-distance-allocation";
import { PLANNER_WALKING_SPEED_KM_PER_HOUR } from "@/lib/actions/route-target-distance";
import {
  routeDistanceKm,
  travelMinutesForDistance,
  type PlannedRouteStop,
  type RoutePlannerOrigin,
  type RoutePlannerResult,
} from "./route-planner";
import type {
  RouteEventPressureContribution,
  RouteEventSignalContext,
} from "./route-event-pressure";
import type {
  RouteEventCenteredContext,
} from "./route-event-centered";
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
import {
  buildCleanupWorkload,
  type CleanupWorkload,
} from "./route-cleanup-workload";
import type { RouteOperationalBudget } from "./route-operational-budget";
import type { PlannerWeatherContext } from "@/lib/weather/planner-weather";
import type { RouteStartSelection } from "./route-response-contract";
import type {
  RouteObservedEnrichmentEvaluation,
  RouteObservedEnrichmentMetrics,
} from "./route-observed-enrichment";
import type { RoutePartitionAssignmentAudit } from "./route-group-partition";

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
  criteriaUsed: Array<"priority_score" | "incremental_travel_cost" | "return_travel_cost" | "arrival_travel_cost">;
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

type RouteTraceSegment = {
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
  };
  eventCentered: RouteEventCenteredContext | null;
  spatialPrior: {
    snapshotId: string;
    schemaVersion: ParisPressureSnapshot["schemaVersion"];
    geographicLevel: ParisPressureSnapshot["geographicLevel"];
    sourceStatus: Record<string, ParisPressureSnapshot["sources"][number]["status"]>;
    note: string;
  } | null;
  prediction?: RoutePredictionSummary | null;
  finalRoutingReconciliation: RouteFinalRoutingReconciliation;
  multiRoute: RouteMultiRouteTrace | null;
  weatherContext?: PlannerWeatherContext;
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
};

const EMPTY_EVENT_SIGNAL_CONTEXT: RouteEventSignalContext = {
  candidatePressureById: new Map(),
  completedEventsConsidered: 0,
  geolocatedCompletedEvents: 0,
  eventsWithoutCoordinates: 0,
  futureEventSignals: [],
  sourceAvailable: true,
  warnings: [],
};

function round(value: number): number {
  return Number(value.toFixed(2));
}

function routeLegForIndex(
  legs: RouteGeometryLeg[],
  index: number,
): RouteGeometryLeg | undefined {
  const leg = legs[index];
  return leg?.toStopIndex === index + 1 ? leg : undefined;
}

function buildOutboundSegment(
  origin: RoutePlannerOrigin,
  selectedStops: PlannedRouteStop[],
  index: number,
  geometry: RouteGeometry,
): RouteTraceSegment {
  const stop = selectedStops[index]!;
  const from = index === 0 ? "origin" : selectedStops[index - 1]!.candidate.id;
  const leg = routeLegForIndex(geometry.legs, index);
  if (leg) return segmentFromLeg(from, stop.candidate.id, leg, geometry.mode === "network");
  if (geometry.mode === "network") {
    return { from, to: stop.candidate.id, distanceKm: null, durationMinutes: null, measured: false, streetSteps: [] };
  }
  const start = index === 0 ? origin : selectedStops[index - 1]!.candidate;
  const distanceKm = routeDistanceKm(start, stop.candidate);
  return {
    from,
    to: stop.candidate.id,
    distanceKm: round(distanceKm),
    durationMinutes: round(travelMinutesForDistance(distanceKm)),
    measured: false,
    streetSteps: [],
  };
}

function segmentFromLeg(
  from: string,
  to: string,
  leg: RouteGeometryLeg,
  measured: boolean,
): RouteTraceSegment {
  return {
    from,
    to,
    distanceKm: leg.distanceKm,
    durationMinutes: leg.estimatedMinutes,
    measured,
    streetSteps: measured ? leg.steps ?? [] : [],
  };
}

function terminalSegment(
  origin: RoutePlannerOrigin,
  selectedStops: PlannedRouteStop[],
  geometry: RouteGeometry,
): RouteTraceSegment | null {
  if (selectedStops.length === 0) {
    const leg = !geometry.isLoop ? geometry.legs[0] : undefined;
    return leg ? segmentFromLeg("origin", "arrival", leg, geometry.mode === "network") : null;
  }
  const lastStop = selectedStops.at(-1)!.candidate;
  if (!geometry.isLoop) {
    const leg = routeLegForIndex(geometry.legs, selectedStops.length);
    return leg ? segmentFromLeg(lastStop.id, "arrival", leg, geometry.mode === "network") : null;
  }
  const returnLeg = routeLegForIndex(geometry.legs, selectedStops.length) ?? geometry.returnLeg;
  if (returnLeg) return segmentFromLeg(lastStop.id, "origin", returnLeg, geometry.mode === "network");
  if (geometry.mode === "network") {
    return { from: lastStop.id, to: "origin", distanceKm: null, durationMinutes: null, measured: false, streetSteps: [] };
  }
  const returnDistanceKm = routeDistanceKm(lastStop, origin);
  return {
    from: lastStop.id,
    to: "origin",
    distanceKm: round(returnDistanceKm),
    durationMinutes: round(travelMinutesForDistance(returnDistanceKm)),
    measured: false,
    streetSteps: [],
  };
}

function buildSegments(
  origin: RoutePlannerOrigin,
  selectedStops: PlannedRouteStop[],
  geometry: RouteGeometry,
): RouteTraceSegment[] {
  const segments = selectedStops.map((_, index) =>
    buildOutboundSegment(origin, selectedStops, index, geometry),
  );
  const terminal = terminalSegment(origin, selectedStops, geometry);
  if (terminal) segments.push(terminal);
  return segments;
}

type RoutePlannerSelectionEvidence = NonNullable<NonNullable<RoutePlannerResult["audit"]>["selections"]>[number];

function buildSelectionDetails(
  stop: PlannedRouteStop,
  selection: RoutePlannerSelectionEvidence | undefined,
  routeTopology: RouteTopology,
  selectionSource: RouteTraceSelectedStop["selectionSource"],
) {
  const hasPlannerSelection = selectionSource === "planner_selection";
  return {
    selectionSource,
    criteriaUsed: !selection
      ? []
      : ["priority_score", "incremental_travel_cost", routeTopology === "loop" ? "return_travel_cost" : "arrival_travel_cost"] as Array<"priority_score" | "incremental_travel_cost" | "return_travel_cost" | "arrival_travel_cost">,
    normalizedScoreComponents: {
      priority: selection?.normalizedPriority ?? null,
      travel: selection?.normalizedTravel ?? null,
    },
    combinedScore: selection?.combinedScore ?? null,
    ...(hasPlannerSelection ? { pollutionPriority: selection?.pollutionPriority ?? stop.candidate.pollutionPriority ?? stop.candidate.score } : {}),
    volunteerAdditionality: selection?.volunteerAdditionality ?? (hasPlannerSelection ? stop.candidate.volunteerAdditionality ?? null : null),
    finalPlannerContribution: selection?.finalPlannerContribution ?? (hasPlannerSelection ? stop.candidate.finalPlannerContribution ?? null : null),
    incrementalDistanceKm: selection?.incrementalDistanceKm ?? (hasPlannerSelection ? stop.incrementalDistanceKm : null),
    incrementalTravelMinutes: selection?.incrementalTravelMinutes ?? (hasPlannerSelection ? stop.incrementalTravelMinutes : null),
    cumulativeTravelMinutes: selection?.cumulativeTravelMinutes ?? (hasPlannerSelection ? stop.cumulativeTravelMinutes : null),
    returnDistanceKm: selection?.returnDistanceKm ?? (hasPlannerSelection ? stop.returnDistanceKm : null),
    returnTravelMinutes: selection?.returnTravelMinutes ?? (hasPlannerSelection ? stop.returnTravelMinutes : null),
    loopDistanceKm: selection?.loopDistanceKm ?? (hasPlannerSelection ? stop.loopDistanceKm : null),
    loopTravelMinutes: selection?.loopTravelMinutes ?? (hasPlannerSelection ? stop.loopTravelMinutes : null),
    loopOperationalMinutes: selection?.loopOperationalMinutes ?? null,
    operationalBudget: selection?.operationalBudget ?? null,
    budgetAfterReturnMinutes: selection?.budgetAfterReturnMinutes ?? null,
    budgetBeforeMinutes: selection?.budgetBeforeMinutes ?? null,
    budgetAfterMinutes: selection?.budgetAfterMinutes ?? null,
    reason: selection?.selectionReason ?? (hasPlannerSelection ? stop.candidate.reason : "Ajouté par enrichissement observé validé."),
  };
}

function buildEventCandidateDetails(
  stop: PlannedRouteStop,
  eventSignalContext: RouteEventSignalContext,
): Pick<RouteTraceSelectedStop, "eventContributions" | "eventScoreContribution"> {
  const pressure = eventSignalContext.candidatePressureById.get(stop.candidate.id);
  const eventScoreContribution = (stop.candidate as { eventScoreContribution?: unknown })
    .eventScoreContribution;
  return {
    eventContributions: pressure?.contributions ?? [],
    eventScoreContribution: typeof eventScoreContribution === "number"
      ? eventScoreContribution
      : pressure?.scoreBoost ?? 0,
  };
}

function selectionForStop(
  stop: PlannedRouteStop,
  step: number,
  plannerResult: RoutePlannerResult,
  eventSignalContext: RouteEventSignalContext,
  routeTopology: RouteTopology,
  observedEnrichment?: RouteObservedEnrichmentMetrics,
  partitionAssignments?: ReadonlyMap<string, RoutePartitionAssignmentAudit>,
): RouteTraceSelectedStop {
  const selection = plannerResult.audit?.selections.find(
    (item) => item.candidateId === stop.candidate.id,
  );
  const enrichmentEvaluation = observedEnrichment?.evaluations.find(
    (evaluation) => evaluation.candidateId === stop.candidate.id && evaluation.accepted,
  );
  const partitionAssignment = partitionAssignments?.get(stop.candidate.id);
  const selectionSource = selection || partitionAssignment
    ? "planner_selection" as const
    : "observed_enrichment" as const;
  if (!selection && !partitionAssignment && (!enrichmentEvaluation || stop.candidate.family !== "observed")) {
    throw new Error(
      `Route planner did not provide selection evidence for ${stop.candidate.id}`,
    );
  }
  return {
    step,
    id: stop.candidate.id,
    ...buildSelectionDetails(stop, selection, routeTopology, selectionSource),
    ...(partitionAssignment ? { partitionAssignment } : {}),
    ...(enrichmentEvaluation ? { enrichmentEvaluation } : {}),
    volunteerAdditionalityConfidence: stop.candidate.volunteerAdditionalityConfidence ?? null,
    additionalityWeight: stop.candidate.additionalityWeight ?? 0,
    additionality: stop.candidate.additionality,
    ...buildEventCandidateDetails(stop, eventSignalContext),
    parisPressure:
      ((stop.candidate as { parisPressure?: ParisPressureAtPoint | null })
        .parisPressure ?? null),
    targetFamily: stop.candidate.evidence?.family,
    evidence: stop.candidate.evidence,
    cleanupWorkload: buildCleanupWorkload(stop.candidate),
  };
}

export function buildRouteTraceSelectedStops(input: {
  plannerResult: RoutePlannerResult;
  selectedStops: PlannedRouteStop[];
  eventSignalContext?: RouteEventSignalContext;
  routeTopology: RouteTopology;
  observedEnrichment?: RouteObservedEnrichmentMetrics;
  partitionAssignments?: ReadonlyMap<string, RoutePartitionAssignmentAudit>;
}): RouteTraceSelectedStop[] {
  return input.selectedStops.map((stop, index) =>
    selectionForStop(
      stop,
      index + 1,
      input.plannerResult,
      input.eventSignalContext ?? EMPTY_EVENT_SIGNAL_CONTEXT,
      input.routeTopology,
      input.observedEnrichment,
      input.partitionAssignments,
    ),
  );
}

function buildTraceNotes(
  input: BuildRouteRecommendationTraceInput,
  eventSignalContext: RouteEventSignalContext,
  finalRoutingReconciliation: RouteFinalRoutingReconciliation,
): { fallbacks: string[]; approximations: string[]; warnings: string[] } {
  const fallbacks: string[] = [];
  const approximations: string[] = [];
  const warnings = [...input.sourceHealth.warnings, ...eventSignalContext.warnings];
  if (input.origin.source === "approximate_saved_area") {
    approximations.push("origine = centre approximatif de la zone enregistrée");
  }
  if (input.routeGeometry.mode === "fallback") {
    fallbacks.push("fallback_route_geometry");
    approximations.push("distance et durée de déplacement estimées à 3 km/h");
  }
  if (input.budgetPrefixApplied) {
    fallbacks.push("budget_compatible_prefix");
    warnings.push("La route initiale a été réduite au préfixe compatible avec le budget.");
  }
  if (finalRoutingReconciliation.degraded) {
    fallbacks.push("final_routing_reconciliation_degraded");
    if (finalRoutingReconciliation.warning) warnings.push(finalRoutingReconciliation.warning);
  }
  if (input.routeGeometry.mode === "network") {
    warnings.push("Le choix précis du tracé routier et les mesures de ses segments sont fournis par le fournisseur externe.");
  }
  if (eventSignalContext.eventsWithoutCoordinates > 0) {
    warnings.push(`${eventSignalContext.eventsWithoutCoordinates} événement(s) terminé(s) sans coordonnées n’ont pas influencé la proximité.`);
  }
  if (!eventSignalContext.sourceAvailable) fallbacks.push("event_signal_unavailable");
  return { fallbacks, approximations, warnings };
}

function buildTraceMovementDetails(
  input: BuildRouteRecommendationTraceInput,
  routeTopology: RouteTopology,
  segments: RouteTraceSegment[],
  segmentsTotalKm: number | null,
  consumedMinutes: number,
  fallbacks: string[],
): Pick<RouteRecommendationTrace, "loop" | "distance" | "distanceAllocation" | "duration" | "routing" | "segments"> {
  const { routeGeometry } = input;
  return {
    loop: {
      isLoop: routeTopology === "loop",
      origin: { ...input.origin },
      returnDistanceKm: routeGeometry.returnLeg?.distanceKm ?? 0,
      returnMinutes: routeGeometry.returnLeg?.estimatedMinutes ?? 0,
      budgetRemainingMinutes: Math.max(0, input.travelBudgetMinutes - consumedMinutes),
    },
    distance: { totalKm: routeGeometry.distanceKm, segmentsTotalKm },
    distanceAllocation: input.distanceAllocation ?? allocateRouteDistances(
      [routeGeometry], routeTopology, input.arrival !== undefined,
    ),
    duration: {
      networkMinutes: routeGeometry.mode === "network" ? routeGeometry.durationMinutes : null,
      estimatedMinutes: routeGeometry.mode === "fallback" ? routeGeometry.durationMinutes : null,
      serviceMinutes: input.operationalBudget?.serviceMinutes ?? null,
      uncertaintyReserveMinutes: input.operationalBudget?.uncertaintyReserveMinutes ?? null,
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
      opaqueProviderDecisions: routeGeometry.mode === "network"
        ? ["choix du tracé routier et mesures réseau déterminés par le fournisseur externe"]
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
    effectiveRiskFocus: input.effectiveRiskFocus ?? input.predictionSummary?.riskFocus ?? "all",
    ...(input.volunteers !== undefined ? { volunteers: input.volunteers } : {}),
    ...(input.groupCount !== undefined ? { groupCount: input.groupCount } : {}),
  };
}

export function buildRouteRecommendationTrace(
  input: BuildRouteRecommendationTraceInput,
): RouteRecommendationTrace {
  const eventSignalContext =
    input.eventSignalContext ?? EMPTY_EVENT_SIGNAL_CONTEXT;
  const routeTopology = input.routeTopology ?? (input.routeGeometry.isLoop ? "loop" : "open");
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
  const finalRoutingReconciliation =
    input.finalRoutingReconciliation ?? {
      stopsBefore: input.selectedStops.length,
      stopsAfter: input.selectedStops.length,
      excludedCandidateIds: [],
      providerCalls: input.routeGeometry.mode === "network" ? 1 : 0,
      firstProviderMode: input.routeGeometry.mode,
      finalGeometryMode: input.routeGeometry.mode,
      degraded: false,
      warning: null,
    };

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
    ? round(knownSegmentDistances.reduce((total, distanceKm) => total + distanceKm, 0))
    : null;

  return {
    engineVersion: input.engineVersion,
    isLoop: routeTopology === "loop",
    routeTopology,
    planningMode: input.planningMode ?? { type: "free" },
    parameters: buildTraceParameters(input),
    origin: { ...input.origin },
    ...(input.startLocation ? { startLocation: structuredClone(input.startLocation) } : {}),
    candidates: input.candidateSummary,
    selectedStops,
    ordering: {
      stopIds: input.selectedStops.map(({ candidate }) => candidate.id),
      criteria: orderingCriteria,
    },
    budget: {
      requestedMinutes: input.travelBudgetMinutes,
      consumedMinutes,
      remainingMinutes: Math.max(0, input.travelBudgetMinutes - consumedMinutes),
    },
    operationalBudget: input.operationalBudget,
    ...buildTraceMovementDetails(input, routeTopology, segments, segmentsTotalKm, consumedMinutes, fallbacks),
    warnings: [...new Set(warnings)],
    approximations,
    fallbacks,
    eventSignal: {
      completedEventsConsidered: eventSignalContext.completedEventsConsidered,
      geolocatedCompletedEvents: eventSignalContext.geolocatedCompletedEvents,
      eventsWithoutCoordinates: eventSignalContext.eventsWithoutCoordinates,
      sourceAvailable: eventSignalContext.sourceAvailable,
      recentWindowDays: 16,
      signalHorizonDays: 56,
      spatialRadiusKm: 2,
      maxScoreBoost: 20,
    },
    eventCentered: input.eventCenteredContext ?? null,
    spatialPrior: input.spatialPrior ?? null,
    prediction: input.predictionSummary ?? null,
    finalRoutingReconciliation,
    multiRoute: input.multiRoute ?? null,
    ...(input.weatherContext ? { weatherContext: structuredClone(input.weatherContext) } : {}),
  };
}
