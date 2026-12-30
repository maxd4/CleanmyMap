import type { ActionMegotsCondition } from "@/lib/actions/types";
import { MAX_CIGARETTE_BUTTS_COUNT, type CigaretteButtsLotInput, type ActionCigaretteButtsMeasurements } from "@/lib/waste/cigarette-butts";
import { normalizeCigaretteButtsMeasurementsFromUserInput } from "@/lib/waste/cigarette-butts-user-normalization";
import type { HarvestReferenceStatus } from "../utils/harvest-utils";
import { useActionPollutionScoreReferences } from "../../map/scores/action-pollution-score-references-context";
import { ACTION_MEASUREMENT_MAX_KG } from "@/lib/waste";
import type { CigaretteButtsLotDraft, FormState } from "../model";
export function resolveReferenceStatus(
  benchmark: number | null | undefined,
  sourceCount: number,
  isLoading: boolean,
): HarvestReferenceStatus {
  const hasRawReference =
    benchmark !== null &&
    benchmark !== undefined &&
    Number.isFinite(benchmark) &&
    benchmark >= 0;
  if (hasRawReference && sourceCount >= 2) return "available";
  if (hasRawReference) return "insufficient";
  return isLoading ? "loading" : "unavailable";
}

type HarvestReferenceMetric = {
  benchmark: number | null;
  sourceCount: number;
  unitLabel: "unité opérationnelle" | "collecteur";
  referenceLabel:
    | "Moyenne contextuelle pondérée"
    | "Moyenne historique par personne ayant ramassé";
  usesContextualUnits: boolean;
};

type ResolvedHarvestReference = {
  waste: HarvestReferenceMetric;
  butts: HarvestReferenceMetric;
};

function isUsableReference(
  value: number | null | undefined,
  sourceCount: number,
): value is number {
  return (
    value !== null &&
    value !== undefined &&
    Number.isFinite(value) &&
    value >= 0 &&
    sourceCount >= 2
  );
}

export function resolveHarvestReference(
  actionContext: FormState["actionContext"],
  globalReference: ReturnType<
    typeof useActionPollutionScoreReferences
  >["collectionReferences"],
  contextualReferences: ReturnType<
    typeof useActionPollutionScoreReferences
  >["contextualCollectionReferences"],
): ResolvedHarvestReference {
  const contextual =
    actionContext === "citizen" ||
    actionContext === "company" ||
    actionContext === "school"
      ? contextualReferences[actionContext]
      : undefined;

  function resolveMetric(
    contextualValue: number | null | undefined,
    contextualSourceCount: number,
    globalValue: number | null | undefined,
    globalSourceCount: number,
  ): HarvestReferenceMetric {
    if (isUsableReference(contextualValue, contextualSourceCount)) {
      return {
        benchmark: contextualValue,
        sourceCount: contextualSourceCount,
        unitLabel: "unité opérationnelle",
        referenceLabel: "Moyenne contextuelle pondérée",
        usesContextualUnits: true,
      };
    }

    if (isUsableReference(globalValue, globalSourceCount)) {
      return {
        benchmark: globalValue,
        sourceCount: globalSourceCount,
        unitLabel: "collecteur",
        referenceLabel: "Moyenne historique par personne ayant ramassé",
        usesContextualUnits: false,
      };
    }

    // Keep the most specific available reference for an explicit insufficient
    // or unavailable status. It is not used for a ratio until its source count
    // satisfies the canonical minimum in deriveWasteComparison().
    if (
      contextual &&
      ((contextualValue !== null && contextualValue !== undefined) ||
        contextualSourceCount > 0)
    ) {
      return {
        benchmark: contextualValue ?? null,
        sourceCount: contextualSourceCount,
        unitLabel: "unité opérationnelle",
        referenceLabel: "Moyenne contextuelle pondérée",
        usesContextualUnits: true,
      };
    }

    return {
      benchmark: globalValue ?? null,
      sourceCount: globalSourceCount,
      unitLabel: "collecteur",
      referenceLabel: "Moyenne historique par personne ayant ramassé",
      usesContextualUnits: false,
    };
  }

  return {
    waste: resolveMetric(
      contextual?.wastePerEffectiveUnit,
      contextual?.wasteSourceCount ?? 0,
      globalReference?.wastePerCollector,
      globalReference?.wasteSourceCount ?? 0,
    ),
    butts: resolveMetric(
      contextual?.buttsPerEffectiveUnit,
      contextual?.buttsSourceCount ?? 0,
      globalReference?.buttsPerCollector,
      globalReference?.buttsSourceCount ?? 0,
    ),
  };
}

