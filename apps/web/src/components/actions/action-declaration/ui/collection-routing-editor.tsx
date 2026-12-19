"use client";

import { UNKNOWN_COLLECTION_ROUTING, type CollectionRouting } from "@/lib/waste/collection-declaration";

export function CollectionRoutingEditor({ label, value, onChange }: {
  label: string; value: CollectionRouting; onChange: (value: CollectionRouting) => void;
}) {
  const update = (patch: Partial<CollectionRouting>) => onChange({ ...value, ...patch });
  return <fieldset className="space-y-2 rounded-xl border border-slate-200 p-3">
    <legend className="px-1 text-sm font-bold">{label}</legend>
    <label className="block space-y-1"><span className="text-xs font-semibold">État de l’orientation</span>
      <select className="w-full rounded-lg border p-2 text-sm" value={value.status}
        onChange={e => {
          const status = e.target.value as CollectionRouting["status"];
          if (status === "unknown" || status === "not_planned") onChange({ ...UNKNOWN_COLLECTION_ROUTING, status });
          else update({ status, verificationReference: status === "verified" ? value.verificationReference : null });
        }}>
        <option value="unknown">Inconnue</option><option value="not_planned">Non prévue</option>
        <option value="planned">Prévue</option><option value="declared">Réalisée, déclarée</option>
        <option value="verified">Traitement déclaré vérifié avec référence</option>
      </select></label>
    {value.status !== "not_planned" && value.status !== "unknown" && <>
      <label className="block space-y-1"><span className="text-xs font-semibold">Destination</span>
        <select className="w-full rounded-lg border p-2 text-sm" value={value.destination}
          onChange={e => update({ destination: e.target.value as CollectionRouting["destination"], destinationName: null })}>
          <option value="unknown">Inconnue</option><option value="other">Autre</option><option value="provider">Prestataire ou destination</option>
        </select></label>
      {value.destination !== "unknown" && <label className="block space-y-1"><span className="text-xs font-semibold">Nom ou précision</span>
        <input className="w-full rounded-lg border p-2 text-sm" maxLength={200} value={value.destinationName ?? ""}
          onChange={e => update({ destinationName: e.target.value })} /></label>}
      <label className="block space-y-1"><span className="text-xs font-semibold">Traitement annoncé ou documenté</span>
        <select className="w-full rounded-lg border p-2 text-sm" value={value.treatment}
          onChange={e => update({ treatment: e.target.value as CollectionRouting["treatment"] })}>
          <option value="unknown">Inconnu</option><option value="material">Recyclage matière</option>
          <option value="energy">Valorisation énergétique</option><option value="other">Autre</option>
        </select></label>
      {value.status === "verified" && <label className="block space-y-1"><span className="text-xs font-semibold">Référence du justificatif</span>
        <input className="w-full rounded-lg border p-2 text-sm" maxLength={200} value={value.verificationReference ?? ""}
          onChange={e => update({ verificationReference: e.target.value })} /></label>}
    </>}
    <p className="text-xs text-slate-600">Une orientation vers le recyclage ne prouve pas l’incorporation des matières.</p>
  </fieldset>;
}
