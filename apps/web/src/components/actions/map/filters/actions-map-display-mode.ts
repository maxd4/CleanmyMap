import type { CurrentPlaceStateMode } from "@/lib/actions/pollution/current-place-state";
import type { PollutionScoreScope } from "@/lib/actions/pollution/pollution-score";
import type { PollutionScoreDisplayMethod } from "../scores/pollution-score-scope";

export const ACTIONS_MAP_DISPLAY_MODE_OPTIONS: readonly {
  value: CurrentPlaceStateMode;
  label: { fr: string; en: string };
}[] = [
  { value: "observed", label: { fr: "Score de pollution le jour de l’action", en: "Pollution score on the action day" } },
  { value: "projected_today", label: { fr: "Score projeté aujourd’hui", en: "Projected score today" } },
];

export const ACTIONS_MAP_SCORE_METHODS: readonly {
  value: PollutionScoreDisplayMethod;
  label: { fr: string; en: string };
}[] = [
  { value: "maximum", label: { fr: "Maximum", en: "Maximum" } },
  { value: "average", label: { fr: "Moyenne", en: "Average" } },
  { value: "butts", label: { fr: "Mégots", en: "Cigarette butts" } },
  { value: "waste", label: { fr: "Déchets", en: "Waste" } },
];

export function isMapProjectionAvailable(
  scoreScope: PollutionScoreScope,
  scoreMethod: PollutionScoreDisplayMethod,
): boolean {
  return scoreScope === "global" && scoreMethod === "maximum";
}
