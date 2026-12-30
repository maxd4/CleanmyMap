import { planRoute, type RoutePlannerCandidate } from "./route-planner";
import { partitionRouteCandidates } from "./route-group-partition";
import { buildSegmentCandidates, MAX_SEGMENT_ROUTE_CANDIDATES } from "./pedestrian-segment-route-selection";
import { assemblePedestrianSegmentRoutePlan } from "./pedestrian-segment-route-assembly";
import type { PedestrianSegmentRoutePlan, PedestrianSegmentRoutePlanInput } from "./pedestrian-segment-route-contract";
import type { PedestrianNetworkGraph } from "./pedestrian-network";

const MAX_SEGMENTS_PER_GROUP = 32;

export { MAX_SEGMENT_ROUTE_CANDIDATES };
export type { PedestrianSegmentRoutePlan, SegmentRouteSelectionMetrics } from "./pedestrian-segment-route-contract";

export function isPedestrianRiskProjectionCompatible(graph: PedestrianNetworkGraph, projection: PedestrianRiskProjectionSnapshot): boolean {
  if (projection.networkVersionId === null) return false;
  return projection.networkVersionId === graph.versionId;
}

function planCandidates(input: PedestrianSegmentRoutePlanInput, candidates: readonly RoutePlannerCandidate[]) {
  return planRoute({
    origin: input.origin,
    arrival: input.arrival,
    routeTopology: input.routeTopology,
    candidates: [...candidates],
    travelBudgetMinutes: input.travelBudgetMinutes,
    maxStops: Math.min(input.maxStops, MAX_SEGMENTS_PER_GROUP),
    priorityVsTravel: input.priorityVsTravel,
    effectiveRiskFocus: input.effectiveRiskFocus,
    volunteersExpected: input.volunteers,
    groupCount: input.groupCount,
    allowUnknownPredictedSafety: true,
  });
}

function partitionCandidates(input: PedestrianSegmentRoutePlanInput, candidates: readonly RoutePlannerCandidate[], plannerResult: ReturnType<typeof planCandidates>) {
  return partitionRouteCandidates({
    origin: input.origin,
    arrival: input.arrival,
    routeTopology: input.routeTopology,
    candidates,
    volunteers: input.volunteers,
    groupCount: input.groupCount,
    travelBudgetMinutes: input.travelBudgetMinutes,
    maxStops: Math.min(input.maxStops, MAX_SEGMENTS_PER_GROUP),
    priorityVsTravel: input.priorityVsTravel,
    plannerResult,
    effectiveRiskFocus: input.effectiveRiskFocus,
    allowUnknownPredictedSafety: true,
  });
}

export function planPredictedPedestrianSegmentRoutes(input: PedestrianSegmentRoutePlanInput): PedestrianSegmentRoutePlan | null {
  if (!isPedestrianRiskProjectionCompatible(input.pedestrianNetwork, input.projection)) return null;
  const segmentData = buildSegmentCandidates(input.candidates, input.pedestrianNetwork, input.projection, input.effectiveRiskFocus);
  if (segmentData.segments.length === 0) return null;
  const orderedCandidates = segmentData.segments.map(({ candidate }) => candidate);
  const plannerResult = planCandidates(input, orderedCandidates);
  const partition = partitionCandidates(input, orderedCandidates, plannerResult);
  return assemblePedestrianSegmentRoutePlan(input, plannerResult, partition, segmentData);
}
import type { PedestrianRiskProjectionSnapshot } from "@/lib/geo/pedestrian-risk-projection";
