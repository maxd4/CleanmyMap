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
  | "department_unavailable"
  | "department_insufficient_data";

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
  departmentRelativeScore: number | null;
  availability: ActionPollutionScoreAvailability;
  source: PollutionScoreScope;
};

export const POLLUTION_SCORE_UNAVAILABLE_COLOR = "#94a3b8";

function resolveDepartmentCode(item: ActionMapItem): string | null {
  const value = item.contract?.location.departmentCode;
  return typeof value === "string" && value.trim().length > 0
    ? value.trim().toUpperCase()
    : null;
}

function unavailableDepartmentScore(): ScopedActionPollutionScore {
  return {
    score: null,
    historicalScore: null,
    wasteScore: null,
    buttsScore: null,
    departmentRelativeScore: null,
    availability: "department_unavailable",
    source: "department",
  };
}

function insufficientDepartmentScore(): ScopedActionPollutionScore {
  return {
    score: null,
    historicalScore: null,
    wasteScore: null,
    buttsScore: null,
    departmentRelativeScore: null,
    availability: "department_insufficient_data",
    source: "department",
  };
}

function unavailableGlobalScore(): ScopedActionPollutionScore {
  return {
    score: null,
    historicalScore: null,
    wasteScore: null,
    buttsScore: null,
    departmentRelativeScore: null,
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
  const score = mayProject
    ? currentPlaceState?.score ?? presentActionPollutionProjection(
          historicalDisplayScore,
          mapItemObservedAt(item) ?? item.contract?.dates.observedAt ?? "",
          now,
          { postActionScore: mapItemPostActionPollutionScore(item) },
        ).projectedPollutionScore
    : historicalDisplayScore;

  return {
    score,
    historicalScore,
    wasteScore: scores.wasteScore,
    buttsScore: scores.buttsScore,
    departmentRelativeScore: null,
    availability: "available",
    source: "global",
  };
}

function resolveDepartmentActionScore(
  item: ActionMapItem,
  references: PollutionScoreReferences | null | undefined,
  method: PollutionScoreDisplayMethod,
): ScopedActionPollutionScore {
  const departmentCode = resolveDepartmentCode(item);
  const departmentReference = departmentCode
    ? references?.departmentReferences?.[departmentCode]
    : undefined;

  if (!departmentReference) {
    return unavailableDepartmentScore();
  }

  if (
    !Number.isFinite(departmentReference.eligibleActionCount) ||
    departmentReference.eligibleActionCount < 2
  ) {
    return insufficientDepartmentScore();
  }

  const departmentScoringReference = {
    ...departmentReference,
    wastePerVolunteer:
      departmentReference.wasteSourceCount >= 2
        ? departmentReference.wastePerVolunteer
        : null,
    buttsPerVolunteer:
      departmentReference.buttsSourceCount >= 2
        ? departmentReference.buttsPerVolunteer
        : null,
  };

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
    departmentScoringReference,
  );
  const departmentRelativeScore = resolveHistoricalScoreByMethod(method, scores);
  if (departmentRelativeScore === null) {
    return unavailableDepartmentScore();
  }

  return {
    score: departmentRelativeScore,
    // Relative departmental values never become temporal model input.
    historicalScore: null,
    wasteScore: scores.wasteScore,
    buttsScore: scores.buttsScore,
    departmentRelativeScore,
    availability: "available",
    source: "department",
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
    return options.scope === "department"
      ? unavailableDepartmentScore()
      : resolveGlobalActionScore(
          item,
          references,
          options.now ?? new Date(),
          options.displayMode ?? "observed",
          options.currentPlaceState ?? null,
          method,
        );
  }

  if (options.scope === "department") {
    return resolveDepartmentActionScore(item, references, method);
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
