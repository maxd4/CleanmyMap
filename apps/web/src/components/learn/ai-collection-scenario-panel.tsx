"use client";

import { useMemo, useState } from "react";
import { getAiCollectionScenarioCopy } from "./ai-collection-scenario-copy";
import { AiCollectionScenarioResults } from "./ai-collection-scenario-results";
import { AiCollectionScenarioSetupFields } from "./ai-collection-scenario-setup-fields";
import { resolveAiCollectionProjection } from "@/lib/environmental-impact-estimator/ai-collection-projection";
import { CmmCard } from "@/components/ui/cmm-card";
import { PersonalAiCollectionImpact } from "@/components/reports/personal-ai-impact-flow";
import { CollectionTerritorialContext } from "./collection-territorial-context";
import { CollectionResidualImpact } from "./collection-residual-impact";
import { CollectionBiodiversityPressures } from "./collection-biodiversity-pressures";
import { addResidualWasteToComposition, residualShareFromAdditionalPercent, RESIDUAL_COMPOSITION_REFERENCE, type ResidualWasteDestination } from "@/lib/environmental-impact-estimator/collection-residual-composition";
import { CollectionRecyclingVisualization } from "./collection-recycling-visualization";
import { calculateClimateContributions, type ContributionEstimate } from "@/lib/environmental-impact-estimator/ai-climate-contributions";
import type { RecyclingSettings } from "@/lib/environmental-impact-estimator/collection-recycling-visualization";
import {
  solveAiCleanwalkGoalsV2,
  maximizeCarbonInBudgetV2,
  type Factor,
  type Input,
  type Metric,
  type MaterialFlow,
  type Target,
} from "@/lib/environmental-impact-estimator/ai-cleanwalk-goal-solver-v2";
import {
  COLLECTION_ASSUMPTIONS_PROVENANCE,
  COLLECTION_CLIMATE_REFERENCE,
  COLLECTION_PROFILES,
  COLLECTION_TIME_BUDGETS,
  COLLECTION_DIVERSIFICATION_THRESHOLD_PERSON_HOURS,
  resolveCollectionSchedule,
  type CollectionProfileId,
  type CollectionTimePeriod,
  collectionScenario,
  COLLECTION_ASSUMPTIONS_VERSION,
  type ScenarioLevel,
} from "@/lib/environmental-impact-estimator/collection-scenario-parameters";
import { referenceCollectionClimateInput, scenarioVariationsForInput } from "@/lib/environmental-impact-estimator/collection-illustrative-model";
import type { CollectionClimateScenario } from "@/lib/environmental-impact-estimator/collection-treatment-ledger";
import { analyzeCollectionSensitivity } from "@/lib/environmental-impact-estimator/collection-sensitivity-analysis";
import {
  classifyLocalCollectionCandidates,
  COLLECTION_CHARACTERIZATION_CATEGORIES,
  COLLECTION_TERRAIN_CATEGORIES,
  collectionMaterialCandidates,
  buildButtDestinationFlows,
  resolveCollectionCategorySafety,
  resolveCollectionMaterialFactors,
} from "@/lib/environmental-impact-estimator/collection-science-adapter";
import { ACTION_WASTE_CHARACTERIZATION_CATEGORIES, WASTE_CATEGORY_DEFINITIONS } from "@/lib/waste";
import { IMPACT_PROXY_CONFIG } from "@/lib/gamification/progression/impact-proxy-config";

type Props = {
  carbonTargetKgCo2e: number | null;
  cloudEstimate?: ContributionEstimate;
  sourceLabel: string;
  isFrench: boolean;
};
type ResidualDestination = "UNKNOWN" | "NO_RECYCLING_CREDIT" | "INCINERATION_WITH_RECOVERY" | "INCINERATION_NO_RECOVERY" | "LANDFILL";
type ResidualButtDestination = "UNKNOWN" | "NO_RECYCLING_CREDIT" | "INCINERATION_WITH_RECOVERY" | "INCINERATION_NO_RECOVERY" | "LANDFILL";

