import type { PedestrianNetworkEdge, PedestrianNetworkPointResolution } from "./pedestrian-network";
import type { RouteGeometry } from "./route-contract";
import { enrichTheoreticalRouteWithObservedCandidates, mergeRouteObservedEnrichmentMetrics, type RouteObservedEnrichmentMetrics } from "./route-observed-enrichment";
import { plannerValue } from "./route-group-partition-helpers";
import type { RouteGroupPartitionResult } from "./route-group-partition";
import type { RouteGroupRoute } from "./route-response-contract";
import type { PlannedRouteStop, RoutePlannerCandidate, RoutePlannerOrigin, RoutePlannerResult } from "./route-planner";
import { buildGroupGeometry, fallbackGeometry, plannedStopsForGeometry, round, streetKey, MAX_SEGMENT_ROUTE_CANDIDATES, type SegmentCandidate } from "./pedestrian-segment-route-selection";
import type { PedestrianSegmentRoutePlan, PedestrianSegmentRoutePlanInput } from "./pedestrian-segment-route-contract";
import type { SegmentRouteSelectionMetrics as SegmentMetrics } from "./pedestrian-segment-route-contract";

const PLANNER_VERSION = "pedestrian-segment-route-planner-v1" as const;
const MAX_SEGMENTS_PER_GROUP = 32;

type GroupRouteBuild = {
  groupIndex: number;
  candidates: RoutePlannerCandidate[];
  geometry: RouteGeometry;
  plannedStops: PlannedRouteStop[];
  selectedEdges: PedestrianNetworkEdge[];
  routedCandidates: SegmentCandidate[];
  connectorSegments: number;
  originResolution: PedestrianNetworkPointResolution | null;
  arrivalResolution: PedestrianNetworkPointResolution | null;
};

type GroupGeometryBuild = Pick<GroupRouteBuild, "geometry" | "selectedEdges" | "routedCandidates" | "connectorSegments" | "originResolution" | "arrivalResolution">;

type AssemblyState = {
  builtGroups: GroupRouteBuild[];
  enrichmentMetrics: RouteObservedEnrichmentMetrics[];
  assignedObservedIds: Set<string>;
  excludedCandidateIds: Set<string>;
  warnings: Set<string>;
  routingQuotaExhausted: boolean;
  degraded: boolean;
};
type SegmentData = {
  segments: SegmentCandidate[];
  totalSegments: number;
  duplicateStreetCandidatesSkipped: number;
  unavailableSegmentsSkipped: number;
};
type GroupMetadata = {
  groupIndex: number;
  volunteerCount: number;
  candidateIds: string[];
  origin: RoutePlannerOrigin;
  targetCount: number;
  estimatedDistanceKm: number;
  estimatedDurationMinutes: number;
};

function buildGroupRoute(
  group: GroupMetadata,
  candidatesById: ReadonlyMap<string, RoutePlannerCandidate>,
  geometry: RouteGeometry,
  travelBudgetMinutes: number,
): { route: RouteGroupRoute; plannedStops: PlannedRouteStop[] } {
  const candidates = group.candidateIds.map((id) => candidatesById.get(id)).filter((candidate): candidate is RoutePlannerCandidate => Boolean(candidate));
  const plannedStops = plannedStopsForGeometry(group.origin, candidates, geometry);
  return {
    plannedStops,
    route: {
      ...group,
      targetCount: candidates.length,
      estimatedDistanceKm: geometry.distanceKm,
      estimatedDurationMinutes: geometry.durationMinutes,
      reservedCandidateIds: [],
      stops: plannedStops.map(({ candidate, incrementalDistanceKm, incrementalTravelMinutes }) => ({
        id: candidate.id,
        label: candidate.label,
        latitude: candidate.latitude,
        longitude: candidate.longitude,
        segmentKm: incrementalDistanceKm,
        estimatedMinutes: incrementalTravelMinutes,
        priorityReason: candidate.reason,
        score: Number(candidate.score.toFixed(2)),
        evidence: candidate.evidence,
      })),
      routeGeometry: geometry,
      travelDistanceKm: geometry.distanceKm,
      travelMinutes: geometry.durationMinutes,
      travelBudgetMinutes,
      withinBudget: geometry.durationMinutes <= travelBudgetMinutes,
      meetingPoint: undefined,
    },
  };
}

