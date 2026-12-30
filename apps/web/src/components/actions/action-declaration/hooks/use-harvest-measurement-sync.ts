import { useCallback } from "react";
import type { ActionMegotsCondition } from "@/lib/actions/types";
import { normalizeCigaretteButtsMeasurementsFromUserInput } from "../../../../lib/waste/cigarette-butts-user-normalization";
import type { FormState } from "../model";
import {
  buildExistingMeasurements,
  buildLotMirrorUpdates,
  buildMeasurementContextUpdates,
  formatDerivedNumber,
  readValidCount,
  readValidMass,
} from "./use-harvest-measurement-helpers";

type UseHarvestMeasurementSyncParams = {
  form: FormState;
  updateFields: (updates: Partial<FormState>) => void;
};

function normalizeConditionMeasurement(
  form: FormState,
  condition: ActionMegotsCondition,
) {
  const existingMeasurements = buildExistingMeasurements(form);
  switch (form.cigaretteButtsInputSource) {
    case "count": {
      const count = readValidCount(form.cigaretteButtsCount);
      return count === null ? null : normalizeCigaretteButtsMeasurementsFromUserInput({
        cigaretteButtsCount: count,
        cigaretteButtsCondition: condition,
        cigaretteButtsInputSource: "count",
      }, { existingMeasurements });
    }
    case "mass":
    case "mass_kg": {
      const mass = readValidMass(form.wasteMegotsKg);
      return mass === null ? null : normalizeCigaretteButtsMeasurementsFromUserInput({
        cigaretteButtsMassKg: mass,
        cigaretteButtsCondition: condition,
        cigaretteButtsInputSource: "mass",
      }, { existingMeasurements });
    }
    case "volume_l": {
      const volume = readValidMass(form.cigaretteButtsVolumeLiters);
      return volume === null ? null : normalizeCigaretteButtsMeasurementsFromUserInput({
        cigaretteButtsVolumeLiters: volume,
        cigaretteButtsCondition: condition,
        cigaretteButtsInputSource: "volume_l",
      }, { existingMeasurements });
    }
    default:
      return null;
  }
}

function measurementDisplayUpdates(
  measurements: ReturnType<typeof normalizeCigaretteButtsMeasurementsFromUserInput>,
): Partial<FormState> {
  return {
    cigaretteButtsCount: measurements.cigaretteButtsCount === null
      ? ""
      : String(measurements.cigaretteButtsCount),
    ...massAndVolumeDisplayUpdates(measurements),
  };
}

function massAndVolumeDisplayUpdates(
  measurements: ReturnType<typeof normalizeCigaretteButtsMeasurementsFromUserInput>,
): Partial<FormState> {
  return {
    wasteMegotsKg: measurements.cigaretteButtsMassKg === null
      ? ""
      : formatDerivedNumber(measurements.cigaretteButtsMassKg),
    cigaretteButtsVolumeLiters: measurements.cigaretteButtsVolumeLiters === null
      ? ""
      : formatDerivedNumber(measurements.cigaretteButtsVolumeLiters),
  };
}

export function useHarvestMeasurementSync({ form, updateFields }: UseHarvestMeasurementSyncParams) {
  const syncMegotsWeightFromWeight = useCallback((rawValue: string) => {
    const normalized = normalizeCigaretteButtsMeasurementsFromUserInput({
      cigaretteButtsMassKg: rawValue.trim() === "" ? null : readValidMass(rawValue),
      cigaretteButtsCondition: form.wasteMegotsCondition || null,
      cigaretteButtsInputSource: rawValue.trim() === "" ? null : "mass",
    }, { existingMeasurements: buildExistingMeasurements(form) });
    updateFields({
      wasteMegotsKg: rawValue,
      cigaretteButtsInputSource: rawValue.trim() === ""
        ? normalized.cigaretteButtsInputSource ?? null
        : normalized.cigaretteButtsInputSource ?? "mass_kg",
      cigaretteButtsCount: normalized.cigaretteButtsCount === null ? "" : String(normalized.cigaretteButtsCount),
      cigaretteButtsVolumeLiters: normalized.cigaretteButtsVolumeLiters === null
        ? ""
        : formatDerivedNumber(normalized.cigaretteButtsVolumeLiters),
      ...buildMeasurementContextUpdates(normalized),
    });
  }, [form, updateFields]);

  const syncMegotsWeightFromCount = useCallback((rawValue: string) => {
    const normalized = normalizeCigaretteButtsMeasurementsFromUserInput({
      cigaretteButtsCount: rawValue.trim() === "" ? null : readValidCount(rawValue),
      cigaretteButtsCondition: form.wasteMegotsCondition || null,
      cigaretteButtsInputSource: rawValue.trim() === "" ? null : "count",
    }, { existingMeasurements: buildExistingMeasurements(form) });
    updateFields({
      cigaretteButtsCount: rawValue,
      cigaretteButtsInputSource: rawValue.trim() === ""
        ? normalized.cigaretteButtsInputSource ?? null
        : normalized.cigaretteButtsInputSource ?? "count",
      ...massAndVolumeDisplayUpdates(normalized),
      ...buildMeasurementContextUpdates(normalized),
    });
  }, [form, updateFields]);

  const syncMegotsVolume = useCallback((rawValue: string) => {
    const normalized = normalizeCigaretteButtsMeasurementsFromUserInput({
      cigaretteButtsVolumeLiters: rawValue.trim() === "" ? null : readValidMass(rawValue),
      cigaretteButtsCondition: form.wasteMegotsCondition || null,
      cigaretteButtsInputSource: rawValue.trim() === "" ? null : "volume_l",
    }, { existingMeasurements: buildExistingMeasurements(form) });
    updateFields({
      cigaretteButtsVolumeLiters: rawValue,
      cigaretteButtsInputSource: rawValue.trim() === ""
        ? normalized.cigaretteButtsInputSource ?? null
        : normalized.cigaretteButtsInputSource ?? "volume_l",
      ...measurementDisplayUpdates(normalized),
      ...buildMeasurementContextUpdates(normalized),
    });
  }, [form, updateFields]);

  const syncMegotsCondition = useCallback((condition: ActionMegotsCondition) => {
    if (form.cigaretteButtsLots !== null) {
      const nextLots = form.cigaretteButtsLots.map((lot) =>
        lot.historical ? lot : { ...lot, condition },
      );
      updateFields({
        wasteMegotsCondition: condition,
        cigaretteButtsCondition: condition,
        cigaretteButtsLots: nextLots,
        ...buildLotMirrorUpdates(nextLots, condition),
      });
      return;
    }

    const normalized = normalizeConditionMeasurement(form, condition);
    updateFields({
      wasteMegotsCondition: condition,
      cigaretteButtsCondition: condition,
      ...(normalized ? buildMeasurementContextUpdates(normalized) : {}),
      ...(normalized ? measurementDisplayUpdates(normalized) : {}),
    });
  }, [form, updateFields]);

  return {
    syncMegotsWeightFromWeight,
    syncMegotsWeightFromCount,
    syncMegotsVolume,
    syncMegotsCondition,
  };
}
