import type { CurrentPlaceState, CurrentPlaceStateMode, CurrentPlaceStateViews } from "@/lib/actions/pollution/current-place-state";
import type { PollutionScoreReferences, PollutionScoreScope } from "@/lib/actions/pollution/pollution-score";
import type { PollutionScoreDisplayMethod } from "../scores/pollution-score-scope";
import type { ActionMapItem } from "@/lib/actions/types";
import { mapItemCoordinates, mapItemObservedAt, mapItemPostActionPollutionScore } from "@/lib/actions/data-contract";
import { presentActionPollutionProjection } from "@/lib/actions/pollution/revisit-priority";
import { formatProjectionConfidenceLabel } from "@/lib/actions/pollution/projection-confidence";
import { findCorridorHistoryForAction, groupActionsByCorridor } from "@/lib/actions/pollution/corridor-history";
import { isActionMapItem } from "../popup/action-popup-content.helpers";
import { resolveMapPlaceStateForItem } from "../filters/actions-map-display-state";
import { resolveActionPollutionScore } from "../scores/pollution-score-scope";
import {
  resolveActionMapGeometryViewModel,
  type ActionMapGeometryViewModel,
} from "./actions-map-geometry.utils";
import {
  resolveGeometryRenderStyle,
  resolvePolylineDirectionMarkers,
  resolvePolylineEndpointMarkers,
} from "./actions-map-geometry-render";
import {
  fitActionGeometryBounds,
  resolvePointColor,
  resolvePointPollutionScore,
  resolveShapeDisplayColor,
  resolveShapePollutionCategory,
  type ShapeBasemapMode,
} from "./map-layers.shared";
import type { GeometryTooltipReading } from "./map-geometry-tooltip-content";
import { ACTION_COLOR_REASON_LABELS, resolveActionColorReason } from "@/components/actions/map-marker-categories";

type ScoreModelInput = {
  item: ActionMapItem;
  geometry: ActionMapGeometryViewModel;
  currentPlaceStateViews: readonly CurrentPlaceStateViews[];
  displayMode: CurrentPlaceStateMode;
  scoreScope: PollutionScoreScope;
  scoreMethod: PollutionScoreDisplayMethod;
  basemapMode: ShapeBasemapMode;
  references?: PollutionScoreReferences | null;
  referencesLoading: boolean;
  now: Date;
};

type ActionTooltipDisplayContext = {
  item: ActionMapItem;
  displayMode: CurrentPlaceStateMode;
  scoreMethod: PollutionScoreDisplayMethod;
  isGlobal: boolean;
  currentPlaceState: CurrentPlaceState | null;
  departmentActionScore: ReturnType<typeof resolveActionPollutionScore> | null;
  actionProjection: ReturnType<typeof presentActionPollutionProjection> | null;
  globalActionScore: ReturnType<typeof resolveActionPollutionScore>;
};

function resolveActionTooltipDisplay(input: ActionTooltipDisplayContext) {
  return {
    displayedScore: resolveDisplayedActionScore(input),
    displayedScoreKind: resolveDisplayedScoreKind(input),
    displayedStateLabel: resolveDisplayedStateLabel(input),
    displaySource: resolveDisplayedSource(input),
  };
}

function resolveDisplayedActionScore(input: ActionTooltipDisplayContext) {
  if (!input.isGlobal) return input.departmentActionScore?.score;
  return input.globalActionScore.score;
}

function resolveDisplayedScoreKind(input: ActionTooltipDisplayContext) {
  if (!input.isGlobal) return input.departmentActionScore?.score === null ? "unavailable" : "measured";
  if (input.scoreMethod !== "maximum" || input.displayMode !== "projected_today") return "measured";
  return input.currentPlaceState?.scoreKind ?? "projected";
}

function resolveDisplayedStateLabel(input: ActionTooltipDisplayContext) {
  if (!input.isGlobal) return input.departmentActionScore?.score === null ? "Comparaison départementale indisponible" : "Score relatif départemental";
  if (input.scoreMethod !== "maximum" || input.displayMode !== "projected_today") return "Score de pollution le jour de l’action";
  return input.currentPlaceState?.stateLabel ?? "Score projeté aujourd’hui";
}

function resolveDisplayedSource(input: ActionTooltipDisplayContext) {
  if (!input.isGlobal) return undefined;
  if (input.scoreMethod !== "maximum" || input.displayMode !== "projected_today") return "historical";
  return input.currentPlaceState?.source ?? "projected";
}

