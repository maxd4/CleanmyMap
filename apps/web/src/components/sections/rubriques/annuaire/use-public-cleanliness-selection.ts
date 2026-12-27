import { useImperativeHandle } from "react";
import type { Ref } from "react";
import {
  filterPublicCleanlinessNodes,
  getPublicCleanlinessCityDataset,
  type PublicCleanlinessCityDatasets,
  type PublicCleanlinessFilters,
  type PublicCleanlinessOrganizationNode,
} from "@/lib/partners/public-cleanliness-organization";

export type PublicCleanlinessNavigation = { openNode: (id: string) => boolean };

export function usePublicCleanlinessSelection({
  filters, setFilters, setSelectedId, setCollapsed, datasets, includedIds,
  nodeById, getPath, navigationRef,
}: {
  filters: PublicCleanlinessFilters;
  setFilters: (next: PublicCleanlinessFilters) => void;
  setSelectedId: (update: (current: string) => string) => void;
  setCollapsed: (update: (current: Record<string, boolean>) => Record<string, boolean>) => void;
  datasets: PublicCleanlinessCityDatasets;
  includedIds: Set<string>;
  nodeById: Map<string, PublicCleanlinessOrganizationNode>;
  getPath: (nodeId: string) => PublicCleanlinessOrganizationNode[];
  navigationRef?: Ref<PublicCleanlinessNavigation>;
}) {
  const updateFilters = (nextFilters: PublicCleanlinessFilters) => {
    setFilters(nextFilters);
    const nextVisible = filterPublicCleanlinessNodes(nextFilters, datasets);
    setSelectedId(current => nextVisible.some(node => node.id === current) ? current : nextVisible[0]?.id ?? "");
  };

  const selectRelatedNode = (nodeId: string) => {
    const related = nodeById.get(nodeId);
    if (!related) return;
    if (!includedIds.has(nodeId)) {
      const nextFilters = {
        ...filters,
        arrondissement: filters.arrondissement === null || related.territoryIds.length === 0 || related.territoryIds.includes(`${filters.city}:${filters.arrondissement}`) ? filters.arrondissement : null,
        service: "all",
        query: "",
      } satisfies PublicCleanlinessFilters;
      updateFilters(nextFilters);
    }
    setSelectedId(() => nodeId);
    setCollapsed(current => {
      const next = { ...current };
      for (const node of getPath(nodeId)) next[node.id] = false;
      return next;
    });
  };

  useImperativeHandle(navigationRef, () => ({
    openNode(id) {
      const paris = getPublicCleanlinessCityDataset("Paris", datasets);
      if (!paris?.nodes.some(node => node.id === id)) return false;
      if (filters.city === "Paris") {
        selectRelatedNode(id);
      } else {
        setFilters({ city: "Paris", arrondissement: null, service: "all", query: "" });
        setSelectedId(() => id);
        setCollapsed(() => ({}));
      }
      return true;
    },
  }));

  const selectTreeNode = (nodeId: string) => {
    if (includedIds.has(nodeId)) setSelectedId(() => nodeId);
    else selectRelatedNode(nodeId);
  };

  return { updateFilters, selectRelatedNode, selectTreeNode };
}
