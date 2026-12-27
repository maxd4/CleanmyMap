import {
  applyRoutePredictionFinalRoutingBudgetAudit,
  applyRoutePredictionPlannerBudgetAudit,
} from "@/lib/route/route-predicted-targets";
import { measureSharedNetworkDistanceKm } from "@/lib/route/route-multi-route";
import type { RouteGroupPartitionResult } from "@/lib/route/route-group-partition";
import type { RouteMultiRouteMetrics } from "@/lib/route/route-response-contract";
import { plannerValue } from "@/lib/route/route-group-partition-helpers";
import type { PedestrianSegmentRoutePlan } from "@/lib/route/pedestrian-segment-route-planner";
import {
  buildStreetCleaningStreetPassesFromGeometry,
  buildUnknownStreetCleaningCorridorHandoff,
  planOperationalStreetCorridors,
} from "@/lib/route/street-cleaning-corridor";
import type { RouteRecommendationInput, RouteRecommendationPreparation, RoutePlanningResult } from "./route.planning";
export function finalizePredictedSegmentRouteRecommendation(
  input: RouteRecommendationInput,
  preparation: RouteRecommendationPreparation,
  segmentRoutePlan: PedestrianSegmentRoutePlan,
  providerCalls: number,
): RoutePlanningResult {
  let predictionSummary = applyRoutePredictionPlannerBudgetAudit(
    preparation.predictionSummary,
    {
      passedCandidateIds: preparation.candidatePool.audit.passedToPlannerCandidateIds,
      evaluations: segmentRoutePlan.plannerResult.audit.evaluations,
    },
  );
  predictionSummary = applyRoutePredictionFinalRoutingBudgetAudit(
    predictionSummary,
    segmentRoutePlan.excludedCandidateIds,
  );
  const routeGeometry = segmentRoutePlan.routeGeometry;
  const groupRoutes = segmentRoutePlan.groupRoutes;
  const { groupPartition, multiRouteMetrics, operationalCorridorPlan } = buildPredictedSegmentSummaries(
    input,
    preparation,
    segmentRoutePlan,
  );
  return {
    plannerResult: segmentRoutePlan.plannerResult,
    candidates: preparation.candidatePool.candidates,
    predictionSummary,
    effectiveRiskFocus: input.effectiveRiskFocus,
    plannedStops: segmentRoutePlan.plannedStops,
    routeGeometry,
    eventCenteredContext: null,
    budgetPrefixApplied: false,
    finalRoutingReconciliation: {
      stopsBefore: segmentRoutePlan.plannerResult.stops.length,
      stopsAfter: segmentRoutePlan.plannedStops.length,
      excludedCandidateIds: segmentRoutePlan.excludedCandidateIds,
      providerCalls,
      firstProviderMode: routeGeometry.mode,
      finalGeometryMode: routeGeometry.mode,
      degraded: segmentRoutePlan.degraded,
      warning: segmentRoutePlan.warning,
    },
    groupPartition,
    groupRoutes,
    multiRouteMetrics,
    recentCleaningCooldown: preparation.recentCleaningCooldown,
    operationalBudget: input.operationalBudget,
    weatherContext: input.weatherContext,
    segmentSelection: segmentRoutePlan.metrics,
    observedEnrichment: segmentRoutePlan.observedEnrichment,
    streetCleaningCorridors: buildUnknownStreetCleaningCorridorHandoff(
      "Aucune source géographique auditée ne prouve encore le côté du corridor.",
      operationalCorridorPlan,
    ),
    ...(input.weatherContext ? { weatherContext: structuredClone(input.weatherContext) } : {}),
  };
}

