"use client";

import { useState } from "react";
import { z } from "zod";

const audit = z.object({ id: z.string().uuid(), title: z.string(), allocations: z.array(z.object({
  id: z.string().uuid(), metric: z.enum(["wasteKg", "butts"]), quantity: z.number().int().positive(),
})) });

export function EnvironmentalGoalAuditPanel() {
  const [id, setId] = useState("");
  const [data, setData] = useState<z.infer<typeof audit> | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  async function load(goalId: string) {
    if (!z.string().uuid().safeParse(goalId).success) { setError(true); return; }
    setBusy(true); setError(false); setData(null);
    try {
      const response = await fetch("/api/environmental-goals?adminGoalId=" + goalId, { cache: "no-store" });
      if (!response.ok) throw Error();
      setData(audit.parse(await response.json()));
    } catch { setError(true); } finally { setBusy(false); }
  }
  async function revoke(allocationId: string, quantity: number) {
    if (!data || !reason.trim() || !window.confirm("Confirmer la révocation de cette affectation ?")) return;
    setBusy(true); setError(false);
    try {
      const response = await fetch("/api/environmental-goals", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operation: "admin_revoke", goalId: data.id, allocationId, quantity,
          requestId: crypto.randomUUID(), reason }) });
      if (!response.ok) throw Error();
      setReason(""); await load(data.id);
    } catch { setError(true); } finally { setBusy(false); }
  }
  return <section className="space-y-3 rounded-xl border p-4">
    <h2 className="font-bold">Audit des affectations environnementales</h2>
    <form onSubmit={e => { e.preventDefault(); void load(id); }} className="space-x-2">
      <label>Identifiant de l’objectif <input required value={id} onChange={e => setId(e.target.value)} /></label>
      <button disabled={busy}>Consulter</button>
    </form>
    {error && <p role="alert">Audit indisponible ou correction refusée.</p>}
    {data && <div className="space-y-2"><h3>{data.title}</h3>
      <label>Motif de correction <input maxLength={500} value={reason} onChange={e => setReason(e.target.value)} /></label>
      <ul>{data.allocations.map(a => <li key={a.id}>{a.metric} · {a.quantity} unités sources{" "}
        <button disabled={busy || !reason.trim()} onClick={() => void revoke(a.id, a.quantity)}>Révoquer</button></li>)}</ul>
    </div>}
  </section>;
}
