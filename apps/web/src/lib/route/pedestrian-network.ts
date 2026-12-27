import type { RouteGeometry, RouteGeometryLeg, RouteTopology } from "./route-contract";
import { PLANNER_WALKING_SPEED_KM_PER_HOUR } from "../actions/route-target-distance.ts";
import { settleMultiSourcePedestrianDistances } from "./pedestrian-network-access-settlement";
import { indexPedestrianGraph, resolvePedestrianSourceGroups } from "./pedestrian-network-access-resolution";
import { appendDirectedPedestrianEdges } from "./pedestrian-network-import-edges";

export const PEDESTRIAN_NETWORK_IMPORTER_VERSION = "pedestrian-network-v3" as const;
export const PEDESTRIAN_NETWORK_KEY = "paris-pantheon-jardin-des-plantes" as const;

export type Coordinate = [latitude: number, longitude: number];

export type PedestrianNetworkBounds = {
  south: number;
  west: number;
  north: number;
  east: number;
};

export type OsmNodeInput = {
  id: string;
  latitude: number;
  longitude: number;
};

export type OsmWayInput = {
  id: string;
  tags: Record<string, string>;
  nodes: OsmNodeInput[];
};

type PedestrianAccessStatus = "allowed" | "forbidden" | "unknown";
type PedestrianDirection = "forward" | "reverse" | "bidirectional";

type PedestrianNetworkNode = OsmNodeInput & {
  componentId: string | null;
};

export type PedestrianNetworkEdge = {
  edgeKey: string;
  osmWayId: string;
  segmentIndex: number;
  direction: Exclude<PedestrianDirection, "bidirectional">;
  fromNodeId: string;
  toNodeId: string;
  highway: string;
  name: string | null;
  accessStatus: "allowed";
  lengthM: number;
  coordinates: Coordinate[];
  tags: Record<string, string>;
};

export type PedestrianNetworkPointResolution = {
  nodeId: string;
  coordinate: Coordinate;
  distanceM: number;
  resolution: "exact_node" | "exact_edge" | "nearest_verified_node";
};

const MAX_PEDESTRIAN_NETWORK_SNAP_DISTANCE_M = 50;

export type PedestrianNetworkMultiSourceAccess = {
  distancesM: Map<string, number>;
  resolvedTargetNodeIds: Set<string>;
  finalizedTargetNodeIds: Set<string>;
  inaccessibleTargetNodeIds: Set<string>;
  aborted: boolean;
  timedOut: boolean;
};

type PedestrianNetworkConnection = {
  fromNodeId: string;
  toNodeId: string;
  edgeKey: string;
};

type PedestrianNetworkDiagnostic = {
  entityType: "way" | "segment" | "component" | "source";
  osmWayId: string | null;
  segmentIndex: number | null;
  reasonCode:
    | "unsupported_highway"
    | "access_forbidden"
    | "access_unknown"
    | "missing_geometry"
    | "missing_node"
    | "zero_length_segment"
    | "disconnected_component"
    | "connected_component";
  message: string;
  metadata: Record<string, unknown>;
};

export type PedestrianNetworkImportResult = {
  networkKey: typeof PEDESTRIAN_NETWORK_KEY;
  importerVersion: typeof PEDESTRIAN_NETWORK_IMPORTER_VERSION;
  bounds: PedestrianNetworkBounds;
  sourceSha256: string;
  sourceRetrievedAt: string;
  nodes: PedestrianNetworkNode[];
  edges: PedestrianNetworkEdge[];
  connections: PedestrianNetworkConnection[];
  diagnostics: PedestrianNetworkDiagnostic[];
  counts: {
    sourceWays: number;
    acceptedWays: number;
    sourceNodes: number;
    nodes: number;
    edges: number;
    connections: number;
    rejectedWays: number;
    rejectedSegments: number;
    components: number;
    disconnectedComponents: number;
    intersectionNodes: number;
  };
};

