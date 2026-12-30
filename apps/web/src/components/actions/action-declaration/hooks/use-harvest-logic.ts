import { getDraftCollectionTotal } from "../collection-draft";
import {
  buildExistingMeasurements,
  parseDraftLot,
  readParticipantCount,
  readValidCount,
  readValidMass,
  resolveHarvestReference,
  resolveReferenceStatus,
} from "./use-harvest-measurement-helpers";

import { normalizeCigaretteButtsMeasurements } from "@/lib/waste/cigarette-butts-lot-normalization";
import { normalizeCigaretteButtsMeasurementsFromUserInput } from "@/lib/waste/cigarette-butts-user-normalization";
import type { CigaretteButtsLotInput, CigaretteButtsLotResult, ActionCigaretteButtsMeasurements } from "@/lib/waste/cigarette-butts";
import {
  deriveWasteComparison,
  type HarvestReferenceStatus,
  type WasteComparisonTone,
} from "../utils/harvest-utils";
import { deriveContextualCollectionUnits } from "@/lib/actions/action-collection-reference-averages-shared";
import {
  deriveVolunteerCountFromForm,
  getVolunteerActionCompositionValidationMessage,
} from "@/lib/actions/volunteer-participation";
import { useMemo } from "react";
import { useHarvestLotActions } from "./use-harvest-lot-actions";
import { useHarvestMeasurementSync } from "./use-harvest-measurement-sync";
import { useActionPollutionScoreReferences } from "../../map/scores/action-pollution-score-references-context";
import type { ActionMegotsCondition } from "@/lib/actions/types";
import type { CigaretteButtsLotDraft, FormState } from "../model";

type UseHarvestLogicParams = {
  form: FormState;
  updateFields: (updates: Partial<FormState>) => void;
};

export type UseHarvestLogicResult = {
  wasteCurrentPerVolunteer: number | null;
  wasteBenchmarkPerVolunteer: number | null;
  wasteBenchmarkSourceCount: number;
  wasteReferenceStatus: HarvestReferenceStatus;
  wasteDeltaPercent: number | null;
  wasteOperationalUnits: number | null;
  wasteReferenceUnitLabel: string;
  wasteReferenceLabel: string;
  comparisonTone: WasteComparisonTone;
  megotsKg: number | null;
  megotsCount: number | null;
  megotsCurrentPerVolunteer: number | null;
  megotsBenchmarkPerVolunteer: number | null;
  megotsBenchmarkSourceCount: number;
  megotsReferenceStatus: HarvestReferenceStatus;
  megotsDeltaPercent: number | null;
  megotsOperationalUnits: number | null;
  megotsReferenceUnitLabel: string;
  megotsReferenceLabel: string;
  megotsComparisonTone: WasteComparisonTone;
  cigaretteButtsCountProvenance: string;
  cigaretteButtsMassProvenance: string;
  cigaretteButtsVolumeProvenance: string;
  cigaretteButtsInputSource: string | null;
  cigaretteButtsConversionFormulaVersion: string | null;
  cigaretteButtsVolumeConversionFormulaVersion: string | null;
  megotsCounted: number;
  megotsEstimated: number;
  megotsMeasuredMassKg: number;
  megotsEstimatedMassKg: number;
  megotsLotResults: CigaretteButtsLotResult[];
  hasExplicitMegotsLots: boolean;
  addMegotsLot: () => void;
  updateMegotsLot: (
    id: string,
    patch: Partial<Pick<CigaretteButtsLotDraft, "source" | "value">>,
  ) => void;
  removeMegotsLot: (id: string) => void;
  moveMegotsLot: (id: string, direction: -1 | 1) => void;
  syncMegotsWeightFromWeight: (rawValue: string) => void;
  syncMegotsWeightFromCount: (rawValue: string) => void;
  syncMegotsVolume: (rawValue: string) => void;
  syncMegotsCondition: (rawValue: ActionMegotsCondition) => void;
};

type DerivedHarvestMetrics = Omit<
  UseHarvestLogicResult,
  | "syncMegotsWeightFromWeight"
  | "syncMegotsWeightFromCount"
  | "syncMegotsVolume"
  | "syncMegotsCondition"
  | "addMegotsLot"
  | "updateMegotsLot"
  | "removeMegotsLot"
  | "moveMegotsLot"
>;

