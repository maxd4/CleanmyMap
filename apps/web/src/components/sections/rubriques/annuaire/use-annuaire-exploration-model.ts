"use client";

import { useMemo, useState } from "react";
import { matchesNetworkOnlyFilters } from "./annuaire-network-only-filters";
import { getNetworkNeighbourhood } from "./annuaire-graph-interactions";
import { projectPublicEntity } from "@/lib/partners/public-entity-projection";
import { ACTOR_CARDS_PAGE_SIZE } from "./annuaire-filters";
import {
  buildGeoNetworkEntities,
  getIncidentGeoRelations,
  getAllGeoRelations,
  type MapScope,
} from "./annuaire-geo-network.model";
import type { AnnuaireLogic } from "./use-annuaire-logic";

type GeoEntities = ReturnType<typeof buildGeoNetworkEntities>;
type GeoRelations = ReturnType<typeof getAllGeoRelations>;

function useAnnuaireMapState(
  logic: AnnuaireLogic,
  selectedActorId: string | null,
) {
  const [showRelationsLayer, setShowRelationsLayer] = useState(true);
  const [relationMode, setRelationMode] = useState<"all" | "selection">("all");
  const [neighbourDepth, setNeighbourDepth] = useState<0 | 1 | 2>(0);
  const [selectedRelationId, setSelectedRelationId] = useState<string | null>(null);
  const [mapMode, setMapMode] = useState<"3d" | "2d">("3d");
  const [webglUnavailable, setWebglUnavailable] = useState(false);
  const [mapScope, setMapScope] = useState<MapScope>(() => {
    if (!selectedActorId) return "paris";
    const entries = logic.enrichedEntries ?? logic.sortedAndFilteredEntries;
    const selected = buildGeoNetworkEntities(entries, entries).find(
      (entity) => entity.id === selectedActorId || entity.networkActorId === selectedActorId,
    );
    return selected?.coords && selected.locationGroup === "outside_paris"
      ? "national"
      : "paris";
  });

  return {
    showRelationsLayer,
    setShowRelationsLayer,
    relationMode,
    setRelationMode,
    neighbourDepth,
    setNeighbourDepth,
    selectedRelationId,
    setSelectedRelationId,
    mapMode,
    setMapMode,
    webglUnavailable,
    setWebglUnavailable,
    mapScope,
    setMapScope,
  };
}

function useAnnuaireGeoData(
  logic: AnnuaireLogic,
  selectedActorId: string | null,
) {
  const allEntries = logic.enrichedEntries ?? logic.sortedAndFilteredEntries;
  const allGeoEntities = useMemo(
    () => buildGeoNetworkEntities(allEntries, allEntries, true),
    [allEntries],
  );
  const geoEntities = useMemo(() => {
    const visible = new Set(logic.sortedAndFilteredEntries.map((entry) => entry.id));
    return allGeoEntities.filter((entity) =>
      entity.entry
        ? visible.has(entity.id)
        : matchesNetworkOnlyFilters(entity, {
            searchTerm: logic.searchTerm,
            filterKind: logic.filterKind,
            filterContribution: logic.filterContribution,
            engagementDomain: logic.engagementDomain,
            zoneFilter: logic.zoneFilter,
            targetArrondissement: logic.targetArrondissement,
          }),
    );
  }, [allGeoEntities, logic]);
  const mapTotalPages = Math.ceil(geoEntities.length / ACTOR_CARDS_PAGE_SIZE);
  const mapPage = Math.min(logic.actorCardsPage, Math.max(1, mapTotalPages));
  const mapPageEntities = geoEntities.slice(
    (mapPage - 1) * ACTOR_CARDS_PAGE_SIZE,
    mapPage * ACTOR_CARDS_PAGE_SIZE,
  );
  const incidentRelations = useMemo(
    () => getIncidentGeoRelations(selectedActorId, allGeoEntities),
    [selectedActorId, allGeoEntities],
  );

  return {
    allGeoEntities,
    geoEntities,
    mapTotalPages,
    mapPage,
    mapPageEntities,
    incidentRelations,
  };
}

function useAnnuaireSelectionModel({
  allGeoEntities,
  geoEntities,
  incidentRelations,
  selectedActorId,
  neighbourDepth,
  relationMode,
  showRelationsLayer,
}: {
  allGeoEntities: GeoEntities;
  geoEntities: GeoEntities;
  incidentRelations: GeoRelations;
  selectedActorId: string | null;
  neighbourDepth: 0 | 1 | 2;
  relationMode: "all" | "selection";
  showRelationsLayer: boolean;
}) {
  const displayedRelations = useMemo(() => {
    if (!showRelationsLayer) return [];
    return relationMode === "all"
      ? getAllGeoRelations(geoEntities)
      : incidentRelations;
  }, [showRelationsLayer, relationMode, geoEntities, incidentRelations]);
  const selectedEntity = useMemo(
    () =>
      allGeoEntities.find(
        (entity) => entity.id === selectedActorId || entity.networkActorId === selectedActorId,
      ) ?? null,
    [allGeoEntities, selectedActorId],
  );
  const canonicalDetails = selectedEntity
    ? projectPublicEntity(
        {
          networkActorId: selectedEntity.networkActorId ?? undefined,
          annuaireEntryId: selectedEntity.annuaireEntryId ?? undefined,
        },
        selectedEntity.entry?.provenance === "published_partner"
          ? selectedEntity.entry
          : undefined,
      )
    : null;
  const institutionalId = canonicalDetails?.identity.institutionId;
  const neighbourIds = selectedEntity && neighbourDepth
    ? getNetworkNeighbourhood(
        selectedEntity.id,
        getAllGeoRelations(allGeoEntities),
        neighbourDepth,
      )
    : null;
  const mappedEntities = neighbourIds
    ? allGeoEntities.filter((entity) => neighbourIds.has(entity.id))
    : geoEntities;
  const mappedRelations = neighbourIds && showRelationsLayer
    ? getAllGeoRelations(mappedEntities).filter(
        (edge) =>
          relationMode === "all" ||
          edge.fromEntity.id === selectedEntity?.id ||
          edge.toEntity.id === selectedEntity?.id,
      )
    : displayedRelations;

  return {
    selectedEntity,
    canonicalDetails,
    institutionalId,
    mappedEntities,
    mappedRelations,
  };
}

export function useAnnuaireExplorationModel(
  logic: AnnuaireLogic,
  selectedActorId: string | null,
  onSelectedActorIdChange: (id: string | null) => void,
) {
  const state = useAnnuaireMapState(logic, selectedActorId);
  const geo = useAnnuaireGeoData(logic, selectedActorId);
  const selection = useAnnuaireSelectionModel({
    allGeoEntities: geo.allGeoEntities,
    geoEntities: geo.geoEntities,
    incidentRelations: geo.incidentRelations,
    selectedActorId,
    neighbourDepth: state.neighbourDepth,
    relationMode: state.relationMode,
    showRelationsLayer: state.showRelationsLayer,
  });
  const selectRelation = (id: string) => {
    const edge = getAllGeoRelations(geo.allGeoEntities).find(
      (item) => item.relation.id === id,
    );
    if (!edge) return;
    onSelectedActorIdChange(edge.fromEntity.id);
    state.setSelectedRelationId(id);
  };

  return {
    ...state,
    ...geo,
    ...selection,
    selectRelation,
  };
}

export type AnnuaireExplorationModel = ReturnType<
  typeof useAnnuaireExplorationModel
>;
