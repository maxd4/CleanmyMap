"use client";
import { useEffect, useState } from "react";
import { z } from "zod";

const metric = z.object({
  organized: z.number().nullable(), coorganized: z.number().nullable(), historical: z.number().nullable(),
  transferred: z.number().nullable(), internal: z.number().nullable(), external: z.number().nullable(),
  effective: z.number().nullable(), mobilized: z.number().nullable(), available: z.number().nullable(), known: z.number(), unknown: z.number(),
});
const decision = z.object({ actionId: z.string().uuid(), participantId: z.string().uuid(), sourceRevision: z.string(), expectedRevision: z.number().int() });
const schema = z.object({ uniqueContributors: z.number().optional(), participations: z.number().optional(), actionCount: z.number(), organizedCount: z.number(), coorganizedCount: z.number(), acceptsExternal: z.boolean(), wasteKg: metric, butts: metric, decisions: z.array(decision) });
type View = z.infer<typeof schema>;

type Props = { organizationId: string; locale: "fr" | "en" };
export function OrganizationCollectionDistribution(props: Props) {
  const [open, setOpen] = useState(false);
  return <section>
    <button type="button" className="rounded border px-3 py-2" aria-expanded={open} onClick={() => setOpen(value => !value)}>
      {props.locale === "en" ? "View collection distribution" : "Consulter la répartition des collectes"}
    </button>
    {open && <OrganizationCollectionDistributionPanel {...props} />}
  </section>;
}
function OrganizationCollectionDistributionPanel({ organizationId, locale }: Props) {
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const en = locale === "en";
  const url = `/api/organizations/${encodeURIComponent(organizationId)}/collection-distribution`;
  useEffect(() => {
    const controller = new AbortController();
    void fetch(url, { cache: "no-store", signal: controller.signal }).then(async response => {
      if (!response.ok) throw new Error();
      const data = schema.parse(await response.json());
      if (!controller.signal.aborted) setView(data);
    }).catch(() => { if (!controller.signal.aborted) setError(en ? "Distribution unavailable." : "Répartition indisponible."); });
    return () => controller.abort();
  }, [url, en]);
  async function toggle(open: boolean) {
    if (!view) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(url, { method: "PUT", headers: { "content-type": "application/json" },
        body: JSON.stringify({ acceptsExternal: open, requestId: crypto.randomUUID() }) });
      if (!response.ok) throw new Error();
      const result = z.object({ acceptsExternal: z.boolean() }).parse(await response.json());
      setView({ ...view, acceptsExternal: result.acceptsExternal });
    } catch { setError(en ? "Setting not saved." : "Paramètre non enregistré."); }
    finally { setBusy(false); }
  }
  async function revoke(item: z.infer<typeof decision>, reason: string) {
    if (!view || !reason.trim()) return;
    setBusy(true); setError("");
    try {
      const response = await fetch(`/api/actions/${encodeURIComponent(item.actionId)}/collection-distribution`, {
        method: "PUT", headers: { "content-type": "application/json" },
        body: JSON.stringify({ requestId: crypto.randomUUID(), sourceRevision: item.sourceRevision,
          expectedRevision: item.expectedRevision, participantId: item.participantId, scopeOrg: organizationId,
          decision: "collective", organizationId: null, reason: reason.trim() }),
      });
      if (!response.ok) throw new Error();
      const refreshed = await fetch(url, { cache: "no-store" });
      if (!refreshed.ok) throw new Error();
      setView(schema.parse(await refreshed.json()));
    } catch { setError(en ? "Correction not confirmed. Reload the balance." : "Correction non confirmée. Rechargez le bilan."); }
    finally { setBusy(false); }
  }
  const labels = en ? ["Organized", "Co-organized", "Historical share", "Transferred out", "Internal contributions", "External contributions", "Assigned", "Mobilized", "Available"]
    : ["Organisées", "Coorganisées", "Quote-part historique", "Parts transférées", "Apports internes", "Apports externes", "Attribué", "Mobilisé", "Disponible"];
  return <section className="space-y-3 rounded-xl border bg-white p-4">
    <h3 className="font-semibold">{en ? "Collection distribution" : "Répartition des collectes"}</h3>
    {error && <p role="alert">{error}</p>}
    {view && <>
      <p>{en ? "Organized actions" : "Collectes organisées"} {view.organizedCount} · {en ? "Co-organized" : "Coorganisées"} {view.coorganizedCount}</p>
      <p>{en ? "Unique confirmed contributors" : "Contributeurs uniques confirmés"} · {view.uniqueContributors ?? "NA"}</p>
      <p>{en ? "Cumulative participations" : "Participations cumulées"} · {view.participations ?? "NA"}</p>
      <label className="flex items-center gap-2"><input type="checkbox" checked={view.acceptsExternal} disabled={busy}
        onChange={event => { void toggle(event.target.checked); }} />
        {en ? "Accept external contributions" : "Autoriser les apports externes"}
      </label>
      {(["wasteKg", "butts"] as const).map(key => {
        const m = view[key];
        const values = [m.organized, m.coorganized, m.historical, m.transferred, m.internal, m.external, m.effective, m.mobilized, m.available];
        return <div key={key}><h4 className="font-semibold">{key === "wasteKg" ? (en ? "Waste (kg)" : "Déchets (kg)") : (en ? "Cigarette butts" : "Mégots")}</h4>
          <dl>{values.map((value, index) => <div key={labels[index]} className="flex justify-between gap-3">
            <dt>{labels[index]}</dt><dd>{value === null ? "NA" : new Intl.NumberFormat(locale, { maximumFractionDigits: 6 }).format(value)}</dd>
          </div>)}</dl><p className="text-sm">{en ? "Known / unknown actions" : "Actions renseignées / inconnues"} {m.known} / {m.unknown}</p></div>;
      })}
      {view.decisions.length > 0 && <details>
        <summary>{en ? "Manage received contributions" : "Gérer les apports reçus"}</summary>
        {view.decisions.map(item => <ContributionCorrection key={item.participantId} item={item} en={en} busy={busy} onRevoke={revoke} />)}
      </details>}
      <p className="text-sm">{en ? "Historical and assigned quantities describe different projections and must not be added."
        : "Les historiques et les attributions sont des projections distinctes. Ne les additionnez pas."}</p>
    </>}
  </section>;
}
function ContributionCorrection({ item, en, busy, onRevoke }: {
  item: z.infer<typeof decision>; en: boolean; busy: boolean;
  onRevoke: (item: z.infer<typeof decision>, reason: string) => Promise<void>;
}) {
  const [reason, setReason] = useState("");
  return <form className="space-y-2 border-t p-2" onSubmit={event => {
    event.preventDefault(); void onRevoke(item, reason);
  }}>
    <p>Action {item.actionId} · {en ? "Revision" : "Révision"} {item.expectedRevision}</p>
    <label className="block">{en ? "Reason for correction" : "Motif de correction"}
      <input className="block w-full rounded border p-2" value={reason} maxLength={500}
        onChange={event => setReason(event.target.value)} required />
    </label>
    <button className="rounded border px-3 py-2" disabled={busy || !reason.trim()} type="submit">
      {en ? "Return to collective" : "Rendre la part au collectif"}
    </button>
  </form>;
}