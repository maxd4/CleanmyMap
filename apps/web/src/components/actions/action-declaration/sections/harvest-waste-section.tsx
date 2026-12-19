"use client";

import { createCollectionDraft, type CollectionDraft } from "../collection-draft";
import { getDraftCollectionTotal } from "../collection-draft";
import { CollectionRoutingEditor } from "../ui/collection-routing-editor";
import { Trash2 } from "lucide-react";

import type { FormState } from "../model";
import type { ValidationIssue } from "../model";
import {
  WasteCharacterizationSelector,

} from "@/components/waste/waste-characterization-selector";
import {
  ACTION_WASTE_MASS_RESOLUTION_KG,
  ACTION_MEASUREMENT_MAX_KG,

  type ActionWasteMeasurementMethod,
} from "@/lib/waste";
import { HarvestComparisonTrend, TrashBinGauge } from "../ui/harvest-gauges";
import type { HarvestReferenceStatus } from "../utils/harvest-utils";

type HarvestWasteSectionProps = {
  collectionDraft?: CollectionDraft | null;
  onCollectionDraftChange?: (draft: CollectionDraft) => void;
  wasteKg: string;
  onWasteKgChange: (value: string) => void;
  // Tri détaillé
  wasteMeasurementMethod: ActionWasteMeasurementMethod | "";
  wasteRecyclablesKg: string;
  wasteGlassKg: string;
  wasteHouseholdKg: string;
  wasteOtherKg: string;
  wasteCharacterizationKg?: FormState["wasteCharacterizationKg"];
  wasteUnusualObjects: string;
  wasteSpecialHandlingWaste: string;
  onMeasurementMethodChange: (value: ActionWasteMeasurementMethod | "") => void;
  notes: string;
  onTriChange: <K extends "wasteRecyclablesKg" | "wasteGlassKg" | "wasteHouseholdKg" | "wasteOtherKg" | "wasteCharacterizationKg" | "wasteUnusualObjects" | "wasteSpecialHandlingWaste" | "notes">(
    key: K, value: FormState[K]
  ) => void;
  hidePrimaryMeasurement?: boolean;
  wasteCurrentPerVolunteer: number | null;
  wasteBenchmarkPerVolunteer: number | null;
  /** Kept for typed compatibility with historical callers; the gauge uses the canonical average above. */
  wasteBenchmarkSourceCount?: number;
  wasteReferenceStatus?: HarvestReferenceStatus;
  wasteDeltaPercent?: number | null;
  wasteOperationalUnits?: number | null;
  wasteReferenceUnitLabel?: string;
  wasteReferenceLabel?: string;
  comparisonTone?: "emerald" | "orange" | "slate";
  validationIssues: ValidationIssue[];
};

const triInputCls = "w-full h-10 appearance-none rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-900 placeholder:text-slate-600 outline-none transition focus:border-emerald-400 focus:ring-2 focus:ring-emerald-500/15 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none";
function HarvestWasteHeader() {
  return <div className="flex items-center gap-2">
    <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-100"><Trash2 size={18} className="text-emerald-700" /></div>
    <div><h3 className="text-base font-black text-slate-950">Déchets collectés</h3><p className="text-xs text-slate-500">Masse totale hors mégots</p></div>
  </div>;
}

export function WasteMeasurementMethod({
  value,
  onChange,
}: { value: ActionWasteMeasurementMethod | ""; onChange: (value: ActionWasteMeasurementMethod | "") => void }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-xs font-medium text-slate-500">Méthode de mesure (facultatif)</span>
      <select value={value} onChange={(event) => onChange(event.target.value as ActionWasteMeasurementMethod | "")} className={triInputCls}>
        <option value="">Non renseignée</option>
        <option value="balance_suspendue">Balance suspendue</option>
        <option value="balance_au_sol">Balance au sol</option>
        <option value="estimation_visuelle">Estimation visuelle</option>
        <option value="autre">Autre</option>
        <option value="inconnue">Inconnue</option>
      </select>
    </label>
  );
}

