import type { ActionMapItem } from "@/lib/actions/types";
import {
  computePollutionScoresRelativeToReferences,
  type PollutionScoreReferences,
  type PollutionScoreScope,
} from "@/lib/actions/pollution/pollution-score";
import type {
  CurrentPlaceState,
  CurrentPlaceStateMode,
} from "@/lib/actions/pollution/current-place-state";
import { presentActionPollutionProjection } from "@/lib/actions/pollution/revisit-priority";
import {
  mapItemObservedAt,
  mapItemPostActionPollutionScore,
  mapItemType,
  mapItemWasteKg,
  mapItemCigaretteButts,
  mapItemVolunteersCount,
} from "@/lib/actions/data-contract";

export type ActionPollutionScoreAvailability =
  | "available"
  | "global_unavailable"
  | "region_unavailable";

export type PollutionScoreDisplayMethod = "maximum" | "average" | "butts" | "waste";
export const DEFAULT_POLLUTION_SCORE_DISPLAY_METHOD: PollutionScoreDisplayMethod = "maximum";

function resolveHistoricalScoreByMethod(
  method: PollutionScoreDisplayMethod,
  scores: { wasteScore: number | null; buttsScore: number | null; severityScore: number | null },
): number | null {
  if (method === "maximum") return scores.severityScore;
  if (method === "average") {
    return scores.wasteScore === null || scores.buttsScore === null
      ? null
      : (scores.wasteScore + scores.buttsScore) / 2;
  }
  return method === "butts" ? scores.buttsScore : scores.wasteScore;
}

export type ScopedActionPollutionScore = {
  score: number | null;
  historicalScore: number | null;
  wasteScore: number | null;
  buttsScore: number | null;
  regionRelativeScore: number | null;
  availability: ActionPollutionScoreAvailability;
  source: PollutionScoreScope;
};

export const POLLUTION_SCORE_UNAVAILABLE_COLOR = "#94a3b8";

function resolveRegionCode(item: ActionMapItem): string | null {
  const value = item.contract?.location.regionCode;
  return item.contract?.location.regionCountryCode === "FR" && typeof value === "string" && value.trim().length > 0
    ? value.trim().toUpperCase()
    : null;
}

function unavailableRegionScore(): ScopedActionPollutionScore {
  return {
    score: null,
    historicalScore: null,
    wasteScore: null,
    buttsScore: null,
    regionRelativeScore: null,
    availability: "region_unavailable",
    source: "region",
  };
}

function unavailableGlobalScore(): ScopedActionPollutionScore {
  return {
    score: null,
    historicalScore: null,
    wasteScore: null,
    buttsScore: null,
    regionRelativeScore: null,
    availability: "global_unavailable",
    source: "global",
  };
}

function resolveGlobalActionScore(
  item: ActionMapItem,
  references: PollutionScoreReferences | null | undefined,
  now: string | Date | number,
  displayMode: CurrentPlaceStateMode,
  currentPlaceState: CurrentPlaceState | null,
  method: PollutionScoreDisplayMethod,
): ScopedActionPollutionScore {
  if (!references) {
    return unavailableGlobalScore();
  }

  const scores = computePollutionScoresRelativeToReferences(
    {
      wasteKg: mapItemWasteKg(item),
      cigaretteButts: mapItemCigaretteButts(item),
      volunteersCount: mapItemVolunteersCount(item),
      durationMinutes:
        item.contract?.metadata.durationMinutes ?? item.duration_minutes,
      actionType: mapItemType(item),
      status: item.status,
      actionPhase: item.contract?.metadata.actionPhase,
    },
    references.global,
  );
  const historicalScore = scores.severityScore;
  const historicalDisplayScore = resolveHistoricalScoreByMethod(method, scores);
  if (historicalDisplayScore === null) {
    return unavailableGlobalScore();
  }
  const mayProject = method === "maximum" && displayMode === "projected_today";
  const regionCode = resolveRegionCode(item);
  const regionalReference = regionCode
    ? references.regionalReferences?.[`FR:${regionCode}`]
    : undefined;
  const regionalScores = regionalReference
    ? computePollutionScoresRelativeToReferences({
        wasteKg: mapItemWasteKg(item),
        cigaretteButts: mapItemCigaretteButts(item),
        volunteersCount: mapItemVolunteersCount(item),
        actionType: mapItemType(item),
      }, regionalReference)
    : null;
  const regionalHistoricalScore = regionalScores?.severityScore ?? null;
  const score = mayProject
    ? currentPlaceState?.score ?? (regionalHistoricalScore === null
        ? null
        : presentActionPollutionProjection(
            regionalHistoricalScore,
            mapItemObservedAt(item) ?? item.contract?.dates.observedAt ?? "",
            now,
            { postActionScore: mapItemPostActionPollutionScore(item) },
          ).projectedPollutionScore)
    : historicalDisplayScore;

  return {
    score,
    historicalScore,
    wasteScore: scores.wasteScore,
    buttsScore: scores.buttsScore,
    regionRelativeScore: null,
    availability: mayProject && score === null ? "region_unavailable" : "available",
    source: "global",
  };
}

