import type { GeodesicCoordinate } from "@/lib/geo/geodesic-distance";

export const MAX_GPX_POINTS = 400;
export const MAX_GPX_POINT_ERROR_METERS = 1;
export const MAX_GPX_LENGTH_LOSS_RATIO = 0.02;
export const GPX_ANCHOR_DISTANCE_METERS = 15;
export const GPX_ANCHOR_TIME_MILLISECONDS = 30_000;
const EARTH_RADIUS_METERS = 6_371_008.8;
const MAX_SIMPLIFICATION_COMPARISONS = 1_000_000;

export type GpxSimplificationPoint = {
  coordinate: GeodesicCoordinate;
  timestampMs?: number;
};

export type GpxSimplificationResult = {
  coordinates: GeodesicCoordinate[];
  sourceIndices: number[];
  strategy: "geometry_only" | "time_and_geometry";
  maxDeviationMeters: number;
  lengthLossRatio: number;
};

class SimplificationBudgetError extends Error {}

function radians(degrees: number): number {
  return degrees * Math.PI / 180;
}

function distanceMeters(first: GeodesicCoordinate, second: GeodesicCoordinate): number {
  const [lat1, lon1] = first.map(radians) as [number, number];
  const [lat2, lon2] = second.map(radians) as [number, number];
  const latitudeDelta = lat2 - lat1;
  const longitudeDelta = lon2 - lon1;
  const haversine = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(lat1) * Math.cos(lat2) * Math.sin(longitudeDelta / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(Math.min(1, Math.max(0, haversine))));
}

function initialBearing(first: GeodesicCoordinate, second: GeodesicCoordinate): number {
  const lat1 = radians(first[0]);
  const lat2 = radians(second[0]);
  const longitudeDelta = radians(second[1] - first[1]);
  return Math.atan2(
    Math.sin(longitudeDelta) * Math.cos(lat2),
    Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(longitudeDelta),
  );
}

function pointToGeodesicSegmentMeters(
  point: GeodesicCoordinate,
  start: GeodesicCoordinate,
  end: GeodesicCoordinate,
): number {
  const startToEnd = distanceMeters(start, end) / EARTH_RADIUS_METERS;
  const startToPoint = distanceMeters(start, point) / EARTH_RADIUS_METERS;
  if (startToEnd < 1e-12) return startToPoint * EARTH_RADIUS_METERS;
  const bearingDelta = initialBearing(start, point) - initialBearing(start, end);
  const crossTrack = Math.asin(Math.max(-1, Math.min(1, Math.sin(startToPoint) * Math.sin(bearingDelta))));
  const alongTrack = Math.atan2(
    Math.sin(startToPoint) * Math.cos(bearingDelta),
    Math.cos(startToPoint),
  );
  if (alongTrack <= 0) return startToPoint * EARTH_RADIUS_METERS;
  if (alongTrack >= startToEnd) return distanceMeters(point, end);
  return Math.abs(crossTrack) * EARTH_RADIUS_METERS;
}

function hasUsableTimestamps(points: readonly GpxSimplificationPoint[]): boolean {
  return points.every((point, index) => Number.isFinite(point.timestampMs)
    && (index === 0 || (point.timestampMs as number) >= (points[index - 1]?.timestampMs as number)));
}

function buildAnchors(points: readonly GpxSimplificationPoint[], useTime: boolean): number[] {
  const anchors = [0];
  let lastRetainedIndex = 0;
  let accumulatedDistance = 0;
  for (let index = 1; index < points.length - 1; index += 1) {
    accumulatedDistance += distanceMeters(points[index - 1]!.coordinate, points[index]!.coordinate);
    const timeElapsed = useTime
      && points[index]!.timestampMs! - points[lastRetainedIndex]!.timestampMs! >= GPX_ANCHOR_TIME_MILLISECONDS;
    if (timeElapsed || accumulatedDistance >= GPX_ANCHOR_DISTANCE_METERS) {
      anchors.push(index);
      lastRetainedIndex = index;
      accumulatedDistance = 0;
    }
  }
  if (points.length > 1) anchors.push(points.length - 1);
  return anchors;
}

