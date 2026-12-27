import type { RouteGeometry, RouteGeometryLeg } from "./route-contract";
import {
  routeDistanceKm,
  travelMinutesForDistance,
  type PlannedRouteStop,
  type RoutePlannerOrigin,
} from "./route-planner";
import type { RouteTraceSegment } from "./route-trace";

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
  if (leg)
    return segmentFromLeg(
      from,
      stop.candidate.id,
      leg,
      geometry.mode === "network",
    );
  if (geometry.mode === "network") {
    return {
      from,
      to: stop.candidate.id,
      distanceKm: null,
      durationMinutes: null,
      measured: false,
      streetSteps: [],
    };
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
    streetSteps: measured ? (leg.steps ?? []) : [],
  };
}

function terminalSegment(
  origin: RoutePlannerOrigin,
  selectedStops: PlannedRouteStop[],
  geometry: RouteGeometry,
): RouteTraceSegment | null {
  if (selectedStops.length === 0) {
    const leg = !geometry.isLoop ? geometry.legs[0] : undefined;
    return leg
      ? segmentFromLeg("origin", "arrival", leg, geometry.mode === "network")
      : null;
  }
  const lastStop = selectedStops.at(-1)!.candidate;
  if (!geometry.isLoop) {
    const leg = routeLegForIndex(geometry.legs, selectedStops.length);
    return leg
      ? segmentFromLeg(lastStop.id, "arrival", leg, geometry.mode === "network")
      : null;
  }
  const returnLeg =
    routeLegForIndex(geometry.legs, selectedStops.length) ?? geometry.returnLeg;
  if (returnLeg)
    return segmentFromLeg(
      lastStop.id,
      "origin",
      returnLeg,
      geometry.mode === "network",
    );
  if (geometry.mode === "network") {
    return {
      from: lastStop.id,
      to: "origin",
      distanceKm: null,
      durationMinutes: null,
      measured: false,
      streetSteps: [],
    };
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

export function buildSegments(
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
