import type { RouteGeometry, RouteGeometryLeg, RouteTopology } from "./route-contract";
import { PLANNER_WALKING_SPEED_KM_PER_HOUR } from "../actions/route-target-distance.ts";
import type { Coordinate, PedestrianNetworkEdge, PedestrianNetworkGraph, PedestrianNetworkPointResolution } from "./pedestrian-network";

function routeBetweenNodes(
  fromNodeId: string,
  toNodeId: string,
  adjacency: Map<string, PedestrianNetworkEdge[]>,
): { edges: PedestrianNetworkEdge[]; distanceM: number } | null {
  const distances = new Map<string, number>([[fromNodeId, 0]]);
  const previous = new Map<string, { nodeId: string; edge: PedestrianNetworkEdge }>();
  const pending = new Set([fromNodeId]);
  while (pending.size > 0) {
    const current = [...pending].sort((left, right) =>
      (distances.get(left) ?? Number.POSITIVE_INFINITY) - (distances.get(right) ?? Number.POSITIVE_INFINITY) || left.localeCompare(right),
    )[0]!;
    pending.delete(current);
    if (current === toNodeId) break;
    for (const edge of adjacency.get(current) ?? []) {
      const candidateDistance = (distances.get(current) ?? Number.POSITIVE_INFINITY) + edge.lengthM;
      if (candidateDistance < (distances.get(edge.toNodeId) ?? Number.POSITIVE_INFINITY)) {
        distances.set(edge.toNodeId, candidateDistance);
        previous.set(edge.toNodeId, { nodeId: current, edge });
        pending.add(edge.toNodeId);
      }
    }
  }
  if (!distances.has(toNodeId)) return null;
  const routeEdges: PedestrianNetworkEdge[] = [];
  let current = toNodeId;
  while (current !== fromNodeId) {
    const step = previous.get(current);
    if (!step) return null;
    routeEdges.unshift(step.edge);
    current = step.nodeId;
  }
  return { edges: routeEdges, distanceM: distances.get(toNodeId) ?? 0 };
}

export function routeThroughPedestrianNetworkCore(
  graph: PedestrianNetworkGraph,
  requestedCoordinates: Coordinate[],
  options: { topology?: RouteTopology; maxSnapDistanceM?: number } = {},
  helpers: {
    finiteCoordinate: (point: Coordinate) => boolean;
    resolvePoint: (point: Coordinate, nodes: Map<string, Coordinate>, maxSnapDistanceM?: number) => PedestrianNetworkPointResolution | null;
  },
): RouteGeometry | null {
  if (requestedCoordinates.length < 2 || requestedCoordinates.some((point) => !helpers.finiteCoordinate(point))) return null;
  const nodes = new Map<string, Coordinate>();
  const adjacency = new Map<string, PedestrianNetworkEdge[]>();
  for (const edge of graph.edges) {
    nodes.set(edge.fromNodeId, edge.coordinates[0]!);
    nodes.set(edge.toNodeId, edge.coordinates.at(-1)!);
    const outgoing = adjacency.get(edge.fromNodeId) ?? [];
    outgoing.push(edge);
    adjacency.set(edge.fromNodeId, outgoing);
  }
  const resolvedPoints = requestedCoordinates.map((point) =>
    helpers.resolvePoint(point, nodes, options.maxSnapDistanceM),
  );
  if (resolvedPoints.some((resolved) => resolved === null)) return null;
  const snappedNodeIds = resolvedPoints.map((resolved) => resolved!.nodeId);

  const coordinates: Coordinate[] = [];
  const legs: RouteGeometryLeg[] = [];
  let totalDistanceM = 0;
  for (let index = 0; index < snappedNodeIds.length - 1; index += 1) {
    const fromNodeId = snappedNodeIds[index]!;
    const toNodeId = snappedNodeIds[index + 1]!;
    const route = routeBetweenNodes(fromNodeId, toNodeId, adjacency);
    if (!route) return null;
    const legCoordinates = route.edges.flatMap((edge, edgeIndex) =>
      edgeIndex === 0 ? edge.coordinates : edge.coordinates.slice(1),
    );
    if (legCoordinates.length > 0) {
      if (coordinates.length === 0) coordinates.push(...legCoordinates);
      else coordinates.push(...legCoordinates.slice(1));
    } else if (coordinates.length === 0) {
      coordinates.push(nodes.get(fromNodeId)!);
    }
    totalDistanceM += route.distanceM;
    legs.push({
      fromStopIndex: index,
      toStopIndex: index + 1,
      distanceKm: Number((route.distanceM / 1000).toFixed(2)),
      estimatedMinutes: Math.max(0, Math.round((route.distanceM / 1000 / PLANNER_WALKING_SPEED_KM_PER_HOUR) * 60)),
      steps: route.edges.map((edge) => ({
        name: edge.name,
        distanceKm: Number((edge.lengthM / 1000).toFixed(2)),
        durationMinutes: Math.max(0, Math.round((edge.lengthM / 1000 / PLANNER_WALKING_SPEED_KM_PER_HOUR) * 60)),
        maneuver: null,
        segmentReference: edge.edgeKey,
        geometry: edge.coordinates,
      })),
    });
  }
  const isLoop = (options.topology ?? "loop") === "loop";
  if (coordinates.length === 0) {
    coordinates.push(nodes.get(snappedNodeIds[0]!)!);
  }
  return {
    isLoop,
    origin: resolvedPoints[0]!.coordinate,
    returnLeg: isLoop ? legs.at(-1) ?? null : null,
    coordinates,
    distanceKm: Number((totalDistanceM / 1000).toFixed(2)),
    durationMinutes: Math.max(0, Math.round((totalDistanceM / 1000 / PLANNER_WALKING_SPEED_KM_PER_HOUR) * 60)),
    legs,
    provider: "stored-network",
    profile: "foot",
    mode: "network",
    estimated: true,
  };
}
