"use client";

import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import dynamic from "next/dynamic";
import { LayerGroup, MapContainer, TileLayer, useMap } from "react-leaflet";
import type { ActionMapItem } from "@/lib/actions/types";
import type { CurrentPlaceStateMode, CurrentPlaceStateViews } from "@/lib/actions/pollution/current-place-state";
import type { PollutionScoreScope } from "@/lib/actions/pollution/pollution-score";
import type { PollutionScoreDisplayMethod } from "./map/scores/pollution-score-scope";
import type { MapViewportState } from "@/lib/geo/map-viewport";
import type { ActionsMapDateScope, ActionsMapFilters } from "./map/filters/actions-map-filters.utils";
import type { MarkerCategory } from "./map-marker-categories";
import type { ActionContextFilter } from "@/lib/actions/action-context";
import { MAP_LAYER_LABELS, type VisibleMapLayers, type VisibleMapLayerKey } from "./actions-map-canvas.layers";
import { cn } from "@/lib/utils";
import { MapControls } from "./map/controls/map-controls";
import { ActionSelectionPanel } from "./map/selection/action-selection-panel";
import { MapScoreScopeControl } from "./map/controls/map-score-scope-control";
import { MapGeometryLegend } from "./map/layers/map-geometry-legend";
import { ACTIONS_MAP_SCORE_METHODS, isMapProjectionAvailable } from "./map/filters/actions-map-display-mode";
import { ActionsMapFilterControls } from "./map/filters/actions-map-filter-controls";
import { SignalementMarkers, ShapeLayers, InfrastructureMarkers, TrashSpotterMarkers, PlasticOriginsLayer } from "./map/layers/map-layers";
import { CARTO_BASEMAPS } from "@/components/maps/basemaps";
import { CMM_LEAFLET_MAP_OPTIONS } from "@/components/maps/leaflet-config";
import type { ShapeBasemapMode } from "./map/layers/map-layers.shared";
import { ActionsMapCanvasStyles } from "./actions-map-canvas-styles";
import { ActionsMapCanvasViewport } from "./actions-map-canvas-viewport";
import { resolveMapViewportBounds, type MapTerritoryReference } from "@/lib/geo/map-viewport-bounds";
import type { PlasticOriginsDataState } from "@/lib/plastic-origins/use-plastic-origins-data";
import { PLASTIC_ORIGINS_LAYER_BLOCK_REASON, PLASTIC_ORIGINS_LAYER_ENABLED } from "@/lib/plastic-origins/contract";
import type { ParisHeatmapPilotMode } from "@/lib/geo/paris-heatmap-pilot";

const DeferredParisHeatmapPilotLayer = dynamic(
  () => import("./map/layers/paris-heatmap-pilot-layer").then((module) => module.ParisHeatmapPilotLayer),
  { ssr: false },
);

type ActionsMapCanvasControlsProps = {
  isMinimalPreview: boolean;
  locale?: "fr" | "en";
  activePanel: "filter" | "display" | "legend" | null;
  setActivePanel: Dispatch<SetStateAction<"filter" | "display" | "legend" | null>>;
  worldViewEnabled?: boolean;
  onWorldViewToggle?: () => void;
  filters?: ActionsMapFilters;
  onZoneQueryChange?: (zoneQuery: string) => void;
  onDateScopeChange?: (dateScope: ActionsMapDateScope) => void;
  onCategoryToggle?: (category: MarkerCategory) => void;
  onContextFilterChange?: (contextFilter: ActionContextFilter) => void;
  onPloggingOnlyChange?: (ploggingOnly: boolean) => void;
  onResetFilters?: () => void;
  categoryCounts: Partial<Record<MarkerCategory, number>>;
  scoreScope: PollutionScoreScope;
  onScoreScopeChange: (scope: PollutionScoreScope) => void;
  displayMode: CurrentPlaceStateMode;
  onDisplayModeChange: (mode: CurrentPlaceStateMode) => void;
  scoreMethod: PollutionScoreDisplayMethod;
  onScoreMethodChange: (method: PollutionScoreDisplayMethod) => void;
  visibleLayers: VisibleMapLayers;
  toggleLayer: (key: VisibleMapLayerKey) => void;
  layerButtonClasses: { active: string; inactive: string };
  basemapMode: ShapeBasemapMode;
  setBasemapMode: Dispatch<SetStateAction<ShapeBasemapMode>>;
  plasticOriginsData: PlasticOriginsDataState;
  predictiveHeatmapMode: ParisHeatmapPilotMode;
  setPredictiveHeatmapMode: (mode: ParisHeatmapPilotMode) => void;
};

