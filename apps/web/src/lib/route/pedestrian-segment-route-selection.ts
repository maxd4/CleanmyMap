import type { PedestrianRiskProjectionSnapshot } from "@/lib/geo/pedestrian-risk-projection";
import type { Coordinate, PedestrianNetworkEdge, PedestrianNetworkGraph, PedestrianNetworkPointResolution } from "./pedestrian-network";
import { isRoutePlannerCandidateEligible, routeDistanceKm, travelMinutesForDistance, type PlannedRouteStop, type RoutePlannerCandidate, type RoutePlannerOrigin } from "./route-planner";
import type { RouteGeometry, RouteTopology } from "./route-contract";
import { resolvePedestrianNetworkPoint } from "./pedestrian-network";
import { pedestrianNetworkNodeCoordinates } from "./route-network-endpoints";

export const MAX_SEGMENT_ROUTE_CANDIDATES = 600;

type Path = { edges: PedestrianNetworkEdge[]; distanceM: number };

export type SegmentCandidate = {
  candidate: RoutePlannerCandidate;
  edge: PedestrianNetworkEdge;
  projectionSegmentId: string;
  streetKey: string;
  wasteRisk: number;
  cigaretteButtRisk: number;
  mixedRisk: number;
};

function finiteRisk(value: number | null | undefined): number {
  return Number.isFinite(value) ? Math.max(0, value ?? 0) : 0;
}

function coordinateKey(point: Coordinate): string {
  return `${point[0].toFixed(7)}:${point[1].toFixed(7)}`;
}

export function streetKey(edge: PedestrianNetworkEdge): string {
  const name = edge.name?.trim().toLocaleLowerCase();
  return name ? `name:${name}` : `way:${edge.osmWayId}`;
}

function candidateRisk(candidate: RoutePlannerCandidate): Pick<SegmentCandidate, "wasteRisk" | "cigaretteButtRisk" | "mixedRisk"> {
  const evidence = candidate.family === "predicted" ? candidate.evidence : null;
  const wasteRisk = finiteRisk(evidence?.wasteRisk);
  const cigaretteButtRisk = finiteRisk(evidence?.cigaretteButtRisk);
  return {
    wasteRisk,
    cigaretteButtRisk,
    mixedRisk: (wasteRisk + cigaretteButtRisk) / 2,
  };
}

function focusValue(segment: SegmentCandidate, focus: "all" | "waste" | "cigaretteButts"): number {
  if (focus === "waste") return segment.wasteRisk;
  if (focus === "cigaretteButts") return segment.cigaretteButtRisk;
  return segment.mixedRisk;
}

function segmentSortValue(segment: SegmentCandidate, focus: "all" | "waste" | "cigaretteButts"): number {
  if (focus !== "all") return focusValue(segment, focus);
  // Balanced is a circuit-level average. The minimum adds a deterministic
  // preference for segments that contribute to both categories without using max().
  return segment.mixedRisk + Math.min(segment.wasteRisk, segment.cigaretteButtRisk) * 0.25;
}

function buildAdjacency(graph: PedestrianNetworkGraph): Map<string, PedestrianNetworkEdge[]> {
  const adjacency = new Map<string, PedestrianNetworkEdge[]>();
  for (const edge of graph.edges) {
    const outgoing = adjacency.get(edge.fromNodeId) ?? [];
    outgoing.push(edge);
    adjacency.set(edge.fromNodeId, outgoing);
  }
  for (const edges of adjacency.values()) {
    edges.sort((left, right) => left.lengthM - right.lengthM || left.edgeKey.localeCompare(right.edgeKey));
  }
  return adjacency;
}

function nearestPendingNode(pending: ReadonlySet<string>, distances: ReadonlyMap<string, number>): string | undefined {
  return [...pending].sort((left, right) => (distances.get(left) ?? Number.POSITIVE_INFINITY) - (distances.get(right) ?? Number.POSITIVE_INFINITY) || left.localeCompare(right))[0];
}

function reconstructPath(fromNodeId: string, toNodeId: string, previous: ReadonlyMap<string, { nodeId: string; edge: PedestrianNetworkEdge }>, distanceM: number): Path | null {
  const edges: PedestrianNetworkEdge[] = [];
  let current = toNodeId;
  while (current !== fromNodeId) {
    const step = previous.get(current);
    if (!step) return null;
    edges.unshift(step.edge);
    current = step.nodeId;
  }
  return { edges, distanceM };
}