export type PedestrianNetworkGraph = {
  versionId: string;
  networkKey: string;
  sourceRetrievedAt: string;
  bounds: PedestrianNetworkBounds;
  edges: PedestrianNetworkEdge[];
};

const KNOWN_PEDESTRIAN_HIGHWAYS = new Set([
  "corridor",
  "footway",
  "path",
  "pedestrian",
  "steps",
]);

const SUPPORTED_HIGHWAYS = new Set([
  ...KNOWN_PEDESTRIAN_HIGHWAYS,
  "bridleway",
  "cycleway",
  "track",
  "living_street",
  "primary",
  "residential",
  "secondary",
  "service",
  "tertiary",
  "unclassified",
]);

const FORBIDDEN_VALUES = new Set(["no", "private", "prohibited", "restricted"]);
const ALLOWED_VALUES = new Set(["designated", "permissive", "yes"]);
const FORWARD_VALUES = new Set(["1", "true", "yes"]);
const REVERSE_VALUES = new Set(["-1", "reverse"]);
const EPSILON_METERS = 0.01;

function normalizedTag(tags: Record<string, string>, key: string): string | null {
  const value = tags[key];
  return typeof value === "string" && value.trim() !== ""
    ? value.trim().toLowerCase()
    : null;
}

function finiteCoordinate(point: Coordinate): boolean {
  return Number.isFinite(point[0]) && Number.isFinite(point[1]) &&
    point[0] >= -90 && point[0] <= 90 && point[1] >= -180 && point[1] <= 180;
}

function insideBounds(point: Coordinate, bounds: PedestrianNetworkBounds): boolean {
  return point[0] >= bounds.south && point[0] <= bounds.north &&
    point[1] >= bounds.west && point[1] <= bounds.east;
}

