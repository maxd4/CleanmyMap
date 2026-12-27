import type { OsmNodeInput, OsmWayInput, PedestrianNetworkEdge } from "./pedestrian-network";

type Builder = {
  nodes: Map<string, OsmNodeInput & { componentId: string | null }>;
  edges: PedestrianNetworkEdge[];
  connections: Array<{
    fromNodeId: string;
    toNodeId: string;
    edgeKey: string;
  }>;
};

type ResolvedSegment = {
  first: OsmNodeInput;
  second: OsmNodeInput;
  firstPoint: [number, number];
  secondPoint: [number, number];
  lengthM: number;
};

export function appendDirectedPedestrianEdges(params: {
  way: OsmWayInput;
  segmentIndex: number;
  highway: string;
  direction: "forward" | "reverse" | "bidirectional";
  builder: Builder;
} & ResolvedSegment): void {
  const { way, segmentIndex, highway, direction, builder, first, second, firstPoint, secondPoint, lengthM } = params;
  const directions: Array<"forward" | "reverse"> = direction === "bidirectional"
    ? ["forward", "reverse"]
    : [direction];
  for (const edgeDirection of directions) {
    const isReverse = edgeDirection === "reverse";
    const from = isReverse ? second : first;
    const to = isReverse ? first : second;
    const edgeKey = `${way.id}:${segmentIndex}:${edgeDirection}`;
    builder.edges.push({
      edgeKey,
      osmWayId: way.id,
      segmentIndex,
      direction: edgeDirection,
      fromNodeId: from.id,
      toNodeId: to.id,
      highway,
      name: way.tags.name?.trim() || null,
      accessStatus: "allowed",
      lengthM,
      coordinates: isReverse ? [secondPoint, firstPoint] : [firstPoint, secondPoint],
      tags: { ...way.tags },
    });
    builder.connections.push({ fromNodeId: from.id, toNodeId: to.id, edgeKey });
    for (const node of [from, to]) {
      if (!builder.nodes.has(node.id)) builder.nodes.set(node.id, { ...node, componentId: null });
    }
  }
}
