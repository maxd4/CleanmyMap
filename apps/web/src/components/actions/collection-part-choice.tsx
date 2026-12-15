"use client";
import { useEffect, useRef, useState } from "react";
import { z } from "zod";

const schema = z.object({
  cooperation: z.literal("interstructure_cooperation").nullable().optional(),
  sourceRevision: z.string(), expectedRevision: z.number().int().nonnegative(),
  decision: z.enum(["collective", "personal", "organization"]), organizationId: z.string().uuid().nullable(),
  wasteKg: z.number().nullable(), butts: z.number().nullable(),
  wasteKind: z.enum(["individual", "quote_part"]).nullable(), buttsKind: z.enum(["individual", "quote_part"]).nullable(),
  options: z.array(z.object({ id: z.string().uuid(), name: z.string().nullable() })),
});
type View = z.infer<typeof schema>;

export function CollectionPartChoice({ actionId, fr }: { actionId: string; fr: boolean }) {
  const [open, setOpen] = useState(false);
  return <section>
    <button type="button" className="rounded border px-3 py-2" aria-expanded={open} onClick={() => setOpen(value => !value)}>
      Attribution de ma part
    </button>
    {open && <CollectionPartChoiceForm actionId={actionId} fr={fr} />}
  </section>;
}

function CollectionPartChoiceForm({ actionId, fr }: { actionId: string; fr: boolean }) {
  const [view, setView] = useState<View | null>(null);
  const [decision, setDecision] = useState<View["decision"]>("collective");
  const [organization, setOrganization] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const requestId = useRef<string | null>(null);
  const url = `/api/actions/${encodeURIComponent(actionId)}/collection-distribution`;
  useEffect(() => {
    const controller = new AbortController();
    void fetch(url, { cache: "no-store", signal: controller.signal }).then(async response => {
      if (!response.ok) return;
      const data = schema.parse(await response.json());
      if (!controller.signal.aborted) {
        setView(data); setDecision(data.decision); setOrganization(data.organizationId ?? ""); setError("");
      }
    }).catch(() => { if (!controller.signal.aborted) setError("Attribution indisponible."); });
    return () => controller.abort();
  }, [url]);
  async function save() {
    if (!view) return;
    setBusy(true); setError("");
    requestId.current ??= crypto.randomUUID();
    try {
      const response = await fetch(url, { method: "PUT", headers: { "content-type": "application/json" },
        body: JSON.stringify({ requestId: requestId.current, sourceRevision: view.sourceRevision,
          expectedRevision: view.expectedRevision, decision, organizationId: decision === "organization" ? organization : null, reason: null }) });
      if (!response.ok) throw new Error();
      const refreshed = await fetch(url, { cache: "no-store" });
      if (!refreshed.ok) throw new Error();
      const data = schema.parse(await refreshed.json());
      setView(data); setDecision(data.decision); setOrganization(data.organizationId ?? ""); requestId.current = null;
    } catch { setError("Choix non confirmé. Rechargez la page si la source a changé."); }
    finally { setBusy(false); }
  }
  if (!view) return error ? <p role="alert">{error}</p> : null;
  const change = () => { requestId.current = null; setError(""); };
  return <section className="space-y-2 rounded-xl border bg-white p-3" aria-label="Attribution de ma collecte">
    <h3 className="font-semibold">Attribution de ma part</h3>
    {view.cooperation && <p>{fr ? "Coopération interstructures · reconnaissance collective sans XP" : "Interstructure cooperation · collective recognition without XP"}</p>}
    <p>Déchets {view.wasteKg === null ? "NA" : `${view.wasteKg} kg`} ({qualification(view.wasteKind)}) · Mégots {view.butts ?? "NA"} ({qualification(view.buttsKind)})</p>
    <label className="block">Décision
      <select className="block w-full rounded border p-2" value={decision} disabled={busy}
        onChange={event => { change(); setDecision(z.enum(["collective", "personal", "organization"]).parse(event.target.value)); }}>
        <option value="collective">Maintenir dans le collectif</option>
        <option value="personal">Récupérer pour mon compte</option>
        <option value="organization">Apporter à une structure</option>
      </select>
    </label>
    {decision === "organization" && <label className="block">Structure bénéficiaire
      <select className="block w-full rounded border p-2" value={organization} disabled={busy}
        onChange={event => { change(); setOrganization(event.target.value); }}>
        <option value="">Choisir une structure autorisée</option>
        {view.options.map(option => <option key={option.id} value={option.id}>{option.name ?? option.id}</option>)}
      </select>
    </label>}
    <p className="text-sm">Votre historique de participation reste inchangé. Vous pouvez décider plus tard en quittant ce panneau.</p>
    <button type="button" className="rounded border px-3 py-2" disabled={busy || (decision === "organization" && !organization)}
      onClick={() => { void save(); }}>Confirmer mon choix</button>
    {error && <p role="alert">{error}</p>}
  </section>;
}
function qualification(kind: "individual" | "quote_part" | null) { return kind === "individual" ? "mesure individuelle" : kind === "quote_part" ? "quote-part estimée" : "NA"; }