export function readParticipantCount(rawValue: string): number | null {
  if (rawValue.trim() === "") return null;
  const value = Number(rawValue);
  return Number.isInteger(value) && value >= 0 ? value : null;
}

export function readValidCount(rawValue: string): number | null {
  if (rawValue.trim() === "") {
    return null;
  }
  const parsed = Number(rawValue);
  return Number.isInteger(parsed) &&
    parsed >= 0 &&
    parsed <= MAX_CIGARETTE_BUTTS_COUNT
    ? parsed
    : null;
}

export function readValidMass(rawValue: string): number | null {
  if (rawValue.trim() === "") {
    return null;
  }
  const parsed = Number(rawValue);
  return Number.isFinite(parsed) &&
    parsed >= 0 &&
    parsed <= ACTION_MEASUREMENT_MAX_KG
    ? parsed
    : null;
}

export function formatDerivedNumber(value: number): string {
  if (!Number.isFinite(value) || value < 0) {
    return "";
  }
  return Number(value.toFixed(6)).toString();
}

export function buildExistingMeasurements(
  form: FormState,
): ActionCigaretteButtsMeasurements | null {
  const count = readValidCount(form.cigaretteButtsCount);
  const mass = readValidMass(form.wasteMegotsKg);
  const volume = readValidMass(form.cigaretteButtsVolumeLiters);
  const hasContext =
    count !== null ||
    mass !== null ||
    volume !== null ||
    form.cigaretteButtsInputSource !== null ||
    form.cigaretteButtsCountProvenance !== "unknown" ||
    form.cigaretteButtsMassProvenance !== "unknown" ||
    form.cigaretteButtsVolumeProvenance !== "unknown" ||
    form.cigaretteButtsConversionFormulaVersion !== null ||
    form.cigaretteButtsVolumeConversionFormulaVersion !== null;

  return hasContext
    ? {
        cigaretteButtsCount: count,
        cigaretteButtsMassKg: mass,
        cigaretteButtsVolumeLiters: volume,
        cigaretteButtsCondition: form.wasteMegotsCondition || null,
        cigaretteButtsCountProvenance: form.cigaretteButtsCountProvenance,
        cigaretteButtsMassProvenance: form.cigaretteButtsMassProvenance,
        cigaretteButtsVolumeProvenance: form.cigaretteButtsVolumeProvenance,
        cigaretteButtsConversionFormulaVersion:
          form.cigaretteButtsConversionFormulaVersion,
        cigaretteButtsVolumeConversionFormulaVersion:
          form.cigaretteButtsVolumeConversionFormulaVersion,
        cigaretteButtsInputSource: form.cigaretteButtsInputSource,
      }
    : null;
}

export function buildMeasurementContextUpdates(
  measurements: ActionCigaretteButtsMeasurements,
): Partial<FormState> {
  return {
    cigaretteButtsCountProvenance: measurements.cigaretteButtsCountProvenance,
    cigaretteButtsMassProvenance: measurements.cigaretteButtsMassProvenance,
    cigaretteButtsVolumeProvenance: measurements.cigaretteButtsVolumeProvenance,
    cigaretteButtsConversionFormulaVersion:
      measurements.cigaretteButtsConversionFormulaVersion,
    cigaretteButtsVolumeConversionFormulaVersion:
      measurements.cigaretteButtsVolumeConversionFormulaVersion ?? null,
    ...(measurements.cigaretteButtsInputSource !== undefined
      ? { cigaretteButtsInputSource: measurements.cigaretteButtsInputSource }
      : {}),
  };
}

