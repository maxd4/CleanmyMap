"use client";
import "leaflet/dist/leaflet.css";
import type { ActionMapItem } from "@/lib/actions/types";
import type {CurrentPlaceStateMode} from "@/lib/actions/pollution/current-place-state";
import type { PollutionScoreScope } from "@/lib/actions/pollution/pollution-score";
import type { PollutionScoreDisplayMethod } from "./map/scores/pollution-score-scope";
import type { RepollutionDatasetCompleteness } from "@/lib/actions/pollution/local-repollution-calibration";
import type {ActionsMapDateScope,ActionsMapFilters} from "./map/filters/actions-map-filters.utils";
import { type MarkerCategory } from "./map-marker-categories";
import type { ActionContextFilter } from "@/lib/actions/action-context";
import type {MapViewportState} from "@/lib/geo/map-viewport";
import type { MapTerritoryReference } from "@/lib/geo/map-viewport-bounds";
import type {ActionsMapPresentation} from "./map-feed/map-feed.types";
import { ActionsMapCanvasView } from "./actions-map-canvas-view";
import { resolveActionsMapCanvasTheme } from "./actions-map-canvas-model";
import { useActionsMapCanvasState } from "./actions-map-canvas-state";
type ActionsMapCanvasProps = {
  items: ActionMapItem[];
  selectedActionId?: string | null;
  onSelectAction?: (actionId: string) => void;
  onClearSelection?: () => void;
  frameSelectedActionId?: string | null;
  fullViewport?: boolean;
  compact?: boolean;
  presentation?: ActionsMapPresentation;
  className?: string;
  tone?: "sky" | "emerald";
  onViewportChange?: (viewport: MapViewportState) => void;
  onViewportInteraction?: () => void;
  initialViewport?: MapViewportState | null;
  territoryReference?: MapTerritoryReference | null;
  viewportRequest?: MapViewportState | null;
  viewportRequestKey?: number;
  recenterViewport?: MapViewportState | null;
  sourceItems?: ActionMapItem[];
  sourceCompleteness?: RepollutionDatasetCompleteness;
  scoreScope?: PollutionScoreScope;
  onScoreScopeChange?: (scope: PollutionScoreScope) => void;
  scoreMethod?: PollutionScoreDisplayMethod;
  onScoreMethodChange?: (method: PollutionScoreDisplayMethod) => void;
  displayMode?: CurrentPlaceStateMode;
  onDisplayModeChange?: (mode: CurrentPlaceStateMode) => void;
  filters?: ActionsMapFilters;
  onZoneQueryChange?: (zoneQuery: string) => void;
  onDateScopeChange?: (dateScope: ActionsMapDateScope) => void;
  onCategoryToggle?: (category: MarkerCategory) => void;
  onContextFilterChange?: (contextFilter: ActionContextFilter) => void;
  onResetFilters?: () => void;
};

type ActionsMapCanvasState = ReturnType<typeof useActionsMapCanvasState>;
type ActionsMapCanvasTheme = ReturnType<typeof resolveActionsMapCanvasTheme>;

export function ActionsMapCanvas(props: ActionsMapCanvasProps) {
  const tone = props.tone ?? "sky";
  const state = useActionsMapCanvasState({
    items: props.items,
    selectedActionId: props.selectedActionId ?? null,
    compact: props.compact ?? false,
    presentation: props.presentation ?? "default",
    initialViewport: props.initialViewport ?? null,
    recenterViewport: props.recenterViewport ?? null,
    sourceItems: props.sourceItems ?? props.items,
    sourceCompleteness: props.sourceCompleteness ?? "partial",
    controlledScoreScope: props.scoreScope,
    onScoreScopeChange: props.onScoreScopeChange,
    controlledScoreMethod: props.scoreMethod,
    onScoreMethodChange: props.onScoreMethodChange,
    controlledDisplayMode: props.displayMode,
    onDisplayModeChange: props.onDisplayModeChange,
  });
  const theme = resolveActionsMapCanvasTheme(tone === "emerald");
  return <ActionsMapCanvasComposition props={props} state={state} theme={theme} tone={tone} />;
}

function ActionsMapCanvasComposition({ props, state, theme, tone }: {
  props: ActionsMapCanvasProps;
  state: ActionsMapCanvasState;
  theme: ActionsMapCanvasTheme;
  tone: "sky" | "emerald";
}) {
  const {
    isHomepagePreview,
    isMinimalPreview,
    mapCenter,
    mapZoom,
    logicalRecenterViewport,
    visibleLayers,
    predictiveHeatmapMode,
    setPredictiveHeatmapMode,
    plasticOriginsData,
    basemapMode,
    setBasemapMode,
    activePanel,
    setActivePanel,
    scoreScope,
    scoreMethod,
    displayMode,
    handleDisplayModeChange,
    handleScoreScopeChange,
    handleScoreMethodChange,
    categoryCounts,
    currentPlaceStateViews,
    toggleLayer,
    resetLayers,
    mainItems,
    trashSpotterItems,
    selectedItem,
  } = state;
  return <ActionsMapCanvasView
    isHomepagePreview={isHomepagePreview}
    isMinimalPreview={isMinimalPreview}
    mapCenter={mapCenter}
    territoryReference={props.territoryReference}
    mapZoom={mapZoom}
    fullViewport={props.fullViewport ?? false}
    mapShellClasses={theme.mapShellClasses}
    mapCanvasClass={theme.mapCanvasClass}
    className={props.className}
    activePanel={activePanel}
    setActivePanel={setActivePanel}
    controls={{
      filters: props.filters,
      onZoneQueryChange: props.onZoneQueryChange,
      onDateScopeChange: props.onDateScopeChange,
      onCategoryToggle: props.onCategoryToggle,
      onContextFilterChange: props.onContextFilterChange,
      onResetFilters: () => {
        props.onResetFilters?.();
        resetLayers();
      },
      categoryCounts,
      scoreScope,
      onScoreScopeChange: handleScoreScopeChange,
      scoreMethod,
      onScoreMethodChange: handleScoreMethodChange,
      displayMode,
      onDisplayModeChange: handleDisplayModeChange,
      visibleLayers,
      toggleLayer,
      layerButtonClasses: theme.layerButtonClasses,
      basemapMode,
      setBasemapMode,
      plasticOriginsData,
      predictiveHeatmapMode,
      setPredictiveHeatmapMode,
    }}
    logicalRecenterViewport={logicalRecenterViewport}
    tone={tone}
    viewportRequest={props.viewportRequest ?? null}
    viewportRequestKey={props.viewportRequestKey ?? 0}
    onViewportChange={props.onViewportChange}
    onViewportInteraction={props.onViewportInteraction}
    basemapMode={basemapMode}
    mainItems={mainItems}
    trashSpotterItems={trashSpotterItems}
    visibleLayers={visibleLayers}
    selectedActionId={props.selectedActionId ?? null}
    onSelectAction={props.onSelectAction}
    currentPlaceStateViews={currentPlaceStateViews}
    selectedItem={selectedItem}
    onClearSelection={props.onClearSelection}
    frameSelectedActionId={props.frameSelectedActionId ?? null}
    displayMode={displayMode}
    scoreScope={scoreScope}
    scoreMethod={scoreMethod}
    isEmerald={tone === "emerald"}
    plasticOriginsData={plasticOriginsData}
    predictiveHeatmapMode={predictiveHeatmapMode}
    setPredictiveHeatmapMode={setPredictiveHeatmapMode}
  />;
}