function buildPredictedSegmentSummaries(
  input: RouteRecommendationInput,
  preparation: RouteRecommendationPreparation,
  segmentRoutePlan: PedestrianSegmentRoutePlan,
) {
  const { routeGeometry, groupRoutes } = segmentRoutePlan;
  const groupDistances = groupRoutes.map(({ travelDistanceKm }) => travelDistanceKm);
  const groupDurations = groupRoutes.map(({ travelMinutes }) => travelMinutes);
  const groupVolunteers = groupRoutes.map(({ volunteerCount }) => volunteerCount);
  const totalDistanceKm = groupDistances.reduce((total, distance) => total + distance, 0);
  const totalDurationMinutes = groupDurations.reduce((total, duration) => total + duration, 0);
  const sharedDistanceKm = measureSharedNetworkDistanceKm(groupRoutes);
  const finalCandidateIds = new Set(groupRoutes.flatMap(({ candidateIds }) => candidateIds));
  const groupPartition: RouteGroupPartitionResult = {
    ...segmentRoutePlan.partition,
    audit: {
      ...segmentRoutePlan.partition.audit,
      assignments: segmentRoutePlan.partition.audit.assignments.filter(({ candidateId }) => finalCandidateIds.has(candidateId)),
      overlapCosts: {
        ...segmentRoutePlan.partition.audit.overlapCosts,
        networkSharedDistanceKm: sharedDistanceKm,
        networkDistanceMeasured: sharedDistanceKm !== null,
      },
    },
  };
  const sharedTargetIds = groupRoutes.flatMap(({ candidateIds }) => candidateIds);
  const sharedTargetRatio = sharedTargetIds.length === 0
    ? 0
    : Number(((sharedTargetIds.length - new Set(sharedTargetIds).size) / sharedTargetIds.length).toFixed(3));
  const operationalPasses = buildOperationalPasses(groupRoutes, routeGeometry);
  const operationalCorridorPlan = planOperationalStreetCorridors({ passes: operationalPasses });
  const multiRouteMetrics: RouteMultiRouteMetrics = {
    groupCount: input.groupCount,
    volunteers: input.volunteers,
    totalDistanceKm: Number(totalDistanceKm.toFixed(2)),
    totalDurationMinutes,
    coverageGain: Number(groupRoutes.reduce((total, route) =>
      total + route.candidateIds.reduce((sum, id) => {
        const candidate = preparation.candidatePool.candidates.find(({ id: candidateId }) => candidateId === id);
        return sum + (candidate ? plannerValue(candidate) / 100 : 0);
      }, 0), 0).toFixed(2)),
    sharedTargetRatio,
    sharedDistanceKm,
    sharedDistanceRatio: sharedDistanceKm === null || totalDistanceKm === 0
      ? null
      : Number((sharedDistanceKm / totalDistanceKm).toFixed(3)),
    networkOverlap: operationalCorridorPlan.networkOverlap,
    cleaningCoverageOverlap: operationalCorridorPlan.cleaningCoverageOverlap,
    balanceDistance: groupDistances.length > 0 ? Math.max(...groupDistances) - Math.min(...groupDistances) : 0,
    balanceDuration: groupDurations.length > 0 ? Math.max(...groupDurations) - Math.min(...groupDurations) : 0,
    balanceTargetCount: groupRoutes.length > 0 ? Math.max(...groupRoutes.map(({ targetCount }) => targetCount)) - Math.min(...groupRoutes.map(({ targetCount }) => targetCount)) : 0,
    balanceVolunteerCount: groupVolunteers.length > 0
      ? Math.max(...groupVolunteers) - Math.min(...groupVolunteers)
      : 0,
    fallbackGroupCount: groupRoutes.filter(({ routeGeometry: geometry }) => geometry.mode === "fallback").length,
    networkDistanceMeasured: sharedDistanceKm !== null,
  };
  return { groupPartition, multiRouteMetrics, operationalCorridorPlan };
}

function buildOperationalPasses(
  groupRoutes: NonNullable<RoutePlanningResult["groupRoutes"]>,
  routeGeometry: RoutePlanningResult["routeGeometry"],
) {
  return groupRoutes.length > 1
    ? groupRoutes.flatMap((group, index) => buildStreetCleaningStreetPassesFromGeometry({ routeId: `group-${group.groupIndex}`, routeOrder: index, routeGeometry: group.routeGeometry }))
    : buildStreetCleaningStreetPassesFromGeometry({ routeId: "main", routeOrder: 0, routeGeometry });
}
