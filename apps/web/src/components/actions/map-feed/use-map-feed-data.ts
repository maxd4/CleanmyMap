import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import { fetchMapActions } from "@/lib/actions/http";
import type {
  ActionImpactLevel,
  ActionMapResponse,
  ActionRecordType,
  ActionStatus,
} from "@/lib/actions/types";
import { buildDateFloor } from "@/lib/pilotage/overview.utils";
import { swrRecentViewOptions } from "@/lib/swr-config";
import {
  isVisibleWithCategoryFilter,
  type MarkerCategory,
} from "@/components/actions/map-marker-categories";
import { sumActionImpactKpis } from "@/lib/actions/impact-calculators";
import { formatMapFreshnessLabel } from "../actions-map-freshness.utils";
import {
  matchesZoneQuery,
  matchesContextFilter,
  matchesPloggingFilter,
  uniqueActionMapItems,
  normalizeZoneQuery,
  type ActionsMapDateScope,
} from "@/components/actions/map/filters/actions-map-filters.utils";
import type { MapViewportState } from "@/lib/geo/map-viewport";
import { useActionPollutionScoreReferences } from "@/components/actions/map/scores/action-pollution-score-references-context";
import type { PollutionScoreScope } from "@/lib/actions/pollution/pollution-score";
import type { CurrentPlaceStateMode } from "@/lib/actions/pollution/current-place-state";
import { DEFAULT_POLLUTION_SCORE_DISPLAY_METHOD, type PollutionScoreDisplayMethod } from "@/components/actions/map/scores/pollution-score-scope";
import type { RepollutionDatasetCompleteness } from "@/lib/actions/pollution/local-repollution-calibration";
import type { ActionContextFilter } from "@/lib/actions/action-context";

const MAP_FEED_SETTLE_MS = 180;
const VIEWPORT_KEY_PRECISION = 100_000;

export function normalizeMapFeedViewport(
  viewport: MapViewportState | null | undefined,
): MapViewportState | null {
  if (!viewport) return null;
  const floor = (value: number) => Math.floor(value * VIEWPORT_KEY_PRECISION) / VIEWPORT_KEY_PRECISION;
  const ceil = (value: number) => Math.ceil(value * VIEWPORT_KEY_PRECISION) / VIEWPORT_KEY_PRECISION;
  const round = (value: number) => Math.round(value * 10) / 10;
  return {
    center: [round(viewport.center[0]), round(viewport.center[1])],
    zoom: round(viewport.zoom),
    bounds: {
      south: floor(viewport.bounds.south),
      west: floor(viewport.bounds.west),
      north: ceil(viewport.bounds.north),
      east: ceil(viewport.bounds.east),
    },
  };
}

type MapFeedRequest = {
  limit: number;
  floorDate: string | null;
  types: ActionRecordType[] | "all";
  status: ActionStatus | "all";
  impact: ActionImpactLevel | "all";
  contextFilter: ActionContextFilter;
  qualityMin: number;
  viewport: MapViewportState | null;
};

function serializeMapFeedRequest(request: MapFeedRequest): string {
  return JSON.stringify({
    limit: request.limit,
    floorDate: request.floorDate,
    types: request.types === "all" ? "all" : [...new Set(request.types)].sort(),
    status: request.status,
    impact: request.impact,
    contextFilter: request.contextFilter,
    qualityMin: request.qualityMin,
    viewport: request.viewport
      ? [
          request.viewport.bounds.south,
          request.viewport.bounds.west,
          request.viewport.bounds.north,
          request.viewport.bounds.east,
          request.viewport.zoom,
        ]
      : null,
  });
}

function resolveMapSourceCompleteness(
  data: Pick<ActionMapResponse, "partialSource" | "isTruncated"> | undefined,
): RepollutionDatasetCompleteness {
  return data?.partialSource || data?.isTruncated ? "partial" : "complete";
}

type UseMapFeedDataParams = {
  types: ActionRecordType[] | "all";
  days: number;
  dateScope: ActionsMapDateScope;
  statusFilter: ActionStatus | "all";
  impactFilter: ActionImpactLevel | "all";
  qualityMin: number;
  zoneQuery?: string;
  contextFilter: ActionContextFilter;
  ploggingOnly?: boolean;
  visibleCategories: Record<MarkerCategory, boolean>;
  limit?: number;
  viewport?: MapViewportState | null;
  enabled?: boolean;
  scoreScope?: PollutionScoreScope;
  displayMode?: CurrentPlaceStateMode;
  scoreMethod?: PollutionScoreDisplayMethod;
};

