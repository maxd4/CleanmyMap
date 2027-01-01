import type { ComponentType } from "react";
import type {
  ActionImpactLevel,
  ActionMapItem,
  ActionRecordType,
  ActionStatus,
} from "@/lib/actions/types";
import type { MarkerCategory } from "@/components/actions/map-marker-categories";
import type { MapViewportState } from "@/lib/geo/map-viewport";
import type { MapTerritoryReference } from "@/lib/geo/map-viewport-bounds";
import type { RefObject } from "react";
import type { RepollutionDatasetCompleteness } from "@/lib/actions/pollution/local-repollution-calibration";
import type { PollutionScoreScope } from "@/lib/actions/pollution/pollution-score";
import type { CurrentPlaceStateMode } from "@/lib/actions/pollution/current-place-state";
import type { PollutionScoreDisplayMethod } from "@/components/actions/map/scores/pollution-score-scope";
import type { ActionContextFilter } from "@/lib/actions/action-context";
import type {
  ActionsMapDateScope,
  ActionsMapFilters,
} from "@/components/actions/map/filters/actions-map-filters.utils";

export type ActionsMapPresentation = "default" | "immersive" | "homepage-preview";

type ActionsMapCanvasProps = {
  items: ActionMapItem[];
  sourceItems?: ActionMapItem[];
  sourceCompleteness?: RepollutionDatasetCompleteness;
  selectedActionId?: string | null;
  onSelectAction?: (actionId: string) => void;
  onClearSelection?: () => void;
  frameSelectedActionId?: string | null;
  fullViewport?: boolean;
  compact?: boolean;
  presentation?: ActionsMapPresentation;
  tone?: "sky" | "emerald";
  onViewportChange?: (viewport: MapViewportState) => void;
  onViewportInteraction?: () => void;
  initialViewport?: MapViewportState | null;
  territoryReference?: MapTerritoryReference | null;
  viewportRequest?: MapViewportState | null;
  viewportRequestKey?: number;
  recenterViewport?: MapViewportState | null;
  scoreScope?: PollutionScoreScope;
  onScoreScopeChange?: (scope: PollutionScoreScope) => void;
  displayMode?: CurrentPlaceStateMode;
  onDisplayModeChange?: (mode: CurrentPlaceStateMode) => void;
  scoreMethod?: PollutionScoreDisplayMethod;
  onScoreMethodChange?: (method: PollutionScoreDisplayMethod) => void;
  filters?: ActionsMapFilters;
  onZoneQueryChange?: (zoneQuery: string) => void;
  onDateScopeChange?: (dateScope: ActionsMapDateScope) => void;
  onCategoryToggle?: (category: MarkerCategory) => void;
  onContextFilterChange?: (contextFilter: ActionContextFilter) => void;
  onPloggingOnlyChange?: (ploggingOnly: boolean) => void;
  onResetFilters?: () => void;
};

export type ActionsMapCanvasComponent = ComponentType<ActionsMapCanvasProps>;

export type ActionsMapLayoutCommonProps = Pick<
  ActionsMapCanvasProps,
  | "recenterViewport"
  | "territoryReference"
  | "scoreScope"
  | "onScoreScopeChange"
  | "displayMode"
  | "onDisplayModeChange"
  | "scoreMethod"
  | "onScoreMethodChange"
  | "filters"
  | "onZoneQueryChange"
  | "onDateScopeChange"
  | "onCategoryToggle"
  | "onContextFilterChange"
  | "onPloggingOnlyChange"
> & {
  items: ActionMapItem[];
  allItems: ActionMapItem[];
  hasPartialSource: boolean;
  isTruncated: boolean;
  partialSourcesLabel: string;
  freshnessLabel: string | null;
  isLoading: boolean;
  isValidating: boolean;
  mapCanvasError: string | null;
  MapCanvas: ActionsMapCanvasComponent | null;
  selectedActionId: string | null;
  onClearSelection?: () => void;
  frameSelectedActionId?: string | null;
  onSelectAction: (actionId: string) => void;
  onResetFilters: () => void;
  onReload: () => void;
  tone?: "sky" | "emerald";
  compact?: boolean;
  zoneQuery?: string;
  mapExportTargetRef?: RefObject<HTMLDivElement | null>;
  onViewportChange?: (viewport: MapViewportState) => void;
  onViewportInteraction?: () => void;
  initialViewport?: MapViewportState | null;
  viewportRequest?: MapViewportState | null;
  viewportRequestKey?: number;
  isInitialViewportResolved?: boolean;
  sourceCompleteness?: RepollutionDatasetCompleteness;
};

export type ActionsMapFeedProps = Partial<Pick<
  ActionsMapLayoutCommonProps,
  | "tone"
  | "zoneQuery"
  | "compact"
  | "selectedActionId"
  | "onResetFilters"
  | "mapExportTargetRef"
  | "onViewportChange"
  | "scoreScope"
  | "onScoreScopeChange"
  | "displayMode"
  | "onDisplayModeChange"
  | "scoreMethod"
  | "onScoreMethodChange"
>> & {
  types?: ActionRecordType[] | "all";
  days: number;
  dateScope?: ActionsMapDateScope;
  statusFilter: ActionStatus | "all";
  impactFilter: ActionImpactLevel | "all";
  qualityMin: number;
  contextFilter?: ActionContextFilter;
  limit?: number;
  presentation?: ActionsMapPresentation;
  showIntro?: boolean;
  fullViewport?: boolean;
  showStoriesCarousel?: boolean;
  deferUntilVisible?: boolean;
  visibleCategories?: Record<MarkerCategory, boolean>;
  onOpenAction?: (actionId: string) => void;
};
