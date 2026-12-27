import type { RouteGeometry } from "./route-contract";
import { isCoordinate } from "./route-geometry-validation";
import type { MeetingPointProjection } from "./route-response-contract";
import { haversineDistanceKm } from "@/lib/geo/geodesic-distance";
import type { OperationalRoute, OperationalRouteZone } from "./route-operational";

export const MANUAL_MEETING_POINT_MAX_DISTANCE_METERS = 10 as const;
const METERS_PER_DEGREE_LATITUDE = 111_320;

type MeetingPointCandidate = {
  coordinate?: readonly [number, number] | null;
  provenance?: OperationalRouteZone["provenance"];
};

function isUsableGeometryCoordinates(
  coordinates: readonly (readonly [number, number])[],
): coordinates is readonly [number, number][] {
  return coordinates.length >= 2 && coordinates.every(isCoordinate);
}

function projectAtCumulativeDistance(
  coordinates: readonly [number, number][],
  cumulativeDistances: readonly number[],
  targetDistanceKm: number,
): [number, number] {
  for (let index = 1; index < coordinates.length; index += 1) {
    const segmentStart = cumulativeDistances[index - 1]!;
    const segmentEnd = cumulativeDistances[index]!;
    if (targetDistanceKm > segmentEnd && index < coordinates.length - 1) continue;
    const segmentDistance = segmentEnd - segmentStart;
    const ratio = segmentDistance > 0 ? (targetDistanceKm - segmentStart) / segmentDistance : 0;
    const left = coordinates[index - 1]!;
    const right = coordinates[index]!;
    return [
      left[0] + (right[0] - left[0]) * Math.max(0, Math.min(1, ratio)),
      left[1] + (right[1] - left[1]) * Math.max(0, Math.min(1, ratio)),
    ];
  }
  return coordinates.at(-1)!;
}

function projectKnownCoordinateOnSegment(
  start: [number, number],
  end: [number, number],
  coordinate: [number, number],
): { distanceMeters: number; ratio: number } {
  const referenceLatitude = (start[0] + end[0]) / 2;
  const longitudeScale = METERS_PER_DEGREE_LATITUDE * Math.max(
    Math.abs(Math.cos((referenceLatitude * Math.PI) / 180)),
    Number.EPSILON,
  );
  const point = { x: coordinate[1] * longitudeScale, y: coordinate[0] * METERS_PER_DEGREE_LATITUDE };
  const segmentStart = { x: start[1] * longitudeScale, y: start[0] * METERS_PER_DEGREE_LATITUDE };
  const segmentEnd = { x: end[1] * longitudeScale, y: end[0] * METERS_PER_DEGREE_LATITUDE };
  const deltaX = segmentEnd.x - segmentStart.x;
  const deltaY = segmentEnd.y - segmentStart.y;
  const segmentLengthSquared = deltaX ** 2 + deltaY ** 2;
  const ratio = segmentLengthSquared > 0
    ? Math.max(0, Math.min(1, ((point.x - segmentStart.x) * deltaX + (point.y - segmentStart.y) * deltaY) / segmentLengthSquared))
    : 0;
  const projectedCoordinate: [number, number] = [
    start[0] + (end[0] - start[0]) * ratio,
    start[1] + (end[1] - start[1]) * ratio,
  ];
  return { distanceMeters: haversineDistanceKm(coordinate, projectedCoordinate) * 1_000, ratio };
}

function projectKnownCoordinate(
  coordinates: readonly [number, number][],
  cumulativeDistances: readonly number[],
  coordinate: [number, number],
): Pick<MeetingPointProjection, "cumulativeDistanceKm" | "progress"> {
  let nearest:
    | { distanceMeters: number; cumulativeDistanceKm: number }
    | null = null;
  for (let index = 1; index < coordinates.length; index += 1) {
    const start = coordinates[index - 1]!;
    const end = coordinates[index]!;
    const projected = projectKnownCoordinateOnSegment(start, end, coordinate);
    const distanceMeters = projected.distanceMeters;
    const cumulativeDistanceKm =
      (cumulativeDistances[index - 1] ?? 0) +
      (cumulativeDistances[index]! - (cumulativeDistances[index - 1] ?? 0)) * projected.ratio;
    if (!nearest || distanceMeters < nearest.distanceMeters) {
      nearest = { distanceMeters, cumulativeDistanceKm };
    }
  }
  const totalDistanceKm = cumulativeDistances.at(-1) ?? 0;
  if (!nearest || nearest.distanceMeters > MANUAL_MEETING_POINT_MAX_DISTANCE_METERS) {
    return { cumulativeDistanceKm: null, progress: null };
  }
  return {
    cumulativeDistanceKm: nearest.cumulativeDistanceKm,
    progress: totalDistanceKm > 0 ? nearest.cumulativeDistanceKm / totalDistanceKm : null,
  };
}