function fallbackBuild(group: { origin: RoutePlannerOrigin }, input: PedestrianSegmentRoutePlanInput): GroupGeometryBuild {
  return {
    geometry: fallbackGeometry(group.origin, input.routeTopology, input.arrival),
    selectedEdges: [], routedCandidates: [], connectorSegments: 0, originResolution: null, arrivalResolution: null,
  };
}

function registerExclusions(state: AssemblyState, requestedIds: ReadonlySet<string>, retained: readonly SegmentCandidate[]): void {
  const retainedIds = new Set(retained.map(({ candidate }) => candidate.id));
  requestedIds.forEach((id) => { if (!retainedIds.has(id)) state.excludedCandidateIds.add(id); });
}

function geometryFailureMessage(quotaBlocked: boolean, reducing: boolean): string {
  if (quotaBlocked) {
    return reducing
      ? "Le quota de routage nearest_relevant est épuisé ; la réduction du groupe utilise une géométrie locale dégradée."
      : "Le quota de routage nearest_relevant est épuisé ; les groupes restants utilisent une géométrie locale dégradée.";
  }
  return reducing
    ? "Une reconstruction de géométrie réseau a échoué ; une géométrie locale dégradée est utilisée."
    : "Une construction de géométrie réseau a échoué ; une géométrie locale dégradée est utilisée.";
}

function buildWithinBudget(
  group: { origin: RoutePlannerOrigin },
  selected: SegmentCandidate[],
  requestedIds: ReadonlySet<string>,
  input: PedestrianSegmentRoutePlanInput,
  state: AssemblyState,
): { built: GroupGeometryBuild; selected: SegmentCandidate[] } | null {
  const quotaBlocked = state.routingQuotaExhausted || Boolean(input.routingBudget && !input.routingBudget.tryConsume());
  const built = quotaBlocked ? null : buildGroupGeometry(input.origin, input.arrival, input.routeTopology, selected, input.pedestrianNetwork);
  if (!built && !input.routingBudget && !quotaBlocked) return null;
  if (!built) {
    state.routingQuotaExhausted ||= quotaBlocked;
    state.degraded = true;
    state.warnings.add(geometryFailureMessage(quotaBlocked, false));
    requestedIds.forEach((id) => state.excludedCandidateIds.add(id));
    return { built: fallbackBuild(group, input), selected: [] };
  }
  registerExclusions(state, requestedIds, built.routedCandidates);
  return reduceToTravelBudget(group, built, built.routedCandidates, requestedIds, input, state);
}

function reduceToTravelBudget(
  group: { origin: RoutePlannerOrigin },
  built: GroupGeometryBuild,
  selected: SegmentCandidate[],
  requestedIds: ReadonlySet<string>,
  input: PedestrianSegmentRoutePlanInput,
  state: AssemblyState,
): { built: GroupGeometryBuild; selected: SegmentCandidate[] } | null {
  while (!state.routingQuotaExhausted && selected.length > 0 && built.geometry.durationMinutes > input.travelBudgetMinutes) {
    selected = built.routedCandidates.slice(0, -1);
    registerExclusions(state, requestedIds, selected);
    const reductionQuotaBlocked = Boolean(input.routingBudget && !input.routingBudget.tryConsume());
    const rebuilt = reductionQuotaBlocked ? null : buildGroupGeometry(input.origin, input.arrival, input.routeTopology, selected, input.pedestrianNetwork);
    if (rebuilt) {
      built = rebuilt;
      continue;
    }
    if (!input.routingBudget && !reductionQuotaBlocked) return null;
    state.routingQuotaExhausted ||= reductionQuotaBlocked;
    state.degraded = true;
    state.warnings.add(geometryFailureMessage(reductionQuotaBlocked, true));
    requestedIds.forEach((id) => state.excludedCandidateIds.add(id));
    return { built: fallbackBuild(group, input), selected: [] };
  }
  return { built, selected };
}