function shortestPath(fromNodeId: string, toNodeId: string, adjacency: ReadonlyMap<string, PedestrianNetworkEdge[]>): Path | null {
  const distances = new Map<string, number>([[fromNodeId, 0]]);
  const previous = new Map<string, { nodeId: string; edge: PedestrianNetworkEdge }>();
  const pending = new Set([fromNodeId]);
  while (pending.size > 0) {
    const current = nearestPendingNode(pending, distances);
    if (!current) break;
    pending.delete(current);
    if (current === toNodeId) break;
    for (const edge of adjacency.get(current) ?? []) {
      const candidateDistance = (distances.get(current) ?? Number.POSITIVE_INFINITY) + edge.lengthM;
      const knownDistance = distances.get(edge.toNodeId) ?? Number.POSITIVE_INFINITY;
      if (candidateDistance < knownDistance || (candidateDistance === knownDistance && edge.edgeKey.localeCompare(previous.get(edge.toNodeId)?.edge.edgeKey ?? "") < 0)) {
        distances.set(edge.toNodeId, candidateDistance);
        previous.set(edge.toNodeId, { nodeId: current, edge });
        pending.add(edge.toNodeId);
      }
    }
  }
  const distanceM = distances.get(toNodeId);
  return distanceM === undefined ? null : reconstructPath(fromNodeId, toNodeId, previous, distanceM);
}

function appendCoordinates(target: Coordinate[], edges: readonly PedestrianNetworkEdge[]): void {
  for (const edge of edges) {
    if (target.length === 0) target.push(...edge.coordinates);
    else target.push(...edge.coordinates.slice(1));
  }
}

export function round(value: number, digits = 2): number {
  return Number(value.toFixed(digits));
}

function geometryFromEdges(topology: RouteTopology, routeEdges: readonly PedestrianNetworkEdge[], selectedEdgeIndexes: readonly number[], networkOrigin: Coordinate, networkDestination: Coordinate): RouteGeometry | null {
  const coordinates: Coordinate[] = [];
  appendCoordinates(coordinates, routeEdges);
  const originCoordinate = networkOrigin;
  const destinationCoordinate = topology === "loop" ? networkOrigin : networkDestination;
  if (coordinates.length === 0) coordinates.push(networkOrigin);
  const firstCoordinate = coordinates[0];
  const lastCoordinate = coordinates.at(-1);
  if (!firstCoordinate || !lastCoordinate) return null;
  if (coordinateKey(firstCoordinate) !== coordinateKey(originCoordinate) || coordinateKey(lastCoordinate) !== coordinateKey(destinationCoordinate)) {
    return null;
  }

  const boundaries = [-1, ...selectedEdgeIndexes, routeEdges.length - 1];
  const legs = boundaries.slice(1).map((edgeIndex, legIndex) => {
    const startEdge = (boundaries[legIndex] ?? -1) + 1;
    const endEdge = edgeIndex;
    const edges = routeEdges.slice(startEdge, endEdge + 1);
    const distanceKm = edges.reduce((total, edge) => total + edge.lengthM, 0) / 1000;
    return {
      fromStopIndex: legIndex,
      toStopIndex: legIndex + 1,
      distanceKm: round(distanceKm),
      estimatedMinutes: Math.max(0, Math.round(travelMinutesForDistance(distanceKm))),
      steps: edges.map((edge) => ({
        name: edge.name,
        distanceKm: round(edge.lengthM / 1000),
        durationMinutes: Math.max(0, Math.round(travelMinutesForDistance(edge.lengthM / 1000))),
        maneuver: null,
        segmentReference: edge.edgeKey,
        geometry: edge.coordinates,
      })),
    };
  });
  const distanceM = routeEdges.reduce((total, edge) => total + edge.lengthM, 0);
  return {
    isLoop: topology === "loop",
    origin: originCoordinate,
    returnLeg: topology === "loop" ? (legs.at(-1) ?? null) : null,
    coordinates,
    distanceKm: round(distanceM / 1000),
    durationMinutes: Math.max(0, Math.round(travelMinutesForDistance(distanceM / 1000))),
    legs,
    provider: "stored-network",
    profile: "foot",
    mode: "network",
    estimated: true,
  };
}

