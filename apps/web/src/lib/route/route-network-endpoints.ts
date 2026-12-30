import type { Coordinate, PedestrianNetworkGraph } from "./pedestrian-network";

export function pedestrianNetworkNodeCoordinates(graph: PedestrianNetworkGraph): Map<string, Coordinate> {
  const nodes = new Map<string, Coordinate>();
  for (const edge of graph.edges) {
    const first = edge.coordinates[0];
    const last = edge.coordinates.at(-1);
    if (first) nodes.set(edge.fromNodeId, first);
    if (last) nodes.set(edge.toNodeId, last);
  }
  return nodes;
}
