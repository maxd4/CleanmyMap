import { IMPACT_PROXY_CONFIG } from "@/lib/gamification/progression/impact-proxy-config";
import type { ActionCollectionBalance } from "./action-collection-balance";

export type PostActionImpactMetric = {
  id: "co2" | "water" | "surface";
  label: string;
  value: number | null;
  unit: string;
  method: string;
  confidence: number;
};

type BuildPostActionImpactMetricsInput = {
  wasteKg: number | null;
  cigaretteButts: number | null;
  durationMinutes: number | null;
  operationalVolunteerUnits: number | null;
  qualityScore: number;
  collectionBalance?: ActionCollectionBalance | null;
};

export function roundPostActionImpactValue(value: number, digits = 1): number {
  const factor = 10 ** digits;
  const scaled = value * factor;
  return Number.isFinite(scaled) ? Math.round(scaled) / factor : value;
}

function finiteRoundedOrNull(value: number, digits = 1): number | null {
  if (!Number.isFinite(value)) {
    return null;
  }

  const rounded = roundPostActionImpactValue(value, digits);
  return Number.isFinite(rounded) ? rounded : null;
}

function finiteNonNegativeOrNull(value: number | null): number | null {
  return value !== null && Number.isFinite(value) && value >= 0 ? value : null;
}

export function buildPostActionImpactMetrics({
  wasteKg,
  cigaretteButts,
  durationMinutes,
  operationalVolunteerUnits,
  qualityScore,
  collectionBalance,
}: BuildPostActionImpactMetricsInput): PostActionImpactMetric[] {
  const factors = IMPACT_PROXY_CONFIG.factors;
  const normalizedWasteKg = finiteNonNegativeOrNull(wasteKg);
  const normalizedCigaretteButts = finiteNonNegativeOrNull(cigaretteButts);
  const normalizedDurationMinutes = finiteNonNegativeOrNull(durationMinutes);
  const normalizedOperationalVolunteerUnits = finiteNonNegativeOrNull(
    operationalVolunteerUnits,
  );

  return [
    {
      id: "co2",
      label: collectionBalance ? "Bénéfice climatique potentiel" : "Estimation historique CO₂e",
      value:
        collectionBalance
          ? collectionBalance.climate.totalKgCo2e === null ? null : finiteRoundedOrNull(collectionBalance.climate.totalKgCo2e)
          : normalizedWasteKg === null
          ? null
          : finiteRoundedOrNull(normalizedWasteKg * factors.co2KgPerWasteKg),
      unit: "kg CO₂e",
      method: collectionBalance ? "Substitution potentielle conditionnelle, par matière incorporée" : `Proxy historique ${IMPACT_PROXY_CONFIG.version} · déchets enregistrés × ${factors.co2KgPerWasteKg} kg CO₂e/kg`,
      confidence: qualityScore,
    },
    {
      id: "water",
      label: "Équivalence de risque hydrique",
      value:
        collectionBalance ? collectionBalance.waterRisk.liters : normalizedCigaretteButts === null
          ? null
          : finiteRoundedOrNull(
              normalizedCigaretteButts * factors.waterLitersPerCigaretteButt,
              0,
            ),
      unit: "L",
      method: collectionBalance ? "Équivalence pédagogique de risque · 500 L/mégot" : `Proxy ${IMPACT_PROXY_CONFIG.version} · mégots enregistrés × ${factors.waterLitersPerCigaretteButt} L/mégot`,
      confidence: qualityScore,
    },
    {
      id: "surface",
      label: "Surface nettoyée",
      value:
        normalizedWasteKg === null ||
        normalizedDurationMinutes === null ||
        normalizedOperationalVolunteerUnits === null
          ? null
          : finiteRoundedOrNull(
              normalizedWasteKg * factors.surfaceM2PerWasteKg +
                normalizedDurationMinutes * normalizedOperationalVolunteerUnits *
                  factors.surfaceM2PerVolunteerMinute,
            ),
      unit: "m²",
      method: `Proxy ${IMPACT_PROXY_CONFIG.version} · poids + temps bénévole`,
      confidence: qualityScore,
    },
  ];
}
