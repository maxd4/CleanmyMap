import { aggregateCigaretteButtsLots, type CigaretteButtsLotInput } from "@/lib/waste/cigarette-butts";
import type { Draft, DraftButtsLot } from "./action-participant-impact-editor";

type ParsedImpactDraft = {
  wasteKg: number | null;
  buttsCount: number | null;
  buttsMassKg: number | null;
  buttsLots: CigaretteButtsLotInput[] | null;
  hasWaste: boolean;
  hasButts: boolean;
} | { error: string };

function parseLotsDraft(draft: Draft, fr: boolean, wasteKg: number | null): ParsedImpactDraft {
  const parsedLots = parseButtsLots(draft.buttsLots ?? [], fr);
  if ("error" in parsedLots) return parsedLots;
  const lots = parsedLots.lots;
  if (hasAmbiguousLegacyButts(draft, lots.length)) {
    return { error: fr ? "L’ancienne mesure est ambiguë : choisissez explicitement la source du lot." : "The legacy measurement is ambiguous: explicitly choose the lot source." };
  }
  const hasWaste = wasteKg !== null;
  if (!areLotMeasurementsValid(wasteKg, lots)) {
    return { error: fr ? "Les mesures doivent être numériques et les identifiants de lots distincts." : "Measurements must be numeric and lot identifiers must be distinct." };
  }
  if (!hasWaste && lots.length === 0) {
    return { error: fr ? "Renseignez au moins une mesure, ou repassez en quote-part automatique." : "Enter at least one measurement, or switch back to automatic share." };
  }
  return { wasteKg, buttsLots: lots, buttsCount: null, buttsMassKg: null, hasWaste, hasButts: lots.length > 0 };
}

function parseButtsLots(sourceLots: DraftButtsLot[], fr: boolean): { lots: CigaretteButtsLotInput[] } | { error: string } {
  const lots: CigaretteButtsLotInput[] = [];
  for (const lot of sourceLots) {
    const value = parseButtsLotValue(lot);
    if (value === null) {
      return { error: fr ? "Chaque lot doit avoir une valeur valide." : "Each lot must have a valid value." };
    }
    lots.push({ id: lot.id, source: lot.source, value, condition: lot.condition });
  }
  return { lots };
}

function parseButtsLotValue(lot: DraftButtsLot): number | null {
  const value = lot.value.trim() === "" ? null : Number(lot.value);
  if (value === null || !Number.isFinite(value) || value < 0) return null;
  if (lot.source === "count" && !Number.isInteger(value)) return null;
  return value;
}

function hasAmbiguousLegacyButts(draft: Draft, lotCount: number): boolean {
  return lotCount === 0 && (draft.buttsCount.trim() !== "" || draft.buttsMassKg.trim() !== "");
}

function areLotMeasurementsValid(wasteKg: number | null, lots: CigaretteButtsLotInput[]): boolean {
  const invalidWaste = wasteKg !== null && !Number.isFinite(wasteKg);
  const duplicateLots = lots.length > 0 && aggregateCigaretteButtsLots(lots).lots.length !== lots.length;
  return !invalidWaste && !duplicateLots;
}

function parseLegacyDraft(draft: Draft, fr: boolean, wasteKg: number | null): ParsedImpactDraft {
  const buttsCount = draft.buttsCount.trim() === "" ? null : Number(draft.buttsCount);
  const buttsMassKg = draft.buttsMassKg.trim() === "" ? null : Number(draft.buttsMassKg);
  const hasWaste = wasteKg !== null;
  const hasButts = buttsCount !== null || buttsMassKg !== null;
  if ((hasWaste && !Number.isFinite(wasteKg)) || (hasButts && (!Number.isFinite(buttsCount ?? 0) || !Number.isFinite(buttsMassKg ?? 0)))) {
    return { error: fr ? "Les mesures doivent être numériques." : "Measurements must be numeric." };
  }
  if (!hasWaste && !hasButts) {
    return { error: fr ? "Renseignez au moins une mesure, ou repassez en quote-part automatique." : "Enter at least one measurement, or switch back to automatic share." };
  }
  return { wasteKg, buttsCount, buttsMassKg, buttsLots: null, hasWaste, hasButts };
}

export function parseDraft(draft: Draft, fr: boolean) {
  const wasteKg = draft.wasteKg.trim() === "" ? null : Number(draft.wasteKg);
  return draft.buttsLots !== null
    ? parseLotsDraft(draft, fr, wasteKg)
    : parseLegacyDraft(draft, fr, wasteKg);
}
