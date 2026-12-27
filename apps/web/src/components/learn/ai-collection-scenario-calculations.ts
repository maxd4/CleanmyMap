"use client";

import { useMemo } from "react";
import { resolveAiCollectionProjection } from "@/lib/environmental-impact-estimator/ai-collection-projection";
import { addResidualWasteToComposition } from "@/lib/environmental-impact-estimator/collection-residual-composition";
import {
  solveAiCleanwalkGoalsV2,
  maximizeCarbonInBudgetV2,
  type Factor,
  type Input,
  type MaterialFlow,
  type Target,
} from "@/lib/environmental-impact-estimator/ai-cleanwalk-goal-solver-v2";
import {
  COLLECTION_ASSUMPTIONS_PROVENANCE,
  COLLECTION_ASSUMPTIONS_VERSION,
} from "@/lib/environmental-impact-estimator/collection-scenario-parameters";
import {
  referenceCollectionClimateInput,
  scenarioVariationsForInput,
} from "@/lib/environmental-impact-estimator/collection-illustrative-model";
import { analyzeCollectionSensitivity } from "@/lib/environmental-impact-estimator/collection-sensitivity-analysis";
import {
  COLLECTION_CHARACTERIZATION_CATEGORIES,
  buildButtDestinationFlows,
  collectionMaterialCandidates,
  resolveCollectionCategorySafety,
  resolveCollectionMaterialFactors,
} from "@/lib/environmental-impact-estimator/collection-science-adapter";
import { IMPACT_PROXY_CONFIG } from "@/lib/gamification/progression/impact-proxy-config";
import { parseOptionalNonNegative } from "./ai-collection-scenario-form";
import type { FormProps } from "./ai-collection-scenario-form";
import { useAiCollectionScenarioForm } from "./ai-collection-scenario-form";

function targetFromEstimate(value: number | null, enabled: boolean): Target {
  if (!enabled) return { mode: "DISABLED" };
  if (value === null || !Number.isFinite(value) || value < 0)
    return { mode: "UNKNOWN" };
  return { mode: "ACTIVE", value };
}

function makeFactor(
  value: number,
  id: string,
  version: string,
  unit: string,
  source: string,
  scope: string,
  solidity: number,
): Factor {
  return { value, id, version, unit, source, scope, solidity };
}

