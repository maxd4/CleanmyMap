"use client";

import { useState } from "react";

type ScientificRevision = {
  id: string; created_at: string; previous_methodology_version: string; previous_factor_version: string;
  methodology_version: string; factor_version: string; previous_snapshot: { physicalTotals?: Record<string, number | null> };
  revised_snapshot: { physicalTotals?: Record<string, number | null> };
};

export function PersonalAiRevisions({ declarationId, imported }: { declarationId: string; imported: boolean }) {
  const [items, setItems] = useState<ScientificRevision[]>([]);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  async function load() {
    setBusy(true); setMessage("");
    try {
      const response = await fetch(`/api/personal-ai/declarations/${declarationId}/revisions`, { cache: "no-store" });
      const payload = await response.json() as { items?: ScientificRevision[]; error?: string };
      if (!response.ok) throw new Error(payload.error ?? "Historique des révisions indisponible.");
      setItems(payload.items ?? []);
    } catch (cause) { setMessage(cause instanceof Error ? cause.message : "Historique des révisions indisponible."); }
    finally { setBusy(false); }
  }
  async function revise() {
    setBusy(true); setMessage("");
    try {
      const response = await fetch(`/api/personal-ai/declarations/${declarationId}/revisions`, { method: "POST",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idempotencyKey: crypto.randomUUID() }) });
      const payload = await response.json() as { item?: ScientificRevision; error?: string };
      if (!response.ok || !payload.item) throw new Error(payload.error ?? "Révision indisponible.");
      setItems((current) => current.some((item) => item.id === payload.item!.id) ? current : [payload.item!, ...current]);
      setMessage("Nouvelle révision scientifique ajoutée. Le snapshot d’origine est conservé.");
    } catch (cause) { setMessage(cause instanceof Error ? cause.message : "Révision indisponible."); }
    finally { setBusy(false); }
  }
  return <details className="mt-3 rounded-lg border border-slate-200 p-3">
    <summary className="cursor-pointer font-semibold" onClick={() => { if (!items.length) void load(); }}>Révisions scientifiques append-only</summary>
    <div className="mt-2 flex flex-wrap gap-3">
      <button type="button" disabled={busy || imported} onClick={() => void revise()} className="font-bold text-rose-800 underline disabled:opacity-50">Recalculer selon la méthode actuelle</button>
      <button type="button" disabled={busy} onClick={() => void load()} className="font-bold text-slate-700 underline disabled:opacity-50">Actualiser les révisions</button>
    </div>
    {imported ? <p className="mt-2 text-sm text-slate-700">Un résultat tiers importé conserve son snapshot d’origine et ne peut pas être recalculé ici.</p> : null}
    {message ? <p role="status" className="mt-2 text-sm text-slate-700">{message}</p> : null}
    {items.length ? <ol className="mt-3 grid gap-2 text-sm">{items.map((item) => <li key={item.id} className="rounded border border-slate-200 p-2">
      <p className="font-semibold">{new Date(item.created_at).toLocaleString("fr-FR", { timeZone: "UTC", timeZoneName: "short" })} · {item.previous_methodology_version}/{item.previous_factor_version} → {item.methodology_version}/{item.factor_version}</p>
      <p className="text-slate-700">CO₂e précédent : {item.previous_snapshot.physicalTotals?.operationalKgCo2e ?? "NA"} kg · révisé : {item.revised_snapshot.physicalTotals?.operationalKgCo2e ?? "NA"} kg</p>
    </li>)}</ol> : null}
  </details>;
}
