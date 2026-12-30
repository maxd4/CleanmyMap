import { useCallback } from "react";
import type { FormState } from "../model";
import type { CigaretteButtsLotDraft } from "../model";
import { buildLegacyLotDraft, buildLotMirrorUpdates } from "./use-harvest-measurement-helpers";

type UseHarvestLotActionsParams = {
  form: FormState;
  updateFields: (updates: Partial<FormState>) => void;
};

export function useHarvestLotActions({ form, updateFields }: UseHarvestLotActionsParams) {
  const addMegotsLot = useCallback(() => {
    const currentLots = form.cigaretteButtsLots ?? buildLegacyLotDraft(form);
    const legacyMeasurementIsComplete = form.cigaretteButtsLots === null
      && currentLots.length === 0
      && form.cigaretteButtsCount.trim() !== ""
      && form.wasteMegotsKg.trim() !== "";
    if (legacyMeasurementIsComplete) return;

    const id = typeof globalThis.crypto?.randomUUID === "function"
      ? globalThis.crypto.randomUUID()
      : `lot-${Date.now()}-${currentLots.length}`;
    updateFields({
      cigaretteButtsLots: [...currentLots, {
        id,
        source: "count",
        value: "",
        condition: form.wasteMegotsCondition,
      }],
      ...buildLotMirrorUpdates(currentLots, form.wasteMegotsCondition),
    });
  }, [form, updateFields]);

  const updateMegotsLot = useCallback((
    id: string,
    patch: Partial<Pick<CigaretteButtsLotDraft, "source" | "value">>,
  ) => {
    const currentLots = form.cigaretteButtsLots ?? buildLegacyLotDraft(form);
    const nextLots = currentLots.map((lot) => lot.id === id ? { ...lot, ...patch } : lot);
    updateFields({
      cigaretteButtsLots: nextLots,
      ...buildLotMirrorUpdates(nextLots, form.wasteMegotsCondition),
    });
  }, [form, updateFields]);

  const removeMegotsLot = useCallback((id: string) => {
    const currentLots = form.cigaretteButtsLots ?? buildLegacyLotDraft(form);
    const nextLots = currentLots.filter((lot) => lot.id !== id);
    updateFields({
      cigaretteButtsLots: nextLots,
      ...buildLotMirrorUpdates(nextLots, form.wasteMegotsCondition),
    });
  }, [form, updateFields]);

  const moveMegotsLot = useCallback((id: string, direction: -1 | 1) => {
    const currentLots = form.cigaretteButtsLots ?? buildLegacyLotDraft(form);
    const index = currentLots.findIndex((lot) => lot.id === id);
    const nextIndex = index + direction;
    if (index < 0 || nextIndex < 0 || nextIndex >= currentLots.length) return;
    const nextLots = [...currentLots];
    const [lot] = nextLots.splice(index, 1);
    if (!lot) return;
    nextLots.splice(nextIndex, 0, lot);
    updateFields({
      cigaretteButtsLots: nextLots,
      ...buildLotMirrorUpdates(nextLots, form.wasteMegotsCondition),
    });
  }, [form, updateFields]);

  return { addMegotsLot, updateMegotsLot, removeMegotsLot, moveMegotsLot };
}
