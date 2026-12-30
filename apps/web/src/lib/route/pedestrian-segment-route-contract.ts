import type { PedestrianRiskProjectionSnapshot } from "@/lib/geo/pedestrian-risk-projection";
import type { PedestrianNetworkGraph } from "./pedestrian-network";
import type { RouteGeometry, RouteTopology } from "./route-contract";
import type { PlannedRouteStop, RoutePlannerCandidate, RoutePlannerOrigin, RoutePlannerResult } from "./route-planner";
import type { RouteGroupPartitionResult } from "./route-group-partition";
import type { RouteGroupRoute } from "./route-response-contract";
import type { RouteObservedEnrichmentMetrics } from "./route-observed-enrichment";
import type { RouteRoutingOperationBudget } from "./route-routing-operation-budget";

export type PedestrianSegmentRoutePlanInput = {
  origin: RoutePlannerOrigin;
  arrival?: RoutePlannerOrigin;
  routeTopology: RouteTopology;
  candidates: readonly RoutePlannerCandidate[];
  projection: PedestrianRiskProjectionSnapshot;
  pedestrianNetwork: PedestrianNetworkGraph;
  travelBudgetMinutes: number;
  maxStops: number;
  priorityVsTravel: number;
  volunteers: number;
  groupCount: number;
  effectiveRiskFocus: "all" | "waste" | "cigaretteButts";
  routingBudget?: RouteRoutingOperationBudget;
};

export type PedestrianSegmentRoutePlan = {
  plannerResult: RoutePlannerResult;
  partition: RouteGroupPartitionResult;
  plannedStops: PlannedRouteStop[];
  groupRoutes: RouteGroupRoute[];
  routeGeometry: RouteGeometry;
  metrics: SegmentRouteSelectionMetrics;
  warning: string | null;
  degraded: boolean;
  excludedCandidateIds: string[];
  observedEnrichment: RouteObservedEnrichmentMetrics;
};

export type SegmentRouteSelectionMetrics = {
  plannerVersion: "pedestrian-segment-route-planner-v1";
  source: "materialized_pedestrian_risk_projection";
  consideredSegments: number;
  candidateCap: number;
  selectedSegments: number;
  selectedProjectionSegmentIds: string[];
  uniqueStreetCount: number;
  duplicateStreetCandidatesSkipped: number;
  unavailableSegmentsSkipped: number;
  connectorSegments: number;
  groupCount: number;
  routeMode: "network" | "fallback";
  safetyStatus: "network_access_allowed_safety_unknown" | "network_access_not_executed_safety_unknown";
  originResolution: "exact_node" | "exact_edge" | "nearest_verified_node" | "unavailable" | "not_executed";
  originSnapDistanceM: number | null;
  arrivalResolution: "exact_node" | "exact_edge" | "nearest_verified_node" | "unavailable" | "not_executed" | "not_applicable";
  arrivalSnapDistanceM: number | null;
};
