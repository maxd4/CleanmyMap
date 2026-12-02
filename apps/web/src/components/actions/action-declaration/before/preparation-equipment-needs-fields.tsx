"use client";

import { useMemo, useState } from "react";
import { CmmButton } from "@/components/ui/cmm-button";
import { CmmField, CmmInput } from "@/components/ui/cmm-field";
import { ACTION_EQUIPMENT_NEED_CATALOG, type ActionEquipmentNeedCatalogKey } from "@/lib/actions/preparation-contract";
import type { BaseSectionProps } from "./section-contract";

export function PreparationEquipmentNeedsFields({ form, updateField }: BaseSectionProps) {
  const [newCatalogKey, setNewCatalogKey] = useState<ActionEquipmentNeedCatalogKey | "">("");
  const [customLabel, setCustomLabel] = useState("");
  const availableCatalog = useMemo(() => ACTION_EQUIPMENT_NEED_CATALOG.filter(
    (option) => !form.equipmentNeeds.some((need) => need.catalogKey === option.key),
  ), [form.equipmentNeeds]);

  const updateNeeds = (next: typeof form.equipmentNeeds) => updateField("equipmentNeeds", next);
  const addCatalogNeed = () => {
    const option = ACTION_EQUIPMENT_NEED_CATALOG.find((item) => item.key === newCatalogKey);
    if (!option || form.equipmentNeeds.some((need) => need.catalogKey === option.key)) return;
    updateNeeds([...form.equipmentNeeds, { id: crypto.randomUUID(), catalogKey: option.key, label: option.label, quantity: 1 }]);
    setNewCatalogKey("");
  };
  const addCustomNeed = () => {
    const label = customLabel.trim();
    if (!label || label.length > 120 || form.equipmentNeeds.some((need) => need.catalogKey === null && need.label.trim().toLocaleLowerCase("fr-FR") === label.toLocaleLowerCase("fr-FR"))) return;
    updateNeeds([...form.equipmentNeeds, { id: crypto.randomUUID(), catalogKey: null, label, quantity: 1 }]);
    setCustomLabel("");
  };

  return <section className="space-y-3" aria-labelledby="before-equipment-needs-title" data-testid="preparation-equipment-needs">
    <div><h3 id="before-equipment-needs-title" className="text-sm font-bold text-emerald-950">Matériel nécessaire</h3><p className="mt-1 text-xs text-slate-600">Quantités demandées; les engagements et réceptions sont suivis séparément.</p></div>
    {form.equipmentNeeds.length ? <ul className="divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">{form.equipmentNeeds.map((need) => <li key={need.id} className="grid items-end gap-2 p-3 sm:grid-cols-[minmax(0,1fr)_8rem_auto]">
      <div className="min-w-0"><p className="font-semibold text-slate-900">{need.label}</p>{need.catalogKey === null ? <span className="text-xs text-slate-500">Personnalisé</span> : null}</div>
      <CmmField label="Quantité"><CmmInput aria-label={`Quantité nécessaire · ${need.label}`} type="number" min={1} max={10000} step={1} value={need.quantity} onChange={(event) => updateNeeds(form.equipmentNeeds.map((item) => item.id === need.id ? { ...item, quantity: Math.max(1, Math.min(10000, Math.trunc(Number(event.target.value) || 1))) } : item))} /></CmmField>
      <CmmButton type="button" size="sm" tone="secondary" onClick={() => updateNeeds(form.equipmentNeeds.filter((item) => item.id !== need.id))}>Retirer</CmmButton>
    </li>)}</ul> : <p className="rounded-xl bg-slate-50 p-3 text-sm text-slate-600">Aucun besoin quantifié ajouté.</p>}
    <div className="grid items-end gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
      <CmmField label="Ajouter un équipement"><select className="min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm" value={newCatalogKey} onChange={(event) => setNewCatalogKey(event.target.value as ActionEquipmentNeedCatalogKey | "")}><option value="">Choisir dans le catalogue</option>{availableCatalog.map((option) => <option key={option.key} value={option.key}>{option.label}</option>)}</select></CmmField>
      <CmmButton type="button" tone="secondary" disabled={!newCatalogKey} onClick={addCatalogNeed}>Ajouter</CmmButton>
    </div>
    <div className="grid items-end gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
      <CmmField label="Équipement personnalisé"><CmmInput maxLength={120} value={customLabel} onChange={(event) => setCustomLabel(event.target.value)} placeholder="Nom du matériel" /></CmmField>
      <CmmButton type="button" tone="secondary" disabled={!customLabel.trim() || form.equipmentNeeds.some((need) => need.catalogKey === null && need.label.trim().toLocaleLowerCase("fr-FR") === customLabel.trim().toLocaleLowerCase("fr-FR"))} onClick={addCustomNeed}>Ajouter</CmmButton>
    </div>
  </section>;
}