function enrichGroup(
  group: RouteGroupPartitionResult["groups"][number],
  built: GroupGeometryBuild,
  selected: SegmentCandidate[],
  input: PedestrianSegmentRoutePlanInput,
  candidatesById: ReadonlyMap<string, RoutePlannerCandidate>,
  observedCandidates: readonly RoutePlannerCandidate[],
  state: AssemblyState,
): GroupRouteBuild {
  const enrichment = enrichTheoreticalRouteWithObservedCandidates({
    origin: group.origin,
    arrival: input.arrival,
    routeTopology: input.routeTopology,
    baseCandidates: selected.map(({ candidate }) => candidate),
    observedCandidates: observedCandidates.filter(({ id }) => !state.assignedObservedIds.has(id)),
    baseGeometry: built.geometry,
    predictiveEdgeKeys: built.selectedEdges.map(({ edgeKey }) => edgeKey),
    pedestrianNetwork: input.pedestrianNetwork,
    travelBudgetMinutes: input.travelBudgetMinutes,
    maxObserved: Math.max(0, Math.min(MAX_SEGMENTS_PER_GROUP - selected.length, input.maxStops - selected.length)),
    routingBudget: input.routingBudget,
  });
  if ((enrichment.metrics.rejectedByReason.routing_quota_exhausted ?? 0) > 0) {
    state.degraded = true;
    state.warnings.add("Le quota de routage nearest_relevant est épuisé ; les enrichissements observés restants sont conservés hors parcours.");
  }
  enrichment.metrics.acceptedCandidateIds.forEach((id) => state.assignedObservedIds.add(id));
  state.enrichmentMetrics.push(enrichment.metrics);
  const actualGroup = { ...group, candidateIds: enrichment.candidates.map(({ id }) => id) };
  const routeBuild = buildGroupRoute(actualGroup, candidatesById, enrichment.routeGeometry, input.travelBudgetMinutes);
  return {
    groupIndex: group.groupIndex,
    candidates: enrichment.candidates,
    geometry: enrichment.routeGeometry,
    plannedStops: routeBuild.plannedStops,
    selectedEdges: built.selectedEdges,
    routedCandidates: built.routedCandidates,
    connectorSegments: built.connectorSegments,
    originResolution: built.originResolution,
    arrivalResolution: built.arrivalResolution,
  };
}

function buildGroups(
  input: PedestrianSegmentRoutePlanInput,
  partition: RouteGroupPartitionResult,
  segmentData: { segments: SegmentCandidate[] },
  state: AssemblyState,
): boolean {
  const segmentByCandidateId = new Map(segmentData.segments.map((segment) => [segment.candidate.id, segment]));
  const candidatesById = new Map(input.candidates.map((candidate) => [candidate.id, candidate]));
  const observedCandidates = input.candidates.filter((candidate) => candidate.family === "observed");
  for (const group of partition.groups) {
    const selected = group.candidateIds.map((id) => segmentByCandidateId.get(id)).filter((item): item is SegmentCandidate => Boolean(item));
    const requestedIds = new Set(selected.map(({ candidate }) => candidate.id));
    const routed = buildWithinBudget(group, selected, requestedIds, input, state);
    if (!routed) return false;
    state.builtGroups.push(enrichGroup(group, routed.built, routed.selected, input, candidatesById, observedCandidates, state));
  }
  return true;
}

