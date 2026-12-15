import { solveAiCleanwalkGoalsV2 } from "./ai-cleanwalk-goal-solver-v2";
import { referenceCollectionClimateInput } from "./collection-illustrative-model";
import { COLLECTION_ASSUMPTIONS_VERSION, collectionProfile } from "./collection-scenario-parameters";
import { IMPACT_PROXY_CONFIG } from "@/lib/gamification/progression/impact-proxy-config";

export function resolveAiCollectionProjection(carbonTargetKgCo2e: number | null) {
  function makeFactor(value: number, id: string, version: string, unit: string, source: string, scope: string, solidity: number) {
    return { value, id, version, unit, source, scope, solidity };
  }
    if (carbonTargetKgCo2e === null || !Number.isFinite(carbonTargetKgCo2e) || carbonTargetKgCo2e < 0) return null;
    const scenario = referenceCollectionClimateInput({
      targets: { carbon: { mode: "ACTIVE", value: carbonTargetKgCo2e }, water: { mode: "DISABLED" }, butts: { mode: "DISABLED" } },
      preferredPercent: 40, collectionProfileId: "central", maxPersonHours: null,
      materials: [], buttFlows: [{ id: "no-credit", share: 1, destination: "NO_RECYCLING_CREDIT", treatedFraction: null, acceptsComparability: false, carbonPerTreatedButt: null, waterPerTreatedButt: null }],
      wasteRate: collectionProfile("central").wasteKgPerPersonHour, buttRate: collectionProfile("central").buttsPerPersonHour, rateVersion: COLLECTION_ASSUMPTIONS_VERSION,
      riskLitersPerButt: makeFactor(IMPACT_PROXY_CONFIG.factors.waterLitersPerCigaretteButt, "impact-proxy-water-risk-per-butt",
          IMPACT_PROXY_CONFIG.effectiveVersion, "L_risk/butt", IMPACT_PROXY_CONFIG.sources.water, "pedagogical_equivalence", 1),
    }, "central", "NO_RECYCLING_CREDIT", {
      rejectedDestination: "UNKNOWN", plasticIncineration: "OMR_PROXY", postTreatmentLossBoundary: "UNKNOWN",
      rejectedDisposalBoundary: "UNKNOWN",
      additionalKgCo2e: { travel: null, logistics: null, equipment: null, other: null },
    });
    return solveAiCleanwalkGoalsV2({ ...scenario, availabilityUnknown: true, timeAvailabilityUnknown: true }).selected;
}
