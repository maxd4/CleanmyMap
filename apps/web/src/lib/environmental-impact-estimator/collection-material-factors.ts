import type { MaterialFlow } from "./ai-cleanwalk-goal-solver-v2";

/** Shared coefficient per collected kg. BNR factors are per incorporated kg. */
export function materialFactor(row: MaterialFlow, metric: "carbon" | "water" | "fossilEnergy"): number | null {
  if (!row.collectionAllowed || row.destination === "UNKNOWN") return null;
  if (row.destination !== "RECYCLING") return metric === "water" ? null : 0;
  const fractions = [row.admissionFraction, row.treatedFraction, row.incorporationYield];
  if (fractions.some(value => value != null && (!Number.isFinite(value) || value < 0 || value > 1))) return null;
  if (row.incorporationYield === 0) return 0;
  const factor = metric === "carbon" ? row.carbonPerKgMpr : metric === "water" ? row.waterPerKgMpr : row.fossilEnergyPerKgMpr;
  const unit = metric === "carbon" ? "kgCO2e/kg_MPR" : metric === "water" ? "L_consumed/kg_MPR" : "kWh_fossil/kg_MPR";
  if (row.incorporationYield === null || !factor || factor.unit !== unit || factor.scope !== "collection_recycling"
    || !Number.isFinite(factor.value) || !factor.id || !factor.version || !factor.source
    || row.admissionFraction === null || (row.admissionFraction !== undefined && row.treatedFraction == null)) return null;
  return (row.admissionFraction ?? 1) * (row.treatedFraction ?? 1) * row.incorporationYield * factor.value;
}

/** Inverse of the same conditional coefficient used by the forward solver. */
export function requiredCollectionKgForCarbon(row: MaterialFlow, targetKgCo2e: number): number | null {
  if (!Number.isFinite(targetKgCo2e) || targetKgCo2e < 0) return null;
  const factor = materialFactor(row, "carbon");
  if (factor === null || factor <= 0) return null;
  const mass = targetKgCo2e / factor;
  return Number.isFinite(mass) ? mass : null;
}