function effectiveGroups(partition: RouteGroupPartitionResult, builtGroups: readonly GroupRouteBuild[]) {
  return builtGroups.flatMap((builtGroup, index) => {
    const original = partition.groups[index];
    return original ? [{ ...original, candidateIds: builtGroup.candidates.map(({ id }) => id) }] : [];
  });
}

function groupRoutesForBuilds(
  effective: ReturnType<typeof effectiveGroups>,
  builtGroups: readonly GroupRouteBuild[],
  candidatesById: ReadonlyMap<string, RoutePlannerCandidate>,
  travelBudgetMinutes: number,
): RouteGroupRoute[] {
  return builtGroups.flatMap((built, index) => {
    const group = effective[index];
    if (!group) return [];
    const route = buildGroupRoute(group, candidatesById, built.geometry, travelBudgetMinutes).route;
    return [{ ...route, reservedCandidateIds: builtGroups.filter((other) => other.groupIndex !== built.groupIndex).flatMap(({ candidates }) => candidates.map(({ id }) => id)) }];
  });
}

function routeCoverageGain(routes: readonly RouteGroupRoute[], candidatesById: ReadonlyMap<string, RoutePlannerCandidate>): number {
  return routes.reduce((total, route) => total + route.candidateIds.reduce((sum, id) => {
    const candidate = candidatesById.get(id);
    return sum + (candidate ? plannerValue(candidate) / 100 : 0);
  }, 0), 0);
}

function actualPartition(
  partition: RouteGroupPartitionResult,
  routes: readonly RouteGroupRoute[],
  selectedIds: ReadonlySet<string>,
  excludedIds: ReadonlySet<string>,
  coverageGain: number,
): RouteGroupPartitionResult {
  const distances = routes.map(({ travelDistanceKm }) => travelDistanceKm);
  const durations = routes.map(({ travelMinutes }) => travelMinutes);
  const targets = routes.map(({ targetCount }) => targetCount);
  return {
    ...partition,
    groups: routes.flatMap((route) => {
      const source = partition.groups.find(({ groupIndex }) => groupIndex === route.groupIndex);
      return source ? [{ ...source, candidateIds: [...route.candidateIds], targetCount: route.targetCount, estimatedDistanceKm: route.travelDistanceKm, estimatedDurationMinutes: route.travelMinutes }] : [];
    }),
    metrics: {
      ...partition.metrics,
      coverageGain: Number(coverageGain.toFixed(3)),
      balanceDistance: distances.length ? Math.max(...distances) - Math.min(...distances) : 0,
      balanceDuration: durations.length ? Math.max(...durations) - Math.min(...durations) : 0,
      balanceTargetCount: targets.length ? Math.max(...targets) - Math.min(...targets) : 0,
    },
    audit: {
      ...partition.audit,
      assignments: partition.audit.assignments.filter(({ candidateId }) => selectedIds.has(candidateId)),
      excludedByPartitionBoundCandidateIds: [...new Set([...partition.audit.excludedByPartitionBoundCandidateIds, ...excludedIds])],
    },
  };
}

function routeResolutions(input: PedestrianSegmentRoutePlanInput, state: AssemblyState): Pick<SegmentMetrics, "originResolution" | "originSnapDistanceM" | "arrivalResolution" | "arrivalSnapDistanceM"> {
  const first = state.builtGroups.find(({ originResolution }) => originResolution !== null);
  const unresolved: SegmentMetrics["originResolution"] = state.routingQuotaExhausted ? "not_executed" : "unavailable";
  return {
    originResolution: first?.originResolution?.resolution ?? unresolved,
    originSnapDistanceM: first?.originResolution ? round(first.originResolution.distanceM, 1) : null,
    arrivalResolution: input.routeTopology === "loop" ? first?.arrivalResolution?.resolution ?? "not_applicable" : first?.arrivalResolution?.resolution ?? (input.arrival ? unresolved : "not_applicable"),
    arrivalSnapDistanceM: first?.arrivalResolution ? round(first.arrivalResolution.distanceM, 1) : null,
  };
}

