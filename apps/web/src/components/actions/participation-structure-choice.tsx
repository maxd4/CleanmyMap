"use client";

import { useEffect, useState } from "react";
import { z } from "zod";
import { CollectionPartChoice } from "./collection-part-choice";

const responseSchema = z.object({
  options: z.array(z.object({ key: z.string().uuid(), name: z.string() })),
  key: z.string().uuid().nullable(),
  revision: z.number().int().nonnegative(),
});
type Choice = z.infer<typeof responseSchema>;

export function ParticipationStructureChoice({ actionId, fr }: { actionId: string; fr: boolean }) {
  const [open, setOpen] = useState(false);
  return <section>
    <button type="button" className="rounded border px-3 py-2" aria-expanded={open} onClick={() => setOpen(value => !value)}>
      Structure de ma participation
    </button>
    {open && <ParticipationStructureForm actionId={actionId} fr={fr} />}
  </section>;
}

function ParticipationStructureForm({ actionId, fr }: { actionId: string; fr: boolean }) {
  const [choice, setChoice] = useState<Choice | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [selected, setSelected] = useState("");
  const url = `/api/actions/${encodeURIComponent(actionId)}/participation-structure`;
  useEffect(() => {
    const controller = new AbortController();
    void fetch(url, { cache: "no-store", signal: controller.signal }).then(async (response) => {
      if (!response.ok) throw new Error();
      const data = responseSchema.parse(await response.json());
      if (!controller.signal.aborted) { setChoice(data); setSelected(data.key ?? ""); }
    }).catch(() => { if (!controller.signal.aborted) setError("Choix de structure indisponible."); });
    return () => controller.abort();
  }, [url]);
  async function save() {
    if (!choice) return;
    setBusy(true);
    try {
      const response = await fetch(url, { method: "PUT", headers: { "content-type": "application/json" },
        body: JSON.stringify({ key: selected || null, revision: choice.revision }) });
      if (!response.ok) throw new Error();
      const data = responseSchema.parse(await response.json());
      setChoice(data); setSelected(data.key ?? ""); setError(null);
    } catch { setError("Choix refusé ou modifié. Rechargez la page avant de réessayer."); }
    finally { setBusy(false); }
  }
  return <><section className="space-y-2 rounded-xl bg-slate-50 p-3">
    {choice ? <>
      <label className="block text-sm font-semibold">Structure de ma participation
        <select className="mt-1 min-h-10 w-full rounded-lg border bg-white px-3" value={selected} disabled={busy} onChange={(event) => setSelected(event.target.value)}>
          <option value="">Participant indépendant</option>
          {choice.options.map((option) => <option key={option.key} value={option.key}>{option.name}</option>)}
        </select>
      </label>
      <p className="text-xs text-slate-600">Ce choix personnel ne crée aucune adhésion ni aucun droit de gestion.</p>
      <button type="button" className="min-h-10 rounded-lg border px-3 text-sm font-semibold" disabled={busy || (choice.revision > 0 && selected === (choice.key ?? ""))} onClick={() => { void save(); }}>Enregistrer mon choix</button>
    </> : !error ? <p role="status">Chargement du choix de structure…</p> : null}
    {error ? <p role="alert">{error}</p> : null}
  </section>{choice && <CollectionPartChoice actionId={actionId} fr={fr} />}</>;
}
