import type { MaterialFlow } from "./ai-cleanwalk-goal-solver-v2";

/** User-requested exploratory scenario, not an observed street-waste statistic. */
export const RESIDUAL_COMPOSITION_REFERENCE = {
  version: "residual-composition-2026.12-v1",
  additionalPercent: 50,
  denominator: "COLLECTED_MASS_EXCLUDING_ADDITIONAL_RESIDUAL_AND_BUTTS",
  qualification: "HYPOTHESIS_PROXY_UNCALIBRATED",
  source: "Hypothèse demandée par le porteur du projet le 11 décembre 2026; non calibrée sur des pesées terrain.",
} as const;

export const RESIDUAL_FLOW_ID = "mixed-residual-extra";
export const RESIDUAL_DESTINATIONS = ["NO_RECYCLING_CREDIT", "UNKNOWN", "INCINERATION_WITH_RECOVERY", "INCINERATION_NO_RECOVERY", "LANDFILL"] as const;
export type ResidualWasteDestination = typeof RESIDUAL_DESTINATIONS[number];

export function residualShareFromAdditionalPercent(percent: number | null): number | null {
  if (percent === null || !Number.isFinite(percent) || percent < 0 || percent > Number.MAX_SAFE_INTEGER) return null;
  const ratio = percent / 100;
  return ratio / (1 + ratio);
}

/** Extend already normalized, safety-qualified V2 flows. The residual is a
 * separate mass stream, not a second application of recycling losses.
 * No BNR factor applies to this stream, regardless of its final treatment.
 */
export function addResidualWasteToComposition(
  materials: readonly MaterialFlow[], additionalPercent: number,
  destination: ResidualWasteDestination, confirmedSafe: boolean,
): MaterialFlow[] {
  const residualShare = residualShareFromAdditionalPercent(additionalPercent);
  if (residualShare === null || !RESIDUAL_DESTINATIONS.includes(destination)) throw new Error("Invalid residual composition");
  if (materials.some(flow => flow.id === RESIDUAL_FLOW_ID || !Number.isFinite(flow.share) || flow.share < 0 || flow.share > 1)
    || Math.abs(materials.reduce((sum, flow) => sum + flow.share, 0) - 1) > 1e-10) throw new Error("Invalid base material composition");
  if (residualShare === 0) return [...materials];
  if (!confirmedSafe) throw new Error("Residual collection requires safety confirmation");
  const baseShare = 1 / (1 + additionalPercent / 100);
  return [
    ...materials.map(flow => ({ ...flow, share: flow.share * baseShare })),
    {
      id: RESIDUAL_FLOW_ID, material: "MIXED_RESIDUAL", share: residualShare,
      destination, collectionAllowed: true, treatedFraction: null,
      incorporationYield: null, carbonPerKgMpr: null, waterPerKgMpr: null, fossilEnergyPerKgMpr: null,
    },
  ];
}
