import { materialFactor, type Input, type MaterialFlow } from "./ai-cleanwalk-goal-solver-v2";
import { resolveCollectionMaterialFactors } from "./collection-science-adapter";

export const RECYCLING_REFERENCE_SOURCE = "https://bo.citeo.com/sites/default/files/2025-09/250827_SC_RA_CITEO_2025_WEB.pdf#page=55";
export const RECYCLING_SORTING_SOURCE = "https://quefairedemesdechets.ademe.fr/reduction-des-dechets/tri-poubelle-jaune/";
export const RECYCLING_REFERENCE_VERSION = "citeo-packaging-2024-v2";
// National observed packaging recycling rates, not street-waste recyclability or solver inputs.
const examples = [
  { material: "ALUMINIUM", category: "metal", fr: "Canettes et barquettes en aluminium identifié", en: "Identified aluminium cans and trays", nationalRate: 40 },
  { material: "STEEL", category: "metal", fr: "Boîtes de conserve en acier identifié", en: "Identified steel food cans", nationalRate: 92 },
  { material: "PLASTIC", category: "plastic", fr: "Bouteilles, flacons, pots et films d’emballage", en: "Plastic bottles, containers, pots and packaging film", nationalRate: 26 },
  { material: "GLASS", category: "glass", fr: "Bouteilles, pots et bocaux en verre intacts", en: "Intact glass bottles and jars", nationalRate: 84 },
] as const;
export type RecyclingCategory = typeof examples[number]["category"];
export type RecyclingSettings = Readonly<Record<RecyclingCategory, { orientation: number | null; admission?: number | null; treatment: number | null; yield: number | null }>>;
function validFraction(value: number | null): value is number {
  return value !== null && Number.isFinite(value) && value >= 0 && value <= 1;
}
function nonNegative(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

/** Illustrative material-level rank only; never assigns a field safety policy or an object-specific LCA factor. */
export function rankRecyclingExamples(settings: RecyclingSettings, enabled: boolean) {
  return examples.map(example => {
    const fractions = settings[example.category];
    const factor = resolveCollectionMaterialFactors(example.material, example.category, true).carbon;
    const admission = fractions.admission === undefined ? 1 : fractions.admission;
    const complete = validFraction(fractions.orientation) && validFraction(admission) && validFraction(fractions.treatment) && validFraction(fractions.yield);
    const flow: MaterialFlow = {
      id: `reference-${example.material}`, material: example.material, share: 1,
      destination: "RECYCLING", collectionAllowed: true,
      admissionFraction: fractions.admission, treatedFraction: fractions.treatment, incorporationYield: fractions.yield,
      carbonPerKgMpr: factor, waterPerKgMpr: null,
    };
    const creditPerRoutedKg = complete ? materialFactor(flow, "carbon") : null;
    const oriented = !enabled ? 0 : validFraction(fractions.orientation) ? fractions.orientation : null;
    const knownCreditPerCollectedKg = oriented === 0 ? 0 : oriented === null || creditPerRoutedKg === null ? null : nonNegative(oriented * creditPerRoutedKg);
    const incorporatedFraction = oriented === 0 ? 0 : oriented === null || !validFraction(admission) || !validFraction(fractions.treatment) || !validFraction(fractions.yield) ? null : oriented * admission * fractions.treatment * fractions.yield;
    return { ...example, factor, orientation: oriented, admission: fractions.admission ?? null,
      treatment: fractions.treatment, incorporatedFraction, knownCreditPerCollectedKg };
  }).sort((a, b) => (b.knownCreditPerCollectedKg ?? -Infinity) - (a.knownCreditPerCollectedKg ?? -Infinity) || a.material.localeCompare(b.material));
}

/** Known recycling credit only, from the exact V2 material flows. Not a second target solver. */
export function projectKnownRecyclingComparison(input: Pick<Input, "materials"> | null, currentTarget: number | null, franceTarget: number | null) {
  if (!input) return null;
  const groups = new Map<string, { share: number; knownCreditPerMixKg: number; unknownRecycling: boolean; hasUnknownRoute: boolean }>();
  for (const flow of input.materials) {
    if (flow.share <= 0) continue;
    const item = groups.get(flow.material) ?? { share: 0, knownCreditPerMixKg: 0, unknownRecycling: false, hasUnknownRoute: false };
    item.share += flow.share;
    if (flow.destination === "RECYCLING") {
      const credit = materialFactor(flow, "carbon");
      if (credit === null) item.unknownRecycling = true;
      else item.knownCreditPerMixKg += flow.share * credit;
    } else if (flow.destination === "UNKNOWN") item.hasUnknownRoute = true;
    groups.set(flow.material, item);
  }
  const rows = [...groups.entries()].map(([material, row]) => ({ material, ...row }));
  const knownRate = rows.reduce((sum, row) => sum + row.knownCreditPerMixKg, 0);
  const hasUnknown = rows.some(row => row.unknownRecycling || row.hasUnknownRoute);
  const massFor = (target: number | null) => {
    const value = nonNegative(target);
    if (value === null) return null;
    if (value === 0) return 0;
    return knownRate > 0 && Number.isFinite(knownRate) ? nonNegative(value / knownRate) : null;
  };
  const currentKg = massFor(currentTarget), franceKg = massFor(franceTarget);
  return {
    knownRate, hasUnknown, currentKg, franceKg,
    rows: rows.map(row => ({ ...row, currentKg: currentKg === null ? null : currentKg * row.share, franceKg: franceKg === null ? null : franceKg * row.share })).sort((a, b) => b.knownCreditPerMixKg - a.knownCreditPerMixKg || a.material.localeCompare(b.material)),
  };
}
