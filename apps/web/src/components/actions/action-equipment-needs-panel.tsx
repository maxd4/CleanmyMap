"use client";

import { useEffect, useState } from "react";

type Need = { id: string; label: string; quantity: number; revision: number; ownQuantity: number; pledgedQuantity: number | null; receivedQuantity: number | null };

export function ActionEquipmentNeedsPanel({ actionId, authenticated, fr = true }: { actionId: string; authenticated: boolean; fr?: boolean }) {
  const [needs, setNeeds] = useState<Need[]>([]);
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [receivedQuantities, setReceivedQuantities] = useState<Record<string, number>>({});
  const [manager, setManager] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = async () => {
    const response = await fetch(`/api/actions/${encodeURIComponent(actionId)}/equipment-needs`, { cache: "no-store" });
    const body = await response.json().catch(() => null) as { needs?: Need[]; manager?: boolean; error?: string } | null;
    if (!response.ok) throw new Error(body?.error || (fr ? "Besoins indisponibles." : "Needs unavailable."));
    const rows = Array.isArray(body?.needs) ? body.needs : [];
    setNeeds(rows);
    setManager(Boolean(body?.manager));
    setQuantities(Object.fromEntries(rows.map((need) => [need.id, need.ownQuantity])));
    setReceivedQuantities(Object.fromEntries(rows.map((need) => [need.id, need.receivedQuantity ?? 0])));
  };

  useEffect(() => {
    let active = true;
    fetch(`/api/actions/${encodeURIComponent(actionId)}/equipment-needs`, { cache: "no-store" })
      .then(async (response) => {
        const body = await response.json().catch(() => null) as { needs?: Need[]; manager?: boolean; error?: string } | null;
        if (!response.ok) throw new Error(body?.error || (fr ? "Besoins indisponibles." : "Needs unavailable."));
        if (!active) return;
        const rows = Array.isArray(body?.needs) ? body.needs : [];
        setNeeds(rows);
        setManager(Boolean(body?.manager));
        setQuantities(Object.fromEntries(rows.map((need) => [need.id, need.ownQuantity])));
        setReceivedQuantities(Object.fromEntries(rows.map((need) => [need.id, need.receivedQuantity ?? 0])));
      })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : "Erreur"); });
    return () => { active = false; };
  }, [actionId, fr]);

  const mutate = async (need: Need, operation: "promise" | "receive") => {
    setBusy(need.id);
    setError(null);
    try {
      const quantity = Math.max(0, Math.min(10000, Math.trunc(quantities[need.id] ?? 0)));
      const response = await fetch(`/api/actions/${encodeURIComponent(actionId)}/equipment-needs`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(operation === "promise"
          ? { operation, needId: need.id, quantity }
          : { operation, needId: need.id, quantity, expectedRevision: need.revision }),
      });
      const body = await response.json().catch(() => null) as { error?: string } | null;
      if (!response.ok) throw new Error(body?.error || (fr ? "Enregistrement impossible." : "Could not save."));
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Erreur"); }
    finally { setBusy(null); }
  };

  if (!needs.length && !error) return null;
  return <section className="mt-3 rounded-xl border border-emerald-200 bg-white p-3" aria-label={fr ? "Besoins en matériel" : "Equipment needs"}>
    <h4 className="text-sm font-bold text-emerald-950">{fr ? "Matériel nécessaire" : "Equipment needed"}</h4>
    {error ? <p role="alert" className="mt-2 text-sm text-rose-700">{error}</p> : null}
    <ul className="mt-2 divide-y divide-slate-100">{needs.map((need) => <li key={need.id} className="grid gap-2 py-2 sm:grid-cols-[minmax(0,1fr)_8rem_auto] sm:items-center">
      <p className="text-sm text-slate-800">{need.label} · <strong>{need.quantity}</strong></p>
      {authenticated ? <label className="text-xs text-slate-600">{fr ? "J’en apporte" : "I can bring"}<input aria-label={`${fr ? "Quantité apportée" : "Quantity offered"} · ${need.label}`} className="mt-1 min-h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-sm" type="number" min={0} max={10000} value={quantities[need.id] ?? 0} onChange={(event) => setQuantities((current) => ({ ...current, [need.id]: Number(event.target.value) }))} /></label> : null}
      <div className="flex flex-wrap items-center gap-2">{manager && need.pledgedQuantity !== null ? <span className="text-xs text-slate-600">{fr ? `Promis : ${need.pledgedQuantity} · Reçu : ${need.receivedQuantity ?? 0} · Restant : ${Math.max(0, need.quantity - (need.pledgedQuantity ?? 0))}` : `Promised: ${need.pledgedQuantity} · Received: ${need.receivedQuantity ?? 0} · Remaining: ${Math.max(0, need.quantity - (need.pledgedQuantity ?? 0))}`}</span> : null}
        {authenticated ? <button type="button" className="rounded-full border border-emerald-300 px-3 py-1.5 text-xs font-bold text-emerald-900 disabled:opacity-50" disabled={busy === need.id} onClick={() => { void mutate(need, "promise"); }}>{busy === need.id ? "…" : (quantities[need.id] ?? 0) > 0 ? (fr ? "Enregistrer" : "Save") : (fr ? "Retirer" : "Remove")}</button> : null}
        {manager ? <><label className="text-xs text-slate-600">{fr ? "Effectivement reçu" : "Actually received"}<input aria-label={`${fr ? "Quantité reçue" : "Quantity received"} · ${need.label}`} className="mt-1 min-h-9 w-24 rounded-md border border-slate-300 bg-white px-2 text-sm" type="number" min={0} max={10000} value={receivedQuantities[need.id] ?? 0} onChange={(event) => setReceivedQuantities((current) => ({ ...current, [need.id]: Number(event.target.value) }))} /></label><button type="button" className="rounded-full border border-amber-400 px-3 py-1.5 text-xs font-bold text-amber-900 disabled:opacity-50" disabled={busy === need.id} onClick={() => { setBusy(need.id); setError(null); void fetch(`/api/actions/${encodeURIComponent(actionId)}/equipment-needs`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ operation: "receive", needId: need.id, quantity: receivedQuantities[need.id] ?? 0, expectedRevision: need.revision }) }).then(async (response) => { const body = await response.json().catch(() => null) as { error?: string } | null; if (!response.ok) throw new Error(body?.error || "Receive update failed"); await load(); }).catch((cause: unknown) => setError(cause instanceof Error ? cause.message : "Erreur")).finally(() => setBusy(null)); }}>{fr ? "Confirmer reçu" : "Confirm received"}</button></> : null}</div>
    </li>)}</ul>
  </section>;
}