function parseOptionalNonNegative(value: string): number | null | undefined {
  if (value.trim() === "") return null;
  const parsed = Number(value.replace(",", "."));
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

function targetFromEstimate(value: number | null, enabled: boolean): Target {
  if (!enabled) return { mode: "DISABLED" };
  if (value === null || !Number.isFinite(value) || value < 0) return { mode: "UNKNOWN" };
  return { mode: "ACTIVE", value };
}

function statusLabel(status: string, isFrench: boolean): string {
  const fr: Record<string, string> = {
    FEASIBLE_SCENARIO: "Scénario réalisable",
    INFEASIBLE: "Objectif impossible avec ce mécanisme",
    UNKNOWN: "Données insuffisantes",
    DISABLED: "Objectif désactivé",
    OVER_BUDGET: "Plafond de temps dépassé",
    NOT_FOUND: "Aucune position connue ne satisfait les contraintes",
    HAS_FEASIBLE_POSITION: "Positions réalisables disponibles",
    NO_FEASIBLE_POSITION: "Aucune position réalisable",
    UNRESOLVED: "Résultat incomplet",
  };
  const en: Record<string, string> = {
    FEASIBLE_SCENARIO: "Feasible scenario",
    INFEASIBLE: "Goal is impossible with this mechanism",
    UNKNOWN: "Insufficient data",
    DISABLED: "Goal disabled",
    OVER_BUDGET: "Time cap exceeded",
    NOT_FOUND: "No known position satisfies the constraints",
    HAS_FEASIBLE_POSITION: "Feasible positions available",
    NO_FEASIBLE_POSITION: "No feasible position",
    UNRESOLVED: "Incomplete result",
  };
  return (isFrench ? fr : en)[status] ?? status;
}

function makeFactor(value: number, id: string, version: string, unit: string, source: string, scope: string, solidity: number): Factor {
  return { value, id, version, unit, source, scope, solidity };
}

export function AiCollectionScenarioPanel({ carbonTargetKgCo2e, cloudEstimate, sourceLabel, isFrench, compact = false }: Props & { compact?: boolean }) {
  const [level] = useState<ScenarioLevel>("central");
  const [profileId, setProfileId] = useState<CollectionProfileId>("central");
  const [customParameters, setCustomParameters] = useState({ buttTreatmentFraction: "" });
  const [preferredPercent] = useState(40);
  const [buttsGoalText, setButtsGoalText] = useState("100");
  const [hoursCapText, setHoursCapText] = useState("");
  const [availableMassText, setAvailableMassText] = useState("");
  const [availableButtsText, setAvailableButtsText] = useState("");
  const [timePeriod, setTimePeriod] = useState<CollectionTimePeriod>("month");
  const [deliveryHorizon, setDeliveryHorizon] = useState<CollectionTimePeriod>("quarter");
  const [individualHoursText, setIndividualHoursText] = useState(String(COLLECTION_TIME_BUDGETS.month));
  const [cleanwalkDurationText, setCleanwalkDurationText] = useState("1.5");
  const [participantsText, setParticipantsText] = useState("1");
  const [cleanwalkCountText, setCleanwalkCountText] = useState("1");
  const [cumulativeAvailabilityText, setCumulativeAvailabilityText] = useState("");
  const [preparationHoursText, setPreparationHoursText] = useState("0");
  const [diversificationThresholdText, setDiversificationThresholdText] = useState(String(COLLECTION_DIVERSIFICATION_THRESHOLD_PERSON_HOURS));
  const [carbonEnabled, setCarbonEnabled] = useState(carbonTargetKgCo2e !== null);
  const [recyclingEnabled, setRecyclingEnabled] = useState(true);
  const [residualDestination, setResidualDestination] = useState<ResidualDestination>("UNKNOWN");
  const [householdRatioText, setHouseholdRatioText] = useState(String(RESIDUAL_COMPOSITION_REFERENCE.additionalPercent));
  const [householdDestination, setHouseholdDestination] = useState<ResidualWasteDestination>("NO_RECYCLING_CREDIT");
  const [specializedButtShareText, setSpecializedButtShareText] = useState("0");
  const [buttResidualDestination, setButtResidualDestination] = useState<ResidualButtDestination>("UNKNOWN");
  const [providerCarbonComparabilityAccepted, setProviderCarbonComparabilityAccepted] = useState(false);
  const [plasticSensitivity, setPlasticSensitivity] = useState(false);
  const [rejectBoundary, setRejectBoundary] = useState<CollectionClimateScenario["rejectedDisposalBoundary"]>("UNKNOWN");
  const [lossBoundary, setLossBoundary] = useState<CollectionClimateScenario["postTreatmentLossBoundary"]>("UNKNOWN");
  const [additionalClimate, setAdditionalClimate] = useState({ travel: "", logistics: "", equipment: "", other: "" });
  const [safeHandlingConfirmed, setSafeHandlingConfirmed] = useState(false);
  const [observedCategories, setObservedCategories] = useState<string[]>([]);
  const [useReferenceComposition, setUseReferenceComposition] = useState(true);
  const [composition, setComposition] = useState<Record<string, string>>({});
  const [metalMaterial, setMetalMaterial] = useState<"STEEL" | "ALUMINIUM" | null>(null);
  const [recyclingFractions, setRecyclingFractions] = useState<Record<string, string>>({});
  const [treatmentFractions, setTreatmentFractions] = useState<Record<string, string>>({});
  const [incorporationYields, setIncorporationYields] = useState<Record<string, string>>({});
  const [optimizationMode, setOptimizationMode] = useState<"effort" | "budget" | "local">("effort");
  const fr = isFrench;
  const words = getAiCollectionScenarioCopy(fr);

  const parsedButts = parseOptionalNonNegative(buttsGoalText);
  const parsedCap = parseOptionalNonNegative(hoursCapText);
  const parsedAvailableMass = parseOptionalNonNegative(availableMassText);
  const parsedAvailableButts = parseOptionalNonNegative(availableButtsText);
  const capValid = parsedCap !== undefined;
  const availabilityValid = parsedAvailableMass !== undefined && parsedAvailableButts !== undefined && (parsedAvailableButts === null || Number.isSafeInteger(parsedAvailableButts));
  const parsedIndividualHours = parseOptionalNonNegative(individualHoursText);
  const parsedCleanwalkDuration = parseOptionalNonNegative(cleanwalkDurationText);
  const parsedParticipants = parseOptionalNonNegative(participantsText);
  const parsedCleanwalkCount = parseOptionalNonNegative(cleanwalkCountText);
  const parsedCumulativeAvailability = parseOptionalNonNegative(cumulativeAvailabilityText);
  const parsedPreparationHours = parseOptionalNonNegative(preparationHoursText);
  const scheduleValid = typeof parsedIndividualHours === "number" && typeof parsedCleanwalkDuration === "number" && typeof parsedParticipants === "number" && Number.isSafeInteger(parsedParticipants) && parsedParticipants >= 1 && typeof parsedCleanwalkCount === "number" && Number.isSafeInteger(parsedCleanwalkCount) && parsedCleanwalkCount >= 1 && (parsedCumulativeAvailability === null || typeof parsedCumulativeAvailability === "number") && typeof parsedPreparationHours === "number";
  const schedule = scheduleValid ? resolveCollectionSchedule({ consumptionPeriod: timePeriod, deliveryHorizon, individualAvailabilityHours: parsedIndividualHours!, cleanwalkDurationHours: parsedCleanwalkDuration!, participants: parsedParticipants!, cleanwalkCount: parsedCleanwalkCount!, cumulativeAvailablePersonHours: parsedCumulativeAvailability ?? null, preparationHours: parsedPreparationHours! }) : null;
  const effectivePersonHourCap = parsedCap === null
    ? (typeof schedule?.maxPersonHours === "number" ? schedule.maxPersonHours : null)
    : typeof parsedCap !== "number"
      ? null
    : typeof schedule?.maxPersonHours === "number"
      ? Math.min(parsedCap, schedule.maxPersonHours)
      : parsedCap;
  const buttsValid = parsedButts !== undefined && (parsedButts === null || Number.isSafeInteger(parsedButts));
  const parsedSpecializedButtShare = parseOptionalNonNegative(specializedButtShareText);
  const buttRouteSharesValid = parsedSpecializedButtShare !== undefined && parsedSpecializedButtShare !== null && parsedSpecializedButtShare <= 100;
  const baseParameters = useMemo(() => collectionScenario("central"), []);
  const parsedCustomParameters = {
    buttTreatmentFraction: parseOptionalNonNegative(customParameters.buttTreatmentFraction),
  };
  const parametersValid = parsedCustomParameters.buttTreatmentFraction !== undefined && (parsedCustomParameters.buttTreatmentFraction === null || parsedCustomParameters.buttTreatmentFraction <= 100);
  const scenarioParameters = useMemo(() => ({
    ...baseParameters,
    wasteRate: 5,
    buttRate: COLLECTION_PROFILES.find((profile) => profile.id === profileId)!.buttsPerPersonHour,
    buttTreatmentFraction: typeof parsedCustomParameters.buttTreatmentFraction === "number" ? parsedCustomParameters.buttTreatmentFraction / 100 : baseParameters.buttTreatmentFraction,
  }), [baseParameters, profileId, parsedCustomParameters.buttTreatmentFraction]);
  const safeCategories = classifyLocalCollectionCandidates(observedCategories as typeof COLLECTION_TERRAIN_CATEGORIES[number][], observedCategories as typeof COLLECTION_TERRAIN_CATEGORIES[number][]);
  const householdRatio = parseOptionalNonNegative(householdRatioText);
  const householdShare = residualShareFromAdditionalPercent(householdRatio ?? null);
  const effectiveHouseholdRatio = useReferenceComposition ? 0 : householdRatio;
  const householdSafe = (!useReferenceComposition && householdShare === 0) || safeCategories.eligible.includes("mixed_residual");
  const compositionValues = useMemo(() => Object.fromEntries(COLLECTION_CHARACTERIZATION_CATEGORIES.map((slug) => { const parsed = parseOptionalNonNegative(composition[slug] ?? "0"); return [slug, parsed === null ? 0 : parsed]; })), [composition]);
  const compositionValid = Object.values(compositionValues).every((value) => value !== undefined && value !== null && value <= 100)
    && Object.values(compositionValues).reduce<number>((sum, value) => sum + (typeof value === "number" ? value : 0), 0) <= 100 + 1e-9;
  const destinationFractionsValid = COLLECTION_CHARACTERIZATION_CATEGORIES.every((slug) => {
    const recycle = parseOptionalNonNegative(recyclingFractions[slug] ?? String(collectionScenario(level).recyclingFraction * 100));
    const treatment = parseOptionalNonNegative(treatmentFractions[slug] ?? "100");
    const yieldValue = parseOptionalNonNegative(incorporationYields[slug] ?? String(collectionScenario(level).incorporationYield * 100));
    return recycle !== undefined && recycle !== null && recycle <= 100 && treatment !== undefined && treatment !== null && treatment <= 100 && yieldValue !== undefined && yieldValue !== null && yieldValue <= 100;
  });
  const asFraction = (value: string): number | null => {
    const parsed = parseOptionalNonNegative(value);
    return typeof parsed === "number" && parsed <= 100 ? parsed / 100 : null;
  };
  const recyclingSettings = Object.fromEntries((["plastic", "metal", "glass"] as const).map(category => [category, {
    orientation: useReferenceComposition ? 1 : asFraction(recyclingFractions[category] ?? String(baseParameters.recyclingFraction * 100)),
    admission: useReferenceComposition ? (category === "glass" ? COLLECTION_CLIMATE_REFERENCE.glassAdmission[level] : COLLECTION_CLIMATE_REFERENCE.admission[level]) : undefined,
    treatment: useReferenceComposition ? 1 : asFraction(treatmentFractions[category] ?? "100"),
    yield: useReferenceComposition ? (category === "glass" ? COLLECTION_CLIMATE_REFERENCE.glassIncorporation[level] : COLLECTION_CLIMATE_REFERENCE.incorporation[level])
      : asFraction(incorporationYields[category] ?? String(baseParameters.incorporationYield * 100)),
  }])) as RecyclingSettings;
  const franceCarbonTarget = cloudEstimate ? calculateClimateContributions(cloudEstimate)?.targets.fr ?? null : null;
  const hasGlassMass = useReferenceComposition || (compositionValues.glass ?? 0) > 0;
  const compositionSafe = useReferenceComposition
    ? (["plastic", "metal", "glass"] as const).every(slug => safeCategories.eligible.includes(slug))
    : COLLECTION_CHARACTERIZATION_CATEGORIES.every((slug) => {
    const share = compositionValues[slug];
    return typeof share !== "number" || share === 0 || (safeCategories.eligible.includes(slug) && (slug !== "glass" || safeHandlingConfirmed));
  });

  const input = useMemo((): Input | null => {
    const additionalKgCo2e = {
      travel: parseOptionalNonNegative(additionalClimate.travel),
      logistics: parseOptionalNonNegative(additionalClimate.logistics),
      equipment: parseOptionalNonNegative(additionalClimate.equipment),
      other: parseOptionalNonNegative(additionalClimate.other),
    };
    if (additionalKgCo2e.travel === undefined || additionalKgCo2e.logistics === undefined
      || additionalKgCo2e.equipment === undefined || additionalKgCo2e.other === undefined) return null;
    if (effectiveHouseholdRatio == null || (!useReferenceComposition && householdShare === null) || !householdSafe || !capValid || !scheduleValid || !availabilityValid || !buttsValid || !buttRouteSharesValid || !parametersValid || (!useReferenceComposition && (!compositionValid || !destinationFractionsValid)) || !compositionSafe || (hasGlassMass && !safeHandlingConfirmed)) return null;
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
    const materialRows: MaterialFlow[] = COLLECTION_CHARACTERIZATION_CATEGORIES.flatMap<MaterialFlow>((category) => {
      const percent = compositionValues[category];
      if (typeof percent !== "number" || percent <= 0) return [];
      const share = percent / 100;
      const material = category === "metal" ? metalMaterial ?? "METAL_UNQUALIFIED" : collectionMaterialCandidates(category)[0];
      const categorySafety = resolveCollectionCategorySafety(category);
      const collectionAllowed = categorySafety.eligible && safeCategories.eligible.includes(category);
      const factorsForMaterial = material === "METAL_UNQUALIFIED"
        ? { carbon: null, water: null, fossilEnergy: null }
        : resolveCollectionMaterialFactors(material, category, collectionAllowed);
      const recyclePercent = parseOptionalNonNegative(recyclingFractions[category] ?? String(assumptions.recyclingFraction * 100));
      const treatmentPercent = parseOptionalNonNegative(treatmentFractions[category] ?? "100");
      const yieldPercent = parseOptionalNonNegative(incorporationYields[category] ?? String(assumptions.incorporationYield * 100));
      if (recyclePercent == null || treatmentPercent == null || yieldPercent == null || recyclePercent > 100 || treatmentPercent > 100 || yieldPercent > 100) return [];
      if (!recyclingEnabled || recyclePercent === 0) return [{
        id: `${category}-no-credit`, material, share, destination: "NO_RECYCLING_CREDIT", collectionAllowed,
        treatedFraction: null, incorporationYield: 0, carbonPerKgMpr: null, waterPerKgMpr: null, fossilEnergyPerKgMpr: null,
      }];
      const recycleShare = share * recyclePercent / 100;
      const residualShare = share - recycleShare;
      const recycling: MaterialFlow = {
        id: `${category}-recycling`, material, share: recycleShare, destination: "RECYCLING", collectionAllowed,
        treatedFraction: treatmentPercent / 100, incorporationYield: yieldPercent / 100, carbonPerKgMpr: factorsForMaterial.carbon, waterPerKgMpr: null,
        fossilEnergyPerKgMpr: factorsForMaterial.fossilEnergy,
      };
      return residualShare > 0 ? [recycling, {
        id: `${category}-residual`, material, share: residualShare, destination: residualDestination, collectionAllowed,
        treatedFraction: null, incorporationYield: null, carbonPerKgMpr: null, waterPerKgMpr: null, fossilEnergyPerKgMpr: null,
      }] : [recycling];
    });
    const declaredShare = Object.values(compositionValues).reduce<number>((sum, value) => sum + (typeof value === "number" ? value : 0), 0) / 100;
    if (declaredShare < 1) materialRows.push({ id: "uncharacterized-mass", material: "UNCHARACTERIZED", share: 1 - declaredShare, destination: "UNKNOWN", collectionAllowed: true, treatedFraction: null, incorporationYield: null, carbonPerKgMpr: null, waterPerKgMpr: null, fossilEnergyPerKgMpr: null });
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
        butts: parsedButts === null ? { mode: "UNKNOWN" } : { mode: "ACTIVE", value: parsedButts },
      },
      materials: useReferenceComposition ? [] : addResidualWasteToComposition(materialRows, effectiveHouseholdRatio, householdDestination, householdSafe),
      buttFlows,
      wasteRate: assumptions.wasteRate,
      buttRate: assumptions.buttRate,
      rateVersion: COLLECTION_ASSUMPTIONS_VERSION,
      scientificContext: { scenarioLevel: level, provenance: COLLECTION_ASSUMPTIONS_PROVENANCE },
      preferredPercent,
      collectionProfileId: profileId,
      maxPersonHours: cap,
      timeAvailabilityUnknown: schedule?.availabilityProven === false,
      maxWasteKg: parsedAvailableMass ?? null,
      maxButts: parsedAvailableButts ?? null,
      availabilityUnknown: parsedAvailableMass === null || parsedAvailableButts === null,
      riskLitersPerButt: factors.risk,
      residualDestination,
      climateScenario: {
        rejectedDestination: residualDestination === "LANDFILL" ? "LANDFILL"
          : residualDestination === "INCINERATION_WITH_RECOVERY" || residualDestination === "INCINERATION_NO_RECOVERY" ? "INCINERATION" : "UNKNOWN",
        plasticIncineration: plasticSensitivity ? "OECD_SENSITIVITY" : "OMR_PROXY",
        rejectedDisposalBoundary: rejectBoundary,
        postTreatmentLossBoundary: lossBoundary,
        additionalKgCo2e: { travel: additionalKgCo2e.travel, logistics: additionalKgCo2e.logistics,
          equipment: additionalKgCo2e.equipment, other: additionalKgCo2e.other },
      },
    };
    if (!useReferenceComposition) return base;
    return referenceCollectionClimateInput(base, level, householdDestination, base.climateScenario!);
  }, [effectiveHouseholdRatio, householdShare, householdSafe, householdDestination, capValid, scheduleValid, availabilityValid, schedule?.availabilityProven, effectivePersonHourCap, parsedAvailableMass, parsedAvailableButts, buttsValid, buttRouteSharesValid, parametersValid, scenarioParameters, parsedSpecializedButtShare, compositionValid, destinationFractionsValid, compositionSafe, hasGlassMass, compositionValues, metalMaterial, recyclingFractions, treatmentFractions, incorporationYields, recyclingEnabled, residualDestination, safeHandlingConfirmed, level, buttResidualDestination, providerCarbonComparabilityAccepted, safeCategories.eligible, parsedButts, carbonTargetKgCo2e, carbonEnabled, preferredPercent, profileId, additionalClimate, plasticSensitivity, useReferenceComposition, rejectBoundary, lossBoundary]);

  const result = useMemo(() => {
    if (!input) return null;
    if (optimizationMode === "budget" && input.maxPersonHours !== null) {
      const budgetInput: Input = { ...input, targets: { carbon: { mode: "DISABLED" }, water: { mode: "DISABLED" }, butts: { mode: "DISABLED" } } };
      const budget = maximizeCarbonInBudgetV2(budgetInput);
      const solved = solveAiCleanwalkGoalsV2(input);
      return { selected: budget.selected, optimal: budget.optimal, independent: solved.independent, overallStatus: budget.selected.status, scientificTrace: budget.scientificTrace };
    }
    if (optimizationMode === "budget") return null;
    const solved = solveAiCleanwalkGoalsV2(input);
    return { selected: solved.selected, optimal: solved.optimal, independent: solved.independent, overallStatus: solved.overallStatus, scientificTrace: solved.scientificTrace };
  }, [input, optimizationMode]);

  // The initial comparison uses the documented hypothetical mix. Local
  // availability and safe handling are unverified, so it remains conditional.
  const illustrativePosition = useMemo(() => {
    if (!compact) return null;
    return resolveAiCollectionProjection(carbonTargetKgCo2e);
  }, [compact, carbonTargetKgCo2e]);

  const sensitivity = useMemo(() => input && (optimizationMode !== "budget" || input.maxPersonHours !== null)
    ? analyzeCollectionSensitivity(input, scenarioVariationsForInput(input), "PREFERRED", optimizationMode === "budget" ? "CARBON_BUDGET_SCAN" : "TARGET_SOLVE")
    : null, [input, optimizationMode]);

  const number = (value: number | null | undefined, digits = 2) => value == null ? "NA" : new Intl.NumberFormat(fr ? "fr-FR" : "en-US", { maximumFractionDigits: digits }).format(value);
  const independentStatus = (metric: Metric, status: string | undefined) => statusLabel(status ?? (input?.targets[metric].mode === "DISABLED" ? "DISABLED" : "UNKNOWN"), fr);
  const profileDisplayName = (profileId: CollectionProfileId) => {
    const profile = COLLECTION_PROFILES.find((item) => item.id === profileId);
    return fr ? profile?.label ?? profileId : profileId === "butts-dominant" ? "Butt-dominant" : profileId === "waste-dominant" ? "Waste-dominant" : "Central";
  };
  const sensitivityLabels: Record<string, string> = fr
    ? { hours: "Heures-personne", mass: "Masse collectée", butts: "Mégots", carbon: "Carbone comparatif", water: "Eau ACV", fossilEnergy: "Énergie fossile" }
    : { hours: "Person-hours", mass: "Collected mass", butts: "Cigarette butts", carbon: "Comparative carbon", water: "LCA water", fossilEnergy: "Fossil energy" };
  const sensitivityReasonLabel = (reason: string | null) => reason === "SCIENTIFIC_BOUNDARY_INCOMPATIBLE"
    ? fr ? "Frontière scientifique incompatible" : "Incompatible scientific boundary"
    : reason === "UNKNOWN_OR_NON_FINITE" ? fr ? "Valeur inconnue" : "Unknown value"
      : reason === "ZERO_BASELINE" ? fr ? "Référence centrale nulle" : "Zero central baseline"
        : reason === "STATUS_CHANGED" ? fr ? "Faisabilité modifiée" : "Feasibility changed"
          : reason === "NO_VARIATION" ? fr ? "Aucune variation" : "No variation"
            : reason === "INCOMPLETE_SENSITIVITY" ? fr ? "Sensibilité incomplète" : "Incomplete sensitivity"
              : reason ?? "";
  const details = <CmmCard as="section" tone="slate" variant="glass" size="lg" aria-labelledby="ai-collection-scenario-title">
    <h3 id="ai-collection-scenario-title" className="text-xl font-black text-slate-950">{words.title}</h3>
    <p className="mt-2 text-sm text-slate-700">{words.explanation}</p>
    <p className="mt-2 text-xs text-slate-600">{words.source} : {sourceLabel} · CO₂e IA : {number(carbonTargetKgCo2e)} kg · eau ACV comparable : NA</p>
    {carbonTargetKgCo2e === null ? <p className="mt-2 text-sm text-amber-800">{words.noTarget}</p> : null}
    <AiCollectionScenarioSetupFields
      fr={fr} words={words} optimizationMode={optimizationMode} setOptimizationMode={setOptimizationMode}
      profileId={profileId} setProfileId={setProfileId} customParameters={customParameters}
      setCustomParameters={setCustomParameters} baseParameters={baseParameters}
      buttsGoalText={buttsGoalText} setButtsGoalText={setButtsGoalText} buttsValid={buttsValid}
      availableMassText={availableMassText} setAvailableMassText={setAvailableMassText}
      availableButtsText={availableButtsText} setAvailableButtsText={setAvailableButtsText} availabilityValid={availabilityValid}
      hoursCapText={hoursCapText} setHoursCapText={setHoursCapText} capValid={capValid}
      timePeriod={timePeriod} setTimePeriod={setTimePeriod} deliveryHorizon={deliveryHorizon}
      setDeliveryHorizon={setDeliveryHorizon} individualHoursText={individualHoursText}
      setIndividualHoursText={setIndividualHoursText} cleanwalkDurationText={cleanwalkDurationText}
      setCleanwalkDurationText={setCleanwalkDurationText} participantsText={participantsText}
      setParticipantsText={setParticipantsText} cleanwalkCountText={cleanwalkCountText}
      setCleanwalkCountText={setCleanwalkCountText} cumulativeAvailabilityText={cumulativeAvailabilityText}
      setCumulativeAvailabilityText={setCumulativeAvailabilityText} preparationHoursText={preparationHoursText}
      setPreparationHoursText={setPreparationHoursText} diversificationThresholdText={diversificationThresholdText}
      setDiversificationThresholdText={setDiversificationThresholdText} schedule={schedule} number={number} />
    <details className="mt-4 rounded-xl border border-sky-200 bg-white/70 p-4 dark:border-sky-900 dark:bg-slate-950/30">
      <summary className="cursor-pointer font-semibold text-slate-900 dark:text-slate-100">{fr ? "Personnaliser la composition et le traitement des déchets" : "Customize waste composition and treatment"}</summary>
      <div className="mt-4 grid gap-3 text-sm text-slate-800">
      <label className="flex items-start gap-2"><input type="checkbox" checked={carbonEnabled} onChange={(event) => setCarbonEnabled(event.target.checked)} className="mt-1" />{words.carbon}</label>
      <label className="flex items-start gap-2"><input type="checkbox" checked={recyclingEnabled} onChange={(event) => { setRecyclingEnabled(event.target.checked); if (!event.target.checked) setUseReferenceComposition(false); }} className="mt-1" />{words.recycle}</label>
      <label className="flex items-start gap-2"><input type="checkbox" checked={useReferenceComposition} onChange={(event) => { setUseReferenceComposition(event.target.checked); if (event.target.checked) setRecyclingEnabled(true); }} />
        {fr ? "Utiliser la composition exploratoire non mesurée" : "Use the unmeasured exploratory composition"}</label>
      {useReferenceComposition ? <p className="text-xs text-slate-600">{fr
        ? "Hypothèse massique hors mégots : 50 % recyclables hors verre (70 % plastique, 20 % aluminium, 10 % acier), 1/6 verre, 1/3 résidus. Sélectionnez les catégories manipulables en sécurité. Utilisez les masses caractérisées dès qu’elles sont disponibles."
        : "Hypothetical mass excluding butts: 50% non-glass recyclables (70% plastic, 20% aluminium, 10% steel), 1/6 glass, 1/3 residuals. Select safely handled categories. Use characterized masses when available."}</p> : null}
      {useReferenceComposition ? <label className="grid max-w-xl gap-1">{fr ? "Destination hypothétique des résidus initiaux" : "Hypothetical route for initial residuals"}
        <select value={householdDestination} onChange={event => setHouseholdDestination(event.target.value as ResidualWasteDestination)} className="rounded border px-3 py-2">
          <option value="UNKNOWN">{words.residualUnknown}</option><option value="NO_RECYCLING_CREDIT">{words.residualNoCredit}</option>
          <option value="INCINERATION_WITH_RECOVERY">{words.residualRecovery}</option><option value="INCINERATION_NO_RECOVERY">{words.residualIncineration}</option>
          <option value="LANDFILL">{words.residualLandfill}</option>
        </select></label> : null}
      <label className="flex items-start gap-2"><input type="checkbox" checked={plasticSensitivity} onChange={event => setPlasticSensitivity(event.target.checked)} />
        {fr ? "Sensibilité OCDE pour les refus plastiques incinérés (2,3 kgCO₂e/kg)" : "OECD sensitivity for incinerated plastic rejects (2.3 kgCO₂e/kg)"}</label>
      <label className="grid gap-1">{fr ? "Frontière supposée des refus avant admission" : "Assumed pre-admission reject boundary"}
        <select value={rejectBoundary} onChange={event => setRejectBoundary(event.target.value as typeof rejectBoundary)} className="rounded border px-3 py-2">
          <option value="UNKNOWN">{fr ? "Inconnue" : "Unknown"}</option>
          <option value="ADDITIONAL_TO_BNR">{fr ? "Traitement supplémentaire au BNR" : "Treatment additional to BNR"}</option>
          <option value="INCLUDED_IN_BNR">{fr ? "Traitement inclus dans le BNR" : "Treatment included in BNR"}</option>
        </select></label>
      <label className="grid gap-1">{fr ? "Frontière supposée des pertes après traitement" : "Assumed post-treatment loss boundary"}
        <select value={lossBoundary} onChange={event => setLossBoundary(event.target.value as typeof lossBoundary)} className="rounded border px-3 py-2">
          <option value="UNKNOWN">{fr ? "Inconnue" : "Unknown"}</option>
          <option value="INCLUDED_IN_BNR">{fr ? "Incluses dans le BNR selon le scénario" : "Included in BNR under this scenario"}</option>
        </select></label>
      <fieldset className="rounded-lg border border-slate-200 p-3">
        <legend className="px-1 font-semibold">{fr ? "Charges supplémentaires hors périmètre BNR/OMR" : "Additional charges outside BNR/OMR boundaries"}</legend>
        <p className="text-xs text-slate-600">{fr ? "Valeurs modélisées en kgCO₂e. Laisser vide si inconnu. Ne pas répéter les charges déjà incluses." : "Modeled values in kgCO₂e. Leave blank if unknown. Exclude charges already included."}</p>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">{([
          ["travel", fr ? "Déplacements" : "Travel"], ["logistics", fr ? "Logistique" : "Logistics"],
          ["equipment", fr ? "Matériel" : "Equipment"], ["other", fr ? "Autres traitements" : "Other treatments"],
        ] as const).map(([key, label]) => <label key={key} className="grid gap-1">{label}<input inputMode="decimal" value={additionalClimate[key]}
          onChange={event => setAdditionalClimate(current => ({ ...current, [key]: event.target.value }))} className="rounded border px-2 py-1" /></label>)}</div>
      </fieldset>
      {recyclingEnabled ? <label className="grid max-w-xl gap-1">{words.residual}<select value={residualDestination} onChange={(event) => setResidualDestination(event.target.value as ResidualDestination)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950"><option value="UNKNOWN">{words.residualUnknown}</option><option value="NO_RECYCLING_CREDIT">{words.residualNoCredit}</option><option value="INCINERATION_WITH_RECOVERY">{words.residualRecovery}</option><option value="INCINERATION_NO_RECOVERY">{words.residualIncineration}</option><option value="LANDFILL">{words.residualLandfill}</option></select></label> : null}
      <fieldset className="rounded-lg border border-slate-200 p-3"><legend className="px-1 font-semibold">{fr ? "Catégories terrain observées (19 catégories canoniques)" : "Observed field categories (19 canonical categories)"}</legend><p className="mb-2 text-xs text-slate-600">{words.unsafe}</p>{optimizationMode === "local" ? <p className="mb-2 text-xs text-emerald-800">{fr ? "Cochez les catégories dans l’ordre de priorité locale souhaité." : "Check categories in your preferred local priority order."}</p> : null}<div className="grid gap-2 sm:grid-cols-2">{COLLECTION_TERRAIN_CATEGORIES.map((slug) => <label key={slug} className="flex items-start gap-2"><input type="checkbox" checked={observedCategories.includes(slug)} onChange={(event) => setObservedCategories((current) => event.target.checked ? [...current, slug] : current.filter((entry) => entry !== slug))} className="mt-1" /><span>{WASTE_CATEGORY_DEFINITIONS[slug].labels[fr ? "fr" : "en"]} <span className="text-xs text-slate-500">({WASTE_CATEGORY_DEFINITIONS[slug].pickupPolicy})</span></span></label>)}</div></fieldset>
      <fieldset hidden={useReferenceComposition} className="rounded-lg border border-slate-200 p-3"><legend className="px-1 font-semibold">{fr ? "Composition massique caractérisée" : "Characterized mass composition"}</legend><p className="mb-3 text-xs text-slate-600">{fr ? "Saisissez des parts de masse hors ordures résiduelles ajoutées et hors mégots (au plus 100 %). Le reliquat reste non caractérisé; une observation seule ne remplit aucune part." : "Enter mass shares excluding additional residual waste and butts (at most 100%). The remainder stays uncharacterized; observation alone does not populate composition."}</p><div className="grid gap-3 sm:grid-cols-2">{ACTION_WASTE_CHARACTERIZATION_CATEGORIES.map(({ slug, label, examples }) => { const candidates = collectionMaterialCandidates(slug); const defaultFraction = recyclingFractions[slug] ?? String(collectionScenario(level).recyclingFraction * 100); const defaultTreatment = treatmentFractions[slug] ?? "100"; const defaultYield = incorporationYields[slug] ?? String(collectionScenario(level).incorporationYield * 100); return <div key={slug} className="grid gap-2 rounded-md border border-slate-100 p-3"><strong>{label}</strong><span className="text-xs text-slate-500">{examples}</span><label className="grid gap-1">{fr ? "Part de la masse (%)" : "Mass share (%)"}<input inputMode="decimal" value={composition[slug] ?? "0"} onChange={(event) => setComposition((current) => ({ ...current, [slug]: event.target.value }))} aria-invalid={!compositionValid} className="rounded border px-2 py-1" /></label>{slug === "metal" ? <label className="grid gap-1">{fr ? "Matière déclarée" : "Declared material"}<select value={metalMaterial ?? ""} onChange={(event) => setMetalMaterial(event.target.value === "" ? null : event.target.value as "STEEL" | "ALUMINIUM")} className="rounded border px-2 py-1"><option value="">{fr ? "Choisir acier/fonte ou aluminium" : "Select steel/cast iron or aluminium"}</option><option value="ALUMINIUM">Aluminium</option><option value="STEEL">{fr ? "Acier / fonte" : "Steel / cast iron"}</option></select></label> : <span className="text-xs">{fr ? `Correspondance scientifique à confirmer : ${candidates.join(", ")}` : `Confirm scientific mapping: ${candidates.join(", ")}`}</span>}<label className="grid gap-1">{fr ? "Part orientée vers le recyclage (%)" : "Share routed to recycling (%)"}<input inputMode="decimal" value={defaultFraction} onChange={(event) => setRecyclingFractions((current) => ({ ...current, [slug]: event.target.value }))} aria-invalid={!destinationFractionsValid} className="rounded border px-2 py-1" /></label><label className="grid gap-1">{fr ? "Part traitée dans la filière (%)" : "Share treated by the route (%)"}<input inputMode="decimal" value={defaultTreatment} onChange={(event) => setTreatmentFractions((current) => ({ ...current, [slug]: event.target.value }))} aria-invalid={!destinationFractionsValid} className="rounded border px-2 py-1" /></label><label className="grid gap-1">{fr ? "Rendement d’incorporation après traitement (%)" : "Post-treatment incorporation yield (%)"}<input inputMode="decimal" value={defaultYield} onChange={(event) => setIncorporationYields((current) => ({ ...current, [slug]: event.target.value }))} aria-invalid={!destinationFractionsValid} className="rounded border px-2 py-1" /></label></div>; })}</div></fieldset>
      <fieldset hidden={useReferenceComposition} className="rounded-lg border border-slate-200 p-3">
        <legend className="px-1 font-semibold">{fr ? "Ordures résiduelles en plus du flux caractérisé" : "Residual waste in addition to the characterized stream"}</legend>
        <p className="text-xs text-slate-600">{fr ? "Hypothèse modifiable non mesurée : 50 kg d’ordures résiduelles pour 100 kg hors résidu supplémentaire et mégots. Ne pas compter deux fois les refus des matières déjà caractérisées. Un déchet ménager peut être recyclable; seul le flux résiduel supplémentaire est isolé ici." : "Editable, unmeasured assumption: 50 kg of residual waste per 100 kg excluding additional residual waste and butts. Do not double count rejects from already characterized materials. Household waste can be recyclable; only the additional residual stream is isolated here."}</p>
        <label className="mt-2 grid max-w-xl gap-1">{fr ? "Ordures résiduelles ajoutées (% de la masse hors résidu supplémentaire)" : "Additional residual waste (% of mass excluding additional residual waste)"}<input inputMode="decimal" value={householdRatioText} onChange={(event) => setHouseholdRatioText(event.target.value)} aria-invalid={householdShare === null} className="rounded border px-2 py-1" /></label>
        <p className="mt-1 text-xs text-slate-700">{fr ? "Part de ce flux dans la masse totale hors mégots" : "Share of this stream in total mass excluding butts"} : {number(householdShare === null ? null : householdShare * 100)} %.</p>
        {householdShare !== null && householdShare > 0 ? <label className="mt-2 grid max-w-xl gap-1">{fr ? "Destination des ordures résiduelles ajoutées" : "Destination of additional residual waste"}<select value={householdDestination} onChange={(event) => setHouseholdDestination(event.target.value as ResidualWasteDestination)} className="rounded border px-2 py-1"><option value="NO_RECYCLING_CREDIT">{words.residualNoCredit}</option><option value="UNKNOWN">{words.residualUnknown}</option><option value="INCINERATION_WITH_RECOVERY">{words.residualRecovery}</option><option value="INCINERATION_NO_RECOVERY">{words.residualIncineration}</option><option value="LANDFILL">{words.residualLandfill}</option></select></label> : null}
        <p className="mt-2 text-xs text-slate-700">{fr ? "Sans recyclage, aucun crédit BNR. Le panneau de traitement estime séparément les émissions induites et la valorisation énergétique; le bilan net par rapport à l’abandon reste NA. Le rendement de ramassage reste exprimé par kg total hors mégots." : "No recycling means no BNR credit. The treatment panel separately estimates induced emissions and energy recovery; net benefit versus littering remains NA. Collection productivity is per total kg excluding butts."}</p>
        {!householdSafe ? <p className="mt-2 text-xs font-medium text-amber-800">{fr ? "Sélectionnez « Déchet résiduel mélangé » parmi les catégories terrain si le flux est identifié et manipulable en sécurité, ou saisissez 0 %. Ne pas ouvrir un sac fermé ni manipuler un contenu inconnu." : "Select Mixed residual waste among observed categories if identified and safe to handle, or enter 0%. Never open a closed bag or handle unknown contents."}</p> : null}
        {householdShare === null ? <p role="alert" className="mt-2 text-sm text-rose-800">{fr ? "Le pourcentage d’ordures résiduelles doit être renseigné, fini et positif ou nul." : "Additional residual percentage must be provided, finite and non-negative."}</p> : null}
        <p className="mt-2 text-xs text-slate-500">{RESIDUAL_COMPOSITION_REFERENCE.version} · {RESIDUAL_COMPOSITION_REFERENCE.qualification}</p>
      </fieldset>
      <label className="flex items-start gap-2"><input type="checkbox" checked={safeHandlingConfirmed} onChange={(event) => setSafeHandlingConfirmed(event.target.checked)} className="mt-1" />{words.safe}</label>
      <label className="grid max-w-xl gap-1 text-sm">{words.buttRouteShare}<input inputMode="decimal" value={specializedButtShareText} onChange={(event) => setSpecializedButtShareText(event.target.value)} aria-invalid={!buttRouteSharesValid} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950" /></label>
      <label className="grid max-w-xl gap-1 text-sm">{words.buttResidual}<select value={buttResidualDestination} onChange={(event) => setButtResidualDestination(event.target.value as ResidualButtDestination)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950"><option value="UNKNOWN">{words.residualUnknown}</option><option value="NO_RECYCLING_CREDIT">{words.residualNoCredit}</option><option value="INCINERATION_WITH_RECOVERY">{words.residualRecovery}</option><option value="INCINERATION_NO_RECOVERY">{words.residualIncineration}</option><option value="LANDFILL">{words.residualLandfill}</option></select></label>
      <p className="text-xs text-slate-600">{words.treatment} : {number(scenarioParameters.buttTreatmentFraction * 100, 0)} % ({level === "low" ? words.low : level === "high" ? words.high : words.central}); ces scénarios sont exploratoires.</p>
      <label className="flex items-start gap-2"><input type="checkbox" checked={providerCarbonComparabilityAccepted} disabled={!buttRouteSharesValid || parsedSpecializedButtShare === null || parsedSpecializedButtShare <= 0} onChange={(event) => setProviderCarbonComparabilityAccepted(event.target.checked)} className="mt-1" />{words.provider}</label>
      {optimizationMode === "budget" ? <p className="text-xs text-slate-600">{fr ? "Le plafond horaire est requis pour ce mode; les contraintes de disponibilité et inconnues restent visibles." : "A time cap is required for this mode; availability limits and unknown quantities remain visible."}</p> : null}
      {optimizationMode === "local" ? <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3"><p className="font-semibold">{fr ? "Priorité locale déclarée, sans score de toxicité" : "Declared local priority, without a toxicity score"}</p><p className="text-xs">{fr ? "Les catégories admissibles suivent l’ordre de sélection. Les catégories dangereuses ou à collecte spécialisée sont signalées à part selon les règles de sécurité du catalogue. Cet ordre guide la préparation terrain; il ne modifie pas les équations ni les facteurs du solveur." : "Eligible categories follow selection order. Hazardous or specialist-only categories are shown separately under the catalog safety rules. This order guides field preparation; it does not change solver equations or factors."}</p><ol className="mt-2 list-inside list-decimal">{safeCategories.eligible.map((slug) => <li key={slug}>{WASTE_CATEGORY_DEFINITIONS[slug].labels[fr ? "fr" : "en"]}</li>)}</ol><p className="mt-2 text-xs">{fr ? "À signaler ou confier à une filière spécialisée" : "Report or use a specialist route"}: {safeCategories.specializedOrReport.map((slug) => WASTE_CATEGORY_DEFINITIONS[slug].labels[fr ? "fr" : "en"]).join(", ") || (fr ? "aucune catégorie observée" : "no observed categories")}</p></div> : null}
      </div>
    </details>
    {!capValid || !buttsValid || !buttRouteSharesValid || !parametersValid || (!useReferenceComposition && (!compositionValid || !destinationFractionsValid)) ? <p role="alert" className="mt-3 text-sm text-rose-800">{words.invalid}</p> : null}
    {Object.values(additionalClimate).some(value => parseOptionalNonNegative(value) === undefined) ? <p role="alert" className="mt-3 text-sm text-rose-800">
      {fr ? "Les charges supplémentaires doivent être positives ou nulles, ou rester vides si inconnues." : "Additional charges must be nonnegative or blank if unknown."}</p> : null}
    {!compositionSafe || (hasGlassMass && !safeHandlingConfirmed) ? <p role="status" className="mt-3 text-sm text-amber-800">{words.unsafe}</p> : null}
    <details className="mt-4 rounded-xl border border-slate-200 bg-white/70 p-4 dark:border-slate-800 dark:bg-slate-950/30">
      <summary className="cursor-pointer font-semibold text-slate-900 dark:text-slate-100">{fr ? "Contexte, traitement et limites de la comparaison" : "Context, treatment, and comparison limits"}</summary>
      <div className="mt-3">
        <CollectionRecyclingVisualization settings={recyclingSettings} recyclingEnabled={recyclingEnabled} input={input}
          currentTarget={carbonEnabled ? carbonTargetKgCo2e : null} franceTarget={franceCarbonTarget} isFrench={fr} />
        <CollectionTerritorialContext isFrench={fr} />
        <CollectionResidualImpact input={input} position={result?.selected} destination={householdDestination} isFrench={fr} />
        <CollectionBiodiversityPressures isFrench={fr} />
        <p className="mt-3 text-sm text-slate-700">{words.unknownWater}</p>
      </div>
    </details>
    <AiCollectionScenarioResults fr={fr} words={words} result={result} statusLabel={statusLabel}
      profileDisplayName={profileDisplayName} profileId={profileId} independentStatus={independentStatus} sensitivity={sensitivity}
      sensitivityLabels={sensitivityLabels} sensitivityReasonLabel={sensitivityReasonLabel} number={number}
      optimizationMode={optimizationMode} parsedCap={parsedCap} />
  </CmmCard>;
  if (!compact) return details;
  const position = illustrativePosition ?? result?.selected ?? null;
  return <div className="space-y-2">
    <PersonalAiCollectionImpact position={position} isFrench={fr}
      statusLabel={illustrativePosition ? (fr
        ? "Projection hypothétique du profil central. Disponibilité et sécurité locales non vérifiées."
        : "Hypothetical central-profile projection. Local availability and safety are unverified.")
        : position ? statusLabel(position.status, fr) : (fr
        ? "Données insuffisantes. Ouvrez les profils et contraintes pour qualifier les déchets et leur manipulation."
        : "Insufficient data. Open profiles and constraints to qualify waste and safe handling.")} />
    <details><summary className="cursor-pointer text-sm">{fr ? "Profils et contraintes" : "Profiles and constraints"}</summary>
      {illustrativePosition && <p className="mt-2 text-sm">{fr
        ? "La projection utilise le mélange illustratif central, les rendements hypothétiques et aucun crédit pour les mégots. Modifiez les paramètres pour établir un scénario local."
        : "The projection uses the central illustrative mix, hypothetical yields and no credit for butts. Edit the parameters to establish a local scenario."}</p>}
      {details}
    </details>
  </div>;
}
