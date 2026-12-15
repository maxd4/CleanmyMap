import { createJiti } from "jiti";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const source = path.join(root, "apps/web/src");
const jiti = createJiti(import.meta.url, { alias: { "@": source } });
const estimator = (name) => jiti(path.join(source, "lib/environmental-impact-estimator", name + ".ts"));
const { illustrativeInput } = estimator("collection-illustrative-model");
const { resolveCollectionMaterialFactors } = estimator("collection-science-adapter");
const { solveAiCleanwalkGoalsV2 } = estimator("ai-cleanwalk-goal-solver-v2");
const { IMPACT_PROXY_CONFIG: proxy } = jiti(path.join(source, "lib/gamification/progression/impact-proxy-config.ts"));

export function calculateEngagements(targetKgCo2e) {
  const factor = (material, category) => {
    // The 2027 snapshot uses the historical glass factor and mix. Preserve its
    // reproducibility until a separately reviewed engagement revision is issued.
    const result = resolveCollectionMaterialFactors(material, category, true, "2021.1").carbon;
    if (!result) throw new Error("Missing qualified carbon factor: " + material);
    return result;
  };
  const input = illustrativeInput({
    targets: { carbon: { mode: "ACTIVE", value: targetKgCo2e }, water: { mode: "DISABLED" }, butts: { mode: "DISABLED" } },
    preferredPercent: 40, profileId: "central", maxPersonHours: null,
    useRecyclingScenario: true, useQualifiedButtScenario: false,
    residualDestination: "NO_RECYCLING_CREDIT", unqualifiedButtDestination: "NO_RECYCLING_CREDIT",
    factors: {
      plastic: factor("PLASTIC", "plastic"), aluminium: factor("ALUMINIUM", "metal"), glass: factor("GLASS", "glass"),
      providerButt: null,
      risk: { value: proxy.factors.waterLitersPerCigaretteButt, id: "impact-proxy-water-risk-per-butt",
        version: proxy.effectiveVersion, unit: "L_risk/butt", source: proxy.sources.water, scope: "pedagogical_equivalence", solidity: 3 },
    },
  });
  const result = solveAiCleanwalkGoalsV2(input);
  const selected = result.selected;
  if (selected.status !== "FEASIBLE_SCENARIO" || selected.requiredPersonHours === null)
    throw new Error("Collection scenario unresolved");
  return {
    targetKgCo2e, status: selected.status, wasteKg: selected.wasteKg, butts: selected.buttsCount,
    personHours: selected.requiredPersonHours, carbonKgCo2e: selected.carbon?.total,
    materials: selected.materials, factorVersions: result.factorVersions,
    cleanwalks20: Math.ceil(selected.requiredPersonHours / 40),
    cleanwalks50: Math.ceil(selected.requiredPersonHours / 100),
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify([4140, 6740, 10960].map(calculateEngagements), null, 2));
}
