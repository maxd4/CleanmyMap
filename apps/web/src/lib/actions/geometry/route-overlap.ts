import type { RouteGeometry } from "@/lib/route/route-contract";
import { haversineDistanceKm } from "@/lib/geo/geodesic-distance";

const ROUTE_OVERLAP_THRESHOLD_KM = 0.035;
const ROUTE_OVERLAP_SAMPLE_STEP_KM = 0.01;
const ROUTE_OVERLAP_GRID_CELL_KM = 0.1;
const ROUTE_OVERLAP_GRID_PADDING_KM = 0.05;
const MAX_SEGMENT_GRID_CELLS = 10_000;

type Point = [number, number];
type Segment = [Point, Point];
type RouteOverlapDiagnostics = { distanceChecks: number; samples: number };

function routeSegments(route: RouteGeometry): Segment[] {
  const segments: Segment[] = [];
  for (let index = 1; index < route.coordinates.length; index += 1) {
    const start = route.coordinates[index - 1];
    const end = route.coordinates[index];
    if (start && end) segments.push([start, end]);
  }
  return segments;
}

function project(point: Point, referenceLatitudeRadians: number): Point {
  const scale = 111.32;
  return [point[1] * Math.cos(referenceLatitudeRadians) * scale, point[0] * scale];
}

function gridKey(x: number, y: number): string {
  return `${Math.floor(x / ROUTE_OVERLAP_GRID_CELL_KM)}:${Math.floor(y / ROUTE_OVERLAP_GRID_CELL_KM)}`;
}

function distancePointToSegmentKm(
  point: Point,
  start: Point,
  end: Point,
  referenceLatitudeRadians: number,
): number {
  const projectedPoint = project(point, referenceLatitudeRadians);
  const projectedStart = project(start, referenceLatitudeRadians);
  const projectedEnd = project(end, referenceLatitudeRadians);
  const dx = projectedEnd[0] - projectedStart[0];
  const dy = projectedEnd[1] - projectedStart[1];
  const denominator = dx * dx + dy * dy;
  const ratio = denominator === 0
    ? 0
    : Math.max(0, Math.min(1, ((projectedPoint[0] - projectedStart[0]) * dx + (projectedPoint[1] - projectedStart[1]) * dy) / denominator));
  const closest: Point = [projectedStart[0] + ratio * dx, projectedStart[1] + ratio * dy];
  return Math.hypot(projectedPoint[0] - closest[0], projectedPoint[1] - closest[1]);
}

function buildSegmentGrid(segments: Segment[], referenceLatitudeRadians: number) {
  const grid = new Map<string, Set<number>>();
  const overflow = new Set<number>();
  segments.forEach(([start, end], index) => {
    const projectedStart = project(start, referenceLatitudeRadians);
    const projectedEnd = project(end, referenceLatitudeRadians);
    const minX = Math.min(projectedStart[0], projectedEnd[0]) - ROUTE_OVERLAP_GRID_PADDING_KM;
    const maxX = Math.max(projectedStart[0], projectedEnd[0]) + ROUTE_OVERLAP_GRID_PADDING_KM;
    const minY = Math.min(projectedStart[1], projectedEnd[1]) - ROUTE_OVERLAP_GRID_PADDING_KM;
    const maxY = Math.max(projectedStart[1], projectedEnd[1]) + ROUTE_OVERLAP_GRID_PADDING_KM;
    const minCellX = Math.floor(minX / ROUTE_OVERLAP_GRID_CELL_KM);
    const maxCellX = Math.floor(maxX / ROUTE_OVERLAP_GRID_CELL_KM);
    const minCellY = Math.floor(minY / ROUTE_OVERLAP_GRID_CELL_KM);
    const maxCellY = Math.floor(maxY / ROUTE_OVERLAP_GRID_CELL_KM);
    if ((maxCellX - minCellX + 1) * (maxCellY - minCellY + 1) > MAX_SEGMENT_GRID_CELLS) {
      overflow.add(index);
      return;
    }
    for (let cellX = minCellX; cellX <= maxCellX; cellX += 1) {
      for (let cellY = minCellY; cellY <= maxCellY; cellY += 1) {
        const key = `${cellX}:${cellY}`;
        const bucket = grid.get(key) ?? new Set<number>();
        bucket.add(index);
        grid.set(key, bucket);
      }
    }
  });
  return { grid, overflow };
}

/** Ratio of route length whose samples lie within 35 m of any selected route. */
export function routeOverlapRatio(
  route: RouteGeometry,
  selected: RouteGeometry[],
  diagnostics?: RouteOverlapDiagnostics,
): number {
  if (selected.length === 0 || route.coordinates.length < 2) return 0;
  const selectedSegments = selected.flatMap(routeSegments);
  if (selectedSegments.length === 0) return 0;
  const firstPoint = route.coordinates[0];
  if (!firstPoint) return 0;
  const referenceLatitudeRadians = (firstPoint[0] * Math.PI) / 180;
  const { grid, overflow } = buildSegmentGrid(selectedSegments, referenceLatitudeRadians);
  let routeLengthKm = 0;
  let overlappedLengthKm = 0;
  for (const [start, end] of routeSegments(route)) {
    const segmentLengthKm = haversineDistanceKm(start, end);
    if (segmentLengthKm <= 0) continue;
    routeLengthKm += segmentLengthKm;
    const sampleCount = Math.max(1, Math.ceil(segmentLengthKm / ROUTE_OVERLAP_SAMPLE_STEP_KM));
    const sampleLengthKm = segmentLengthKm / sampleCount;
    for (let index = 0; index < sampleCount; index += 1) {
      if (diagnostics) diagnostics.samples += 1;
      const ratio = (index + 0.5) / sampleCount;
      const sample: Point = [start[0] + (end[0] - start[0]) * ratio, start[1] + (end[1] - start[1]) * ratio];
      const projectedSample = project(sample, referenceLatitudeRadians);
      const candidates = new Set(grid.get(gridKey(projectedSample[0], projectedSample[1])) ?? []);
      for (const segmentIndex of overflow) candidates.add(segmentIndex);
      if ([...candidates].some((segmentIndex) => {
        const segment = selectedSegments[segmentIndex];
        if (!segment) return false;
        if (diagnostics) diagnostics.distanceChecks += 1;
        const [otherStart, otherEnd] = segment;
        return distancePointToSegmentKm(sample, otherStart, otherEnd, (sample[0] * Math.PI) / 180) <= ROUTE_OVERLAP_THRESHOLD_KM;
      })) overlappedLengthKm += sampleLengthKm;
    }
  }
  return routeLengthKm === 0 ? 0 : overlappedLengthKm / routeLengthKm;
}
