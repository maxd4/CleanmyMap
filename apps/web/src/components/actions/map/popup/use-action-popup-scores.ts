"use client";

import { useMemo } from "react";
import {
  computePollutionScores,
  computePollutionScoresRelativeToReferences,
  type PollutionScoreScope,
} from "@/lib/actions/pollution/pollution-score";
import type { ActionMapItem } from "@/lib/actions/types";
import { mapItemType } from "@/lib/actions/data-contract";
import type {
  CurrentPlaceState,
  CurrentPlaceStateMode,
} from "@/lib/actions/pollution/current-place-state";
import {
  DEFAULT_POLLUTION_SCORE_DISPLAY_METHOD,
  resolveActionPollutionScore,
  type PollutionScoreDisplayMethod,
  type ScopedActionPollutionScore,
} from "../scores/pollution-score-scope";
import { getScoreReading, type ScoreReading } from "./action-popup-content.helpers";
import { useActionPollutionScoreReferences } from "../scores/action-pollution-score-references-context";
import { ACTION_COLOR_REASON_LABELS, resolveActionColorReason } from "@/components/actions/map-marker-categories";

type UseActionPopupScoresParams = {
  item: ActionMapItem;
  hasPollution: boolean;
  wasteKg: number;
  cigaretteButts: number;
  volunteersCount: number | null;
  scoreScope?: PollutionScoreScope;
  displayMode?: CurrentPlaceStateMode;
  scoreMethod?: PollutionScoreDisplayMethod;
  currentPlaceState?: CurrentPlaceState | null;
};

type UseActionPopupScoresResult = {
  score: number;
  historicalScore: number | null;
  wasteScore: number;
  buttsScore: number;
  scoreReading: ScoreReading;
  scoreLoading: boolean;
  scoreSourceLabel: string;
  scoreUnavailable: boolean;
  scoreUnavailableReason: string | null;
  globalScore: ScopedActionPollutionScore | null;
  departmentScore: ScopedActionPollutionScore | null;
};

export function useActionPopupScores({
  item,
  hasPollution,
  wasteKg,
  cigaretteButts,
  volunteersCount,
  scoreScope = "global",
  displayMode = "observed",
  scoreMethod = DEFAULT_POLLUTION_SCORE_DISPLAY_METHOD,
  currentPlaceState = null,
}: UseActionPopupScoresParams): UseActionPopupScoresResult {
  const { references, isLoading, error } = useActionPollutionScoreReferences();

  const fallbackScores = useMemo(
    () =>
      computePollutionScores({
        wasteKg,
        cigaretteButts,
      }),
    [cigaretteButts, wasteKg],
  );

  const pollutionScores = useMemo(() => {
    if (!hasPollution) {
      return fallbackScores;
    }

    return computePollutionScoresRelativeToReferences(
      {
        wasteKg,
        cigaretteButts,
        volunteersCount,
        durationMinutes: item.contract?.metadata.durationMinutes ?? item.duration_minutes,
        actionType: mapItemType(item),
        status: item.status,
        actionPhase: item.contract?.metadata.actionPhase,
      },
      references?.global,
    );
  }, [
    hasPollution,
    fallbackScores,
    item,
    references,
    volunteersCount,
    wasteKg,
    cigaretteButts,
  ]);

  const globalActionScore = useMemo(
    () =>
      mapItemType(item) === "action"
        ? resolveActionPollutionScore(item, references, {
            scope: "global",
            displayMode,
            currentPlaceState,
            method: scoreMethod,
          })
        : null,
    [currentPlaceState, displayMode, item, references, scoreMethod],
  );
  const departmentActionScore = useMemo(
    () =>
      mapItemType(item) === "action"
        ? resolveActionPollutionScore(item, references, {
            scope: "department",
            displayMode,
            currentPlaceState,
            method: scoreMethod,
          })
        : null,
    [currentPlaceState, displayMode, item, references, scoreMethod],
  );
  const scopedActionScore = scoreScope === "department"
    ? departmentActionScore
    : globalActionScore;
  const isAction = mapItemType(item) === "action";
  const colorReason = resolveActionColorReason(item, references, {
    scoreScope,
    displayMode,
    scoreMethod,
    currentPlaceState,
    referencesLoading: isLoading && !references,
  });
  const scoreLoading = colorReason === "loading";
  const isScoreUnavailable = isAction && colorReason !== null && !scoreLoading;
  const scoreValues = resolvePopupScoreValues({
    isAction,
    isScoreUnavailable,
    scoreLoading,
    scopedActionScore,
    pollutionScores,
  });

  return {
    ...scoreValues,
    historicalScore: resolveHistoricalScore({ isScoreUnavailable, scoreScope, scopedActionScore, isAction, pollutionScores }),
    scoreReading: getScoreReading(scoreValues.score),
    scoreLoading,
    scoreSourceLabel: resolveScoreSourceLabel({ hasPollution, scoreLoading, isScoreUnavailable, scoreScope, error }),
    scoreUnavailable: isScoreUnavailable,
    scoreUnavailableReason: colorReason ? ACTION_COLOR_REASON_LABELS[colorReason] : null,
    globalScore: globalActionScore,
    departmentScore: departmentActionScore,
  };
}

type PopupScoreValuesInput = {
  isAction: boolean;
  isScoreUnavailable: boolean;
  scoreLoading: boolean;
  scopedActionScore: ScopedActionPollutionScore | null;
  pollutionScores: ReturnType<typeof computePollutionScores>;
};

function resolvePopupScoreValues(input: PopupScoreValuesInput) {
  const hiddenScore = input.isScoreUnavailable || input.scoreLoading;
  return {
    score: hiddenScore ? 0 : input.scopedActionScore?.score ?? (input.isAction ? 0 : input.pollutionScores.severityScore) ?? 0,
    wasteScore: hiddenScore ? 0 : input.scopedActionScore?.wasteScore ?? (input.isAction ? 0 : input.pollutionScores.wasteScore) ?? 0,
    buttsScore: hiddenScore ? 0 : input.scopedActionScore?.buttsScore ?? (input.isAction ? 0 : input.pollutionScores.buttsScore) ?? 0,
  };
}

function resolveHistoricalScore({ isScoreUnavailable, scoreScope, scopedActionScore, isAction, pollutionScores }: {
  isScoreUnavailable: boolean;
  scoreScope: PollutionScoreScope;
  scopedActionScore: ScopedActionPollutionScore | null;
  isAction: boolean;
  pollutionScores: ReturnType<typeof computePollutionScores>;
}) {
  if (isScoreUnavailable || scoreScope === "department") return null;
  return scopedActionScore?.historicalScore ?? (isAction ? null : pollutionScores.severityScore);
}

function resolveScoreSourceLabel({ hasPollution, scoreLoading, isScoreUnavailable, scoreScope, error }: {
  hasPollution: boolean;
  scoreLoading: boolean;
  isScoreUnavailable: boolean;
  scoreScope: PollutionScoreScope;
  error: unknown;
}) {
  if (!hasPollution) return "Aucun calcul nécessaire";
  if (scoreLoading) return "Chargement de la référence globale";
  if (isScoreUnavailable) return scoreScope === "department" ? "Score départemental indisponible" : "Score global indisponible";
  return error ? "Référence locale" : "Référence terrain";
}