export function plannedStopsForGeometry(origin: RoutePlannerOrigin, candidates: readonly RoutePlannerCandidate[], geometry: RouteGeometry): PlannedRouteStop[] {
  let cumulativeDistanceKm = 0;
  let cumulativeTravelMinutes = 0;
  return candidates.map((candidate, index) => {
    const leg = geometry.legs[index];
    const priorStop = index === 0 ? origin : (candidates[index - 1] ?? origin);
    const incrementalDistanceKm = leg?.distanceKm ?? routeDistanceKm(priorStop, candidate);
    const incrementalTravelMinutes = leg?.estimatedMinutes ?? Math.round(travelMinutesForDistance(incrementalDistanceKm));
    cumulativeDistanceKm += incrementalDistanceKm;
    cumulativeTravelMinutes += incrementalTravelMinutes;
    const returnLeg = geometry.isLoop ? geometry.legs.at(-1) : undefined;
    const returnDistanceKm = returnLeg?.distanceKm ?? routeDistanceKm(candidate, origin);
    const returnTravelMinutes = returnLeg?.estimatedMinutes ?? Math.round(travelMinutesForDistance(returnDistanceKm));
    return {
      candidate,
      incrementalDistanceKm,
      incrementalTravelMinutes,
      cumulativeTravelMinutes,
      returnDistanceKm,
      returnTravelMinutes,
      loopDistanceKm: cumulativeDistanceKm + returnDistanceKm,
      loopTravelMinutes: cumulativeTravelMinutes + returnTravelMinutes,
    };
  });
}

export function fallbackGeometry(origin: RoutePlannerOrigin, topology: RouteTopology, arrival?: RoutePlannerOrigin): RouteGeometry {
  const coordinates: Coordinate[] = [
    [origin.latitude, origin.longitude],
    ...(topology === "loop" ? [[origin.latitude, origin.longitude] as Coordinate] : arrival ? [[arrival.latitude, arrival.longitude] as Coordinate] : []),
  ];
  const firstCoordinate = coordinates[0];
  const secondCoordinate = coordinates[1];
  const distanceKm = firstCoordinate && secondCoordinate ? routeDistanceKm({ latitude: firstCoordinate[0], longitude: firstCoordinate[1] }, { latitude: secondCoordinate[0], longitude: secondCoordinate[1] }) : 0;
  const leg =
    coordinates.length > 1
      ? {
          fromStopIndex: 0,
          toStopIndex: 1,
          distanceKm: round(distanceKm),
          estimatedMinutes: Math.round(travelMinutesForDistance(distanceKm)),
        }
      : null;
  return {
    isLoop: topology === "loop",
    origin: coordinates[0] ?? null,
    returnLeg: topology === "loop" ? leg : null,
    coordinates,
    distanceKm: round(distanceKm),
    durationMinutes: Math.round(travelMinutesForDistance(distanceKm)),
    legs: leg ? [leg] : [],
    provider: "none",
    profile: null,
    mode: "fallback",
    estimated: true,
  };
}

function connectSelectedSegments(
  candidates: readonly SegmentCandidate[],
  topology: RouteTopology,
  originNodeId: string,
  destinationNodeId: string,
  adjacency: ReadonlyMap<string, PedestrianNetworkEdge[]>,
): { routeEdges: PedestrianNetworkEdge[]; selectedEdgeIndexes: number[]; routedCandidates: SegmentCandidate[]; connectorSegments: number } | null {
  const routeEdges: PedestrianNetworkEdge[] = [];
  const selectedEdgeIndexes: number[] = [];
  const routedCandidates: SegmentCandidate[] = [];
  let currentNodeId = originNodeId;
  let connectorSegments = 0;
  for (const segment of candidates) {
    const connector = shortestPath(currentNodeId, segment.edge.fromNodeId, adjacency);
    if (!connector) continue;
    if (topology === "loop" && !shortestPath(segment.edge.toNodeId, destinationNodeId, adjacency)) continue;
    connectorSegments += connector.edges.length;
    routeEdges.push(...connector.edges, segment.edge);
    selectedEdgeIndexes.push(routeEdges.length - 1);
    routedCandidates.push(segment);
    currentNodeId = segment.edge.toNodeId;
  }
  const closing = shortestPath(currentNodeId, destinationNodeId, adjacency);
  if (!closing) return null;
  connectorSegments += closing.edges.length;
  routeEdges.push(...closing.edges);
  return { routeEdges, selectedEdgeIndexes, routedCandidates, connectorSegments };
}

