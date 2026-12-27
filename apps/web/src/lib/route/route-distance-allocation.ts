import type { RouteGeometry, RouteTopology } from "./route-contract";

export type RouteDistanceAllocation = {
  collectionDistanceKm: number | null;
  originLinkDistanceKm: number | null;
  /** null when there is no liaison distance to divide by. */
  collectionToOriginLinkRatio: number | null;
};

function round(value: number, digits = 2): number {
  return Number(value.toFixed(digits));
}

/** Allocates final routed legs; only route endpoints are liaison segments. */
export function allocateRouteDistances(
  geometries: readonly RouteGeometry[],
  topology: RouteTopology,
  hasArrival: boolean,
): RouteDistanceAllocation {
  let collectionDistanceKm = 0;
  let originLinkDistanceKm = 0;
  for (const geometry of geometries) {
    if (!Number.isFinite(geometry.distanceKm) || geometry.distanceKm < 0 ||
      (geometry.distanceKm > 0 && geometry.legs.length === 0) ||
      geometry.legs.some(({ distanceKm }) => !Number.isFinite(distanceKm) || distanceKm < 0)) {
      return {
        collectionDistanceKm: null,
        originLinkDistanceKm: null,
        collectionToOriginLinkRatio: null,
      };
    }
    geometry.legs.forEach((leg, index, legs) => {
      const distance = Number.isFinite(leg.distanceKm) ? Math.max(0, leg.distanceKm) : 0;
      const isEndpointLink = index === 0 ||
        (index === legs.length - 1 && (topology === "loop" || hasArrival));
      if (isEndpointLink) originLinkDistanceKm += distance;
      else collectionDistanceKm += distance;
    });
  }
  collectionDistanceKm = round(collectionDistanceKm);
  originLinkDistanceKm = round(originLinkDistanceKm);
  return {
    collectionDistanceKm,
    originLinkDistanceKm,
    collectionToOriginLinkRatio: originLinkDistanceKm > 0
      ? round(collectionDistanceKm / originLinkDistanceKm, 3)
      : null,
  };
}