function groupWarnings(state: AssemblyState): string | null {
  const excludedWarning = state.excludedCandidateIds.size > 0
    ? "Certains segments prédictifs n’ont pas pu être reliés au graphe piéton ou respecter le budget ; ils ont été exclus du parcours final."
    : null;
  return [excludedWarning, ...state.warnings].filter((warning): warning is string => warning !== null).join(" ") || null;
}

function makeState(): AssemblyState {
  return { builtGroups: [], enrichmentMetrics: [], assignedObservedIds: new Set(), excludedCandidateIds: new Set(), warnings: new Set(), routingQuotaExhausted: false, degraded: false };
}

export function assemblePedestrianSegmentRoutePlan(
  input: PedestrianSegmentRoutePlanInput,
  plannerResult: RoutePlannerResult,
  partition: RouteGroupPartitionResult,
  segmentData: SegmentData,
): PedestrianSegmentRoutePlan | null {
  const state = makeState();
  if (!buildGroups(input, partition, segmentData, state)) return null;
  const groups = effectiveGroups(partition, state.builtGroups);
  const selectedIds = new Set(groups.flatMap(({ candidateIds }) => candidateIds));
  if (selectedIds.size === 0 && !state.routingQuotaExhausted) return null;
  const candidatesById = new Map(input.candidates.map((candidate) => [candidate.id, candidate]));
  const routes = groupRoutesForBuilds(groups, state.builtGroups, candidatesById, input.travelBudgetMinutes);
  const coverageGain = routeCoverageGain(routes, candidatesById);
  const finalPartition = actualPartition(partition, routes, selectedIds, state.excludedCandidateIds, coverageGain);
  const firstResolved = state.builtGroups.find(({ originResolution }) => originResolution !== null);
  const resolutions = routeResolutions(input, state);
  const selectedSegmentIds = new Set(state.builtGroups.flatMap(({ routedCandidates }) => routedCandidates.map(({ projectionSegmentId }) => projectionSegmentId)));
  const selectedStreets = new Set(state.builtGroups.flatMap(({ selectedEdges }) => selectedEdges.map(streetKey)));
  const routeMode = routes.every(({ routeGeometry }) => routeGeometry.mode === "network") ? "network" : "fallback";
  return {
    plannerResult,
    partition: finalPartition,
    plannedStops: state.builtGroups.flatMap(({ plannedStops }) => plannedStops),
    groupRoutes: routes,
    routeGeometry: routes[0]?.routeGeometry ?? fallbackGeometry(input.origin, input.routeTopology, input.arrival),
    metrics: {
      plannerVersion: PLANNER_VERSION,
      source: "materialized_pedestrian_risk_projection",
      consideredSegments: segmentData.totalSegments,
      candidateCap: MAX_SEGMENT_ROUTE_CANDIDATES,
      selectedSegments: selectedSegmentIds.size,
      selectedProjectionSegmentIds: [...selectedSegmentIds].sort(),
      uniqueStreetCount: selectedStreets.size,
      duplicateStreetCandidatesSkipped: segmentData.duplicateStreetCandidatesSkipped,
      unavailableSegmentsSkipped: segmentData.unavailableSegmentsSkipped,
      connectorSegments: state.builtGroups.reduce((total, group) => total + group.connectorSegments, 0),
      groupCount: input.groupCount,
      routeMode,
      safetyStatus: firstResolved || !state.routingQuotaExhausted ? "network_access_allowed_safety_unknown" : "network_access_not_executed_safety_unknown",
      ...resolutions,
    },
    warning: groupWarnings(state),
    degraded: state.degraded || state.excludedCandidateIds.size > 0,
    excludedCandidateIds: [...state.excludedCandidateIds].sort(),
    observedEnrichment: mergeRouteObservedEnrichmentMetrics(state.enrichmentMetrics, input.travelBudgetMinutes),
  };
}