export function buildSegmentCandidates(
  candidates: readonly RoutePlannerCandidate[],
  graph: PedestrianNetworkGraph,
  projection: PedestrianRiskProjectionSnapshot,
  focus: "all" | "waste" | "cigaretteButts",
): {
  segments: SegmentCandidate[];
  totalSegments: number;
  unavailableSegmentsSkipped: number;
  duplicateStreetCandidatesSkipped: number;
} {
  const edgesByKey = new Map(graph.edges.map((edge) => [edge.edgeKey, edge]));
  const projectionById = new Map(projection.segments.map((segment) => [segment.projectionSegmentId, segment]));
  const byStreet = new Map<string, SegmentCandidate>();
  let unavailableSegmentsSkipped = 0;
  let duplicateStreetCandidatesSkipped = 0;
  let totalSegments = 0;
  for (const candidate of candidates) {
    const segment = resolveSegmentCandidate(candidate, edgesByKey, projectionById);
    if (segment === "ineligible") continue;
    if (!segment) {
      unavailableSegmentsSkipped += 1;
      continue;
    }
    totalSegments += 1;
    const previous = byStreet.get(segment.streetKey);
    if (
      !previous ||
      segmentSortValue(segment, focus) > segmentSortValue(previous, focus) ||
      (segmentSortValue(segment, focus) === segmentSortValue(previous, focus) && segment.edge.edgeKey.localeCompare(previous.edge.edgeKey) < 0)
    ) {
      if (previous) duplicateStreetCandidatesSkipped += 1;
      byStreet.set(segment.streetKey, segment);
    } else {
      duplicateStreetCandidatesSkipped += 1;
    }
  }
  const segments = [...byStreet.values()].sort(
    (left, right) => segmentSortValue(right, focus) - segmentSortValue(left, focus) || right.edge.lengthM - left.edge.lengthM || left.edge.edgeKey.localeCompare(right.edge.edgeKey),
  );
  return {
    segments: segments.slice(0, MAX_SEGMENT_ROUTE_CANDIDATES),
    totalSegments,
    unavailableSegmentsSkipped,
    duplicateStreetCandidatesSkipped,
  };
}

function resolveSegmentCandidate(
  candidate: RoutePlannerCandidate,
  edgesByKey: ReadonlyMap<string, PedestrianNetworkEdge>,
  projectionById: ReadonlyMap<string, PedestrianRiskProjectionSnapshot["segments"][number]>,
): SegmentCandidate | "ineligible" | null {
  if (candidate.family !== "predicted" || !isRoutePlannerCandidateEligible(candidate, { allowUnknownPredictedSafety: true })) return "ineligible";
  const projectionSegment = candidate.evidence.segmentId ? projectionById.get(candidate.evidence.segmentId) : undefined;
  const edge = projectionSegment ? edgesByKey.get(projectionSegment.edgeKey) : undefined;
  if (!projectionSegment || !edge || projectionSegment.riskStatus !== "predicted" || projectionSegment.wasteRisk === null || projectionSegment.cigaretteButtRisk === null) return null;
  return {
    candidate,
    edge,
    projectionSegmentId: projectionSegment.projectionSegmentId,
    streetKey: streetKey(edge),
    ...candidateRisk(candidate),
  };
}

export function buildGroupGeometry(
  origin: RoutePlannerOrigin,
  arrival: RoutePlannerOrigin | undefined,
  topology: RouteTopology,
  candidates: readonly SegmentCandidate[],
  graph: PedestrianNetworkGraph,
): {
  geometry: RouteGeometry;
  selectedEdges: PedestrianNetworkEdge[];
  routedCandidates: SegmentCandidate[];
  connectorSegments: number;
  originResolution: PedestrianNetworkPointResolution;
  arrivalResolution: PedestrianNetworkPointResolution | null;
} | null {
  const adjacency = buildAdjacency(graph);
  const nodes = pedestrianNetworkNodeCoordinates(graph);
  const originResolution = resolvePedestrianNetworkPoint([origin.latitude, origin.longitude], nodes);
  const arrivalResolution = topology === "loop" ? null : arrival ? resolvePedestrianNetworkPoint([arrival.latitude, arrival.longitude], nodes) : null;
  if (!originResolution || (arrival && !arrivalResolution)) return null;
  const originNodeId = originResolution.nodeId;
  const destinationResolution = topology === "loop" ? originResolution : (arrivalResolution ?? originResolution);
  const destinationNodeId = destinationResolution.nodeId;
  const originNode = originResolution.coordinate;
  const destinationNode = destinationResolution.coordinate;
  const connected = connectSelectedSegments(candidates, topology, originNodeId, destinationNodeId, adjacency);
  if (!connected) return null;
  const geometry = geometryFromEdges(topology, connected.routeEdges, connected.selectedEdgeIndexes, originNode, destinationNode);
  if (!geometry) return null;
  return {
    geometry,
    selectedEdges: connected.routedCandidates.map(({ edge }) => edge),
    routedCandidates: connected.routedCandidates,
    connectorSegments: connected.connectorSegments,
    originResolution,
    arrivalResolution,
  };
}
