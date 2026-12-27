"use client";

import { useMemo, useState } from "react";
import { getAiCollectionScenarioCopy } from "./ai-collection-scenario-copy";
import {
  residualShareFromAdditionalPercent,
  RESIDUAL_COMPOSITION_REFERENCE,
  type ResidualWasteDestination,
} from "@/lib/environmental-impact-estimator/collection-residual-composition";
import {
  calculateClimateContributions,
  type ContributionEstimate,
} from "@/lib/environmental-impact-estimator/ai-climate-contributions";
import type { RecyclingSettings } from "@/lib/environmental-impact-estimator/collection-recycling-visualization";
import {
  COLLECTION_CLIMATE_REFERENCE,
  COLLECTION_PROFILES,
  COLLECTION_TIME_BUDGETS,
  COLLECTION_DIVERSIFICATION_THRESHOLD_PERSON_HOURS,
  resolveCollectionSchedule,
  type CollectionProfileId,
  type CollectionTimePeriod,
  collectionScenario,
  type ScenarioLevel,
} from "@/lib/environmental-impact-estimator/collection-scenario-parameters";
import {
  classifyLocalCollectionCandidates,
  COLLECTION_CHARACTERIZATION_CATEGORIES,
  COLLECTION_TERRAIN_CATEGORIES,
} from "@/lib/environmental-impact-estimator/collection-science-adapter";
import type { CollectionClimateScenario } from "@/lib/environmental-impact-estimator/collection-treatment-ledger";

export type FormProps = {
  carbonTargetKgCo2e: number | null;
  cloudEstimate?: ContributionEstimate;
  isFrench: boolean;
};

type ResidualDestination =
  | "UNKNOWN"
  | "NO_RECYCLING_CREDIT"
  | "INCINERATION_WITH_RECOVERY"
  | "INCINERATION_NO_RECOVERY"
  | "LANDFILL";
type ResidualButtDestination = ResidualDestination;

