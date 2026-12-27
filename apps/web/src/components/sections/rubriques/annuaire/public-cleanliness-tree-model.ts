import type { PublicCleanlinessOrganizationNode, PublicCleanlinessOrganizationRelation } from "@/lib/partners/public-cleanliness-organization";

export type PublicCleanlinessTreeModel = {
  nodeById: Map<string, PublicCleanlinessOrganizationNode>;
  childrenById: Map<string, string[]>;
  includedIds: Set<string>;
  roots: PublicCleanlinessOrganizationNode[];
  standaloneRoots: PublicCleanlinessOrganizationNode[];
  standaloneRootIds: Set<string>;
  administrativeRoots: PublicCleanlinessOrganizationNode[];
  selected: PublicCleanlinessOrganizationNode | null;
  getPath: (nodeId: string) => PublicCleanlinessOrganizationNode[];
};

export function buildPublicCleanlinessTreeModel({ nodes, relations, visibleNodes, selectedId }: {
  nodes: readonly PublicCleanlinessOrganizationNode[];
  relations: readonly PublicCleanlinessOrganizationRelation[];
  visibleNodes: readonly PublicCleanlinessOrganizationNode[];
  selectedId: string;
}): PublicCleanlinessTreeModel {
  const nodeById = new Map(nodes.map(node => [node.id, node]));
  const { childrenById, parentById } = buildHierarchyIndex(relations);
  const visibleIds = new Set(visibleNodes.map(node => node.id));
  const includedIds = collectVisibleAncestors(visibleIds, parentById);
  const roots = nodes.filter(node => !parentById.has(node.id) && includedIds.has(node.id));
  const mandateNodes = new Set(relations.filter(edge => edge.kind === "mandate").flatMap(edge => [edge.from, edge.to]));
  const standaloneRoots = roots.filter(node => node.kind === "person" || node.kind === "position" || (node.kind === "unit" && mandateNodes.has(node.id)));
  const standaloneRootIds = new Set(standaloneRoots.map(node => node.id));
  const administrativeRoots = roots.filter(node => !standaloneRootIds.has(node.id));
  const selected = (includedIds.has(selectedId) ? nodeById.get(selectedId) : undefined) ?? visibleNodes[0] ?? null;
  const getPath = (nodeId: string) => getHierarchyPath(nodeId, parentById, nodeById);
  return { nodeById, childrenById, includedIds, roots, standaloneRoots, standaloneRootIds, administrativeRoots, selected, getPath };
}

function buildHierarchyIndex(relations: readonly PublicCleanlinessOrganizationRelation[]) {
  const childrenById = new Map<string, string[]>();
  const parentById = new Map<string, string>();
  for (const relation of relations) {
    if (relation.kind !== "hierarchy") continue;
    const childIds = childrenById.get(relation.from) ?? [];
    childIds.push(relation.to);
    childrenById.set(relation.from, childIds);
    parentById.set(relation.to, relation.from);
  }
  return { childrenById, parentById };
}

function collectVisibleAncestors(visibleIds: Set<string>, parentById: Map<string, string>) {
  const includedIds = new Set(visibleIds);
  for (const id of visibleIds) {
    let current = id;
    const visited = new Set<string>();
    while (!visited.has(current)) {
      visited.add(current);
      const parent = parentById.get(current);
      if (!parent) break;
      includedIds.add(parent);
      current = parent;
    }
  }
  return includedIds;
}

function getHierarchyPath(nodeId: string, parentById: Map<string, string>, nodeById: Map<string, PublicCleanlinessOrganizationNode>) {
  const path: PublicCleanlinessOrganizationNode[] = [];
  const visited = new Set<string>();
  let current: string | undefined = nodeId;
  while (current && !visited.has(current)) {
    visited.add(current);
    const node = nodeById.get(current);
    if (node) path.push(node);
    current = parentById.get(current);
  }
  return path.reverse();
}