function resolveRegionActionScore(
  item: ActionMapItem,
  references: PollutionScoreReferences | null | undefined,
  now: string | Date | number,
  displayMode: CurrentPlaceStateMode,
  currentPlaceState: CurrentPlaceState | null,
  method: PollutionScoreDisplayMethod,
): ScopedActionPollutionScore {
  const observedFallback = (): ScopedActionPollutionScore => ({
    score: currentPlaceState?.score ?? null,
    historicalScore: null,
    wasteScore: null,
    buttsScore: null,
    regionRelativeScore: null,
    availability: currentPlaceState?.score === null || currentPlaceState?.score === undefined
      ? "region_unavailable"
      : "available",
    source: "region",
  });
  const regionCode = resolveRegionCode(item);
  const regionReference = regionCode
    ? references?.regionalReferences?.[`FR:${regionCode}`]
    : undefined;

  if (!regionReference) {
    return displayMode === "projected_today" ? observedFallback() : unavailableRegionScore();
  }

  const regionScoringReference = regionReference;

  const scores = computePollutionScoresRelativeToReferences(
    {
      wasteKg: mapItemWasteKg(item),
      cigaretteButts: mapItemCigaretteButts(item),
      volunteersCount: mapItemVolunteersCount(item),
      durationMinutes:
        item.contract?.metadata.durationMinutes ?? item.duration_minutes,
      actionType: mapItemType(item),
      status: item.status,
      actionPhase: item.contract?.metadata.actionPhase,
    },
    regionScoringReference,
  );
  const regionRelativeScore = resolveHistoricalScoreByMethod(method, scores);
  if (regionRelativeScore === null) {
    return displayMode === "projected_today" ? observedFallback() : unavailableRegionScore();
  }
  const mayProject = method === "maximum" && displayMode === "projected_today";
  const score = mayProject
    ? currentPlaceState?.score ?? presentActionPollutionProjection(
        scores.severityScore ?? regionRelativeScore,
        mapItemObservedAt(item) ?? item.contract?.dates.observedAt ?? "",
        now,
        { postActionScore: mapItemPostActionPollutionScore(item) },
      ).projectedPollutionScore
    : regionRelativeScore;

  return {
    score,
    historicalScore: scores.severityScore,
    wasteScore: scores.wasteScore,
    buttsScore: scores.buttsScore,
    regionRelativeScore,
    availability: "available",
    source: "region",
  };
}

export function resolveActionPollutionScore(
  item: ActionMapItem,
  references: PollutionScoreReferences | null | undefined,
  options: {
    scope?: PollutionScoreScope;
    now?: string | Date | number;
    displayMode?: CurrentPlaceStateMode;
    currentPlaceState?: CurrentPlaceState | null;
    method?: PollutionScoreDisplayMethod;
  } = {},
): ScopedActionPollutionScore {
  const method = options.method ?? DEFAULT_POLLUTION_SCORE_DISPLAY_METHOD;
  if (mapItemType(item) !== "action") {
    return options.scope === "region"
      ? unavailableRegionScore()
      : resolveGlobalActionScore(
          item,
          references,
          options.now ?? new Date(),
          options.displayMode ?? "observed",
          options.currentPlaceState ?? null,
          method,
        );
  }

  if (options.scope === "region") {
    return resolveRegionActionScore(
      item,
      references,
      options.now ?? new Date(),
      options.displayMode ?? "observed",
      options.currentPlaceState ?? null,
      method,
    );
  }

  return resolveGlobalActionScore(
    item,
    references,
    options.now ?? new Date(),
    options.displayMode ?? "observed",
    options.currentPlaceState ?? null,
    method,
  );
}