export function parseDraftLot(
  draft: CigaretteButtsLotDraft,
): CigaretteButtsLotInput | null {
  if (!draft.id.trim() || draft.value.trim() === "") return null;
  const value = Number(draft.value);
  if (!Number.isFinite(value) || value < 0 || !draft.condition) return null;
  if (draft.source === "count" && !Number.isInteger(value)) return null;
  return {
    id: draft.id,
    source: draft.source,
    value,
    condition: draft.condition,
  };
}

export function buildLegacyLotDraft(form: FormState): CigaretteButtsLotDraft[] {
  if (
    form.cigaretteButtsInputSource === "count" &&
    form.cigaretteButtsCount.trim()
  ) {
    return [
      {
        id: "legacy-count",
        source: "count",
        value: form.cigaretteButtsCount,
        condition: form.wasteMegotsCondition,
      },
    ];
  }
  if (
    (form.cigaretteButtsInputSource === "mass" ||
      form.cigaretteButtsInputSource === "mass_kg") &&
    form.wasteMegotsKg.trim()
  ) {
    return [
      {
        id: "legacy-mass",
        source: "mass_kg",
        value: form.wasteMegotsKg,
        condition: form.wasteMegotsCondition,
      },
    ];
  }
  if (
    form.cigaretteButtsInputSource === "volume_l" &&
    form.cigaretteButtsVolumeLiters.trim()
  ) {
    return [
      {
        id: "legacy-volume",
        source: "volume_l",
        value: form.cigaretteButtsVolumeLiters,
        condition: form.wasteMegotsCondition,
      },
    ];
  }
  if (form.cigaretteButtsCount.trim() && !form.wasteMegotsKg.trim()) {
    return [
      {
        id: "legacy-count",
        source: "count",
        value: form.cigaretteButtsCount,
        condition: form.wasteMegotsCondition,
      },
    ];
  }
  if (form.wasteMegotsKg.trim() && !form.cigaretteButtsCount.trim()) {
    return [
      {
        id: "legacy-mass",
        source: "mass_kg",
        value: form.wasteMegotsKg,
        condition: form.wasteMegotsCondition,
      },
    ];
  }
  if (
    form.cigaretteButtsVolumeLiters.trim() &&
    !form.cigaretteButtsCount.trim() &&
    !form.wasteMegotsKg.trim()
  ) {
    return [
      {
        id: "legacy-volume",
        source: "volume_l",
        value: form.cigaretteButtsVolumeLiters,
        condition: form.wasteMegotsCondition,
      },
    ];
  }
  return [];
}

export function buildLotMirrorUpdates(
  lots: CigaretteButtsLotDraft[],
  globalCondition: ActionMegotsCondition | "",
): Partial<FormState> {
  const inputs = lots
    .map(parseDraftLot)
    .filter((lot): lot is CigaretteButtsLotInput => lot !== null);
  if (inputs.length === 0 && lots.length > 0) return {};
  const normalized = normalizeCigaretteButtsMeasurementsFromUserInput({
    cigaretteButtsLots: inputs,
  });
  return {
    cigaretteButtsCount:
      normalized.cigaretteButtsCount === null
        ? ""
        : String(normalized.cigaretteButtsCount),
    wasteMegotsKg:
      normalized.cigaretteButtsMassKg === null
        ? ""
        : formatDerivedNumber(normalized.cigaretteButtsMassKg),
    cigaretteButtsVolumeLiters:
      normalized.cigaretteButtsVolumeLiters === null
        ? ""
        : formatDerivedNumber(normalized.cigaretteButtsVolumeLiters),
    cigaretteButtsInputSource: null,
    cigaretteButtsCondition: globalCondition,
    wasteMegotsCondition: globalCondition,
    ...buildMeasurementContextUpdates(normalized),
  };
}