export function parseOptionalNonNegative(
  value: string,
): number | null | undefined {
  if (value.trim() === "") return null;
  const parsed = Number(value.replace(",", "."));
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

export function useAiCollectionScenarioForm({
  carbonTargetKgCo2e,
  cloudEstimate,
  isFrench,
}: FormProps) {
  const [level] = useState<ScenarioLevel>("central");
  const [profileId, setProfileId] = useState<CollectionProfileId>("central");
  const [customParameters, setCustomParameters] = useState({
    buttTreatmentFraction: "",
  });
  const [preferredPercent] = useState(40);
  const [buttsGoalText, setButtsGoalText] = useState("100");
  const [hoursCapText, setHoursCapText] = useState("");
  const [availableMassText, setAvailableMassText] = useState("");
  const [availableButtsText, setAvailableButtsText] = useState("");
  const [timePeriod, setTimePeriod] = useState<CollectionTimePeriod>("month");
  const [deliveryHorizon, setDeliveryHorizon] =
    useState<CollectionTimePeriod>("quarter");
  const [individualHoursText, setIndividualHoursText] = useState(
    String(COLLECTION_TIME_BUDGETS.month),
  );
  const [cleanwalkDurationText, setCleanwalkDurationText] = useState("1.5");
  const [participantsText, setParticipantsText] = useState("1");
  const [cleanwalkCountText, setCleanwalkCountText] = useState("1");
  const [cumulativeAvailabilityText, setCumulativeAvailabilityText] =
    useState("");
  const [preparationHoursText, setPreparationHoursText] = useState("0");
  const [diversificationThresholdText, setDiversificationThresholdText] =
    useState(String(COLLECTION_DIVERSIFICATION_THRESHOLD_PERSON_HOURS));
  const [carbonEnabled, setCarbonEnabled] = useState(
    carbonTargetKgCo2e !== null,
  );
  const [recyclingEnabled, setRecyclingEnabled] = useState(true);
  const [residualDestination, setResidualDestination] =
    useState<ResidualDestination>("UNKNOWN");
  const [householdRatioText, setHouseholdRatioText] = useState(
    String(RESIDUAL_COMPOSITION_REFERENCE.additionalPercent),
  );
  const [householdDestination, setHouseholdDestination] =
    useState<ResidualWasteDestination>("NO_RECYCLING_CREDIT");
  const [specializedButtShareText, setSpecializedButtShareText] = useState("0");
  const [buttResidualDestination, setButtResidualDestination] =
    useState<ResidualButtDestination>("UNKNOWN");
  const [
    providerCarbonComparabilityAccepted,
    setProviderCarbonComparabilityAccepted,
  ] = useState(false);
  const [plasticSensitivity, setPlasticSensitivity] = useState(false);
  const [rejectBoundary, setRejectBoundary] =
    useState<CollectionClimateScenario["rejectedDisposalBoundary"]>("UNKNOWN");
  const [lossBoundary, setLossBoundary] =
    useState<CollectionClimateScenario["postTreatmentLossBoundary"]>("UNKNOWN");
  const [additionalClimate, setAdditionalClimate] = useState({
    travel: "",
    logistics: "",
    equipment: "",
    other: "",
  });
  const [safeHandlingConfirmed, setSafeHandlingConfirmed] = useState(false);
  const [observedCategories, setObservedCategories] = useState<string[]>([]);
  const [useReferenceComposition, setUseReferenceComposition] = useState(true);
  const [composition, setComposition] = useState<Record<string, string>>({});
  const [metalMaterial, setMetalMaterial] = useState<
    "STEEL" | "ALUMINIUM" | null
  >(null);
  const [recyclingFractions, setRecyclingFractions] = useState<
    Record<string, string>
  >({});
  const [treatmentFractions, setTreatmentFractions] = useState<
    Record<string, string>
  >({});
  const [incorporationYields, setIncorporationYields] = useState<
    Record<string, string>
  >({});
  const [optimizationMode, setOptimizationMode] = useState<
    "effort" | "budget" | "local"
  >("effort");
  const fr = isFrench;
  const words = getAiCollectionScenarioCopy(fr);

  const parsedButts = parseOptionalNonNegative(buttsGoalText);
  const parsedCap = parseOptionalNonNegative(hoursCapText);
  const parsedAvailableMass = parseOptionalNonNegative(availableMassText);
  const parsedAvailableButts = parseOptionalNonNegative(availableButtsText);
  const capValid = parsedCap !== undefined;
  const availabilityValid =
    parsedAvailableMass !== undefined &&
    parsedAvailableButts !== undefined &&
    (parsedAvailableButts === null ||
      Number.isSafeInteger(parsedAvailableButts));
  const parsedIndividualHours = parseOptionalNonNegative(individualHoursText);
  const parsedCleanwalkDuration = parseOptionalNonNegative(
    cleanwalkDurationText,
  );
  const parsedParticipants = parseOptionalNonNegative(participantsText);
  const parsedCleanwalkCount = parseOptionalNonNegative(cleanwalkCountText);
  const parsedCumulativeAvailability = parseOptionalNonNegative(
    cumulativeAvailabilityText,
  );
  const parsedPreparationHours = parseOptionalNonNegative(preparationHoursText);
  const scheduleValid =
    typeof parsedIndividualHours === "number" &&
    typeof parsedCleanwalkDuration === "number" &&
    typeof parsedParticipants === "number" &&
    Number.isSafeInteger(parsedParticipants) &&
    parsedParticipants >= 1 &&
    typeof parsedCleanwalkCount === "number" &&
    Number.isSafeInteger(parsedCleanwalkCount) &&
    parsedCleanwalkCount >= 1 &&
    (parsedCumulativeAvailability === null ||
      typeof parsedCumulativeAvailability === "number") &&
    typeof parsedPreparationHours === "number";
  const schedule = scheduleValid
    ? resolveCollectionSchedule({
        consumptionPeriod: timePeriod,
        deliveryHorizon,
        individualAvailabilityHours: parsedIndividualHours!,
        cleanwalkDurationHours: parsedCleanwalkDuration!,
        participants: parsedParticipants!,
        cleanwalkCount: parsedCleanwalkCount!,
        cumulativeAvailablePersonHours: parsedCumulativeAvailability ?? null,
        preparationHours: parsedPreparationHours!,
      })
    : null;
  const effectivePersonHourCap =
    parsedCap === null
      ? typeof schedule?.maxPersonHours === "number"
        ? schedule.maxPersonHours
        : null
      : typeof parsedCap !== "number"
        ? null
        : typeof schedule?.maxPersonHours === "number"
          ? Math.min(parsedCap, schedule.maxPersonHours)
          : parsedCap;
  const buttsValid =
    parsedButts !== undefined &&
    (parsedButts === null || Number.isSafeInteger(parsedButts));
  const parsedSpecializedButtShare = parseOptionalNonNegative(
    specializedButtShareText,
  );
  const buttRouteSharesValid =
    parsedSpecializedButtShare !== undefined &&
    parsedSpecializedButtShare !== null &&
    parsedSpecializedButtShare <= 100;
  const baseParameters = useMemo(() => collectionScenario("central"), []);
  const parsedCustomParameters = {
    buttTreatmentFraction: parseOptionalNonNegative(
      customParameters.buttTreatmentFraction,
    ),
  };
  const parametersValid =
    parsedCustomParameters.buttTreatmentFraction !== undefined &&
    (parsedCustomParameters.buttTreatmentFraction === null ||
      parsedCustomParameters.buttTreatmentFraction <= 100);
  const scenarioParameters = useMemo(
    () => ({
      ...baseParameters,
      wasteRate: 5,
      buttRate: COLLECTION_PROFILES.find((profile) => profile.id === profileId)!
        .buttsPerPersonHour,
      buttTreatmentFraction:
        typeof parsedCustomParameters.buttTreatmentFraction === "number"
          ? parsedCustomParameters.buttTreatmentFraction / 100
          : baseParameters.buttTreatmentFraction,
    }),
    [baseParameters, profileId, parsedCustomParameters.buttTreatmentFraction],
  );
  const safeCategories = classifyLocalCollectionCandidates(
    observedCategories as (typeof COLLECTION_TERRAIN_CATEGORIES)[number][],
    observedCategories as (typeof COLLECTION_TERRAIN_CATEGORIES)[number][],
  );
  const householdRatio = parseOptionalNonNegative(householdRatioText);
  const householdShare = residualShareFromAdditionalPercent(
    householdRatio ?? null,
  );
  const effectiveHouseholdRatio = useReferenceComposition ? 0 : householdRatio;
  const householdSafe =
    (!useReferenceComposition && householdShare === 0) ||
    safeCategories.eligible.includes("mixed_residual");
  const compositionValues = useMemo(
    () =>
      Object.fromEntries(
        COLLECTION_CHARACTERIZATION_CATEGORIES.map((slug) => {
          const parsed = parseOptionalNonNegative(composition[slug] ?? "0");
          return [slug, parsed === null ? 0 : parsed];
        }),
      ),
    [composition],
  );
  const compositionValid =
    Object.values(compositionValues).every(
      (value) => value !== undefined && value !== null && value <= 100,
    ) &&
    Object.values(compositionValues).reduce<number>(
      (sum, value) => sum + (typeof value === "number" ? value : 0),
      0,
    ) <=
      100 + 1e-9;
  const destinationFractionsValid =
    COLLECTION_CHARACTERIZATION_CATEGORIES.every((slug) => {
      const recycle = parseOptionalNonNegative(
        recyclingFractions[slug] ??
          String(collectionScenario(level).recyclingFraction * 100),
      );
      const treatment = parseOptionalNonNegative(
        treatmentFractions[slug] ?? "100",
      );
      const yieldValue = parseOptionalNonNegative(
        incorporationYields[slug] ??
          String(collectionScenario(level).incorporationYield * 100),
      );
      return (
        recycle !== undefined &&
        recycle !== null &&
        recycle <= 100 &&
        treatment !== undefined &&
        treatment !== null &&
        treatment <= 100 &&
        yieldValue !== undefined &&
        yieldValue !== null &&
        yieldValue <= 100
      );
    });
  const asFraction = (value: string): number | null => {
    const parsed = parseOptionalNonNegative(value);
    return typeof parsed === "number" && parsed <= 100 ? parsed / 100 : null;
  };
  const recyclingSettings = Object.fromEntries(
    (["plastic", "metal", "glass"] as const).map((category) => [
      category,
      {
        orientation: useReferenceComposition
          ? 1
          : asFraction(
              recyclingFractions[category] ??
                String(baseParameters.recyclingFraction * 100),
            ),
        admission: useReferenceComposition
          ? category === "glass"
            ? COLLECTION_CLIMATE_REFERENCE.glassAdmission[level]
            : COLLECTION_CLIMATE_REFERENCE.admission[level]
          : undefined,
        treatment: useReferenceComposition
          ? 1
          : asFraction(treatmentFractions[category] ?? "100"),
        yield: useReferenceComposition
          ? category === "glass"
            ? COLLECTION_CLIMATE_REFERENCE.glassIncorporation[level]
            : COLLECTION_CLIMATE_REFERENCE.incorporation[level]
          : asFraction(
              incorporationYields[category] ??
                String(baseParameters.incorporationYield * 100),
            ),
      },
    ]),
  ) as RecyclingSettings;
  const franceCarbonTarget = cloudEstimate
    ? (calculateClimateContributions(cloudEstimate)?.targets.fr ?? null)
    : null;
  const hasGlassMass =
    useReferenceComposition || (compositionValues.glass ?? 0) > 0;
  const compositionSafe = useReferenceComposition
    ? (["plastic", "metal", "glass"] as const).every((slug) =>
        safeCategories.eligible.includes(slug),
      )
    : COLLECTION_CHARACTERIZATION_CATEGORIES.every((slug) => {
        const share = compositionValues[slug];
        return (
          typeof share !== "number" ||
          share === 0 ||
          (safeCategories.eligible.includes(slug) &&
            (slug !== "glass" || safeHandlingConfirmed))
        );
      });

  return {
    level,
    profileId,
    setProfileId,
    customParameters,
    setCustomParameters,
    preferredPercent,
    buttsGoalText,
    setButtsGoalText,
    hoursCapText,
    setHoursCapText,
    availableMassText,
    setAvailableMassText,
    availableButtsText,
    setAvailableButtsText,
    timePeriod,
    setTimePeriod,
    deliveryHorizon,
    setDeliveryHorizon,
    individualHoursText,
    setIndividualHoursText,
    cleanwalkDurationText,
    setCleanwalkDurationText,
    participantsText,
    setParticipantsText,
    cleanwalkCountText,
    setCleanwalkCountText,
    cumulativeAvailabilityText,
    setCumulativeAvailabilityText,
    preparationHoursText,
    setPreparationHoursText,
    diversificationThresholdText,
    setDiversificationThresholdText,
    carbonEnabled,
    setCarbonEnabled,
    recyclingEnabled,
    setRecyclingEnabled,
    residualDestination,
    setResidualDestination,
    householdRatioText,
    setHouseholdRatioText,
    householdDestination,
    setHouseholdDestination,
    specializedButtShareText,
    setSpecializedButtShareText,
    buttResidualDestination,
    setButtResidualDestination,
    providerCarbonComparabilityAccepted,
    setProviderCarbonComparabilityAccepted,
    plasticSensitivity,
    setPlasticSensitivity,
    rejectBoundary,
    setRejectBoundary,
    lossBoundary,
    setLossBoundary,
    additionalClimate,
    setAdditionalClimate,
    safeHandlingConfirmed,
    setSafeHandlingConfirmed,
    observedCategories,
    setObservedCategories,
    useReferenceComposition,
    setUseReferenceComposition,
    composition,
    setComposition,
    metalMaterial,
    setMetalMaterial,
    recyclingFractions,
    setRecyclingFractions,
    treatmentFractions,
    setTreatmentFractions,
    incorporationYields,
    setIncorporationYields,
    optimizationMode,
    setOptimizationMode,
    fr,
    words,
    parsedButts,
    parsedCap,
    parsedAvailableMass,
    parsedAvailableButts,
    capValid,
    availabilityValid,
    parsedIndividualHours,
    parsedCleanwalkDuration,
    parsedParticipants,
    parsedCleanwalkCount,
    parsedCumulativeAvailability,
    parsedPreparationHours,
    scheduleValid,
    schedule,
    effectivePersonHourCap,
    buttsValid,
    parsedSpecializedButtShare,
    buttRouteSharesValid,
    baseParameters,
    parsedCustomParameters,
    parametersValid,
    scenarioParameters,
    safeCategories,
    householdRatio,
    householdShare,
    effectiveHouseholdRatio,
    householdSafe,
    compositionValues,
    compositionValid,
    destinationFractionsValid,
    recyclingSettings,
    franceCarbonTarget,
    hasGlassMass,
    compositionSafe,
  };
}
