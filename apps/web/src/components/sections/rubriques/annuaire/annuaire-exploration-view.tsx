import dynamic from "next/dynamic";
import { Share2 } from "lucide-react";
import { AnnuaireFiltersCard } from "./annuaire-filters-card";
import { AnnuaireCompactResults } from "./annuaire-compact-results";
import type { AnnuaireLogic } from "./use-annuaire-logic";
import { AnnuaireSelectionDetails } from "./annuaire-selection-details";
import {
  useAnnuaireExplorationModel,
  type AnnuaireExplorationModel,
} from "./use-annuaire-exploration-model";
import { CmmButton } from "@/components/ui/cmm-button";
import { CmmCard } from "@/components/ui/cmm-card";
import { CmmField } from "@/components/ui/cmm-field";

const AnnuaireMapCanvas = dynamic(
  () =>
    import("./annuaire-map-canvas").then((module) => module.AnnuaireMapCanvas),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-[62vh] min-h-[420px] w-full items-center justify-center rounded-2xl border border-[var(--cmm-surface-border)] text-sm cmm-text-secondary">
        Chargement de la carte...
      </div>
    ),
  },
);

const AnnuaireMap3DCanvas = dynamic(
  () =>
    import("./annuaire-map-3d-canvas").then(
      (module) => module.AnnuaireMap3DCanvas,
    ),
  { ssr: false },
);

type AnnuaireExplorationMode = "map";

type AnnuaireExplorationViewProps = {
  logic: AnnuaireLogic;
  fr?: boolean;
  /** `directory` : recherche + grille ; `map` : carte relationnelle unifiée + résultats compacts + hors Paris. */
  mode?: AnnuaireExplorationMode;
  selectedActorId: string | null;
  onSelectedActorIdChange: (id: string | null) => void;
  /** Localiser depuis la liste : bascule vers la vue Carte & réseau avec la sélection. */
  onLocateActor?: (id: string) => void;
  onOpenInstitution?: (id: string) => void;
};

function AnnuaireMapScopeControl({
  model,
  fr,
}: {
  model: AnnuaireExplorationModel;
  fr: boolean;
}) {
  return (
    <div
      role="group"
      aria-label={fr ? "Périmètre de la carte" : "Map scope"}
      className="flex items-center gap-1 rounded-xl border border-[var(--cmm-surface-border)] bg-[var(--cmm-surface-background-muted)] p-1"
    >
      <CmmButton
        type="button"
        size="sm"
        onClick={() => model.setMapScope("paris")}
        tone={model.mapScope === "paris" ? "primary" : "tertiary"}
        variant="pill"
        ariaPressed={model.mapScope === "paris"}
      >
        {"Paris intramuros"}
      </CmmButton>
      <CmmButton
        type="button"
        size="sm"
        onClick={() => model.setMapScope("national")}
        tone={model.mapScope === "national" ? "primary" : "tertiary"}
        variant="pill"
        ariaPressed={model.mapScope === "national"}
      >
        {fr ? "National (France métropolitaine)" : "National (Mainland France)"}
      </CmmButton>
    </div>
  );
}

function AnnuaireMapPerspectiveControl({
  model,
  fr,
}: {
  model: AnnuaireExplorationModel;
  fr: boolean;
}) {
  const { mapMode, setMapMode, webglUnavailable, setWebglUnavailable } = model;
  return (
    <div
      role="group"
      aria-label={fr ? "Perspective cartographique" : "Map perspective"}
      className="flex gap-1"
    >
      <CmmButton
        type="button"
        size="sm"
        tone={mapMode === "3d" && !webglUnavailable ? "primary" : "tertiary"}
        ariaPressed={mapMode === "3d" && !webglUnavailable}
        onClick={() => {
          setWebglUnavailable(false);
          setMapMode("3d");
        }}
      >
        3D
      </CmmButton>
      <CmmButton
        type="button"
        size="sm"
        tone={mapMode === "2d" || webglUnavailable ? "primary" : "tertiary"}
        ariaPressed={mapMode === "2d" || webglUnavailable}
        onClick={() => setMapMode("2d")}
      >
        2D
      </CmmButton>
    </div>
  );
}

function AnnuaireMapRelationControls({
  model,
  fr,
}: {
  model: AnnuaireExplorationModel;
  fr: boolean;
}) {
  const {
    selectedEntity,
    neighbourDepth,
    setNeighbourDepth,
    relationMode,
    setRelationMode,
    showRelationsLayer,
    setShowRelationsLayer,
  } = model;
  return (
    <>
      <label className="text-xs cmm-text-primary">
        {fr ? "Voisinage" : "Neighbourhood"}{" "}
        <select
          className="cmm-input"
          disabled={!selectedEntity}
          value={neighbourDepth}
          onChange={(event) =>
            setNeighbourDepth(Number(event.target.value) as 0 | 1 | 2)
          }
        >
          <option value={0}>{fr ? "Tous" : "All"}</option>
          <option value={1}>1</option>
          <option value={2}>2</option>
        </select>
      </label>
      <label className="text-xs cmm-text-primary">
        {fr ? "Liaisons" : "Links"}{" "}
        <select
          className="cmm-input"
          value={relationMode}
          onChange={(event) =>
            setRelationMode(event.target.value as typeof relationMode)
          }
        >
          <option value="all">{fr ? "Toutes" : "All"}</option>
          <option value="selection">{fr ? "Sélection" : "Selection"}</option>
        </select>
      </label>
      <CmmButton
        type="button"
        onClick={() => setShowRelationsLayer((value) => !value)}
        tone={showRelationsLayer ? "primary" : "tertiary"}
        variant="pill"
        ariaPressed={showRelationsLayer}
      >
        <Share2 size={16} className="mr-2" aria-hidden="true" />
        {fr ? "Relations documentées" : "Documented relationships"}
      </CmmButton>
    </>
  );
}