export function useAiCollectionScenarioCalculations({
  carbonTargetKgCo2e,
  compact,
  form,
}: Pick<FormProps, "carbonTargetKgCo2e"> & {
  compact: boolean;
  form: ReturnType<typeof useAiCollectionScenarioForm>;
}) {
  const {
    level,
    profileId,
    preferredPercent,
    carbonEnabled,
    recyclingEnabled,
    residualDestination,
    householdDestination,
    buttResidualDestination,
    providerCarbonComparabilityAccepted,
    plasticSensitivity,
    rejectBoundary,
    lossBoundary,
    additionalClimate,
    safeHandlingConfirmed,
    useReferenceComposition,
    metalMaterial,
    recyclingFractions,
    treatmentFractions,
    incorporationYields,
    optimizationMode,
    parsedButts,
    parsedAvailableMass,
    parsedAvailableButts,
    capValid,
    availabilityValid,
    scheduleValid,
    schedule,
    effectivePersonHourCap,
    buttsValid,
    parsedSpecializedButtShare,
    buttRouteSharesValid,
    parametersValid,
    scenarioParameters,
    householdShare,
    householdSafe,
    effectiveHouseholdRatio,
    compositionValues,
    compositionValid,
    destinationFractionsValid,
    compositionSafe,
    hasGlassMass,
    safeCategories,
  } = form;
  const input = useMemo((): Input | null => {
    const additionalKgCo2e = {
      travel: parseOptionalNonNegative(additionalClimate.travel),
      logistics: parseOptionalNonNegative(additionalClimate.logistics),
      equipment: parseOptionalNonNegative(additionalClimate.equipment),
      other: parseOptionalNonNegative(additionalClimate.other),
    };
    if (
      additionalKgCo2e.travel === undefined ||
      additionalKgCo2e.logistics === undefined ||
      additionalKgCo2e.equipment === undefined ||
      additionalKgCo2e.other === undefined
    )
      return null;
    if (
      effectiveHouseholdRatio == null ||
      (!useReferenceComposition && householdShare === null) ||
      !householdSafe ||
      !capValid ||
      !scheduleValid ||
      !availabilityValid ||
      !buttsValid ||
      !buttRouteSharesValid ||
      !parametersValid ||
      (!useReferenceComposition &&
        (!compositionValid || !destinationFractionsValid)) ||
      !compositionSafe ||
      (hasGlassMass && !safeHandlingConfirmed)
    )
      return null;
    if (parsedSpecializedButtShare == null) return null;
    const assumptions = scenarioParameters;
    const factors = {
      risk: makeFactor(
        IMPACT_PROXY_CONFIG.factors.waterLitersPerCigaretteButt,
        "impact-proxy-water-risk-per-butt",
        IMPACT_PROXY_CONFIG.effectiveVersion,
        "L_risk/butt",
        IMPACT_PROXY_CONFIG.sources.water,
        "pedagogical_equivalence",
        1,
      ),
    };
    const materialRows: MaterialFlow[] =
      COLLECTION_CHARACTERIZATION_CATEGORIES.flatMap<MaterialFlow>(
        (category) => {
          const percent = compositionValues[category];
          if (typeof percent !== "number" || percent <= 0) return [];
          const share = percent / 100;
          const material =
            category === "metal"
              ? (metalMaterial ?? "METAL_UNQUALIFIED")
              : collectionMaterialCandidates(category)[0];
          const categorySafety = resolveCollectionCategorySafety(category);
          const collectionAllowed =
            categorySafety.eligible &&
            safeCategories.eligible.includes(category);
          const factorsForMaterial =
            material === "METAL_UNQUALIFIED"
              ? { carbon: null, water: null, fossilEnergy: null }
              : resolveCollectionMaterialFactors(
                  material,
                  category,
                  collectionAllowed,
                );
          const recyclePercent = parseOptionalNonNegative(
            recyclingFractions[category] ??
              String(assumptions.recyclingFraction * 100),
          );
          const treatmentPercent = parseOptionalNonNegative(
            treatmentFractions[category] ?? "100",
          );
          const yieldPercent = parseOptionalNonNegative(
            incorporationYields[category] ??
              String(assumptions.incorporationYield * 100),
          );
          if (
            recyclePercent == null ||
            treatmentPercent == null ||
            yieldPercent == null ||
            recyclePercent > 100 ||
            treatmentPercent > 100 ||
            yieldPercent > 100
          )
            return [];
          if (!recyclingEnabled || recyclePercent === 0)
            return [
              {
                id: `${category}-no-credit`,
                material,
                share,
                destination: "NO_RECYCLING_CREDIT",
                collectionAllowed,
                treatedFraction: null,
                incorporationYield: 0,
                carbonPerKgMpr: null,
                waterPerKgMpr: null,
                fossilEnergyPerKgMpr: null,
              },
            ];
          const recycleShare = (share * recyclePercent) / 100;
          const residualShare = share - recycleShare;
          const recycling: MaterialFlow = {
            id: `${category}-recycling`,
            material,
            share: recycleShare,
            destination: "RECYCLING",
            collectionAllowed,
            treatedFraction: treatmentPercent / 100,
            incorporationYield: yieldPercent / 100,
            carbonPerKgMpr: factorsForMaterial.carbon,
            waterPerKgMpr: null,
            fossilEnergyPerKgMpr: factorsForMaterial.fossilEnergy,
          };
          return residualShare > 0
            ? [
                recycling,
                {
                  id: `${category}-residual`,
                  material,
                  share: residualShare,
                  destination: residualDestination,
                  collectionAllowed,
                  treatedFraction: null,
                  incorporationYield: null,
                  carbonPerKgMpr: null,
                  waterPerKgMpr: null,
                  fossilEnergyPerKgMpr: null,
                },
              ]
            : [recycling];
        },
      );
    const declaredShare =
      Object.values(compositionValues).reduce<number>(
        (sum, value) => sum + (typeof value === "number" ? value : 0),
        0,
      ) / 100;
    if (declaredShare < 1)
      materialRows.push({
        id: "uncharacterized-mass",
        material: "UNCHARACTERIZED",
        share: 1 - declaredShare,
        destination: "UNKNOWN",
        collectionAllowed: true,
        treatedFraction: null,
        incorporationYield: null,
        carbonPerKgMpr: null,
        waterPerKgMpr: null,
        fossilEnergyPerKgMpr: null,
      });
    const buttFlows = buildButtDestinationFlows({
      specializedSharePercent: parsedSpecializedButtShare,
      residualDestination: buttResidualDestination,
      treatedFraction: assumptions.buttTreatmentFraction,
      acceptProviderCarbonComparability: providerCarbonComparabilityAccepted,
    });
    const cap = effectivePersonHourCap;
    const base: Input = {
      targets: {
        carbon: targetFromEstimate(carbonTargetKgCo2e, carbonEnabled),
        water: { mode: "DISABLED" },
        butts:
          parsedButts == null
            ? { mode: "UNKNOWN" }
            : { mode: "ACTIVE", value: parsedButts },
      },
      materials: useReferenceComposition
        ? []
        : addResidualWasteToComposition(
            materialRows,
            effectiveHouseholdRatio,
            householdDestination,
            householdSafe,
          ),
      buttFlows,
      wasteRate: assumptions.wasteRate,
      buttRate: assumptions.buttRate,
      rateVersion: COLLECTION_ASSUMPTIONS_VERSION,
      scientificContext: {
        scenarioLevel: level,
        provenance: COLLECTION_ASSUMPTIONS_PROVENANCE,
      },
      preferredPercent,
      collectionProfileId: profileId,
      maxPersonHours: cap,
      timeAvailabilityUnknown: schedule?.availabilityProven === false,
      maxWasteKg: parsedAvailableMass ?? null,
      maxButts: parsedAvailableButts ?? null,
      availabilityUnknown:
        parsedAvailableMass === null || parsedAvailableButts === null,
      riskLitersPerButt: factors.risk,
      residualDestination,
      climateScenario: {
        rejectedDestination:
          residualDestination === "LANDFILL"
            ? "LANDFILL"
            : residualDestination === "INCINERATION_WITH_RECOVERY" ||
                residualDestination === "INCINERATION_NO_RECOVERY"
              ? "INCINERATION"
              : "UNKNOWN",
        plasticIncineration: plasticSensitivity
          ? "OECD_SENSITIVITY"
          : "OMR_PROXY",
        rejectedDisposalBoundary: rejectBoundary,
        postTreatmentLossBoundary: lossBoundary,
        additionalKgCo2e: {
          travel: additionalKgCo2e.travel,
          logistics: additionalKgCo2e.logistics,
          equipment: additionalKgCo2e.equipment,
          other: additionalKgCo2e.other,
        },
      },
    };
    if (!useReferenceComposition) return base;
    return referenceCollectionClimateInput(
      base,
      level,
      householdDestination,
      base.climateScenario!,
    );
  }, [
    effectiveHouseholdRatio,
    householdShare,
    householdSafe,
    householdDestination,
    capValid,
    scheduleValid,
    availabilityValid,
    schedule?.availabilityProven,
    effectivePersonHourCap,
    parsedAvailableMass,
    parsedAvailableButts,
    buttsValid,
    buttRouteSharesValid,
    parametersValid,
    scenarioParameters,
    parsedSpecializedButtShare,
    compositionValid,
    destinationFractionsValid,
    compositionSafe,
    hasGlassMass,
    compositionValues,
    metalMaterial,
    recyclingFractions,
    treatmentFractions,
    incorporationYields,
    recyclingEnabled,
    residualDestination,
    safeHandlingConfirmed,
    level,
    buttResidualDestination,
    providerCarbonComparabilityAccepted,
    safeCategories.eligible,
    parsedButts,
    carbonTargetKgCo2e,
    carbonEnabled,
    preferredPercent,
    profileId,
    additionalClimate,
    plasticSensitivity,
    useReferenceComposition,
    rejectBoundary,
    lossBoundary,
  ]);

  const result = useMemo(() => {
    if (!input) return null;
    if (optimizationMode === "budget" && input.maxPersonHours !== null) {
      const budgetInput: Input = {
        ...input,
        targets: {
          carbon: { mode: "DISABLED" },
          water: { mode: "DISABLED" },
          butts: { mode: "DISABLED" },
        },
      };
      const budget = maximizeCarbonInBudgetV2(budgetInput);
      const solved = solveAiCleanwalkGoalsV2(input);
      return {
        selected: budget.selected,
        optimal: budget.optimal,
        independent: solved.independent,
        overallStatus: budget.selected.status,
        scientificTrace: budget.scientificTrace,
      };
    }
    if (optimizationMode === "budget") return null;
    const solved = solveAiCleanwalkGoalsV2(input);
    return {
      selected: solved.selected,
      optimal: solved.optimal,
      independent: solved.independent,
      overallStatus: solved.overallStatus,
      scientificTrace: solved.scientificTrace,
    };
  }, [input, optimizationMode]);

  // The initial comparison uses the documented hypothetical mix. Local
  // availability and safe handling are unverified, so it remains conditional.
  const illustrativePosition = useMemo(() => {
    if (!compact) return null;
    return resolveAiCollectionProjection(carbonTargetKgCo2e);
  }, [compact, carbonTargetKgCo2e]);

  const sensitivity = useMemo(
    () =>
      input && (optimizationMode !== "budget" || input.maxPersonHours !== null)
        ? analyzeCollectionSensitivity(
            input,
            scenarioVariationsForInput(input),
            "PREFERRED",
            optimizationMode === "budget"
              ? "CARBON_BUDGET_SCAN"
              : "TARGET_SOLVE",
          )
        : null,
    [input, optimizationMode],
  );

  return { input, result, illustrativePosition, sensitivity };
}
