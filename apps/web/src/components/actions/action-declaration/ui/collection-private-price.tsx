"use client";

import type { PrivatePriceDraft } from "../collection-draft";

export function CollectionPrivatePrice({ value, onChange }: { value: PrivatePriceDraft; onChange: (value: PrivatePriceDraft) => void }) {
  const unavailable = value.loadState === "forbidden" || value.loadState === "error";
  return <fieldset disabled={unavailable} className="space-y-2 rounded-xl border border-slate-200 p-3">
    <legend className="text-sm font-bold">Prix des mégots, privé</legend>
    <p className="text-xs text-slate-600">Visible aux responsables autorisés de l’action. Le montant saisi reste en mémoire jusqu’à l’envoi.</p>
    {value.loadState === "loading" && <p role="status" className="text-xs">Chargement du prix privé…</p>}
    {unavailable && <p role="status" className="text-xs">
      {value.loadState === "forbidden" ? "Accès au prix privé refusé." : "Lecture du prix privé indisponible."}
      {" "}{value.changed ? "Votre saisie locale est conservée." : "Vous pouvez modifier les autres résultats sans changer le prix enregistré."}
    </p>}
    <label className="block space-y-1"><span className="text-xs font-semibold">Montant</span>
      <select value={value.status} className="w-full rounded-lg border p-2 text-sm"
        onChange={e => onChange({ ...value, status: e.target.value as PrivatePriceDraft["status"] })}>
        <option value="unknown">Inconnu</option><option value="free">Gratuité déclarée</option><option value="paid">Montant payé</option>
      </select></label>
    {value.status === "paid" && <label className="block space-y-1"><span className="text-xs font-semibold">Montant payé (EUR)</span>
      <input type="number" min="0.01" max="1000000" step="0.01" required value={value.euros}
        onChange={e => onChange({ ...value, euros: e.target.value })} className="w-full rounded-lg border p-2 text-sm" /></label>}
  </fieldset>;
}
