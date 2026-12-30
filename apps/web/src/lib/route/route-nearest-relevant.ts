import { inParis, referenceRadiusKm } from "./route-nearest-candidate-selection";
import { ROUTE_NEAREST_RELEVANT_RADII_KM } from "./route-nearest-relevant-search";
import type { RouteNearestRelevantReference } from "./route-nearest-candidate-contract";
import type { RoutePlannerOrigin } from "./route-planner";
export { findNearestRelevantRoute, ROUTE_NEAREST_RELEVANT_MAX_PROVIDER_CALLS, ROUTE_NEAREST_RELEVANT_RADII_KM } from "./route-nearest-relevant-search";
export type { RouteNearestRelevantReference } from "./route-nearest-candidate-contract";
export type { RouteNearestRelevantSearch, RouteNearestRelevantSearchResult } from "./route-nearest-relevant-search";

export function buildRouteNearestRelevantProbePoints(reference: RouteNearestRelevantReference): Array<{ latitude: number; longitude: number }> {
  const maximumDistanceKm = referenceRadiusKm(reference) + (ROUTE_NEAREST_RELEVANT_RADII_KM.at(-1) ?? 0);
  const latitudeDelta = maximumDistanceKm / 111.32;
  const longitudeDelta = maximumDistanceKm / Math.max(1, 111.32 * Math.cos((reference.center[0] * Math.PI) / 180));
  return [
    { latitude: reference.center[0], longitude: reference.center[1] },
    {
      latitude: reference.center[0] - latitudeDelta,
      longitude: reference.center[1],
    },
    {
      latitude: reference.center[0] + latitudeDelta,
      longitude: reference.center[1],
    },
    {
      latitude: reference.center[0],
      longitude: reference.center[1] - longitudeDelta,
    },
    {
      latitude: reference.center[0],
      longitude: reference.center[1] + longitudeDelta,
    },
  ].filter(({ latitude, longitude }) => inParis([latitude, longitude]));
}

export function createRouteNearestRelevantReference(input: {
  origin?: RoutePlannerOrigin & { label?: string };
  zone?: {
    label: string;
    center: { latitude: number; longitude: number };
    radiusKm: number;
    bounds?: { south: number; west: number; north: number; east: number };
  };
}): RouteNearestRelevantReference | null {
  if (input.origin) {
    return {
      kind: "precise",
      center: [input.origin.latitude, input.origin.longitude],
      source: input.origin.source,
      ...(input.origin.label ? { label: input.origin.label } : {}),
    };
  }
  if (input.zone) {
    return {
      kind: "zone",
      center: [input.zone.center.latitude, input.zone.center.longitude],
      source: "zone",
      label: input.zone.label,
      radiusKm: input.zone.radiusKm,
      ...(input.zone.bounds ? { bounds: { ...input.zone.bounds } } : {}),
    };
  }
  return null;
}