type HarvestOperationalUnits = {
  waste: number | null;
  butts: number | null;
};

function deriveOperationalUnits(
  form: FormState,
  harvestReference: ReturnType<typeof resolveHarvestReference>,
): HarvestOperationalUnits {
  const childrenCount = readParticipantCount(form.childrenCount);
  const adultCount = readParticipantCount(form.adultCount);
  const retiredCount = readParticipantCount(form.retiredCount);
  const volunteersCount = deriveVolunteerCountFromForm({
    childrenCount: form.childrenCount,
    adultCount: form.adultCount,
    retiredCount: form.retiredCount,
  });
  const collectorsCount = readParticipantCount(form.collectorsCount);
  const compositionValid = getVolunteerActionCompositionValidationMessage({
    volunteersCount,
    childrenCount,
    retiredCount,
  }) === null;
  const contextualUnits = form.actionContext === "citizen"
    || form.actionContext === "company"
    || form.actionContext === "school"
    ? compositionValid
      ? deriveContextualCollectionUnits({
          actionContext: form.actionContext,
          childrenCount,
          adultCount,
          retiredCount,
          volunteersCount,
        })
      : { wasteUnits: null, buttsUnits: null }
    : { wasteUnits: volunteersCount, buttsUnits: volunteersCount };
  return {
    waste: harvestReference.waste.usesContextualUnits ? contextualUnits.wasteUnits : collectorsCount,
    butts: harvestReference.butts.usesContextualUnits ? contextualUnits.buttsUnits : collectorsCount,
  };
}

function deriveCigaretteButtsMeasurements(form: FormState): ActionCigaretteButtsMeasurements {
  if (form.cigaretteButtsLots !== null) {
    return normalizeCigaretteButtsMeasurementsFromUserInput({
      cigaretteButtsLots: form.cigaretteButtsLots
        .map(parseDraftLot)
        .filter((lot): lot is CigaretteButtsLotInput => lot !== null),
    });
  }
  const input = {
    cigaretteButtsCount: readValidCount(form.cigaretteButtsCount),
    cigaretteButtsMassKg: readValidMass(form.wasteMegotsKg),
    cigaretteButtsVolumeLiters: readValidMass(form.cigaretteButtsVolumeLiters),
    cigaretteButtsCondition: form.wasteMegotsCondition || null,
  };
  if (form.cigaretteButtsInputSource === "unknown") {
    return normalizeCigaretteButtsMeasurements({
      ...input,
      cigaretteButtsCountProvenance: form.cigaretteButtsCountProvenance,
      cigaretteButtsMassProvenance: form.cigaretteButtsMassProvenance,
      cigaretteButtsVolumeProvenance: form.cigaretteButtsVolumeProvenance,
      cigaretteButtsConversionFormulaVersion: form.cigaretteButtsConversionFormulaVersion,
      cigaretteButtsVolumeConversionFormulaVersion: form.cigaretteButtsVolumeConversionFormulaVersion,
      cigaretteButtsInputSource: "unknown",
    });
  }
  return normalizeCigaretteButtsMeasurementsFromUserInput({
    ...input,
    cigaretteButtsInputSource: form.cigaretteButtsInputSource,
  }, { existingMeasurements: buildExistingMeasurements(form) });
}