function retainRange(
  points: readonly GpxSimplificationPoint[],
  start: number,
  end: number,
  toleranceMeters: number,
  retained: Uint8Array,
  budget: { comparisons: number },
): void {
  const pending = [[start, end]];
  while (pending.length > 0) {
    const [rangeStart, rangeEnd] = pending.pop()!;
    if (rangeEnd - rangeStart < 2) continue;
    let farthestIndex = -1;
    let farthestDistance = toleranceMeters;
    for (let index = rangeStart + 1; index < rangeEnd; index += 1) {
      budget.comparisons += 1;
      if (budget.comparisons > MAX_SIMPLIFICATION_COMPARISONS) throw new SimplificationBudgetError();
      const deviation = pointToGeodesicSegmentMeters(
        points[index]!.coordinate,
        points[rangeStart]!.coordinate,
        points[rangeEnd]!.coordinate,
      );
      if (deviation > farthestDistance) {
        farthestDistance = deviation;
        farthestIndex = index;
      }
    }
    if (farthestIndex >= 0) {
      retained[farthestIndex] = 1;
      pending.push([rangeStart, farthestIndex], [farthestIndex, rangeEnd]);
    }
  }
}

function simplifyIndices(
  points: readonly GpxSimplificationPoint[],
  anchors: readonly number[],
  toleranceMeters: number,
): number[] {
  const retained = new Uint8Array(points.length);
  const budget = { comparisons: 0 };
  for (let anchor = 0; anchor < anchors.length - 1; anchor += 1) {
    const start = anchors[anchor]!;
    const end = anchors[anchor + 1]!;
    retained[start] = 1;
    retained[end] = 1;
    retainRange(points, start, end, toleranceMeters, retained, budget);
  }
  const indices: number[] = [];
  for (let index = 0; index < retained.length; index += 1) {
    if (retained[index]) indices.push(index);
  }
  return indices;
}

function measureLengthLoss(points: readonly GpxSimplificationPoint[], indices: readonly number[]): number {
  let originalLength = 0;
  for (let index = 1; index < points.length; index += 1) {
    originalLength += distanceMeters(points[index - 1]!.coordinate, points[index]!.coordinate);
  }
  if (originalLength <= 0) return 0;
  let simplifiedLength = 0;
  for (let index = 1; index < indices.length; index += 1) {
    simplifiedLength += distanceMeters(points[indices[index - 1]!]!.coordinate, points[indices[index]!]!.coordinate);
  }
  return Math.max(0, (originalLength - simplifiedLength) / originalLength);
}

function measureMaximumDeviation(
  points: readonly GpxSimplificationPoint[],
  indices: readonly number[],
): number {
  let maximum = 0;
  let interval = 0;
  for (let index = 0; index < points.length; index += 1) {
    while (interval < indices.length - 2 && index > indices[interval + 1]!) interval += 1;
    if (index === indices[interval] || index === indices[interval + 1]) continue;
    maximum = Math.max(maximum, pointToGeodesicSegmentMeters(
      points[index]!.coordinate,
      points[indices[interval]!]!.coordinate,
      points[indices[interval + 1]!]!.coordinate,
    ));
  }
  return maximum;
}

function resultFor(
  points: readonly GpxSimplificationPoint[],
  indices: number[],
  strategy: GpxSimplificationResult["strategy"],
): GpxSimplificationResult {
  return {
    coordinates: indices.map((index) => points[index]!.coordinate),
    sourceIndices: indices,
    strategy,
    maxDeviationMeters: measureMaximumDeviation(points, indices),
    lengthLossRatio: measureLengthLoss(points, indices),
  };
}

export function simplifyGpxSegment(points: readonly GpxSimplificationPoint[]): GpxSimplificationResult {
  if (points.length < 2) throw new Error("Un segment GPX doit contenir au moins deux points.");
  const useTime = hasUsableTimestamps(points);
  const strategy = useTime ? "time_and_geometry" : "geometry_only";
  const anchors = buildAnchors(points, useTime);
  let lastBudgetError: unknown;
  for (const tolerance of [1, 0.5, 0.25, 0.125, 0.0625]) {
    try {
      const result = resultFor(points, simplifyIndices(points, anchors, tolerance), strategy);
      if (
        result.maxDeviationMeters <= MAX_GPX_POINT_ERROR_METERS + 1e-6
        && result.lengthLossRatio <= MAX_GPX_LENGTH_LOSS_RATIO + 1e-9
        && result.coordinates.length <= MAX_GPX_POINTS
      ) return result;
    } catch (error) {
      if (!(error instanceof SimplificationBudgetError)) throw error;
      lastBudgetError = error;
      break;
    }
  }
  if (points.length <= MAX_GPX_POINTS) {
    return resultFor(points, points.map((_, index) => index), strategy);
  }
  throw new Error(lastBudgetError
    ? "Le GPX est trop dense pour une simplification sûre dans le budget de calcul local."
    : `La géométrie ne peut pas être simplifiée sous ${MAX_GPX_POINTS} points sans dépasser les bornes de fidélité.`);
}
