type DirectedEdge = { toNodeId: string; lengthM: number };

export function settleMultiSourcePedestrianDistances(params: {
  distancesM: Map<string, number>;
  pending: Set<string>;
  adjacency: Map<string, DirectedEdge[]>;
  resolvedTargetNodeIds: Set<string>;
  finalizedTargetNodeIds: Set<string>;
  maxSettledNodes: number;
  interrupted: () => boolean;
}): { settledNodes: number; interruptedByBudget: boolean } {
  const { distancesM, pending, adjacency, resolvedTargetNodeIds, finalizedTargetNodeIds, maxSettledNodes, interrupted } = params;
  let settledNodes = 0;
  let interruptedByBudget = false;
  while (pending.size > 0 && settledNodes < maxSettledNodes) {
    if (interrupted()) {
      interruptedByBudget = true;
      break;
    }
    const current = selectNearestPendingNode(pending, distancesM);
    if (current === null) break;
    pending.delete(current);
    settledNodes += 1;
    if (resolvedTargetNodeIds.has(current)) finalizedTargetNodeIds.add(current);
    for (const edge of adjacency.get(current) ?? []) {
      const candidateDistance = (distancesM.get(current) ?? Number.POSITIVE_INFINITY) + edge.lengthM;
      if (candidateDistance < (distancesM.get(edge.toNodeId) ?? Number.POSITIVE_INFINITY)) {
        distancesM.set(edge.toNodeId, candidateDistance);
        pending.add(edge.toNodeId);
      }
    }
  }
  return { settledNodes, interruptedByBudget };
}

function selectNearestPendingNode(
  pending: Set<string>,
  distancesM: Map<string, number>,
): string | null {
  const [nearest] = [...pending].sort((left, right) =>
    (distancesM.get(left) ?? Number.POSITIVE_INFINITY) - (distancesM.get(right) ?? Number.POSITIVE_INFINITY) || left.localeCompare(right),
  );
  return nearest ?? null;
}