function resolveMeetingPointProjectionMetrics(
  geometry: Pick<RouteGeometry, "coordinates">,
  candidate: MeetingPointCandidate,
  cumulativeDistances: readonly number[],
  totalDistanceKm: number,
): { coordinate: [number, number]; provenance: NonNullable<MeetingPointProjection["provenance"]>; cumulativeDistanceKm: number | null; progress: number | null } {
  const candidateCoordinate = isCoordinate(candidate.coordinate) ? candidate.coordinate : null;
  const provenance = candidateCoordinate && candidate.provenance && candidate.provenance !== "final_geometry_midpoint"
    ? candidate.provenance
    : "final_geometry_midpoint";
  if (provenance === "final_geometry_midpoint") {
    return {
      coordinate: projectAtCumulativeDistance(geometry.coordinates, cumulativeDistances, totalDistanceKm / 2),
      provenance,
      cumulativeDistanceKm: totalDistanceKm / 2,
      progress: 0.5,
    };
  }
  const metrics = projectKnownCoordinate(geometry.coordinates, cumulativeDistances, candidateCoordinate!);
  return { coordinate: candidateCoordinate!, provenance, ...metrics };
}

/**
 * Projects the rendezvous on the final planned geometry without changing the
 * geometry, stops, or route order. The coordinate is interpolated at 50% of
 * the cumulative geodesic distance, never at the central coordinate index.
 */
export function projectMeetingPointFromGeometry(
  geometry: Pick<RouteGeometry, "coordinates"> & Partial<Pick<RouteGeometry, "durationMinutes">>,
  candidate: MeetingPointCandidate = {},
): MeetingPointProjection | null {
  if (!isUsableGeometryCoordinates(geometry.coordinates)) return null;

  const cumulativeDistances = [0];
  for (let index = 1; index < geometry.coordinates.length; index += 1) {
    cumulativeDistances.push(
      cumulativeDistances[index - 1]! +
        haversineDistanceKm(geometry.coordinates[index - 1]!, geometry.coordinates[index]!),
    );
  }
  const totalDistanceKm = cumulativeDistances.at(-1) ?? 0;
  if (!Number.isFinite(totalDistanceKm) || totalDistanceKm <= 0) return null;

  const projection = resolveMeetingPointProjectionMetrics(geometry, candidate, cumulativeDistances, totalDistanceKm);
  const { coordinate, provenance, cumulativeDistanceKm, progress } = projection;
  const duration = progress !== null &&
    typeof geometry.durationMinutes === "number" &&
    Number.isFinite(geometry.durationMinutes) &&
    geometry.durationMinutes >= 0
    ? geometry.durationMinutes * progress
    : null;

  return {
    coordinates: coordinate,
    cumulativeDistanceKm,
    progress,
    estimatedDurationMinutes: duration,
    provenance,
  };
}

export function getOperationalRouteMeetingPoint(
  operationalRoute: OperationalRoute,
  route?: OperationalRoute["routes"][number],
): MeetingPointProjection | null {
  if (!route && operationalRoute.routes.length > 1) return null;
  const targetRoute = route ?? operationalRoute.routes[0];
  if (!targetRoute) return null;
  const hasIndependentRoutes = operationalRoute.routes.length > 1;
  if (hasIndependentRoutes) return projectMeetingPointFromGeometry(targetRoute.geometry);

  const midpoint = operationalRoute.zones?.midpoint;
  if (!midpoint) return projectMeetingPointFromGeometry(targetRoute.geometry);
  return projectMeetingPointFromGeometry(targetRoute.geometry, {
    coordinate: midpoint.coordinate,
    provenance: midpoint.provenance ?? (midpoint.coordinate ? "legacy_midpoint" : "final_geometry_midpoint"),
  });
}