function AnnuaireMapControls({
  model,
  fr,
}: {
  model: AnnuaireExplorationModel;
  fr: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <AnnuaireMapScopeControl model={model} fr={fr} />
        <AnnuaireMapPerspectiveControl model={model} fr={fr} />
        <AnnuaireMapRelationControls model={model} fr={fr} />
      </div>
      <p className="text-xs cmm-text-secondary">
        {fr
          ? "Taille des logos : nombre de voisins documentés, pas un score d’influence. Les pins indiquent des implantations vérifiées."
          : "Logo size: documented neighbours, not an influence score. Pins indicate verified sites."}
      </p>
    </div>
  );
}

function AnnuaireMapResults({
  model,
  logic,
  selectedActorId,
  onSelectedActorIdChange,
  fr,
}: {
  model: AnnuaireExplorationModel;
  logic: AnnuaireLogic;
  selectedActorId: string | null;
  onSelectedActorIdChange: (id: string | null) => void;
  fr: boolean;
}) {
  return (
    <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-2">
        {model.webglUnavailable ? (
          <p role="status" className="text-xs cmm-text-warning">
            {fr
              ? "3D indisponible sur cet appareil. Carte 2D conservée."
              : "3D unavailable on this device. 2D map retained."}
          </p>
        ) : null}
        {model.mapMode === "3d" && !model.webglUnavailable ? (
          <AnnuaireMap3DCanvas
            entities={model.mappedEntities}
            relations={model.mappedRelations}
            onSelectRelation={model.selectRelation}
            mapScope={model.mapScope}
            selectedId={model.selectedEntity?.id ?? selectedActorId}
            onSelect={onSelectedActorIdChange}
            onUnavailable={() => model.setWebglUnavailable(true)}
            fr={fr}
          />
        ) : (
          <AnnuaireMapCanvas
            entities={model.mappedEntities}
            incidentRelations={model.mappedRelations}
            showRelationsLayer={model.showRelationsLayer}
            mapScope={model.mapScope}
            variant="exploration"
            onItemClick={onSelectedActorIdChange}
            highlightedItemId={model.selectedEntity?.id ?? selectedActorId}
            fr={fr}
          />
        )}
      </div>
      <AnnuaireCompactResults
        fr={fr}
        entries={logic.paginatedEntries}
        entities={model.mapPageEntities}
        selectedActorId={model.selectedEntity?.id ?? selectedActorId}
        currentPage={model.mapPage}
        totalPages={model.mapTotalPages}
        onPageChange={logic.setActorCardsPage}
        onSelect={onSelectedActorIdChange}
      />
    </div>
  );
}

function AnnuaireSearchAndFilters({
  logic,
  fr,
  resultsCount,
}: {
  logic: AnnuaireLogic;
  fr: boolean;
  resultsCount: number;
}) {
  return (
    <CmmCard tone="family" variant="default" className="min-w-0 space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <CmmField
          label={fr ? "Rechercher" : "Search"}
          className="min-w-0 flex-1 basis-64"
        >
          <input
            type="search"
            className="cmm-input w-full"
            placeholder={
              fr
                ? "Rechercher une structure, un domaine..."
                : "Search structures, domains..."
            }
            value={logic.searchTerm}
            onChange={(event) => logic.setSearchTerm(event.target.value)}
          />
        </CmmField>
        <p
          role="status"
          aria-live="polite"
          className="pb-2 text-sm font-semibold cmm-text-primary"
        >
          {resultsCount} {fr ? "résultats trouvés" : "results found"}
        </p>
      </div>
      <AnnuaireFiltersCard
        fr={fr}
        searchTerm={logic.searchTerm}
        setSearchTerm={logic.setSearchTerm}
        filterKind={logic.filterKind}
        setFilterKind={logic.setFilterKind}
        filterContribution={logic.filterContribution}
        setFilterContribution={logic.setFilterContribution}
        engagementDomain={logic.engagementDomain}
        setEngagementDomain={logic.setEngagementDomain}
        zoneFilter={logic.zoneFilter}
        setZoneFilter={logic.setZoneFilter}
        setActorCardsPage={logic.setActorCardsPage}
        resetFilters={logic.resetFilters}
        targetArrondissement={logic.targetArrondissement}
        resultsCount={resultsCount}
      />
    </CmmCard>
  );
}

export function AnnuaireExplorationView({
  logic,
  fr: externalFr,
  selectedActorId,
  onSelectedActorIdChange,
  onLocateActor,
  onOpenInstitution,
}: AnnuaireExplorationViewProps) {
  const model = useAnnuaireExplorationModel(
    logic,
    selectedActorId,
    onSelectedActorIdChange,
  );
  const fr = externalFr ?? logic.locale === "fr";
  const locate = onLocateActor ?? onSelectedActorIdChange;
  const count = model.geoEntities.length;
  return (
    <div className="flex min-w-0 w-full flex-col gap-4">
      <AnnuaireSearchAndFilters logic={logic} fr={fr} resultsCount={count} />

      <div className="space-y-4">
        <AnnuaireMapControls model={model} fr={fr} />
        <AnnuaireMapResults
          model={model}
          logic={logic}
          selectedActorId={selectedActorId}
          onSelectedActorIdChange={onSelectedActorIdChange}
          fr={fr}
        />
        <AnnuaireSelectionDetails
          model={model}
          fr={fr}
          selectedActorId={selectedActorId}
          onSelectedActorIdChange={onSelectedActorIdChange}
          locate={locate}
          onOpenInstitution={onOpenInstitution}
        />
      </div>
    </div>
  );
}