export function useMapFeedData({
  types,
  days,
  dateScope,
  statusFilter,
  impactFilter,
  qualityMin,
  zoneQuery,
  contextFilter,
  ploggingOnly = false,
  visibleCategories,
  limit = 120,
  viewport = null,
  enabled = true,
  scoreScope = "global",
  displayMode = "observed",
  scoreMethod = DEFAULT_POLLUTION_SCORE_DISPLAY_METHOD,
}: UseMapFeedDataParams) {
  const { references: pollutionScoreReferences, isLoading: pollutionReferencesLoading } = useActionPollutionScoreReferences();
  const referencesLoading = pollutionReferencesLoading && !pollutionScoreReferences;
  const normalizedZoneQuery = useMemo(
    () => normalizeZoneQuery(zoneQuery),
    [zoneQuery],
  );

  const request = useMemo<MapFeedRequest>(() => ({
    limit,
    floorDate: dateScope === "all_time" ? null : buildDateFloor(days),
    types,
    status: statusFilter,
    impact: impactFilter,
    contextFilter,
    qualityMin,
    viewport: normalizeMapFeedViewport(viewport),
  }), [contextFilter, dateScope, days, impactFilter, limit, qualityMin, statusFilter, types, viewport]);
  const requestSignature = useMemo(() => serializeMapFeedRequest(request), [request]);
  const [settledRequest, setSettledRequest] = useState(request);
  const settledSignature = useMemo(() => serializeMapFeedRequest(settledRequest), [settledRequest]);
  const isRequestSettling = requestSignature !== settledSignature;

  useEffect(() => {
    if (!isRequestSettling) return;
    const timer = setTimeout(() => setSettledRequest(request), MAP_FEED_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [isRequestSettling, request, requestSignature]);

  const swrKey = useMemo(
    () => enabled && !isRequestSettling ? ["actions-map", settledSignature] : null,
    [enabled, isRequestSettling, settledSignature],
  );

  const [lastRefreshedAt, setLastRefreshedAt] = useState<number | null>(null);

  const { data, error, isLoading: swrIsLoading, isValidating, mutate: reload } = useSWR<Awaited<ReturnType<typeof fetchMapActions>>, unknown>(
    swrKey,
    () => fetchMapActions({
      status: settledRequest.status,
      floorDate: settledRequest.floorDate,
      impact: settledRequest.impact === "all" ? undefined : settledRequest.impact,
      contextFilter: settledRequest.contextFilter,
      qualityMin: settledRequest.qualityMin > 0 ? settledRequest.qualityMin : undefined,
      limit: settledRequest.limit,
      types: settledRequest.types,
      viewport: settledRequest.viewport,
    }),
    {
      ...swrRecentViewOptions,
      keepPreviousData: false,
      onSuccess: () => {
        setLastRefreshedAt(Date.now());
      },
    },
  );

  const isLoading = enabled ? isRequestSettling || swrIsLoading : false;
  const currentData = isRequestSettling ? undefined : data;

  const allItems = useMemo(() => uniqueActionMapItems(currentData?.items ?? []), [currentData?.items]);

  const items = useMemo(
    () =>
      allItems.filter(
        (item) =>
          isVisibleWithCategoryFilter(
            item,
            visibleCategories,
            pollutionScoreReferences,
            { scoreScope, displayMode, scoreMethod, referencesLoading },
          ) &&
          matchesZoneQuery(item, normalizedZoneQuery) &&
          matchesContextFilter(item, contextFilter) &&
          matchesPloggingFilter(item, ploggingOnly),
      ),
    [
      allItems,
      displayMode,
      scoreMethod,
      normalizedZoneQuery,
      pollutionScoreReferences,
      referencesLoading,
      scoreScope,
      contextFilter,
      ploggingOnly,
      visibleCategories,
    ],
  );

  const summary = useMemo(() => {
    const totals = sumActionImpactKpis(
      items.map(
        (item) =>
          item.contract ?? {
            metadata: {
              wasteKg: item.waste_kg,
              cigaretteButts: item.cigarette_butts,
              volunteersCount: item.volunteers_count,
              wasteBreakdown: item.waste_breakdown,
            },
          },
      ),
    );
    return {
      totalKg: totals.wasteKg,
      totalButts: totals.butts,
      wasteKnownActions: totals.wasteKnownActions,
      wasteCoverageRate: totals.wasteCoverageRate,
    };
  }, [items]);

  const failedSources = currentData?.sourceHealth?.failedSources ?? [];
  const partialSourcesLabel = failedSources.length > 0 ? failedSources.join(", ") : "inconnues";

  const freshnessLabel = useMemo(
    () => formatMapFreshnessLabel(lastRefreshedAt),
    [lastRefreshedAt],
  );

  return {
    data: currentData,
    allItems,
    items,
    summary,
    error: isRequestSettling ? undefined : error,
    isLoading,
    isValidating: isRequestSettling || isValidating,
    reload,
    freshnessLabel,
    partialSourcesLabel,
    hasPartialSource: currentData?.partialSource ?? false,
    isTruncated: currentData?.isTruncated ?? false,
    sourceCompleteness: resolveMapSourceCompleteness(currentData),
  };
}

export type MapFeedDataState = ReturnType<typeof useMapFeedData>;
