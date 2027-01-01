import type { ActionMapItem } from "@/lib/actions/types";
import { mapItemCigaretteButts, mapItemWasteKg } from "@/lib/actions/data-contract";
import { resolveInfrastructureNeed, resolveItemPollutionScores } from "@/components/actions/map-marker-categories";
import type { PollutionScoreReferences } from "@/lib/actions/pollution/pollution-score";
import { formatScorePercent } from "@/lib/formatters/score";

export function formatNumber(value: number | null, suffix = ""): string {
  return value === null ? "Indisponible" : `${value.toLocaleString("fr-FR")}${suffix}`;
}

export function formatThresholdScore(value: number | null): string {
  return value === null ? "Indisponible" : formatScorePercent(value, 1);
}

export function getInfrastructureReading(
  item: ActionMapItem,
  references?: PollutionScoreReferences | null,
) {
  const wasteKg = mapItemWasteKg(item);
  const butts = mapItemCigaretteButts(item);
  const pollutionScores = resolveItemPollutionScores(item, references);
  const wasteScore = pollutionScores.wasteScore;
  const buttsScore = pollutionScores.buttsScore;
  const need = resolveInfrastructureNeed(item, references);
  const needsBin = need === "bin" || need === "combo";
  const needsAshtray = need === "ashtray" || need === "combo";
  const needLabel =
    need === "combo"
      ? "Bac + cendrier estimés"
      : needsAshtray
        ? "Cendrier estimé"
        : "Bac estimé";
  const priorityLabel = needsBin && needsAshtray ? "Double besoin" : "Seuil atteint";

  return {
    wasteKg,
    butts,
    wasteScore,
    buttsScore,
    needsBin,
    needsAshtray,
    needLabel,
    priorityLabel,
  };
}
