import { haversineMeters, shortestPedestrianAccessFromSources, type Coordinate, type PedestrianNetworkGraph } from "./pedestrian-network";
import { loadParisPressureSnapshot } from "@/lib/geo/paris-pressure-loader";
import { pointInParisPressureGeometry } from "@/lib/geo/paris-pressure-geometry-core.mjs";
import type { ParisPressureGeometry } from "@/lib/geo/paris-pressure-spatial-types";
import type { CandidateNodesResult, RouteNearestRelevantReference } from "./route-nearest-candidate-contract";
import { pedestrianNetworkNodeCoordinates } from "./route-network-endpoints";

const MAX_CANDIDATES_PER_RADIUS = 8;

const PARIS_INTRA_MUROS_BOUNDS = {
  south: 48.8156,
  west: 2.2241,
  north: 48.9022,
  east: 2.4699,
} as const;

export function inParis(point: Coordinate): boolean {
  const insideEnvelope = point[0] >= PARIS_INTRA_MUROS_BOUNDS.south && point[0] <= PARIS_INTRA_MUROS_BOUNDS.north && point[1] >= PARIS_INTRA_MUROS_BOUNDS.west && point[1] <= PARIS_INTRA_MUROS_BOUNDS.east;
  if (!insideEnvelope) return false;
  return (loadParisPressureSnapshot()?.zones ?? []).some((zone) => pointInParisPressureGeometry({ latitude: point[0], longitude: point[1] }, zone.geometry as ParisPressureGeometry));
}

export function referenceRadiusKm(reference: RouteNearestRelevantReference): number {
  return reference.kind === "zone" ? (reference.radiusKm ?? 0) : 0;
}

function cumulativeDistanceKm(reference: RouteNearestRelevantReference, point: Coordinate): number {
  return haversineMeters(reference.center, point) / 1000;
}

function relativeDistanceKm(reference: RouteNearestRelevantReference, point: Coordinate): number {
  const distance = cumulativeDistanceKm(reference, point);
  return reference.kind === "zone" ? Math.max(0, distance - referenceRadiusKm(reference)) : distance;
}

function pointInReferenceZone(reference: RouteNearestRelevantReference, point: Coordinate): boolean {
  if (reference.kind !== "zone") return false;
  const bounds = reference.bounds;
  const insideBounds = !bounds || (point[0] >= bounds.south && point[0] <= bounds.north && point[1] >= bounds.west && point[1] <= bounds.east);
  return insideBounds && cumulativeDistanceKm(reference, point) <= referenceRadiusKm(reference) + Number.EPSILON;
}

export function nodeCoordinates(graph: PedestrianNetworkGraph): Array<{ id: string; point: Coordinate }> {
  const outgoing = new Set<string>();
  graph.edges.forEach(({ fromNodeId }) => outgoing.add(fromNodeId));
  return [...pedestrianNetworkNodeCoordinates(graph).entries()]
    .map(([id, point]) => ({ id, point }))
    .filter(({ id, point }) => inParis(point) && outgoing.has(id))
    .sort((left, right) => left.id.localeCompare(right.id));
}

export function candidateNodesForRadius(
  nodes: readonly { id: string; point: Coordinate }[],
  reference: RouteNearestRelevantReference,
  previousRadiusKm: number,
  radiusKm: number,
  graph: PedestrianNetworkGraph,
  options: { signal?: AbortSignal; deadlineMs: number },
): CandidateNodesResult {
  const candidates = nodes
    .map((node) => ({
      ...node,
      relativeDistanceKm: relativeDistanceKm(reference, node.point),
    }))
    .filter(
      ({ relativeDistanceKm: distance }) => distance <= radiusKm + Number.EPSILON && (reference.kind === "zone" || distance > Number.EPSILON) && (previousRadiusKm === 0 || distance > previousRadiusKm + Number.EPSILON),
    )
    .sort((left, right) => left.relativeDistanceKm - right.relativeDistanceKm || left.id.localeCompare(right.id));

  const boundedCandidates = candidates.slice(0, MAX_CANDIDATES_PER_RADIUS);
  const accessPoints = reference.kind === "zone" ? nodes.filter(({ point }) => pointInReferenceZone(reference, point)) : [{ id: "precise-origin", point: reference.center }];
  const access = shortestPedestrianAccessFromSources(
    graph,
    accessPoints.map(({ point }) => point),
    boundedCandidates.map(({ point }) => point),
    {
      sourceNodeIds: reference.kind === "zone" ? accessPoints.map(({ id }) => id) : undefined,
      maxSnapDistanceM: reference.kind === "precise" ? 0 : undefined,
      signal: options.signal,
      deadlineMs: options.deadlineMs,
      maxSettledNodes: 20_000,
    },
  );
  const routedCandidates = boundedCandidates.flatMap((candidate) => {
    if (!access.finalizedTargetNodeIds.has(candidate.id)) return [];
    const distanceM = access.distancesM.get(candidate.id);
    return distanceM === undefined
      ? []
      : [
          {
            id: candidate.id,
            point: candidate.point,
            accessDistanceKm: distanceM / 1000,
          },
        ];
  });
  return {
    candidates: routedCandidates,
    considered: boundedCandidates.length,
    networkAccessFailures: boundedCandidates.length - routedCandidates.length,
    aborted: access.aborted,
    timedOut: access.timedOut,
  };
}