function resolveActionTooltipReading({
  item,
  displayMode,
  scoreScope,
  scoreMethod,
  currentPlaceState,
  globalActionScore,
  departmentActionScore,
  actionProjection,
  references,
  referencesLoading,
}: {
  item: ActionMapItem;
  displayMode: CurrentPlaceStateMode;
  scoreScope: PollutionScoreScope;
  scoreMethod: PollutionScoreDisplayMethod;
  currentPlaceState: CurrentPlaceState | null;
  globalActionScore: ReturnType<typeof resolveActionPollutionScore> | null;
  departmentActionScore: ReturnType<typeof resolveActionPollutionScore> | null;
  actionProjection: ReturnType<typeof presentActionPollutionProjection> | null;
  references?: PollutionScoreReferences | null;
  referencesLoading: boolean;
}): GeometryTooltipReading | undefined {
  if (!isActionMapItem(item) || !globalActionScore) {
    return undefined;
  }
  const isGlobal = scoreScope === "global";
  const display = resolveActionTooltipDisplay({
    item,
    displayMode,
    scoreMethod,
    isGlobal,
    currentPlaceState,
    departmentActionScore,
    actionProjection,
    globalActionScore,
  });
  const colorReason = resolveActionColorReason(item, references, {
    scoreScope,
    scoreMethod,
    displayMode,
    currentPlaceState,
    referencesLoading,
  });
  const projectionFields = resolveProjectionFields(actionProjection, globalActionScore);
  return {
    scoreScope,
    historicalScore: globalActionScore.historicalScore ?? 0,
    ...projectionFields,
    displayMode: isGlobal ? displayMode : undefined,
    ...display,
    ...(colorReason ? {
      displayedScoreKind: colorReason === "loading" ? "loading" as const : "unavailable" as const,
      displayedStateLabel: ACTION_COLOR_REASON_LABELS[colorReason],
    } : {}),
    displayedDate: currentPlaceState?.date ?? mapItemObservedAt(item) ?? undefined,
    globalScore: globalActionScore.historicalScore,
    globalWasteScore: globalActionScore.wasteScore,
    globalButtsScore: globalActionScore.buttsScore,
    departmentScore: departmentActionScore?.score,
    departmentWasteScore: departmentActionScore?.wasteScore,
    departmentButtsScore: departmentActionScore?.buttsScore,
    departmentName: item.contract?.location.departmentName ?? null,
    departmentUnavailable: departmentActionScore?.score === null,
    departmentAvailability: departmentActionScore?.availability,
  };
}

function resolveProjectionFields(
  actionProjection: ReturnType<typeof presentActionPollutionProjection> | null,
  globalActionScore: ReturnType<typeof resolveActionPollutionScore>,
) {
  return {
    projectedScore: actionProjection?.projectedPollutionScore ?? globalActionScore.score ?? 0,
    elapsedDays: actionProjection?.elapsedDays ?? 0,
    isEstimate: actionProjection?.isEstimate ?? false,
    projectionConfidenceLabel: actionProjection
      ? formatProjectionConfidenceLabel(actionProjection.projectionConfidence.level)
      : "",
  };
}

export function resolveShapeLayerScoreModel(input: ScoreModelInput) {
  const {
    item,
    geometry,
    currentPlaceStateViews,
    displayMode,
    scoreScope,
    scoreMethod,
    basemapMode,
    references,
    referencesLoading,
    now,
  } = input;
  const currentPlaceState = resolveMapPlaceStateForItem(currentPlaceStateViews, item, displayMode);
  const color = resolvePointColor(item, references, now, displayMode, currentPlaceState, scoreScope, referencesLoading && !references, scoreMethod);
  const pollutionCategory = resolveShapePollutionCategory(resolvePointPollutionScore(item, references, now, displayMode, currentPlaceState, scoreScope, scoreMethod));
  const displayColor = resolveShapeDisplayColor({ pollutionCategory, baseColor: color, basemapMode });
  const globalActionScore = isActionMapItem(item)
    ? resolveActionPollutionScore(item, references, { scope: "global", now, displayMode, currentPlaceState, method: scoreMethod })
    : null;
  const departmentActionScore = isActionMapItem(item)
    ? resolveActionPollutionScore(item, references, { scope: "department", method: scoreMethod })
    : null;
  const observedAt = mapItemObservedAt(item);
  const actionProjection = isActionMapItem(item) && observedAt && scoreScope === "global" && globalActionScore?.historicalScore != null
    ? presentActionPollutionProjection(globalActionScore.historicalScore, observedAt, now, {
        postActionScore: mapItemPostActionPollutionScore(item),
        geometryConfidence: geometry.confidence,
        sourceCompleteness: "partial",
      })
    : null;
  return {
    currentPlaceState,
    color,
    pollutionCategory,
    displayColor,
    actionTooltipReading: resolveActionTooltipReading({
      item,
      displayMode,
      scoreMethod,
      scoreScope,
      currentPlaceState,
      globalActionScore,
      departmentActionScore,
      actionProjection,
      references,
      referencesLoading: referencesLoading && !references,
    }),
  };
}