export function HarvestWasteSection(props: HarvestWasteSectionProps) {
  const { collectionDraft: draft = null, onCollectionDraftChange, wasteKg, wasteRecyclablesKg,
    wasteGlassKg, wasteHouseholdKg, wasteMeasurementMethod, onMeasurementMethodChange,
    wasteUnusualObjects, wasteSpecialHandlingWaste, notes, onTriChange, validationIssues,
    wasteCurrentPerVolunteer, wasteBenchmarkPerVolunteer, wasteBenchmarkSourceCount = 0,
    wasteReferenceStatus, wasteDeltaPercent = null, wasteOperationalUnits = null,
    wasteReferenceUnitLabel = "collecteur", wasteReferenceLabel = "Moyenne historique par participant" } = props;
  const total = getDraftCollectionTotal(draft, { wasteKg, wasteRecyclablesKg, wasteGlassKg, wasteHouseholdKg });
  const updateDraft = (patch: Partial<CollectionDraft>) => {
    if (draft) onCollectionDraftChange?.({ ...draft, ...patch });
  };
  const massFields = [
    ["wasteRecyclablesKg", "Recyclables hors verre", wasteRecyclablesKg, "harvest-waste-recyclables-kg"],
    ["wasteGlassKg", "Verre", wasteGlassKg, "harvest-waste-glass-kg"],
    ["wasteHouseholdKg", "Ordures ménagères résiduelles", wasteHouseholdKg, "harvest-waste-household-kg"],
  ] as const;
  return <section className="min-w-0 space-y-4 rounded-3xl border border-emerald-100 bg-white p-4 sm:p-5">
    <HarvestWasteHeader />
    <div className="grid items-start gap-5 md:grid-cols-2">
      <div className="min-w-0 space-y-4">
        <WasteMeasurementMethod value={wasteMeasurementMethod} onChange={onMeasurementMethodChange} />
        {draft ? <>
          <fieldset className="space-y-2"><legend className="text-sm font-bold">Mode de déclaration</legend>
            {([["simple", "Simple"], ["detailed", "Caractérisation détaillée"]] as const).map(([mode, label]) =>
              <label key={mode} className="mr-3 inline-flex items-center gap-1 text-sm">
                <input type="radio" name="waste-mode" value={mode} checked={draft.mode === mode} onChange={() => updateDraft({ mode })} />{label}
              </label>)}
          </fieldset>
          {draft.mode === "simple" ? massFields.map(([key, label, value, id]) =>
            <label key={key} className="block space-y-1"><span className="text-sm font-semibold">{label} (kg) *</span>
              <input id={id} type="number" min="0" max={ACTION_MEASUREMENT_MAX_KG} step={ACTION_WASTE_MASS_RESOLUTION_KG}
                value={value} onChange={e => onTriChange(key, e.target.value)} className={triInputCls} required />
            </label>) : <>
            <p className="text-xs text-slate-600">Ventilez les matières sans double comptage. Cette liste s’inspire des caractérisations de terrain.</p>
            <WasteCharacterizationSelector detailed characterizationKg={draft.detailedKg} totalWasteKg={null}
              onCharacterizationChange={detailedKg => updateDraft({ detailedKg })}
              error={validationIssues.find(issue => issue.field === "wasteCharacterizationKg")?.message} />
            <label className="block space-y-1"><span className="text-sm font-semibold">Reliquat non caractérisé (kg) *</span>
              <input type="number" min="0" max={ACTION_MEASUREMENT_MAX_KG} step={ACTION_WASTE_MASS_RESOLUTION_KG}
                value={draft.remainderKg} onChange={e => updateDraft({ remainderKg: e.target.value })} className={triInputCls} required />
              <span className="text-xs text-slate-600">Saisissez 0 si la ventilation est exhaustive.</span>
            </label>
          </>}
          <label className="block space-y-1"><span className="text-sm font-semibold">Déchets particuliers admissibles (kg, facultatif)</span>
            <input type="number" min="0" max={ACTION_MEASUREMENT_MAX_KG} step={ACTION_WASTE_MASS_RESOLUTION_KG}
              value={draft.specialKg} onChange={e => updateDraft({ specialKg: e.target.value })} className={triInputCls} />
          </label>
        </> : <div className="space-y-2"><p className="text-sm text-slate-600">Mesure historique conservée · {total === null ? "inconnue" : `${total} kg`}</p>
          <button type="button" className="text-sm font-semibold text-emerald-700" onClick={() => onCollectionDraftChange?.(createCollectionDraft())}>Commencer une nouvelle ventilation</button></div>}
        <label className="block space-y-1"><span className="text-xs font-semibold">Objets insolites</span>
          <textarea value={wasteUnusualObjects} maxLength={2000} onChange={e => onTriChange("wasteUnusualObjects", e.target.value)} className={triInputCls} /></label>
        <label className="block space-y-1"><span className="text-xs font-semibold">Déchets particuliers et filière spécialisée</span>
          <textarea value={wasteSpecialHandlingWaste} maxLength={2000} onChange={e => onTriChange("wasteSpecialHandlingWaste", e.target.value)} className={triInputCls} /></label>
        <label className="block space-y-1"><span className="text-xs font-semibold">Notes générales</span>
          <textarea value={notes} onChange={e => onTriChange("notes", e.target.value)} className={triInputCls} /></label>
        {draft && <CollectionRoutingEditor label="Orientation des déchets" value={draft.wasteRouting}
          onChange={wasteRouting => updateDraft({ wasteRouting })} />}
      </div>
      <div className="min-w-0 space-y-3">
        <label className="block space-y-1"><span className="text-sm font-bold">Total hors mégots (kg)</span>
          <input id="harvest-waste-kg" readOnly value={total ?? ""} placeholder="À compléter" className={triInputCls} /></label>
        <TrashBinGauge value={total} currentPerVolunteer={wasteCurrentPerVolunteer}
          benchmarkPerVolunteer={wasteBenchmarkPerVolunteer} benchmarkSourceCount={wasteBenchmarkSourceCount}
          referenceStatus={wasteReferenceStatus ?? (wasteBenchmarkPerVolunteer === null ? "unavailable" : "available")}
          currentTotal={total} currentUnitDenominator={wasteOperationalUnits}
          referenceUnitLabel={wasteReferenceUnitLabel} referenceLabel={wasteReferenceLabel} />
        <HarvestComparisonTrend currentPerVolunteer={wasteCurrentPerVolunteer}
          benchmarkPerVolunteer={wasteBenchmarkPerVolunteer} deltaPercent={wasteDeltaPercent}
          benchmarkSourceCount={wasteBenchmarkSourceCount} testId="waste-comparison-trend"
          unitLabel={`par ${wasteReferenceUnitLabel}`} comparisonLabel="moyenne" />
      </div>
    </div>
  </section>;
}