function resolveProjectionHelpText(
  locale: "fr" | "en",
  projectionAvailable: boolean,
  displayMode: CurrentPlaceStateMode,
): string {
  if (!projectionAvailable) {
    return locale === "en"
      ? "Projection is available only with Global reference and Maximum. The selected preference is kept. Effective display: action-day historical score."
      : "La projection est disponible uniquement avec la référence Globale et Maximum. Le choix reste mémorisé. Affichage effectif : score historique le jour de l’action.";
  }
  if (displayMode === "projected_today") {
    return locale === "en"
      ? "Estimated from the action and available history; a later eligible observation takes precedence."
      : "Estimation à partir de l’action et de l’historique disponible ; une observation admissible plus récente prévaut.";
  }
  return locale === "en"
    ? "Historical score calculated from this action’s collection."
    : "Score historique calculé à partir des collectes de cette action.";
}

function ActionsMapCanvasDisplayPanel({
  locale = "fr",
  scoreScope,
  onScoreScopeChange,
  displayMode,
  onDisplayModeChange,
  scoreMethod,
  onScoreMethodChange,
  visibleLayers,
  toggleLayer,
  layerButtonClasses,
  basemapMode,
  setBasemapMode,
  plasticOriginsData,
  predictiveHeatmapMode,
  setPredictiveHeatmapMode,
}: Omit<ActionsMapCanvasControlsProps, "isMinimalPreview" | "activePanel" | "setActivePanel" | "filters" | "onZoneQueryChange" | "onDateScopeChange" | "onCategoryToggle" | "onContextFilterChange" | "onPloggingOnlyChange" | "onResetFilters" | "categoryCounts">) {
  const layers = [
    { key: "points" as const, label: "Points" },
    { key: "shapes" as const, label: "Parcours & zones" },
    { key: "infrastructure" as const, label: MAP_LAYER_LABELS.infrastructure },
    { key: "trashSpotter" as const, label: "Trash Spotter" },
    { key: "plasticOrigins" as const, label: "Plastic Origins | Observations historiques", disabled: !PLASTIC_ORIGINS_LAYER_ENABLED },
    { key: "predictiveHeatmap" as const, label: "Heatmap prédictive Paris 5e/6e" },
  ];
  return (
    <div id="actions-map-display-panel" className="absolute left-3 right-3 top-28 z-[1000] max-h-[calc(100%-8rem)] overflow-y-auto sm:max-h-[calc(100%-5rem)] rounded-2xl border border-sky-200/90 bg-white/95 p-4 text-slate-900 shadow-xl backdrop-blur-xl sm:left-auto sm:right-3 sm:top-16 sm:max-w-md" role="region" aria-label="Options d’affichage">
      <div className="space-y-4">
        <div className="space-y-2">
          <p className="text-sm font-semibold text-slate-900">Référence du score</p>
          <MapScoreScopeControl value={scoreScope} onChange={onScoreScopeChange} locale={locale} />
        </div>
        {!PLASTIC_ORIGINS_LAYER_ENABLED ? (
          <div className="space-y-1 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950" role="note">
            <p className="font-semibold">Calque historique Plastic Origins désactivé.</p>
            <p id="plastic-origins-block-reason">{PLASTIC_ORIGINS_LAYER_BLOCK_REASON}</p>
            <p>La ressource CSV 2022 est décrite comme observée du 5 janvier au 20 décembre 2022; elle ne représente pas une présence actuelle.</p>
            <a href="https://www.data.gouv.fr/datasets/dechets-en-riviere-en-france" target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint" className="inline-block underline">Fiche et attribution Plastic Origins / Surfrider sur data.gouv.fr</a>
            <a href="https://static.data.gouv.fr/resources/dechets-en-riviere-en-france/20240604-131305/wiki-open-data-2.pdf" target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint" className="inline-block underline">Documentation associée et licence affichée</a>
          </div>
        ) : visibleLayers.plasticOrigins ? (
          <div className="space-y-2 rounded-xl border border-fuchsia-200 bg-fuchsia-50 p-3 text-sm text-fuchsia-950" role="status" aria-live="polite">
            {plasticOriginsData.isLoading ? <p>Chargement des observations historiques…</p> : null}
            {plasticOriginsData.error ? (
              <div className="space-y-2">
                <p>Le calque Plastic Origins est temporairement indisponible.</p>
                <button type="button" onClick={plasticOriginsData.reload} className="min-h-10 rounded-lg border border-fuchsia-300 bg-white px-3 py-2 font-semibold hover:bg-fuchsia-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-fuchsia-500/50">
                  Réessayer
                </button>
              </div>
            ) : null}
            {plasticOriginsData.data && plasticOriginsData.data.observations.length === 0 ? <p>Aucune observation historique disponible.</p> : null}
            {plasticOriginsData.data && plasticOriginsData.data.observations.length > 0 ? (
              <p>{plasticOriginsData.data.observations.length.toLocaleString("fr-FR")} observations historiques chargées. Les points visibles suivent le viewport.</p>
            ) : null}
          </div>
        ) : null}
        <fieldset className="space-y-2" aria-describedby="actions-map-score-method-help">
          <legend className="text-sm font-semibold text-slate-900">{locale === "en" ? "Color by score" : "Coloration par score"}</legend>
          <div className="grid grid-cols-2 gap-2" role="group" aria-label={locale === "en" ? "Score coloring method" : "Méthode de coloration du score"}>
            {ACTIONS_MAP_SCORE_METHODS.map((option) => (
              <button
                key={option.value}
                type="button"
                className={[
                  "min-h-11 rounded-xl border px-3 py-2 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/50",
                  scoreMethod === option.value
                    ? "border-sky-800 bg-sky-800 text-white"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50",
                ].join(" ")}
                aria-pressed={scoreMethod === option.value}
                onClick={() => onScoreMethodChange(option.value)}
              >
                {option.label[locale]}
              </button>
            ))}
          </div>
          <p id="actions-map-score-method-help" className="text-xs text-slate-600">
            {locale === "en" ? "Average requires both component scores. Missing values are never counted as zero." : "La moyenne exige les deux composantes disponibles. Une donnée absente ne vaut jamais zéro."}
          </p>
        </fieldset>
        <div className="space-y-2">
          <label className={["flex min-h-11 items-start gap-3 rounded-xl border px-3 py-2 text-sm font-semibold", isMapProjectionAvailable(scoreScope, scoreMethod) ? "border-slate-200 bg-white text-slate-800" : "border-slate-200 bg-slate-100 text-slate-500"].join(" ")}>
            <input
              type="checkbox"
              className="mt-0.5 h-5 w-5 shrink-0 accent-sky-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 focus-visible:ring-offset-2"
              checked={displayMode === "projected_today"}
              disabled={!isMapProjectionAvailable(scoreScope, scoreMethod)}
              aria-describedby="actions-map-projection-help"
              onChange={(event) => onDisplayModeChange(event.currentTarget.checked ? "projected_today" : "observed")}
            />
            <span>{locale === "en" ? "Projected score today" : "Score projeté aujourd’hui"}</span>
          </label>
          <p id="actions-map-projection-help" className="text-xs text-slate-600" role="status" aria-live="polite">
            {resolveProjectionHelpText(locale, isMapProjectionAvailable(scoreScope, scoreMethod), displayMode)}
          </p>
          <p className="text-xs font-semibold text-slate-700" aria-live="polite">
            {locale === "en" ? "Effective display" : "Affichage effectif"}: {ACTIONS_MAP_SCORE_METHODS.find((option) => option.value === scoreMethod)?.label[locale]} ·{" "}
            {scoreScope === "global"
              ? locale === "en"
                ? "Global reference"
                : "Référence globale"
              : locale === "en"
                ? "Department reference"
                : "Référence départementale"} ·{" "}
            {isMapProjectionAvailable(scoreScope, scoreMethod) &&
            displayMode === "projected_today"
              ? locale === "en"
                ? "Projected today"
                : "Projection aujourd’hui"
              : locale === "en"
                ? "Action day"
                : "Jour de l’action"}
          </p>
        </div>
        {visibleLayers.predictiveHeatmap ? (
          <div className="space-y-2" role="group" aria-label="Mode de la heatmap prédictive">
            <p className="text-sm font-semibold text-slate-900">Type de pollution prédite</p>
            <div className="grid grid-cols-3 gap-2">
              {([
                ["mixed", "Mixte"],
                ["cigaretteButts", "Mégots"],
                ["waste", "Déchets"],
              ] as const).map(([value, label]) => (
                <button key={value} type="button" onClick={() => setPredictiveHeatmapMode(value)} aria-pressed={predictiveHeatmapMode === value} className={["min-h-11 rounded-xl border px-2 py-2 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/50", predictiveHeatmapMode === value ? "border-sky-800 bg-sky-800 text-white" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"].join(" ")}>
                  {label}
                </button>
              ))}
            </div>
            <p className="text-xs text-slate-600">Pilote prédictif polarisé, sans polygones IRIS et sans mesure de terrain.</p>
          </div>
        ) : null}
        <div className="space-y-2" role="group" aria-label="Calques visibles">
          <p className="text-sm font-semibold text-slate-900">Calques</p>
          <div className="grid gap-2 sm:grid-cols-2">
            {layers.map((layer) => (
              <button key={layer.key} type="button" onClick={() => { if (!layer.disabled) toggleLayer(layer.key); }} disabled={layer.disabled} aria-pressed={visibleLayers[layer.key]} aria-describedby={layer.disabled ? "plastic-origins-block-reason" : undefined} className={["min-h-11 rounded-xl border px-3 py-2 text-left text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/50", visibleLayers[layer.key] ? layerButtonClasses.active : layerButtonClasses.inactive, layer.disabled ? "cursor-not-allowed opacity-60" : ""].join(" ")}>
                {layer.label}{layer.disabled ? " · suspendu" : ""}
              </button>
            ))}
          </div>
        </div>
        <div className="space-y-2" role="group" aria-label="Fond de carte">
          <p className="text-sm font-semibold text-slate-900">Fond de carte</p>
          <div className="grid grid-cols-2 gap-2">
            {[{ value: "light" as const, label: "Fond clair" }, { value: "dark" as const, label: "Fond contrasté" }].map((option) => (
              <button key={option.value} type="button" onClick={() => setBasemapMode(option.value)} aria-pressed={basemapMode === option.value} className={["min-h-11 rounded-xl border px-3 py-2 text-sm font-semibold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/50", basemapMode === option.value ? "border-sky-800 bg-sky-800 text-white" : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"].join(" ")}>
                {option.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function ActionsMapCanvasControls(props: ActionsMapCanvasControlsProps) {
  const {
    isMinimalPreview,
    locale = "fr",
    activePanel,
    setActivePanel,
    filters,
    onZoneQueryChange,
    onDateScopeChange,
    onCategoryToggle,
    onContextFilterChange,
    onPloggingOnlyChange,
    onResetFilters,
    categoryCounts,
    ...displayPanelProps
  } = props;
  const hasFilters = Boolean(filters && onZoneQueryChange && onDateScopeChange && onCategoryToggle && onContextFilterChange && onResetFilters);
  return (
    <>
      {!isMinimalPreview ? (
        <div className="absolute left-14 right-3 top-16 z-[1000] sm:right-40 sm:top-3">
          <div className="grid w-full grid-cols-3 gap-1 sm:flex sm:flex-wrap sm:gap-2" role="toolbar" aria-label="Contrôles de la carte">
            {hasFilters ? (
              <button type="button" onClick={() => setActivePanel((current) => current === "filter" ? null : "filter")} aria-expanded={activePanel === "filter"} aria-controls="actions-map-filter-panel" className="min-h-11 min-w-0 rounded-lg border border-sky-200 bg-white px-2 py-2 text-xs font-semibold text-slate-900 shadow-sm hover:bg-sky-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 aria-expanded:border-sky-800 aria-expanded:bg-sky-800 aria-expanded:text-white aria-expanded:hover:bg-sky-900 sm:px-4 sm:text-sm">
                Filtrer
              </button>
            ) : null}
            <button type="button" onClick={() => setActivePanel((current) => current === "display" ? null : "display")} aria-expanded={activePanel === "display"} aria-controls="actions-map-display-panel" className="min-h-11 min-w-0 rounded-lg border border-sky-200 bg-white px-2 py-2 text-xs font-semibold text-slate-900 shadow-sm hover:bg-sky-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 aria-expanded:border-sky-800 aria-expanded:bg-sky-800 aria-expanded:text-white aria-expanded:hover:bg-sky-900 sm:px-4 sm:text-sm">
              Affichage
            </button>
            <button type="button" onClick={() => setActivePanel((current) => current === "legend" ? null : "legend")} aria-expanded={activePanel === "legend"} aria-controls="actions-map-legend-panel" className="min-h-11 min-w-0 rounded-lg border border-sky-200 bg-white px-2 py-2 text-xs font-semibold text-slate-900 shadow-sm hover:bg-sky-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 aria-expanded:border-sky-800 aria-expanded:bg-sky-800 aria-expanded:text-white aria-expanded:hover:bg-sky-900 sm:px-4 sm:text-sm">
              Légende
            </button>
          </div>
        </div>
      ) : null}
      {!isMinimalPreview && activePanel === "filter" && hasFilters ? (
        <div id="actions-map-filter-panel" className="absolute left-3 right-3 top-28 z-[1000] max-h-[calc(100%-8rem)] overflow-y-auto sm:max-h-[calc(100%-5rem)] rounded-2xl border border-sky-200/90 bg-white/95 p-4 shadow-xl backdrop-blur-xl sm:left-3 sm:top-16 sm:max-w-2xl" role="region" aria-label="Filtres de la carte">
          <ActionsMapFilterControls filters={filters!} categoryCounts={categoryCounts} onZoneQueryChange={onZoneQueryChange!} onDateScopeChange={onDateScopeChange!} onCategoryToggle={onCategoryToggle!} onContextFilterChange={onContextFilterChange!} onPloggingOnlyChange={onPloggingOnlyChange!} onReset={onResetFilters!} />
        </div>
      ) : null}
      {!isMinimalPreview && activePanel === "display" ? <ActionsMapCanvasDisplayPanel {...displayPanelProps} locale={locale} /> : null}
      {!isMinimalPreview && activePanel === "legend" ? (
        <div id="actions-map-legend-panel" className="absolute left-3 right-3 top-28 z-[1000] max-h-[calc(100%-8rem)] overflow-y-auto sm:left-auto sm:right-3 sm:top-16 sm:max-h-[calc(100%-5rem)]" role="region" aria-label="Légende de la carte">
          <MapGeometryLegend
            scoreScope={displayPanelProps.scoreScope}
            displayMode={displayPanelProps.displayMode}
            scoreMethod={displayPanelProps.scoreMethod}
            worldViewEnabled={displayPanelProps.worldViewEnabled}
            onWorldViewToggle={displayPanelProps.onWorldViewToggle}
            locale={locale}
          />
        </div>
      ) : null}
    </>
  );
}

function ActionsMapTerritoryBounds({ bounds }: { bounds: ReturnType<typeof resolveMapViewportBounds> | null }) {
  const map = useMap();
  useEffect(() => {
    if (!bounds) return;
    map.setMaxBounds(bounds);
    map.setMinZoom(map.getBoundsZoom(bounds));
    map.panInsideBounds(bounds, { animate: false });
  }, [bounds, map]);
  return null;
}

export type ActionsMapCanvasViewProps = {
  locale?: "fr" | "en";
  isHomepagePreview: boolean;
  isMinimalPreview: boolean;
  mapCenter: MapViewportState["center"];
  mapZoom: number;
  territoryReference?: MapTerritoryReference | null;
  fullViewport: boolean;
  mapShellClasses: string;
  mapCanvasClass: string;
  className?: string;
  activePanel: "filter" | "display" | "legend" | null;
  setActivePanel: Dispatch<SetStateAction<"filter" | "display" | "legend" | null>>;
  controls: Omit<ActionsMapCanvasControlsProps, "activePanel" | "setActivePanel" | "isMinimalPreview">;
  logicalRecenterViewport: MapViewportState;
  tone: "sky" | "emerald";
  viewportRequest: MapViewportState | null;
  viewportRequestKey: number;
  onViewportChange?: (viewport: MapViewportState) => void;
  onViewportInteraction?: () => void;
  basemapMode: ShapeBasemapMode;
  mainItems: ActionMapItem[];
  trashSpotterItems: ActionMapItem[];
  visibleLayers: VisibleMapLayers;
  selectedActionId: string | null;
  onSelectAction?: (actionId: string) => void;
  currentPlaceStateViews: CurrentPlaceStateViews[];
  selectedItem: ActionMapItem | null;
  onClearSelection?: () => void;
  frameSelectedActionId: string | null;
  displayMode: CurrentPlaceStateMode;
  scoreScope: PollutionScoreScope;
  scoreMethod: PollutionScoreDisplayMethod;
  isEmerald: boolean;
  plasticOriginsData: PlasticOriginsDataState;
  predictiveHeatmapMode: ParisHeatmapPilotMode;
  setPredictiveHeatmapMode: (mode: ParisHeatmapPilotMode) => void;
};

export function ActionsMapCanvasView({
  locale = "fr",
  isHomepagePreview,
  isMinimalPreview,
  mapCenter,
  mapZoom,
  territoryReference,
  fullViewport,
  mapShellClasses,
  mapCanvasClass,
  className,
  activePanel,
  setActivePanel,
  controls,
  logicalRecenterViewport,
  tone,
  viewportRequest,
  viewportRequestKey,
  onViewportChange,
  onViewportInteraction,
  basemapMode,
  mainItems,
  trashSpotterItems,
  visibleLayers,
  selectedActionId,
  onSelectAction,
  currentPlaceStateViews,
  selectedItem,
  onClearSelection,
  frameSelectedActionId,
  displayMode,
  scoreScope,
  scoreMethod,
  isEmerald,
  plasticOriginsData,
  predictiveHeatmapMode,
  setPredictiveHeatmapMode,
}: ActionsMapCanvasViewProps) {
  const [worldViewEnabled, setWorldViewEnabled] = useState(false);
  const territorialBoundsEnabled = territoryReference !== undefined && !isHomepagePreview;
  const mapBounds = territorialBoundsEnabled
    ? resolveMapViewportBounds(territoryReference, worldViewEnabled)
    : null;
  return (
    <div className={cn("relative overflow-hidden rounded-[2rem]", mapShellClasses, isMinimalPreview && "h-full rounded-none border-0 bg-transparent shadow-none ring-0", className)}>
      <ActionsMapCanvasControls
        {...controls}
        locale={locale}
        worldViewEnabled={worldViewEnabled}
        onWorldViewToggle={territorialBoundsEnabled ? () => setWorldViewEnabled((enabled) => !enabled) : undefined}
        isMinimalPreview={isMinimalPreview}
        activePanel={activePanel}
        setActivePanel={setActivePanel}
        predictiveHeatmapMode={predictiveHeatmapMode}
        setPredictiveHeatmapMode={setPredictiveHeatmapMode}
      />
      <MapContainer
        {...CMM_LEAFLET_MAP_OPTIONS}
        center={mapCenter}
        zoom={mapZoom}
        scrollWheelZoom
        zoomControl={!isHomepagePreview}
        className={isMinimalPreview
          ? cn("h-full min-h-[18rem] w-full", mapCanvasClass, fullViewport ? "min-h-full" : null)
          : fullViewport
            ? `h-[100dvh] min-h-[100dvh] w-full ${mapCanvasClass}`
            : `h-[68vh] min-h-[34rem] w-full md:h-[74vh] md:min-h-[42rem] ${mapCanvasClass}`}
      >
        <ActionsMapCanvasViewport
          viewportRequest={viewportRequest}
          viewportRequestKey={viewportRequestKey}
          onViewportChange={onViewportChange}
          onViewportInteraction={onViewportInteraction}
        />
        <ActionsMapTerritoryBounds bounds={mapBounds} />
        {!isMinimalPreview ? <MapControls center={logicalRecenterViewport.center} zoom={logicalRecenterViewport.zoom} variant="immersive" tone={tone} position="right" /> : null}
        <TileLayer attribution={CARTO_BASEMAPS[isMinimalPreview ? "light" : basemapMode].attribution} url={CARTO_BASEMAPS[isMinimalPreview ? "light" : basemapMode].url} crossOrigin="anonymous" />
        <LayerGroup>
          <SignalementMarkers items={mainItems} visible={visibleLayers.points} selectedActionId={selectedActionId} onSelectAction={onSelectAction} displayMode={displayMode} currentPlaceStateViews={currentPlaceStateViews} scoreScope={scoreScope} scoreMethod={scoreMethod} basemapMode={basemapMode} />
          <ShapeLayers items={mainItems} visible={visibleLayers.shapes && !visibleLayers.infrastructure} selectedActionId={selectedActionId} onSelectAction={onSelectAction} displayMode={displayMode} currentPlaceStateViews={currentPlaceStateViews} scoreScope={scoreScope} scoreMethod={scoreMethod} />
          {!isMinimalPreview ? <><InfrastructureMarkers items={mainItems} visible={visibleLayers.infrastructure} visibleCategories={controls.filters?.visibleCategories} selectedActionId={selectedActionId} onSelectAction={onSelectAction} /><TrashSpotterMarkers items={trashSpotterItems} visible={visibleLayers.trashSpotter} selectedActionId={selectedActionId} onSelectAction={onSelectAction} displayMode={displayMode} currentPlaceStateViews={currentPlaceStateViews} scoreScope={scoreScope} /></> : null}
          {!isMinimalPreview ? <PlasticOriginsLayer dataset={plasticOriginsData.data} visible={visibleLayers.plasticOrigins && PLASTIC_ORIGINS_LAYER_ENABLED} /> : null}
          {!isMinimalPreview && visibleLayers.predictiveHeatmap ? <DeferredParisHeatmapPilotLayer visible mode={predictiveHeatmapMode} /> : null}
        </LayerGroup>
        {!isMinimalPreview && selectedItem && onClearSelection ? <ActionSelectionPanel item={selectedItem} displayMode={displayMode} scoreScope={scoreScope} scoreMethod={scoreMethod} currentPlaceStateViews={currentPlaceStateViews} frameOnMount={frameSelectedActionId === selectedItem.id} onClose={onClearSelection} /> : null}
        <ActionsMapCanvasStyles isEmerald={isEmerald} />
      </MapContainer>
    </div>
  );
}
