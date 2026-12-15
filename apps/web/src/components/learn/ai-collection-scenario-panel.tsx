"use client";

import { useMemo, useState } from "react";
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
import { ScientificTraceDetails } from "@/components/environmental-impact-estimator/scientific-trace-details";
import {
  solveAiCleanwalkGoalsV2,
  maximizeCarbonInBudgetV2,
  type Factor,
  type Input,
  type Metric,
  type MaterialFlow,
  type Position,
  type Target,
} from "@/lib/environmental-impact-estimator/ai-cleanwalk-goal-solver-v2";
import {
  COLLECTION_ASSUMPTIONS,
  COLLECTION_CLIMATE_REFERENCE,
  COLLECTION_PROFILES,
  COLLECTION_TIME_BUDGETS,
  COLLECTION_DIVERSIFICATION_THRESHOLD_PERSON_HOURS,
  resolveCollectionSchedule,
  type CollectionProfileId,
  type CollectionTimePeriod,
  collectionScenario,
  COLLECTION_ASSUMPTIONS_PROVENANCE,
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
import { IMPACT_PROXY_CONFIG } from "@/lib/gamification/progression/impact-proxy-config";
import { ACTION_WASTE_CHARACTERIZATION_CATEGORIES, WASTE_CATEGORY_DEFINITIONS } from "@/lib/waste";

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
  const words = fr
    ? { title: "Objectifs illustratifs de collecte de déchets et de mégots", explanation: "Cette comparaison utilise une seule estimation IA sélectionnée. Elle ne modifie ni vos déclarations ni leurs historiques et ne constitue pas une compensation.", source: "Source de la cible", assumptions: "Paramètres hypothétiques", effort: "Part de temps consacrée aux mégots", butts: "Objectif de mégots entiers", cap: "Plafond de temps volontaire (heures-personne)", level: "Scénario de rendement non calibré", low: "Bas", central: "Central", high: "Haut", carbon: "Comparer au carbone opérationnel estimé", recycle: "Activer les destinations de recyclage", residual: "Destination hypothétique du résidu", residualUnknown: "Inconnue", residualNoCredit: "Sans crédit de recyclage", residualRecovery: "Incinération avec récupération d’énergie", residualIncineration: "Incinération sans récupération", residualLandfill: "Stockage", buttRouteShare: "Part orientée vers la filière spécialisée acceptant les mégots (%)", buttResidual: "Destination du reliquat de mégots", treatment: "Fraction effectivement traitée dans la filière spécialisée selon le scénario", safe: "Confirmer que le flux verre est identifié et manipulable en sécurité; le verre cassé est exclu. Une catégorie observée ne prouve ni collecte, ni composition, ni recyclabilité.", provider: "J’accepte explicitement de comparer l’allégation fournisseur en CO₂ à l’indicateur CO₂e, uniquement pour la part orientée vers la filière spécialisée.", budgetMode: "Maximiser le bénéfice carbone connu sous le plafond de temps", run: "Calculer", selected: "Position choisie", optimal: "Meilleure position parmi les 3 profils mixtes", status: "Statut", hours: "Temps-personne", waste: "Déchets hors mégots", count: "Mégots collectés", carbonValue: "Bénéfice carbone comparatif connu", fossil: "Énergie fossile comparative", risk: "Pollution hydrique potentielle (proxy de risque)", waterLca: "Eau consommée nette selon ACV", unknownWater: "Eau nette consommée selon ACV : NA; aucun facteur ACV comparable n’est disponible. Le proxy de risque hydrique ne mesure pas un volume réellement dépollué et ne constitue jamais une cible d’économie d’eau.", noTarget: "La cible carbone est inconnue dans cette estimation; elle reste inconnue ici.", unsafe: "Confirmer que le flux verre est identifié et manipulable en sécurité; le verre cassé est exclu. Une catégorie observée ne prouve ni collecte, ni composition, ni recyclabilité.", caveat: "Les rendements, fractions et incorporations sont des hypothèses non calibrées. Les masses non caractérisées, filières inconnues et émissions de traitement restent inconnues; le choix est limité aux trois profils mixtes.", invalid: "Saisissez des pourcentages de composition totalisant au plus 100 %, des fractions valides, une répartition des mégots totalisant 100 % et un entier positif ou nul pour l'objectif.", sensitivity: "Le changement du profil mixte relance le solveur; la trace ci-dessous reflète les valeurs actuellement sélectionnées." }
    : { title: "Illustrative waste and cigarette-butt collection goals", explanation: "This comparison uses one selected AI estimate. It does not change your declarations or history and is not an offset.", source: "Target source", assumptions: "Hypothetical parameters", effort: "Share of effort for cigarette butts", butts: "Whole-butt target", cap: "Optional time cap (person-hours)", level: "Uncalibrated productivity scenario", low: "Low", central: "Central", high: "High", carbon: "Compare against estimated operational carbon", recycle: "Enable recycling destinations", residual: "Hypothetical residual destination", residualUnknown: "Unknown", residualNoCredit: "No recycling credit", residualRecovery: "Incineration with energy recovery", residualIncineration: "Incineration without recovery", residualLandfill: "Landfill", buttRouteShare: "Share routed to a specialty route that accepts cigarette butts (%)", buttResidual: "Destination for residual butts", treatment: "Fraction actually treated by the specialty route in this scenario", safe: "Confirm the glass stream is identified and safe to handle; broken glass is excluded. An observed category does not prove collection, composition or recyclability.", provider: "I explicitly accept comparing the supplier’s CO₂ claim with the CO₂e indicator, only for the share routed to the specialty stream.", budgetMode: "Maximize known carbon benefit under the time cap", run: "Calculate", selected: "Selected position", optimal: "Best position among the 3 mixed profiles", status: "Status", hours: "Person-hours", waste: "Waste excluding butts", count: "Butts collected", carbonValue: "Known comparative carbon benefit", fossil: "Comparative fossil energy", risk: "Potential water pollution (risk proxy)", waterLca: "Net water consumed under LCA", unknownWater: "Net water consumed under LCA: NA; no comparable LCA factor is available. The water-risk proxy is not a measured volume remediated and is never a water-savings target.", noTarget: "The carbon target is unknown in this estimate and remains unknown here.", unsafe: "Confirm the glass stream is identified and safe to handle; broken glass is excluded. An observed category does not prove collection, composition or recyclability.", caveat: "Productivity, fractions and incorporation are uncalibrated assumptions. Uncharacterized mass, unknown routes and treatment emissions remain unknown; the comparison is limited to the three mixed profiles.", invalid: "Enter composition percentages totaling at most 100%, valid fractions, cigarette-butt route shares totaling 100%, and a non-negative whole-butt target.", sensitivity: "Changing the selected mixed profile reruns the solver; the trace below reflects the currently selected values." };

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
  const renderPosition = (position: Position | null | undefined) => position ? <><p className="mt-2 text-xs text-slate-700">{fr ? "Objectif / projection conditionnelle / réalisable / écart" : "Target / conditional projection / realizable / deviation"} · CO₂e {number(position.theoreticalTarget.carbon)} / {number(position.projectedTarget.carbon)} / {number(position.realizableTarget.carbon)} / {number(position.deviations.carbon)} · {fr ? "eau" : "water"} {number(position.theoreticalTarget.water)} / {number(position.projectedTarget.water)} / {number(position.realizableTarget.water)} / {number(position.deviations.water)} · {fr ? "mégots" : "butts"} {number(position.theoreticalTarget.butts)} / {number(position.projectedTarget.butts)} / {number(position.realizableTarget.butts)} / {number(position.deviations.butts)}</p><dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">{[[words.count, position.buttsCount, ""], [words.waste, position.wasteKg, "kg"], [words.hours, position.requiredPersonHours, "h"], [words.carbonValue, position.carbon?.knownContribution ?? null, "kgCO₂e"], [fr ? "Énergie fossile connue" : "Known fossil energy", position.fossilEnergy?.knownContribution ?? null, "kWh fossiles"], [fr ? "Bilan fossile complet" : "Complete fossil total", position.fossilEnergy?.total ?? null, "kWh fossiles"], [fr ? "Couverture carbone caractérisée" : "Characterized carbon coverage", position.coverageByStream?.wasteCarbon == null ? null : position.coverageByStream.wasteCarbon * 100, "%"], [fr ? "Bilan comparatif de référence" : "Complete reference comparison", position.carbon?.total ?? null, "kgCO₂e"], [words.waterLca, position.water?.total ?? null, "L"], [`${words.risk} · ${IMPACT_PROXY_CONFIG.effectiveVersion}`, position.waterRiskLiters, "L · proxy"]].map(([label, value, unit]) => <div key={String(label)} className="rounded-xl border border-slate-200 bg-white p-3"><dt className="text-xs text-slate-600">{label}</dt><dd className="mt-1 font-bold tabular-nums text-slate-950">{number(value as number | null)} {unit}</dd></div>)}</dl><div className="mt-4 overflow-x-auto"><table className="w-full text-left text-xs"><caption className="mb-2 text-left font-semibold">{fr ? "Bilan matière par filière (kg)" : "Material balance by destination (kg)"}</caption><thead><tr><th>{fr ? "Flux" : "Flow"}</th><th>{fr ? "Collectée" : "Collected"}</th><th>{fr ? "Orientée" : "Routed"}</th><th>{fr ? "Admission" : "Admitted"}</th><th>{fr ? "Traitée" : "Treated"}</th><th>{fr ? "Réincorporée" : "Reincorporated"}</th></tr></thead><tbody>{position.materials.map((row) => <tr key={row.id}><th>{row.material} · {row.id}</th><td>{number(row.collectedKg)}</td><td>{number(row.orientedKg)}</td><td>{number(row.admittedKg ?? null)}</td><td>{number(row.treatedKg)}</td><td>{number(row.incorporatedKg)}</td></tr>)}</tbody></table></div><div className="mt-4 overflow-x-auto"><table className="w-full text-left text-xs"><caption className="mb-2 text-left font-semibold">{fr ? "Répartition des mégots et traitement conditionnel" : "Cigarette-butt destinations and conditional treatment"}</caption><thead><tr><th>{fr ? "Filière" : "Route"}</th><th>{fr ? "Part allouée (mégots attendus)" : "Allocated share (expected butts)"}</th><th>{fr ? "Part traitée (attendue)" : "Expected treated share"}</th><th>{fr ? "Contribution carbone comparatif connue" : "Known comparative carbon contribution"}</th></tr></thead><tbody>{position.buttFlows.map((flow) => <tr key={flow.id}><th>{flow.destination}</th><td>{number(flow.expectedAllocatedCount)}</td><td>{number(flow.expectedTreatedCount)}</td><td>{number(flow.carbonKnownContributionKgCo2e)} kgCO₂e</td></tr>)}</tbody></table></div><p className="mt-2 text-xs text-slate-600">{fr ? `Carbone connu : ${number(position.carbon?.knownContribution)} kgCO₂e; couverture ${number(position.coverageByStream?.wasteCarbon == null ? null : position.coverageByStream.wasteCarbon * 100)} %; bilan total ${number(position.carbon?.total)} kgCO₂e. Eau ACV nette et pollution hydrique potentielle par proxy sont des indicateurs distincts. Les NA sont conservés.` : `Known carbon: ${number(position.carbon?.knownContribution)} kgCO₂e; coverage ${number(position.coverageByStream?.wasteCarbon == null ? null : position.coverageByStream.wasteCarbon * 100)}%; total ${number(position.carbon?.total)} kgCO₂e. Net LCA water and potential water pollution risk proxy are distinct indicators. NA values are preserved.`}</p></> : <p className="mt-2 text-sm text-slate-700">{fr ? "Aucune position résolue." : "No resolved position."}</p>;

  const details = <CmmCard as="section" tone="slate" variant="glass" size="lg" aria-labelledby="ai-collection-scenario-title">
    <h3 id="ai-collection-scenario-title" className="text-xl font-black text-slate-950">{words.title}</h3>
    <p className="mt-2 text-sm text-slate-700">{words.explanation}</p>
    <p className="mt-2 text-xs text-slate-600">{words.source} : {sourceLabel} · CO₂e IA : {number(carbonTargetKgCo2e)} kg · eau ACV comparable : NA</p>
    {carbonTargetKgCo2e === null ? <p className="mt-2 text-sm text-amber-800">{words.noTarget}</p> : null}
    <details className="mt-4 rounded-xl border border-sky-200 bg-white/70 p-4 dark:border-sky-900 dark:bg-slate-950/30">
      <summary className="cursor-pointer font-semibold text-slate-900 dark:text-slate-100">{fr ? "Personnaliser les objectifs, profils et contraintes" : "Customize goals, profiles, and constraints"}</summary>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
      <label className="grid gap-1 text-sm text-slate-800">{fr ? "Mode de planification" : "Planning mode"}<select aria-label={fr ? "Mode de planification" : "Planning mode"} value={optimizationMode} onChange={(event) => setOptimizationMode(event.target.value as typeof optimizationMode)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950"><option value="effort">{fr ? "Minimiser l’effort nécessaire" : "Minimize required effort"}</option><option value="budget">{fr ? "Maximiser le bénéfice carbone sous plafond horaire" : "Maximize carbon benefit under time cap"}</option><option value="local">{fr ? "Prioriser les catégories écologiques locales admissibles" : "Prioritize eligible local ecological categories"}</option></select></label>
      <label className="grid gap-1 text-sm text-slate-800">{fr ? "Profil mixte hypothétique" : "Hypothetical mixed profile"}<select aria-label={fr ? "Profil mixte hypothétique" : "Hypothetical mixed profile"} value={profileId} onChange={(event) => setProfileId(event.target.value as CollectionProfileId)} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950">{COLLECTION_PROFILES.map((profile) => <option key={profile.id} value={profile.id}>{fr ? profile.label : profile.id.replaceAll("-", " ")} · 5 kg/h + {profile.buttsPerPersonHour} mégots/h</option>)}</select></label>
      <fieldset className="grid gap-3 rounded-lg border border-slate-200 p-3 sm:col-span-2"><legend className="px-1 font-semibold">{fr ? "Hypothèses de rendement et paramètres personnalisés" : "Productivity assumptions and custom parameters"}</legend>
        <p className="text-xs text-slate-600">{fr ? `Valeurs non calibrées · ${COLLECTION_ASSUMPTIONS_PROVENANCE}. Les notes sont méthodologiques, ni probabilités ni scores de profil.` : `Uncalibrated values · ${COLLECTION_ASSUMPTIONS_PROVENANCE}. Scores are methodological, not probabilities or profile scores.`}</p>
        <div className="overflow-x-auto"><table className="w-full text-left text-xs"><caption className="sr-only">{fr ? "Valeurs bas, central et haut des hypothèses" : "Low, central and high assumption values"}</caption><thead><tr><th>{fr ? "Hypothèse" : "Assumption"}</th><th>{words.low}</th><th>{words.central}</th><th>{words.high}</th><th>{fr ? "Solidité S/10" : "Solidity S/10"}</th><th>{fr ? "Note et sources" : "Notes and sources"}</th></tr></thead><tbody>{Object.values(COLLECTION_ASSUMPTIONS).map((assumption) => <tr key={assumption.id}><th>{assumption.id} ({assumption.unit})</th><td>{assumption.low}</td><td>{assumption.central}</td><td>{assumption.high}</td><td>{assumption.solidity}/10</td><td>{assumption.scope}{assumption.sources.length > 0 ? <ul>{assumption.sources.map((source) => <li key={source}>{source}</li>)}</ul> : <span> · {fr ? "Aucune source associée dans le registre" : "No source linked in the registry"}</span>}</td></tr>)}</tbody></table></div>
        <div className="grid gap-3 sm:grid-cols-3">
          <label className="grid gap-1 text-sm">{fr ? "Traitement spécialisé personnalisé (%)" : "Custom specialized treatment (%)"}<input aria-label={fr ? "Traitement spécialisé personnalisé" : "Custom specialized treatment"} inputMode="decimal" value={customParameters.buttTreatmentFraction} onChange={(event) => setCustomParameters((current) => ({ ...current, buttTreatmentFraction: event.target.value }))} placeholder={String(baseParameters.buttTreatmentFraction * 100)} className="rounded border px-2 py-1" /></label>
        </div>
        <button type="button" className="w-fit text-xs underline" onClick={() => setCustomParameters({ buttTreatmentFraction: "" })}>{fr ? "Rétablir le traitement du scénario" : "Reset scenario treatment"}</button>
      </fieldset>
      <label className="grid gap-1 text-sm text-slate-800">{words.butts}<input inputMode="numeric" value={buttsGoalText} onChange={(event) => setButtsGoalText(event.target.value)} aria-invalid={!buttsValid} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950" /></label>
      <label className="grid gap-1 text-sm text-slate-800">{fr ? "Masse totale maximale accessible (kg, facultatif)" : "Maximum accessible total mass (kg, optional)"}<input value={availableMassText} onChange={(event) => setAvailableMassText(event.target.value)} inputMode="decimal" aria-invalid={!availabilityValid} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950" /></label>
      <label className="grid gap-1 text-sm text-slate-800">{fr ? "Mégots entiers accessibles (renseignement requis pour valider la faisabilité)" : "Accessible whole butts (required to verify feasibility)"}<input value={availableButtsText} onChange={(event) => setAvailableButtsText(event.target.value)} inputMode="numeric" aria-invalid={!availabilityValid} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950" /></label>
      <label className="grid gap-1 text-sm text-slate-800">{words.cap}<input inputMode="decimal" value={hoursCapText} onChange={(event) => setHoursCapText(event.target.value)} aria-invalid={!capValid} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-slate-950" /></label>
      <fieldset className="grid gap-3 rounded-lg border border-slate-200 p-3 sm:col-span-2"><legend className="px-1 font-semibold">{fr ? "Temps de consommation IA et réalisation" : "AI consumption and delivery time"}</legend>
        <div className="grid gap-3 sm:grid-cols-2"><label>{fr ? "Période IA" : "AI period"}<select value={timePeriod} onChange={(event) => { const next = event.target.value as CollectionTimePeriod; setTimePeriod(next); setIndividualHoursText(String(COLLECTION_TIME_BUDGETS[next])); }} className="ml-2 rounded border px-2 py-1">{Object.entries(COLLECTION_TIME_BUDGETS).map(([period, hours]) => <option key={period} value={period}>{fr ? ({ day: "Jour", week: "Semaine", month: "Mois", quarter: "Trimestre", halfYear: "Semestre", year: "Année" } as Record<string, string>)[period] : period} · {hours} h</option>)}</select></label>
          <label>{fr ? "Horizon" : "Delivery horizon"}<select value={deliveryHorizon} onChange={(event) => setDeliveryHorizon(event.target.value as CollectionTimePeriod)} className="ml-2 rounded border px-2 py-1">{Object.keys(COLLECTION_TIME_BUDGETS).map((period) => <option key={period} value={period}>{period}</option>)}</select></label>
          <label className="grid">{fr ? "Disponibilité par participant (h)" : "Availability per participant (h)"}<input value={individualHoursText} onChange={(event) => setIndividualHoursText(event.target.value)} inputMode="decimal" className="rounded border px-2 py-1" /></label>
          <label className="grid">{fr ? "Durée d’une cleanwalk (h)" : "Cleanwalk duration (h)"}<input value={cleanwalkDurationText} onChange={(event) => setCleanwalkDurationText(event.target.value)} inputMode="decimal" className="rounded border px-2 py-1" /></label>
          <label className="grid">{fr ? "Participants" : "Participants"}<input value={participantsText} onChange={(event) => setParticipantsText(event.target.value)} inputMode="numeric" className="rounded border px-2 py-1" /></label>
          <label className="grid">{fr ? "Nombre de cleanwalks" : "Number of cleanwalks"}<input value={cleanwalkCountText} onChange={(event) => setCleanwalkCountText(event.target.value)} inputMode="numeric" className="rounded border px-2 py-1" /></label>
          <label className="grid">{fr ? "Disponibilité cumulée vérifiée (h-personnes, nécessaire si plusieurs événements)" : "Verified cumulative availability (person-hours, required for multiple events)"}<input value={cumulativeAvailabilityText} onChange={(event) => setCumulativeAvailabilityText(event.target.value)} inputMode="decimal" className="rounded border px-2 py-1" /></label>
          <label className="grid">{fr ? "Préparation et démarches (h, hors collecte)" : "Preparation and administration (h, outside collection)"}<input value={preparationHoursText} onChange={(event) => setPreparationHoursText(event.target.value)} inputMode="decimal" className="rounded border px-2 py-1" /></label>
          <label className="grid">{fr ? "Seuil indicatif de diversification (h-personnes, modifiable)" : "Indicative diversification threshold (person-hours, editable)"}<input value={diversificationThresholdText} onChange={(event) => setDiversificationThresholdText(event.target.value)} inputMode="decimal" className="rounded border px-2 py-1" /></label>
        </div><p className="text-xs text-slate-600">{schedule?.maxPersonHours == null ? (fr ? "Disponibilité cumulée inconnue : les événements multiples ne sont pas additionnés." : "Cumulative availability is unknown: multiple events are not added.") : (fr ? `Collecte : ${number(schedule.oneEventPersonHours)} h-personnes par événement; ${number(schedule.scheduledPersonHours)} h-personnes programmées; plafond calculable : ${number(schedule.maxPersonHours)} h-personnes. Préparation exclue.` : `Collection: ${number(schedule.oneEventPersonHours)} person-hours per event; ${number(schedule.scheduledPersonHours)} person-hours scheduled; calculable cap: ${number(schedule.maxPersonHours)} person-hours. Preparation excluded.`)} {fr ? "Le seuil de diversification n'est pas un plafond collectif." : "The diversification threshold is not a collective cap."}</p>
      </fieldset>

      </div>
    </details>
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
    {result ? <>
      <p role="status" className="mt-4 font-semibold text-slate-900">{words.status} : {statusLabel(result.selected?.status ?? result.overallStatus, fr)}</p>
      <dl className="mt-2 grid gap-2 text-xs text-slate-700 sm:grid-cols-4"><div><dt className="font-semibold">{fr ? "Contrainte carbone" : "Carbon constraint"}</dt><dd>{statusLabel(result.selected?.constraints.carbon ?? "UNKNOWN", fr)}</dd></div><div><dt className="font-semibold">{fr ? "Contrainte eau ACV" : "LCA water constraint"}</dt><dd>{statusLabel(result.selected?.constraints.water ?? "UNKNOWN", fr)}</dd></div><div><dt className="font-semibold">{fr ? "Contrainte mégots" : "Butt constraint"}</dt><dd>{statusLabel(result.selected?.constraints.butts ?? "UNKNOWN", fr)}</dd></div><div><dt className="font-semibold">{fr ? "Disponibilité locale" : "Local availability"}</dt><dd>{fr ? "Aucune quantité mesurée fournie" : "No measured availability supplied"}</dd></div></dl>
      <h4 className="mt-3 font-bold text-slate-900">{words.selected} · {profileDisplayName(profileId)}</h4>{renderPosition(result.selected)}
      {result.selected.climateBalance ? <section className="mt-3 rounded-lg border border-slate-200 bg-white p-3 text-sm text-slate-800">
        <h4 className="font-semibold">{fr ? "Solde climatique exploratoire signé" : "Signed exploratory climate balance"}</h4>
        <dl className="mt-2 grid gap-2 sm:grid-cols-2">{([
          [fr ? "Bénéfice de recyclage connu" : "Known recycling benefit", result.selected.climateBalance.referenceRecyclingBenefitKnownKgCo2e],
          [fr ? "Émissions de traitement connues" : "Known treatment emissions", result.selected.climateBalance.inducedDisposalKnownKgCo2e],
          [fr ? "Charges supplémentaires connues" : "Known additional charges", result.selected.climateBalance.additionalKnownKgCo2e],
          [fr ? "Sous-total signé partiel" : "Partial signed subtotal", result.selected.climateBalance.partialSignedKgCo2e],
          [fr ? "Solde conventionnel complet" : "Complete conventional balance", result.selected.climateBalance.conventionalSignedKgCo2e],
          [fr ? "Bénéfice net contre absence d’action" : "Net benefit versus no action", result.selected.climateBalance.netCleanupBenefitKgCo2e],
        ] as const).map(([label, value]) => <div key={label}><dt>{label}</dt><dd className="font-semibold">{number(value)} kgCO₂e</dd></div>)}</dl>
        <p className="mt-2 text-xs text-slate-600">{fr
          ? "Le verre BNR reste contesté (0,948 contre 1,948). Le sous-total est conditionnel et ne qualifie aucun objectif. Les postes inconnus et le scénario sans action empêchent de conclure à un bénéfice net."
          : "The BNR glass factor remains disputed (0.948 versus 1.948). The subtotal is conditional and cannot qualify a target. Missing charges and the counterfactual prevent a net-benefit claim."}</p>
        <p className="text-xs text-slate-600">{result.selected.climateBalance.missing.join(" · ")}</p>
      </section> : null}
      {result.optimal ? <><h4 className="mt-4 font-bold text-slate-900">{words.optimal} · {profileDisplayName(COLLECTION_PROFILES.find((profile) => profile.ratio === result.optimal?.percent)?.id ?? "central")}</h4>{renderPosition(result.optimal)}</> : null}
      <dl className="mt-4 grid gap-2 text-sm text-slate-700 sm:grid-cols-3"><div><dt className="font-semibold">CO₂e indépendant</dt><dd>{independentStatus("carbon", result.independent.carbon?.status)}</dd></div><div><dt className="font-semibold">Eau indépendante</dt><dd>{independentStatus("water", result.independent.water?.status)}</dd></div><div><dt className="font-semibold">Mégots indépendants</dt><dd>{independentStatus("butts", result.independent.butts?.status)}</dd></div></dl>
      {sensitivity ? <details className="mt-4 rounded-lg border border-slate-200 bg-white p-3"><summary className="cursor-pointer font-semibold text-slate-900">{fr ? "Sensibilités reproductibles et priorité de recherche" : "Reproducible sensitivities and research priority"}</summary>
        <p className="mt-2 text-xs text-slate-600">{fr ? "Calculées par analyse univariée du même moteur V2, au pourcentage d’effort préféré. Les notes S/I/P sur 10 sont des indicateurs méthodologiques locaux, pas des probabilités ou des scores de profil." : "Computed by one-at-a-time analysis through the same V2 engine at the preferred effort share. S/I/P scores out of 10 are local methodological indicators, not probabilities or profile scores."}</p>
        <div className="mt-3 overflow-x-auto"><table className="w-full text-left text-xs"><thead><tr><th>{fr ? "Indicateur" : "Output"}</th><th>{fr ? "Solidité pondérée" : "Weighted solidity"}</th><th>{fr ? "Hypothèse" : "Assumption"}</th><th>S/10</th><th>I/10</th><th>P/10</th><th>{fr ? "Variation de faisabilité" : "Feasibility change"}</th></tr></thead><tbody>{Object.entries(sensitivity).flatMap(([metric, analysis]) => analysis.assumptions.map((assumption) => <tr key={`${metric}-${assumption.id}`}><th>{sensitivityLabels[metric]}</th><td>{analysis.weightedSolidity.value === null ? `NA · ${sensitivityReasonLabel(analysis.weightedSolidity.reason)}` : `${number(analysis.weightedSolidity.value, 1)}/10`}</td><td>{assumption.id}</td><td>{assumption.solidity}/10</td><td>{assumption.influence === null ? `NA · ${sensitivityReasonLabel(assumption.reason)}` : `${number(assumption.influence, 1)}/10`}</td><td>{assumption.priority === null ? `NA · ${sensitivityReasonLabel(assumption.reason)}` : `${number(assumption.priority, 1)}/10`}</td><td>{assumption.feasibilityChanged ? (fr ? "Oui · frontière de faisabilité changée" : "Yes · feasibility boundary changed") : fr ? "Non" : "No"}</td></tr>))}</tbody></table></div>
        <p className="mt-3 text-xs text-slate-700"><strong>{fr ? "Hypothèses dominantes" : "Dominant assumptions"} :</strong> {Object.entries(sensitivity).map(([metric, analysis]) => { const dominant = analysis.assumptions.filter((item) => item.priority !== null).sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0))[0]; return `${sensitivityLabels[metric]} : ${dominant ? `${dominant.id} (P ${number(dominant.priority, 1)}/10)` : fr ? "NA (frontière scientifique ou résultat inconnu)" : "NA (scientific boundary or unknown output)"}`; }).join(" · ")}</p>
      </details> : null}
    </> : null}
    {result ? <><p className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm font-medium text-amber-950">{result.scientificTrace.warning[fr ? "fr" : "en"]}</p><p className="mt-2 text-xs text-slate-600">{words.sensitivity}</p><details className="mt-4 rounded-lg border border-slate-200 bg-white p-3"><summary className="cursor-pointer font-semibold text-slate-900">{fr ? "Hypothèses et méthode de calcul" : "Assumptions and calculation method"}</summary><p className="mt-2 text-xs text-slate-600">{fr ? "Les hypothèses générées par l’IA figurent dans les champs assumptions; les facteurs environnementaux sourcés sont séparés dans factors. Les entrées reflètent exactement ce calcul." : "AI-generated assumptions appear under assumptions; sourced environmental factors are separate under factors. Inputs match this exact calculation."}</p><ScientificTraceDetails isFrench={fr} trace={result.scientificTrace} /></details></> : null}
    {optimizationMode === "budget" && parsedCap === null ? <p role="status" className="mt-4 text-sm text-amber-800">{fr ? "Saisissez un plafond horaire pour calculer ce mode." : "Enter a time cap to calculate this mode."}</p> : null}
    <p className="mt-4 text-xs text-slate-600">{words.caveat}</p>
    <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 text-sm">
      <a className="font-semibold text-rose-800 underline underline-offset-4" href="/methodologie">{fr ? "Consulter la méthodologie" : "Read the methodology"}</a>
      <a className="font-semibold text-rose-800 underline underline-offset-4" href="/sections/rejoindre-une-action">{fr ? "Trouver une action à rejoindre" : "Find an action to join"}</a>
      <a className="font-semibold text-rose-800 underline underline-offset-4" href="/actions/map">{fr ? "Découvrir les actions sur la carte" : "Discover actions on the map"}</a>
      <a className="font-semibold text-rose-800 underline underline-offset-4" href="/actions/new">{fr ? "Proposer une action volontaire" : "Suggest a voluntary action"}</a>
    </div>
    <p className="mt-3 text-xs text-slate-600">{fr ? "Les enjeux humains, sociaux, géopolitiques et territoriaux de l’IA ne sont pas commensurables avec les indicateurs calculés ici." : "Human, social, geopolitical and territorial impacts of AI are not commensurable with the indicators calculated here."} <a className="underline" href="/learn/comprendre">{fr ? "Explorer les ressources pédagogiques" : "Explore learning resources"}</a></p>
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