export function haversineMeters(left: Coordinate, right: Coordinate): number {
  const latitudeFactor = Math.PI / 180;
  const dLat = (right[0] - left[0]) * latitudeFactor;
  const dLon = (right[1] - left[1]) * latitudeFactor;
  const leftLatitude = left[0] * latitudeFactor;
  const rightLatitude = right[0] * latitudeFactor;
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(leftLatitude) * Math.cos(rightLatitude) * Math.sin(dLon / 2) ** 2;
  return 6371008.8 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function classifyPedestrianAccess(
  tags: Record<string, string>,
): { status: PedestrianAccessStatus; reason: string } {
  const access = normalizedTag(tags, "access");
  const foot = normalizedTag(tags, "foot");
  if (FORBIDDEN_VALUES.has(access ?? "") || FORBIDDEN_VALUES.has(foot ?? "")) {
    return { status: "forbidden", reason: "explicit_access_restriction" };
  }
  if (ALLOWED_VALUES.has(access ?? "") || ALLOWED_VALUES.has(foot ?? "")) {
    return { status: "allowed", reason: "explicit_pedestrian_access" };
  }
  if (KNOWN_PEDESTRIAN_HIGHWAYS.has(normalizedTag(tags, "highway") ?? "")) {
    return { status: "allowed", reason: "pedestrian_highway" };
  }
  return { status: "unknown", reason: "pedestrian_access_not_proven" };
}

function resolvePedestrianDirection(
  tags: Record<string, string>,
): PedestrianDirection {
  const footOneway = normalizedTag(tags, "oneway:foot") ?? normalizedTag(tags, "foot:oneway");
  if (footOneway === "no") return "bidirectional";
  if (REVERSE_VALUES.has(footOneway ?? "")) return "reverse";
  if (FORWARD_VALUES.has(footOneway ?? "")) return "forward";

  const oneway = normalizedTag(tags, "oneway");
  if (oneway === "no") return "bidirectional";
  if (REVERSE_VALUES.has(oneway ?? "")) return "reverse";
  if (FORWARD_VALUES.has(oneway ?? "")) return "forward";
  return "bidirectional";
}

function diagnostic(
  partial: Omit<PedestrianNetworkDiagnostic, "metadata"> & { metadata?: Record<string, unknown> },
): PedestrianNetworkDiagnostic {
  return { ...partial, metadata: partial.metadata ?? {} };
}

function addComponentDiagnostics(
  nodes: Map<string, PedestrianNetworkNode>,
  edges: PedestrianNetworkEdge[],
  diagnostics: PedestrianNetworkDiagnostic[],
): { components: number; disconnectedComponents: number; intersectionNodes: number } {
  const adjacency = new Map<string, Set<string>>();
  const degree = new Map<string, number>();
  for (const edge of edges) {
    const from = adjacency.get(edge.fromNodeId) ?? new Set<string>();
    const to = adjacency.get(edge.toNodeId) ?? new Set<string>();
    from.add(edge.toNodeId);
    to.add(edge.fromNodeId);
    adjacency.set(edge.fromNodeId, from);
    adjacency.set(edge.toNodeId, to);
    degree.set(edge.fromNodeId, (degree.get(edge.fromNodeId) ?? 0) + 1);
    degree.set(edge.toNodeId, (degree.get(edge.toNodeId) ?? 0) + 1);
  }

  const visited = new Set<string>();
  const components: string[][] = [];
  for (const nodeId of [...adjacency.keys()].sort()) {
    if (visited.has(nodeId)) continue;
    const queue = [nodeId];
    const component: string[] = [];
    visited.add(nodeId);
    while (queue.length > 0) {
      const current = queue.shift()!;
      component.push(current);
      for (const neighbor of adjacency.get(current) ?? []) {
        if (visited.has(neighbor)) continue;
        visited.add(neighbor);
        queue.push(neighbor);
      }
    }
    components.push(component.sort());
  }

  components.sort((left, right) => left[0]!.localeCompare(right[0]!));
  const largestSize = Math.max(0, ...components.map((component) => component.length));
  for (const component of components) {
    const componentId = `component-${component[0]}`;
    for (const nodeId of component) {
      const node = nodes.get(nodeId);
      if (node) node.componentId = componentId;
    }
    const isDisconnected = component.length < largestSize;
    diagnostics.push(diagnostic({
      entityType: "component",
      osmWayId: null,
      segmentIndex: null,
      reasonCode: isDisconnected ? "disconnected_component" : "connected_component",
      message: isDisconnected
        ? "Composant piéton distinct du plus grand composant du pilote."
        : "Composant piéton principal du pilote.",
      metadata: { componentId, size: component.length, largestSize },
    }));
  }

  return {
    components: components.length,
    disconnectedComponents: components.filter((component) => component.length < largestSize).length,
    intersectionNodes: [...degree.values()].filter((value) => value >= 3).length,
  };
}

export function buildPedestrianNetwork(input: {
  ways: OsmWayInput[];
  bounds: PedestrianNetworkBounds;
  sourceSha256: string;
  sourceRetrievedAt: string;
}): PedestrianNetworkImportResult {
  const nodes = new Map<string, PedestrianNetworkNode>();
  const edges: PedestrianNetworkEdge[] = [];
  const connections: PedestrianNetworkConnection[] = [];
  const diagnostics: PedestrianNetworkDiagnostic[] = [];
  let rejectedWays = 0;
  let rejectedSegments = 0;

  const ways = [...input.ways].sort((left, right) => left.id.localeCompare(right.id));
  for (const way of ways) {
    const outcome = addPedestrianWay(way, input.bounds, { nodes, edges, connections, diagnostics });
    rejectedWays += outcome.rejectedWays;
    rejectedSegments += outcome.rejectedSegments;
  }

  edges.sort((left, right) => left.edgeKey.localeCompare(right.edgeKey));
  connections.sort((left, right) => left.edgeKey.localeCompare(right.edgeKey));
  const componentStats = addComponentDiagnostics(nodes, edges, diagnostics);
  const acceptedWayIds = new Set(edges.map((edge) => edge.osmWayId));

  return {
    networkKey: PEDESTRIAN_NETWORK_KEY,
    importerVersion: PEDESTRIAN_NETWORK_IMPORTER_VERSION,
    bounds: input.bounds,
    sourceSha256: input.sourceSha256,
    sourceRetrievedAt: input.sourceRetrievedAt,
    nodes: [...nodes.values()].sort((left, right) => left.id.localeCompare(right.id)),
    edges,
    connections,
    diagnostics,
    counts: {
      sourceWays: input.ways.length,
      acceptedWays: acceptedWayIds.size,
      sourceNodes: new Set(input.ways.flatMap((way) => way.nodes.map((node) => node.id))).size,
      nodes: nodes.size,
      edges: edges.length,
      connections: connections.length,
      rejectedWays,
      rejectedSegments,
      components: componentStats.components,
      disconnectedComponents: componentStats.disconnectedComponents,
      intersectionNodes: componentStats.intersectionNodes,
    },
  };
}

type PedestrianNetworkBuilder = {
  nodes: Map<string, PedestrianNetworkNode>;
  edges: PedestrianNetworkEdge[];
  connections: PedestrianNetworkConnection[];
  diagnostics: PedestrianNetworkDiagnostic[];
};

function addPedestrianWay(
  way: OsmWayInput,
  bounds: PedestrianNetworkBounds,
  builder: PedestrianNetworkBuilder,
): { rejectedWays: number; rejectedSegments: number } {
  const highway = normalizedTag(way.tags, "highway");
  if (!highway || !SUPPORTED_HIGHWAYS.has(highway)) {
    return rejectPedestrianWay(way, "unsupported_highway", highway, builder);
  }
  const access = classifyPedestrianAccess(way.tags);
  if (access.status !== "allowed") {
    const reason = access.status === "forbidden" ? "access_forbidden" : "access_unknown";
    return rejectPedestrianWay(way, reason, highway, builder, access.reason);
  }
  if (way.nodes.length < 2) {
    return rejectPedestrianWay(way, "missing_geometry", highway, builder);
  }
  const direction = resolvePedestrianDirection(way.tags);
  let acceptedSegments = 0;
  let rejectedSegments = 0;
  for (let segmentIndex = 0; segmentIndex < way.nodes.length - 1; segmentIndex += 1) {
    if (addPedestrianSegment(way, segmentIndex, highway, direction, bounds, builder)) acceptedSegments += 1;
    else rejectedSegments += 1;
  }
  return { rejectedWays: acceptedSegments === 0 ? 1 : 0, rejectedSegments };
}

function rejectPedestrianWay(
  way: OsmWayInput,
  reasonCode: "unsupported_highway" | "access_forbidden" | "access_unknown" | "missing_geometry",
  highway: string | null,
  builder: PedestrianNetworkBuilder,
  accessReason?: string,
): { rejectedWays: number; rejectedSegments: number } {
  const messages = {
    unsupported_highway: "Type de voie non retenu par le profil piéton du pilote.",
    access_forbidden: "Accès piéton explicitement interdit ou privé.",
    access_unknown: "Accès piéton non démontré ; la voie n'est pas déclarée sûre.",
    missing_geometry: "La voie ne contient pas deux nœuds géométriques.",
  } as const;
  builder.diagnostics.push(diagnostic({
    entityType: "way",
    osmWayId: way.id,
    segmentIndex: null,
    reasonCode,
    message: messages[reasonCode],
    ...(reasonCode === "missing_geometry"
      ? {}
      : { metadata: { highway, ...(accessReason === undefined ? {} : { accessReason, tags: way.tags }) } }),
  }));
  return { rejectedWays: 1, rejectedSegments: 0 };
}

function addPedestrianSegment(
  way: OsmWayInput,
  segmentIndex: number,
  highway: string,
  direction: PedestrianDirection,
  bounds: PedestrianNetworkBounds,
  builder: PedestrianNetworkBuilder,
): boolean {
  const resolved = resolvePedestrianSegment(way, segmentIndex, bounds);
  if (!resolved.ok) {
    const messages = {
      missing_node: "Nœud OSM absent ou coordonnées invalides.",
      missing_geometry: "Segment hors de l'emprise bornée du pilote.",
      zero_length_segment: "Segment géométrique de longueur nulle ignoré.",
    } as const;
    builder.diagnostics.push(diagnostic({
      entityType: "segment",
      osmWayId: way.id,
      segmentIndex,
      reasonCode: resolved.reasonCode,
      message: messages[resolved.reasonCode],
    }));
    return false;
  }
  appendDirectedPedestrianEdges({ way, segmentIndex, highway, direction, builder, ...resolved });
  return true;
}

type ResolvedPedestrianSegment = {
  ok: true;
  first: OsmNodeInput;
  second: OsmNodeInput;
  firstPoint: Coordinate;
  secondPoint: Coordinate;
  lengthM: number;
};

function resolvePedestrianSegment(
  way: OsmWayInput,
  segmentIndex: number,
  bounds: PedestrianNetworkBounds,
): ResolvedPedestrianSegment | { ok: false; reasonCode: "missing_node" | "missing_geometry" | "zero_length_segment" } {
  const first = way.nodes[segmentIndex];
  const second = way.nodes[segmentIndex + 1];
  if (!first || !second) return { ok: false, reasonCode: "missing_node" };
  const firstPoint: Coordinate = [first.latitude, first.longitude];
  const secondPoint: Coordinate = [second.latitude, second.longitude];
  if (!finiteCoordinate(firstPoint) || !finiteCoordinate(secondPoint)) return { ok: false, reasonCode: "missing_node" };
  if (!insideBounds(firstPoint, bounds) || !insideBounds(secondPoint, bounds)) return { ok: false, reasonCode: "missing_geometry" };
  const lengthM = haversineMeters(firstPoint, secondPoint);
  return lengthM <= EPSILON_METERS
    ? { ok: false, reasonCode: "zero_length_segment" }
    : { ok: true, first, second, firstPoint, secondPoint, lengthM };
}

export function resolvePedestrianNetworkPoint(
  point: Coordinate,
  nodes: Map<string, Coordinate>,
  maxSnapDistanceM = MAX_PEDESTRIAN_NETWORK_SNAP_DISTANCE_M,
): PedestrianNetworkPointResolution | null {
  let nearest: PedestrianNetworkPointResolution | null = null;
  for (const [id, node] of nodes) {
    const distanceM = haversineMeters(point, node);
    if (!nearest || distanceM < nearest.distanceM ||
      (distanceM === nearest.distanceM && id.localeCompare(nearest.nodeId) < 0)) {
      nearest = {
        nodeId: id,
        coordinate: node,
        distanceM,
        resolution: distanceM === 0 ? "exact_node" : "nearest_verified_node",
      };
    }
  }
  return nearest && nearest.distanceM <= maxSnapDistanceM ? nearest : null;
}

const EXACT_EDGE_MATCH_TOLERANCE_M = 0.05;

function resolveExactDirectedEdgePoints(
  point: Coordinate,
  edges: readonly PedestrianNetworkEdge[],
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

export function shortestPedestrianAccessFromSources(
  graph: PedestrianNetworkGraph,
  sourceCoordinates: readonly Coordinate[],
  targetCoordinates: readonly Coordinate[],
  options: {
    maxSnapDistanceM?: number;
    sourceNodeIds?: readonly string[];
    signal?: AbortSignal;
    deadlineMs?: number;
    maxSettledNodes?: number;
  } = {},
): PedestrianNetworkMultiSourceAccess {
  const distancesM = new Map<string, number>();
  const resolvedTargetNodeIds = new Set<string>();
  const finalizedTargetNodeIds = new Set<string>();
  const inaccessibleTargetNodeIds = new Set<string>();
  const deadlineMs = options.deadlineMs ?? Number.POSITIVE_INFINITY;
  const maxSettledNodes = options.maxSettledNodes ?? Number.POSITIVE_INFINITY;
  const interrupted = () => options.signal?.aborted === true || Date.now() >= deadlineMs;
  if (interrupted()) {
    return { distancesM, resolvedTargetNodeIds, finalizedTargetNodeIds, inaccessibleTargetNodeIds, aborted: options.signal?.aborted === true, timedOut: Date.now() >= deadlineMs };
  }

  const graphIndex = indexPedestrianGraph(graph, interrupted);
  if (!graphIndex) {
    return { distancesM, resolvedTargetNodeIds, finalizedTargetNodeIds, inaccessibleTargetNodeIds, aborted: options.signal?.aborted === true, timedOut: Date.now() >= deadlineMs };
  }
  const { nodes, adjacency } = graphIndex;

  const maxSnapDistanceM = options.maxSnapDistanceM ?? MAX_PEDESTRIAN_NETWORK_SNAP_DISTANCE_M;
  const sourceGroups = resolvePedestrianSourceGroups({
    nodes,
    sourceCoordinates,
    sourceNodeIds: options.sourceNodeIds,
    edges: graph.edges,
    maxSnapDistanceM,
    resolvePoint: resolvePedestrianNetworkPoint,
    resolveExactEdgePoints: resolveExactDirectedEdgePoints,
  });
  const sources = sourceGroups.flat();
  const targets = resolvePedestrianTargets(targetCoordinates, nodes, maxSnapDistanceM, resolvedTargetNodeIds);
  if (sourceGroups.some((sourceGroup) => sourceGroup.length === 0) || interrupted()) {
    return { distancesM, resolvedTargetNodeIds, finalizedTargetNodeIds, inaccessibleTargetNodeIds, aborted: options.signal?.aborted === true, timedOut: Date.now() >= deadlineMs };
  }

  const pending = seedSourceDistances(sources, distancesM);
  const settled = settleMultiSourcePedestrianDistances({
    distancesM,
    pending,
    adjacency,
    resolvedTargetNodeIds,
    finalizedTargetNodeIds,
    maxSettledNodes,
    interrupted,
  });
  for (const target of targets) {
    if (target && !finalizedTargetNodeIds.has(target.nodeId)) inaccessibleTargetNodeIds.add(target.nodeId);
  }
  const timedOut = settled.interruptedByBudget || Date.now() >= deadlineMs ||
    (maxSettledNodes !== Number.POSITIVE_INFINITY && settled.settledNodes >= maxSettledNodes);
  return {
    distancesM,
    resolvedTargetNodeIds,
    finalizedTargetNodeIds,
    inaccessibleTargetNodeIds,
    aborted: options.signal?.aborted === true,
    timedOut,
  };
}

function resolvePedestrianTargets(
  coordinates: readonly Coordinate[],
  nodes: Map<string, Coordinate>,
  maxSnapDistanceM: number,
  resolvedTargetNodeIds: Set<string>,
): Array<PedestrianNetworkPointResolution | null> {
  const targets = coordinates.map((point) => resolvePedestrianNetworkPoint(point, nodes, maxSnapDistanceM));
  for (const target of targets) {
    if (target) resolvedTargetNodeIds.add(target.nodeId);
  }
  return targets;
}

function seedSourceDistances(
  sources: PedestrianNetworkPointResolution[],
  distancesM: Map<string, number>,
): Set<string> {
  const pending = new Set<string>();
  for (const source of sources) {
    if (source.distanceM >= (distancesM.get(source.nodeId) ?? Number.POSITIVE_INFINITY)) continue;
    distancesM.set(source.nodeId, source.distanceM);
    pending.add(source.nodeId);
  }
  return pending;
}

export function routeThroughPedestrianNetwork(
  graph: PedestrianNetworkGraph,
  requestedCoordinates: Coordinate[],
  options: { topology?: RouteTopology; maxSnapDistanceM?: number } = {},
): RouteGeometry | null {
  if (requestedCoordinates.length < 2 || requestedCoordinates.some((point) => !finiteCoordinate(point))) return null;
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
    resolvePedestrianNetworkPoint(point, nodes, options.maxSnapDistanceM),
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
