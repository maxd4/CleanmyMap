import type {
  Coordinate,
  PedestrianNetworkEdge,
  PedestrianNetworkGraph,
  PedestrianNetworkPointResolution,
} from "./pedestrian-network";

export function indexPedestrianGraph(
  graph: PedestrianNetworkGraph,
  interrupted: () => boolean,
): { nodes: Map<string, Coordinate>; adjacency: Map<string, PedestrianNetworkEdge[]> } | null {
  const nodes = new Map<string, Coordinate>();
  const adjacency = new Map<string, PedestrianNetworkEdge[]>();
  for (const [index, edge] of graph.edges.entries()) {
    if (index % 128 === 0 && interrupted()) return null;
    const first = edge.coordinates[0];
    const last = edge.coordinates.at(-1);
    if (!first || !last) continue;
    nodes.set(edge.fromNodeId, first);
    nodes.set(edge.toNodeId, last);
    const outgoing = adjacency.get(edge.fromNodeId) ?? [];
    outgoing.push(edge);
    adjacency.set(edge.fromNodeId, outgoing);
  }
  return { nodes, adjacency };
}

export function resolvePedestrianSourceGroups(params: {
  nodes: Map<string, Coordinate>;
  sourceCoordinates: readonly Coordinate[];
  sourceNodeIds?: readonly string[];
  edges: readonly PedestrianNetworkEdge[];
  maxSnapDistanceM: number;
  resolvePoint: (point: Coordinate, nodes: Map<string, Coordinate>, maxSnapDistanceM: number) => PedestrianNetworkPointResolution | null;
  resolveExactEdgePoints: (point: Coordinate, edges: readonly PedestrianNetworkEdge[]) => Array<{ nodeId: string; distanceM: number }>;
}): PedestrianNetworkPointResolution[][] {
  const { nodes, sourceCoordinates, sourceNodeIds, edges, maxSnapDistanceM, resolvePoint, resolveExactEdgePoints } = params;
  if (sourceNodeIds) {
    return sourceNodeIds.map((nodeId) => {
      const coordinate = nodes.get(nodeId);
      return coordinate
        ? [{ nodeId, coordinate, distanceM: 0, resolution: "exact_node" }]
        : [];
    });
  }
  return sourceCoordinates.map((point) => {
    const exactNode = resolvePoint(point, nodes, maxSnapDistanceM);
    if (exactNode) return [{ ...exactNode, distanceM: 0 }];
    if (maxSnapDistanceM !== 0) return [];
    return resolveExactEdgePoints(point, edges).map((exactEdge) => ({
      nodeId: exactEdge.nodeId,
      coordinate: point,
      distanceM: exactEdge.distanceM,
      resolution: "exact_edge" as const,
    }));
  });
}
