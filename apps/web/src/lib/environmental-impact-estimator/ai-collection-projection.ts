import { solveAiCleanwalkGoalsV2 } from "./ai-cleanwalk-goal-solver-v2";
import { illustrativeInput } from "./collection-illustrative-model";
import { resolveCollectionMaterialFactors } from "./collection-science-adapter";
import { IMPACT_PROXY_CONFIG } from "@/lib/gamification/progression/impact-proxy-config";

export function resolveAiCollectionProjection(carbonTargetKgCo2e: number | null) {
  function makeFactor(value: number, id: string, version: string, unit: string, source: string, scope: string, solidity: number) {
    return { value, id, version, unit, source, scope, solidity };
  }
    if (carbonTargetKgCo2e === null || !Number.isFinite(carbonTargetKgCo2e) || carbonTargetKgCo2e < 0) return null;
    const plastic = resolveCollectionMaterialFactors("PLASTIC", "plastic", true).carbon;
    const aluminium = resolveCollectionMaterialFactors("ALUMINIUM", "metal", true).carbon;
    const glass = resolveCollectionMaterialFactors("GLASS", "glass", true).carbon;
    if (!plastic || !aluminium || !glass) return null;
    const scenario = illustrativeInput({
      targets: { carbon: { mode: "ACTIVE", value: carbonTargetKgCo2e }, water: { mode: "DISABLED" }, butts: { mode: "DISABLED" } },
      preferredPercent: 40, profileId: "central", maxPersonHours: null,
      useRecyclingScenario: true, useQualifiedButtScenario: false,
      residualDestination: "NO_RECYCLING_CREDIT", unqualifiedButtDestination: "NO_RECYCLING_CREDIT",
      factors: { plastic, aluminium, glass, providerButt: null,
        risk: makeFactor(IMPACT_PROXY_CONFIG.factors.waterLitersPerCigaretteButt, "impact-proxy-water-risk-per-butt",
          IMPACT_PROXY_CONFIG.effectiveVersion, "L_risk/butt", IMPACT_PROXY_CONFIG.sources.water, "pedagogical_equivalence", 1) },
    });
    return solveAiCleanwalkGoalsV2({ ...scenario, availabilityUnknown: true, timeAvailabilityUnknown: true }).selected;
}