type GeometryModelInput = {
  item: ActionMapItem;
  geometry: ActionMapGeometryViewModel;
  selectedActionId: string | null;
  hoveredActionId: string | null;
  actionItemsById: Map<string, ActionMapItem>;
  corridorHistories: ReturnType<typeof groupActionsByCorridor>;
  map: Parameters<typeof fitActionGeometryBounds>[0];
  currentPlaceStateViews: readonly CurrentPlaceStateViews[];
  displayMode: CurrentPlaceStateMode;
  scoreScope: PollutionScoreScope;
  scoreMethod: PollutionScoreDisplayMethod;
  references?: PollutionScoreReferences | null;
  referencesLoading: boolean;
  now: Date;
};

export function resolveShapeLayerFitPositions(
  geometry: Pick<ActionMapGeometryViewModel, "positions" | "multiLinePositions">,
): [number, number][] {
  return geometry.positions.length > 1
    ? geometry.positions
    : geometry.multiLinePositions.flat();
}

export function resolveShapeLayerGeometryModel(input: GeometryModelInput) {
  const {
    item,
    geometry,
    selectedActionId,
    hoveredActionId,
    actionItemsById,
    corridorHistories,
    map,
    currentPlaceStateViews,
    displayMode,
    scoreScope,
    scoreMethod,
    references,
    referencesLoading,
    now,
  } = input;
  const isSelected = selectedActionId === item.id;
  const isHovered = hoveredActionId === item.id;
  const corridorHistory = isActionMapItem(item) ? findCorridorHistoryForAction(corridorHistories, item.id) : null;
  const corridorItems = corridorHistory && corridorHistory.actions.length >= 2
    ? corridorHistory.actions.map((action) => actionItemsById.get(action.id)).filter((candidate): candidate is ActionMapItem => Boolean(candidate))
    : undefined;
  const fitPositions = resolveShapeLayerFitPositions(geometry);
  const onViewGeometry = isActionMapItem(item) && fitPositions.length > 1
    ? () => fitActionGeometryBounds(map, fitPositions)
    : undefined;
  const onViewGeometryForItem = (targetItem: ActionMapItem) => {
    const targetGeometry = resolveActionMapGeometryViewModel(targetItem);
    const targetPositions = resolveShapeLayerFitPositions(targetGeometry);
    if (targetPositions.length > 1) fitActionGeometryBounds(map, targetPositions);
  };
  const resolveCurrentPlaceStateForItem = (targetItem: ActionMapItem) => resolveMapPlaceStateForItem(currentPlaceStateViews, targetItem, displayMode);
  const resolveColorForItem = (targetItem: ActionMapItem) =>
    resolvePointColor(
      targetItem,
      references,
      now,
      displayMode,
      resolveCurrentPlaceStateForItem(targetItem),
      scoreScope,
      referencesLoading && !references,
      scoreMethod,
    );
  return {
    coords: mapItemCoordinates(item),
    renderStyle: resolveGeometryRenderStyle(geometry),
    isSelected,
    corridorItems,
    corridorHistory: corridorHistory ?? undefined,
    onViewGeometry,
    onViewGeometryForItem,
    resolveCurrentPlaceStateForItem,
    resolveColorForItem,
    endpointMarkers: geometry.kind === "polyline" && (isSelected || isHovered) ? resolvePolylineEndpointMarkers(geometry) : null,
    directionMarkers: geometry.kind === "polyline" && isSelected ? resolvePolylineDirectionMarkers(geometry.positions) : [],
  };
}
