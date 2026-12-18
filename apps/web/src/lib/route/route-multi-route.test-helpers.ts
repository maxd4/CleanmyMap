import { createFallbackRouteGeometry } from "@/lib/geo/osrm-routing";
import { partitionRouteCandidates } from "./route-group-partition";
import { ROUTE_TERRITORIAL_GUIDED_VERSION } from "./route-planning-mode";
import type { RoutePlannerOrigin } from "./route-planner";

const guidedBudget = {
  totalMinutes: 90,
  organizationMarginMinutes: 15,
  minimumCollectionMinutes: 45,
  travelMaxMinutes: 30,
} as const;

export function guidedPartitionFor(
  guidedOrigin: RoutePlannerOrigin,
  sector: { center: { latitude: number; longitude: number }; radiusKm: number },
  waypoints: Array<{ id: string; label: string; latitude: number; longitude: number }>,
) {
  return partitionRouteCandidates({
    origin: guidedOrigin,
    candidates: [],
    volunteers: 5,
    groupCount: 1,
    travelBudgetMinutes: 60,
    maxStops: 6,
    priorityVsTravel: 65,
    planningMode: {
      type: "territorial-guided",
      version: ROUTE_TERRITORIAL_GUIDED_VERSION,
      budget: guidedBudget,
      groups: [{ sector, waypoints }],
    },
  });
}

export function networkGeometryWithCoordinates(
  requestedCoordinates: [number, number][],
  routedCoordinates: [number, number][],
) {
  const base = createFallbackRouteGeometry(requestedCoordinates);
  const legs = requestedCoordinates.slice(1).map((_, index) => ({
    fromStopIndex: index,
    toStopIndex: index + 1,
    distanceKm: 1,
    estimatedMinutes: 5,
  }));
  return {
    ...base,
    coordinates: routedCoordinates,
    legs,
    returnLeg: legs.at(-1) ?? null,
    mode: "network" as const,
    provider: "fossgis-osrm" as const,
    profile: "foot" as const,
    estimated: false,
  };
}
