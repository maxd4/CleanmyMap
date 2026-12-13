import { getScientificFactor, requireNumericScientificFactorValue } from "./scientific-registry";
import type { PersonalAiFootprintEstimate } from "./personal-ai-estimator.types";

const VERSION = "2026.12-v1";
const STATISTICS = ["median", "mean", "p90"] as const;
type Statistic = (typeof STATISTICS)[number];
type Component = "direct" | "indirect" | "indirect-no-hydro";
type ReferenceRegion = "UNKNOWN" | "FR" | "US";

function queryFactor(component: Component, statistic: Statistic) {
  return getScientificFactor(`openai-inference-water-${component}-${statistic}-2026`, VERSION);
}
function totalEnergyFactor(statistic: Statistic) {
  return getScientificFactor(`openai-inference-total-energy-${statistic}-2026`, VERSION);
}

/** An independent reference for declared end-user interactions, never API calls or tokens. */
export function projectOpenAiWaterQueryReference(count: number | null, region: ReferenceRegion) {
  if (count !== null && (!Number.isSafeInteger(count) || count < 0)) {
    throw new Error("Le nombre d’interactions doit être un entier positif ou nul.");
  }
  const project = (component: Component, statistic: Statistic) => {
    const factor = queryFactor(component, statistic);
    if (factor.scope !== "ai_query_reference_water" || factor.unit !== "L/query" || factor.value === null || !Number.isFinite(factor.value) || factor.value < 0) throw new Error("Invalid OpenAI water reference");
    const applicable = component === "direct" || region === "US";
    return {
      factorId: factor.id,
      factorVersion: factor.version,
      litersPerQuery: applicable ? factor.value : null,
      liters: applicable && count !== null && factor.value !== null ? count * factor.value : null,
    };
  };
  return {
    qualification: "PROXY_SCENARIO" as const,
    count,
    region,
    sourceUrl: queryFactor("direct", "median").sourceUrls[0]!,
    statistics: STATISTICS.map((statistic) => ({
      statistic,
      totalEnergy: (() => {
        const factor = totalEnergyFactor(statistic);
        if (factor.scope !== "ai_query_reference_energy" || factor.unit !== "kWh/query" || factor.value === null
          || !Number.isFinite(factor.value) || factor.value < 0) throw new Error("Invalid OpenAI interaction energy reference");
        return { factorId: factor.id, factorVersion: factor.version,
          kWhPerQuery: factor.value, kWh: count === null ? null : count * factor.value };
      })(),
      direct: project("direct", statistic),
      indirect: project("indirect", statistic),
      indirectNoHydro: project("indirect-no-hydro", statistic),
    })),
  };
}

type DirectReferenceInput = Pick<PersonalAiFootprintEstimate, "scenario" | "executionEnvironment"> & {
  physicalTotals: Pick<PersonalAiFootprintEstimate["physicalTotals"], "itEnergyKwh" | "directWaterLiters">;
  scientificTrace?: { infrastructure?: { executionEnvironment?: string } };
};

/** Ratio of rounded global means, not a median WUE. Independent of the actual footprint. */
export function projectOpenAiLowEnergyDirectWaterReference(estimate: DirectReferenceInput) {
  const { itEnergyKwh, directWaterLiters } = estimate.physicalTotals;
  if (estimate.scenario !== "low" || (estimate.scientificTrace?.infrastructure?.executionEnvironment ?? estimate.executionEnvironment) !== "cloud_api" || directWaterLiters !== null
    || itEnergyKwh === null || !Number.isFinite(itEnergyKwh) || itEnergyKwh < 0) return null;

  const water = queryFactor("direct", "mean");
  const energy = getScientificFactor("openai-inference-it-energy-mean-2026", VERSION);
  if (water.scope !== "ai_query_reference_water" || water.unit !== "L/query" || energy.scope !== "ai_query_reference_energy" || energy.unit !== "kWh/query") throw new Error("Invalid OpenAI reference dimensions");
  const meanWater = requireNumericScientificFactorValue(water.id, water.version);
  const meanEnergy = requireNumericScientificFactorValue(energy.id, energy.version);
  if (!Number.isFinite(meanWater) || meanWater < 0 || !Number.isFinite(meanEnergy) || meanEnergy <= 0) throw new Error("Invalid OpenAI reference values");
  const litersPerKwhIt = meanWater / meanEnergy;
  const liters = itEnergyKwh * litersPerKwhIt;
  if (!Number.isFinite(liters)) return null;
  return {
    qualification: "PROXY_SCENARIO" as const,
    itEnergyKwh,
    litersPerKwhIt,
    liters,
    sourceUrl: water.sourceUrls[0]!,
    factors: [water, energy].map(({ id, version }) => ({ id, version })),
  };
}