function deriveHarvestMetrics(
  form: FormState,
  collectionReferences: ReturnType<
    typeof useActionPollutionScoreReferences
  >["collectionReferences"],
  contextualCollectionReferences: ReturnType<
    typeof useActionPollutionScoreReferences
  >["contextualCollectionReferences"],
  referencesLoading: boolean,
): DerivedHarvestMetrics {
  const harvestReference = resolveHarvestReference(
    form.actionContext,
    collectionReferences,
    contextualCollectionReferences,
  );
  const operationalUnits = deriveOperationalUnits(form, harvestReference);
  const wasteKg = getDraftCollectionTotal(form.collectionDeclaration, form);
  const wasteComparison = deriveWasteComparison({
    wasteKg,
    operationalUnits:
      harvestReference.waste.benchmark === null ? null : operationalUnits.waste,
    benchmarkPerVolunteer: harvestReference.waste.benchmark,
    benchmarkSourceCount: harvestReference.waste.sourceCount,
  });
  const cigaretteButtsMeasurements = deriveCigaretteButtsMeasurements(form);
  const megotsComparison = deriveWasteComparison({
    wasteKg: cigaretteButtsMeasurements.cigaretteButtsCount,
    operationalUnits:
      harvestReference.butts.benchmark === null ? null : operationalUnits.butts,
    benchmarkPerVolunteer: harvestReference.butts.benchmark,
    benchmarkSourceCount: harvestReference.butts.sourceCount,
  });
  return {
    wasteCurrentPerVolunteer: wasteComparison.currentPerVolunteer,
    wasteBenchmarkPerVolunteer: wasteComparison.benchmarkPerVolunteer,
    wasteBenchmarkSourceCount: harvestReference.waste.sourceCount,
    wasteReferenceStatus: resolveReferenceStatus(
      harvestReference.waste.benchmark,
      harvestReference.waste.sourceCount,
      referencesLoading,
    ),
    wasteDeltaPercent: wasteComparison.deltaPercent,
    wasteOperationalUnits: operationalUnits.waste,
    wasteReferenceUnitLabel: harvestReference.waste.unitLabel,
    wasteReferenceLabel: harvestReference.waste.referenceLabel,
    comparisonTone: wasteComparison.tone,
    megotsKg: cigaretteButtsMeasurements.cigaretteButtsMassKg,
    megotsCount: cigaretteButtsMeasurements.cigaretteButtsCount,
    megotsCurrentPerVolunteer: megotsComparison.currentPerVolunteer,
    megotsBenchmarkPerVolunteer: megotsComparison.benchmarkPerVolunteer,
    megotsBenchmarkSourceCount: harvestReference.butts.sourceCount,
    megotsReferenceStatus: resolveReferenceStatus(
      harvestReference.butts.benchmark,
      harvestReference.butts.sourceCount,
      referencesLoading,
    ),
    megotsDeltaPercent: megotsComparison.deltaPercent,
    megotsOperationalUnits: operationalUnits.butts,
    megotsReferenceUnitLabel: harvestReference.butts.unitLabel,
    megotsReferenceLabel: harvestReference.butts.referenceLabel,
    megotsComparisonTone: megotsComparison.tone,
    cigaretteButtsCountProvenance:
      cigaretteButtsMeasurements.cigaretteButtsCountProvenance,
    cigaretteButtsMassProvenance:
      cigaretteButtsMeasurements.cigaretteButtsMassProvenance,
    cigaretteButtsVolumeProvenance:
      cigaretteButtsMeasurements.cigaretteButtsVolumeProvenance,
    cigaretteButtsInputSource:
      cigaretteButtsMeasurements.cigaretteButtsInputSource ?? null,
    cigaretteButtsConversionFormulaVersion:
      cigaretteButtsMeasurements.cigaretteButtsConversionFormulaVersion,
    cigaretteButtsVolumeConversionFormulaVersion:
      cigaretteButtsMeasurements.cigaretteButtsVolumeConversionFormulaVersion ??
      null,
    megotsCounted:
      cigaretteButtsMeasurements.cigaretteButtsLotsSummary?.countedCount ?? 0,
    megotsEstimated:
      cigaretteButtsMeasurements.cigaretteButtsLotsSummary?.estimatedCount ?? 0,
    megotsMeasuredMassKg:
      cigaretteButtsMeasurements.cigaretteButtsLotsSummary?.measuredMassKg ?? 0,
    megotsEstimatedMassKg:
      cigaretteButtsMeasurements.cigaretteButtsLotsSummary?.estimatedMassKg ??
      0,
    megotsLotResults: cigaretteButtsMeasurements.cigaretteButtsLotResults ?? [],
    hasExplicitMegotsLots: form.cigaretteButtsLots !== null,
  };
}

export function useHarvestLogic({ form, updateFields }: UseHarvestLogicParams): UseHarvestLogicResult {
  const { collectionReferences = null, contextualCollectionReferences = {}, isLoading = false } = useActionPollutionScoreReferences();
  const derived = useMemo(() => deriveHarvestMetrics(form, collectionReferences, contextualCollectionReferences, isLoading), [form, collectionReferences, contextualCollectionReferences, isLoading]);
  const lotActions = useHarvestLotActions({ form, updateFields });
  const measurementSync = useHarvestMeasurementSync({ form, updateFields });
  return { ...derived, ...lotActions, ...measurementSync };
}
