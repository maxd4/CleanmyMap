"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { z } from "zod";

type Link = { reportId: string; publishAggregate: boolean };
const engagementsSchema = z.object({ engagements: z.array(z.object({
  id: z.string().uuid(), organizationName: z.string(), active: z.boolean(), public: z.boolean(), open: z.boolean(),
})) });
const subscribeToLocation = (notify: () => void) => {
  window.addEventListener("popstate", notify);
  return () => window.removeEventListener("popstate", notify);
};
const hasPersonalReport = () => {
  const params = new URLSearchParams(window.location.search);
  return params.has("aiBilan") && !params.has("duplicateFrom");
};
const serverHasPersonalReport = () => true;

export function CollectiveEnvironmentalSelector({ value, onChange }: {
  value: Link | null; onChange: (value: Link | null) => void;
}) {
  const [rows, setRows] = useState<z.infer<typeof engagementsSchema>["engagements"]>([]);
  const [selected, setSelected] = useState("");
  const [linked, setLinked] = useState(false);
  const [consent, setConsent] = useState(false);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState(false);
  const personal = useSyncExternalStore(subscribeToLocation, hasPersonalReport, serverHasPersonalReport);
  useEffect(() => {
    if (personal) return;
    const controller = new AbortController();
    fetch("/api/organizations/environmental-reports?view=engagements", { cache: "no-store", signal: controller.signal })
      .then(r => { if (!r.ok) throw Error(); return r.json(); })
      .then(data => { setRows(engagementsSchema.parse(data).engagements); setError(false); })
      .catch(() => { if (!controller.signal.aborted) setError(true); });
    return () => controller.abort();
  }, [revision, personal]);
  const active = rows.filter(r => r.active && r.open);
  const current = active.find(r => r.id === selected) ?? active[0];
  useEffect(() => {
    const next = !personal && linked && current
      ? { reportId: current.id, publishAggregate: consent } : null;
    if (value?.reportId !== next?.reportId || value?.publishAggregate !== next?.publishAggregate) onChange(next);
  }, [personal, linked, current, consent, value, onChange]);
  async function engage(id: string, active: boolean) {
    try {
      const response = await fetch("/api/organizations/environmental-reports", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operation: "engagement", reportId: id, active }),
      });
      if (!response.ok) throw Error();
      if (!active && current?.id === id) { setLinked(false); setConsent(false); onChange(null); }
      setRevision(n => n + 1);
    } catch { setError(true); }
  }
  if (personal) return null;
  return <section className="space-y-2" aria-label="Engagements environnementaux">
    {error && <p role="alert">Les engagements sont momentanément indisponibles.</p>}
    {rows.filter(r => !r.active && r.open).map(r => <div key={r.id}>
      <button type="button" onClick={() => void engage(r.id, true)}>Rejoindre cet engagement · {r.organizationName}</button>
    </div>)}
    {rows.filter(r => r.active && !r.open).map(r => <button key={r.id} type="button" onClick={() => void engage(r.id, false)}>
      Quitter cet engagement · {r.organizationName}</button>)}
    {active.length > 0 && current && <>
      {active.length > 1 && <label>Bilan environnemental
        <select value={current.id} onChange={e => { setSelected(e.target.value); setLinked(false); setConsent(false); }}>
          {active.map(r => <option key={r.id} value={r.id}>{r.organizationName}</option>)}
        </select>
      </label>}
      <label><input type="checkbox" checked={linked} onChange={e => setLinked(e.target.checked)} /> Lier cette action au bilan environnemental de {current.organizationName}</label>
      {linked && <label><input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} /> J’autorise la publication des indicateurs agrégés de cette action publique.</label>}
      {linked && current.public && !consent && <p>Cette autorisation est nécessaire pour contribuer au bilan public.</p>}
      <button type="button" onClick={() => void engage(current.id, false)}>Quitter cet engagement</button>
    </>}
  </section>;
}
