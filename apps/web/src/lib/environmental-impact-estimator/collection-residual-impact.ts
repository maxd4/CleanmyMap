import { getScientificFactor } from "./scientific-registry";
import { TERRITORIAL_WASTE_REFERENCES } from "./collection-territorial-references";
import { RESIDUAL_FLOW_ID, type ResidualWasteDestination } from "./collection-residual-composition";
import type { Position } from "./ai-cleanwalk-goal-solver-v2";

export const RESIDUAL_IMPACT_VERSION = "residual-impact-2026.12-v1";
const VERSION = "2026.12-v1";
export const SYCTOM_ENERGY_REFERENCE = {
  year: 2024, incineratedTonnes: 1710753, soldSteamMwh: 2425517, soldElectricityMwh: 155251,
  scope: "Three Syctom incineration plants; average exported energy, not marginal production or a litter-specific measurement",
  source: "https://www.syctom-paris.fr/fileadmin/user_upload/RA_Syctom_2024_exe_BD_Pap_VERSION_FINALE.pdf#page=74",
} as const;
export const ECOSYSTEM_SERVICES_REFERENCES = {
  ipbes: "https://www.ipbes.net/news/Media-Release-Global-Assessment",
  ospar: "https://www.ospar.org/documents?v=57930",
  marinePlastic: "https://doi.org/10.1016/j.marpolbul.2019.03.022",
  climateValue: "https://www.strategie-plan.gouv.fr/publications/la-valeur-de-laction-pour-le-climat-une-reference-pour-evaluer-et-agir",
  climateValueEur2023PerTonne: 256, climateValueYear: 2025,
} as const;
function numeric(id: string, unit: "kgCO2e/kg" | "kgCO2e/kWh") {
  const factor = getScientificFactor(id, VERSION);
  if (factor.scope !== "waste_treatment" || factor.unit !== unit || factor.value === null || !Number.isFinite(factor.value) || factor.value < 0) throw new Error("Invalid residual impact factor");
  return factor.value;
}
/** Explicit sensitivity replaces the OMR proxy on the same plastic mass. */
export function collectionDisposalFactor(route: "INCINERATION" | "LANDFILL", plasticSensitivity: boolean): number {
  if (route === "INCINERATION" && plasticSensitivity) {
    const factor = getScientificFactor("oecd-plastic-incineration-direct-2022", "2022.1");
    if (factor.scope !== "waste_treatment" || factor.unit !== "kgCO2e/kg" || factor.value === null || !Number.isFinite(factor.value) || factor.value < 0) throw new Error("Invalid plastic incineration factor");
    return factor.value;
  }
  return numeric(route === "INCINERATION" ? "ademe-omr-incineration-impacts-reference" : "ademe-omr-landfill-impacts-reference", "kgCO2e/kg");
}
function validMass(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= Number.MAX_SAFE_INTEGER;
}
export function residualMassFromPosition(position: Position | null | undefined): number | null {
  if (!position || !validMass(position.wasteKg)) return null;
  const row = position.materials.find(flow => flow.id === RESIDUAL_FLOW_ID);
  return row ? validMass(row.collectedKg) ? row.collectedKg : null : 0;
}
function rate(id: string): number {
  const row = TERRITORIAL_WASTE_REFERENCES.find(ref => ref.id === id);
  if (!row || !Number.isFinite(row.percent) || row.percent < 0 || row.percent > 100) throw new Error("Missing residual destination reference");
  return row.percent / 100;
}
export function projectResidualImpact(massKg: number | null, destination: ResidualWasteDestination) {
  const incFactor = numeric("ademe-omr-incineration-impacts-reference", "kgCO2e/kg");
  const landfillFactor = numeric("ademe-omr-landfill-impacts-reference", "kgCO2e/kg");
  const m = validMass(massKg) ? massKg : null;
  const inc = m === null ? null : m * incFactor;
  const landfill = m === null ? null : m * landfillFactor;
  const parisInc = rate("paris-residual-incineration-2024");
  const parisLandfill = rate("paris-residual-landfill-2024");
  const frInc = rate("fr-residual-incineration-2021") + rate("fr-residual-incineration-no-recovery-2021");
  const frLandfill = rate("fr-residual-landfill-2021");
  const frOther = rate("fr-residual-other-2021");
  if (Math.abs(parisInc + parisLandfill - 1) > 1e-10 || Math.abs(frInc + frLandfill + frOther - 1) > 1e-10) throw new Error("Invalid territorial shares");
  const parisInduced = m === null ? null : m * (parisInc * incFactor + parisLandfill * landfillFactor);
  const franceKnownInduced = m === null ? null : m * (frInc * incFactor + frLandfill * landfillFactor);
  const selectedInduced = m === 0 ? 0 : destination === "LANDFILL" ? landfill : destination === "INCINERATION_WITH_RECOVERY" || destination === "INCINERATION_NO_RECOVERY" ? inc : null;
  // Average exported energy for a hypothetical all-incinerated mass. This is not a forecast of additional sales.
  const heatPerKg = SYCTOM_ENERGY_REFERENCE.soldSteamMwh / SYCTOM_ENERGY_REFERENCE.incineratedTonnes;
  const electricityPerKg = SYCTOM_ENERGY_REFERENCE.soldElectricityMwh / SYCTOM_ENERGY_REFERENCE.incineratedTonnes;
  const heat = m === null ? null : m * heatPerKg;
  const electricity = m === null ? null : m * electricityPerKg;
  const historicHeat = numeric("ademe-historical-heat-substitution-reference", "kgCO2e/kWh");
  const historicElectricity = numeric("ademe-historical-electricity-substitution-reference", "kgCO2e/kWh");
  const historicalGrossSubstitution = heat === null || electricity === null ? null : heat * historicHeat + electricity * historicElectricity;
  return {
    massKg: m, incFactor, landfillFactor, allIncineratedInducedKgCo2e: inc, allLandfilledInducedKgCo2e: landfill,
    inducedDifferenceKgCo2e: m === null ? null : m * (landfillFactor - incFactor), selectedInducedKgCo2e: selectedInduced,
    paris: { incinerationShare: parisInc, landfillShare: parisLandfill, inducedKgCo2e: parisInduced },
    france: { incinerationShare: frInc, landfillShare: frLandfill, otherShare: frOther, knownInducedKgCo2e: franceKnownInduced, totalInducedKgCo2e: m === 0 ? 0 : null },
    allIncineratedEnergy: { heatKwh: heat, electricityKwh: electricity, heatBreakEvenKgCo2ePerKwh: incFactor / heatPerKg, historicalGrossSubstitutionKgCo2e: historicalGrossSubstitution, historicalHeatFactor: historicHeat, historicalElectricityFactor: historicElectricity },
    // Socioeconomic climate policy benchmark, NOT damage valuation, a carbon price or an ecosystem-services valuation.
    parisClimatePolicyValueEur2023: parisInduced === null ? null : parisInduced / 1000 * ECOSYSTEM_SERVICES_REFERENCES.climateValueEur2023PerTonne,
    recyclingCreditKgCo2e: m === null || (m > 0 && destination === "UNKNOWN") ? null : 0,
    netBenefitVsLitteringKgCo2e: m === 0 ? 0 : null,
    restoredEcosystemServicesEur: null,
  };
}
