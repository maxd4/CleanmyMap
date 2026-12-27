import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RouteGeometry, RouteTopology } from "./route-contract";
import type { PlannedRouteStop, RoutePlannerCandidate, RoutePlannerOrigin } from "./route-planner";

const routeThroughFossgisMock = vi.hoisted(() => vi.fn());

vi.mock("./fossgis-foot-routing", () => ({
  routePolylineThroughFossgisFoot: routeThroughFossgisMock,
}));

import { reconcileSingleRouteGeometry } from "./route-geometry-reconciliation";

const origin: RoutePlannerOrigin = { latitude: 48.85, longitude: 2.35, source: "planner" };
const arrival: RoutePlannerOrigin = { latitude: 48.86, longitude: 2.36, source: "planner" };

function plannedStops(): PlannedRouteStop[] {
  return [1, 2, 3, 4].map((step) => ({
    candidate: {
      id: `stop-${step}`,
      latitude: origin.latitude + step * 0.0002,
      longitude: origin.longitude + step * 0.0002,
    } as RoutePlannerCandidate,
    incrementalDistanceKm: 0.1,
    incrementalTravelMinutes: 2,
    cumulativeTravelMinutes: step * 2,
    returnDistanceKm: 0.1,
    returnTravelMinutes: 2,
    loopDistanceKm: step * 0.2,
    loopTravelMinutes: step * 4,
  }));
}

function networkGeometry(
  coordinates: [number, number][],
  topology: RouteTopology | undefined,
  durationMinutes: number,
): RouteGeometry {
  const resolvedTopology = topology ?? (
    coordinates[0]?.[0] === coordinates.at(-1)?.[0] &&
    coordinates[0]?.[1] === coordinates.at(-1)?.[1]
      ? "loop"
      : "open"
  );
  return {
    isLoop: resolvedTopology === "loop",
    origin: coordinates[0] ?? null,
    returnLeg: resolvedTopology === "loop"
      ? { fromStopIndex: coordinates.length - 2, toStopIndex: coordinates.length - 1, distanceKm: 1, estimatedMinutes: durationMinutes }
      : null,
    coordinates,
    distanceKm: 2,
    durationMinutes,
    legs: [],
    provider: "fossgis-osrm",
    profile: "foot",
    mode: "network",
    estimated: false,
  };
}

describe("single route geometry reconciliation", () => {
  beforeEach(() => vi.clearAllMocks());

  it("trims a network loop over budget and keeps its return to the origin", async () => {
    routeThroughFossgisMock
      .mockImplementationOnce(async (coordinates: [number, number][], options?: { topology?: RouteTopology }) => networkGeometry(coordinates, options?.topology, 68))
      .mockImplementationOnce(async (coordinates: [number, number][], options?: { topology?: RouteTopology }) => networkGeometry(coordinates, options?.topology, 55));

    const result = await reconcileSingleRouteGeometry(origin, 60, plannedStops(), "loop");

    expect(result.plannedStops).toHaveLength(3);
    expect(result.routeGeometry.durationMinutes).toBeLessThanOrEqual(60);
    expect(result.routeGeometry.isLoop).toBe(true);
    expect(result.routeGeometry.coordinates.at(-1)).toEqual([origin.latitude, origin.longitude]);
    expect(result.providerCalls).toBe(2);
  });

  it("trims an over-budget open route to its exact arrival", async () => {
    routeThroughFossgisMock
      .mockImplementationOnce(async (coordinates: [number, number][], options?: { topology?: RouteTopology }) => networkGeometry(coordinates, options?.topology, 68))
      .mockImplementationOnce(async (coordinates: [number, number][], options?: { topology?: RouteTopology }) => networkGeometry(coordinates, options?.topology, 55));

    const result = await reconcileSingleRouteGeometry(origin, 60, plannedStops(), "open", arrival);

    expect(result.plannedStops).toHaveLength(3);
    expect(result.routeGeometry.durationMinutes).toBeLessThanOrEqual(60);
    expect(result.routeGeometry.isLoop).toBe(false);
    expect(result.routeGeometry.coordinates.at(-1)).toEqual([arrival.latitude, arrival.longitude]);
  });

  it("uses a bounded local fallback after a provider timeout without leaking an exception", async () => {
    routeThroughFossgisMock.mockRejectedValueOnce(new DOMException("provider timed out", "TimeoutError"));

    const result = await reconcileSingleRouteGeometry(origin, 60, plannedStops(), "loop");

    expect(result.routeGeometry.mode).toBe("fallback");
    expect(result.routeGeometry.durationMinutes).toBeLessThanOrEqual(60);
    expect(result.routeGeometry.coordinates[0]).toEqual(result.routeGeometry.coordinates.at(-1));
    expect(result.finalRoutingDegraded).toBe(true);
    expect(result.providerCalls).toBe(1);
  });
});
