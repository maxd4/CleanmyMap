import { useMemo } from "react";
import {
  filterPublicCleanlinessNodes,
  getPublicCleanlinessCityDataset,
  getPublicCleanlinessContact,
  PARIS_PUBLIC_CLEANLINESS_DATASET,
  type PublicCleanlinessCityDatasets,
  type PublicCleanlinessFilters,
  type PublicCleanlinessOrganizationNode,
  type PublicCleanlinessOrganizationRelation,
} from "@/lib/partners/public-cleanliness-organization";
import { getPublicInstitutionalContributions, getPublicCleanlinessNeedRoute, type PublicCleanlinessNeed } from "@/lib/partners/public-cleanliness-needs";
import { getPublicInstitutionalPeople } from "@/lib/partners/public-cleanliness-people";
import { projectPublicEntity } from "@/lib/partners/public-entity-projection";
import { buildPublicCleanlinessTreeModel } from "./public-cleanliness-tree-model";

const EMPTY_NODES: readonly PublicCleanlinessOrganizationNode[] = [];
const EMPTY_RELATIONS: readonly PublicCleanlinessOrganizationRelation[] = [];
const EMPTY_SOURCES: readonly { id: string; label: string; url: string; sourceContentDate?: string; verifiedAt: string; evidence: "official_current" | "official_historical" | "official_job_profile" | "operator_statement" | "professional_self_statement" }[] = [];

export function usePublicCleanlinessOrganizationModel({ filters, datasets, selectedId, highlightNeed, need }: {
  filters: PublicCleanlinessFilters;
  datasets: PublicCleanlinessCityDatasets;
  selectedId: string;
  highlightNeed: boolean;
  need: PublicCleanlinessNeed;
}) {
  const dataset = getPublicCleanlinessCityDataset(filters.city, datasets);
  const needRoute = dataset && filters.arrondissement !== null
    ? getPublicCleanlinessNeedRoute(dataset, `${dataset.city}:${filters.arrondissement}`, need)
    : null;
  const highlightedIds = highlightNeed && needRoute ? new Set(needRoute.targets.map(target => target.id)) : undefined;
  const visibleNodes = useMemo(() => filterPublicCleanlinessNodes(filters, datasets), [filters, datasets]);
  const nodes = dataset?.nodes ?? EMPTY_NODES;
  const relations = dataset?.relations ?? EMPTY_RELATIONS;
  const sources = dataset?.sources ?? EMPTY_SOURCES;
  const tree = buildPublicCleanlinessTreeModel({ nodes, relations, visibleNodes, selectedId });
  const { nodeById, childrenById, includedIds, standaloneRoots, standaloneRootIds, administrativeRoots, selected, getPath } = tree;
  const canonicalDetails = selected && dataset === PARIS_PUBLIC_CLEANLINESS_DATASET ? projectPublicEntity({ institutionId: selected.id }) : null;
  const selectedRelations = selected ? relations.filter(edge => edge.from === selected.id || edge.to === selected.id) : [];
  const institutionalPeople = selected && dataset ? getPublicInstitutionalPeople(dataset, selected.id) : [];
  const documentedContributions = selected && dataset ? getPublicInstitutionalContributions(dataset, selected.id) : [];
  const selectedContact = selected ? getPublicCleanlinessContact(selected, sources) : null;
  const selectedPath = selected ? getPath(selected.id) : [];
  return {
    dataset, needRoute, highlightedIds, visibleNodes, nodes, relations, sources,
    nodeById, childrenById, includedIds, standaloneRoots, standaloneRootIds,
    administrativeRoots, selected, getPath, canonicalDetails, selectedRelations,
    institutionalPeople, documentedContributions, selectedContact, selectedPath,
  };
}
