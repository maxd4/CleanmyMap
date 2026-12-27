import type { Coordinate, PedestrianNetworkEdge } from "./pedestrian-network";

const EXACT_EDGE_MATCH_TOLERANCE_M = 0.05;

export function resolveExactDirectedEdgePoints(
  point: Coordinate,
  edges: readonly PedestrianNetworkEdge[],
  haversineMeters: (left: Coordinate, right: Coordinate) => number,
): Array<{ nodeId: string; distanceM: number; errorM: number; edgeKey: string }> {
  const matches = new Map<string, { nodeId: string; distanceM: number; errorM: number; edgeKey: string }>();
  for (const edge of edges) {
    let travelledM = 0;
    let edgeMatch: { nodeId: string; distanceM: number; errorM: number; edgeKey: string } | null = null;
    for (let index = 0; index < edge.coordinates.length - 1; index += 1) {
      const start = edge.coordinates[index]!;
      const end = edge.coordinates[index + 1]!;
      const latitudeScale = 111_320;
      const longitudeScale = latitudeScale * Math.cos((point[0] * Math.PI) / 180);
      const dx = (end[1] - start[1]) * longitudeScale;
      const dy = (end[0] - start[0]) * latitudeScale;
      const px = (point[1] - start[1]) * longitudeScale;
      const py = (point[0] - start[0]) * latitudeScale;
      const lengthSquared = dx * dx + dy * dy;
      const fraction = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, (px * dx + py * dy) / lengthSquared));
      const projected: Coordinate = [start[0] + ((end[0] - start[0]) * fraction), start[1] + ((end[1] - start[1]) * fraction)];
      const errorM = haversineMeters(point, projected);
      const segmentLengthM = haversineMeters(start, end);
      if (errorM <= EXACT_EDGE_MATCH_TOLERANCE_M) {
        const distanceM = Math.max(
          0,
          edge.lengthM - travelledM - (fraction * segmentLengthM),
        );
        const candidate = { nodeId: edge.toNodeId, distanceM, errorM, edgeKey: edge.edgeKey };
        if (!edgeMatch || errorM < edgeMatch.errorM ||
          (errorM === edgeMatch.errorM && distanceM < edgeMatch.distanceM)) {
          edgeMatch = candidate;
        }
      }
      travelledM += segmentLengthM;
    }
    if (edgeMatch) matches.set(edge.edgeKey, edgeMatch);
  }
  return [...matches.values()].sort((left, right) =>
    left.distanceM - right.distanceM || left.edgeKey.localeCompare(right.edgeKey),
  );
}
