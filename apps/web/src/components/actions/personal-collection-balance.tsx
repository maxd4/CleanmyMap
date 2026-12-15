"use client";
import { useState } from "react";
import { z } from "zod";

const metric = z.object({ historical: z.number().nullable(), assigned: z.number().nullable(),
  mobilized: z.number().nullable(), available: z.number().nullable(), known: z.number(), unknown: z.number() });
const schema = z.object({ wasteKg: metric, butts: metric, collectiveActionCount: z.number().optional(),
  history: z.array(z.object({ actionId: z.string().uuid(), decision: z.enum(["collective","organization"]),
    organizationId: z.string().uuid().nullable(), wasteKg: z.number().nullable(), butts: z.number().nullable() })).optional() });
export function PersonalCollectionBalance({ fr }: { fr: boolean }) {
  const [view, setView] = useState<z.infer<typeof schema> | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  async function load() {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/collection-distribution", { cache: "no-store" });
      if (!response.ok) throw new Error();
      setView(schema.parse(await response.json()));
    } catch { setError(fr ? "Solde indisponible." : "Balance unavailable."); }
    finally { setBusy(false); }
  }
  return <section className="space-y-2 rounded-xl border p-3">
    <h3 className="font-semibold">{fr ? "Mon solde de collecte" : "My collection balance"}</h3>
    <button type="button" className="rounded border px-3 py-2" disabled={busy} onClick={() => { void load(); }}>
      {fr ? "Actualiser mon solde" : "Refresh my balance"}
    </button>
    {error && <p role="alert">{error}</p>}
    {view && <p>{fr ? "Actions avec contribution collective" : "Actions with a collective contribution"} · {view.collectiveActionCount ?? "NA"}</p>}
    {view?.history && view.history.length > 0 && <details><summary>{fr ? "Historique des contributions" : "Contribution history"}</summary>
      <ul>{view.history.map(item => <li key={item.actionId}>
        {fr ? "Action" : "Action"} {item.actionId} · {item.decision === "collective" ? (fr ? "Maintien collectif" : "Collective retention")
          : (fr ? "Apport à la structure" : "Contribution to organization") + " " + item.organizationId}
        {" · "}{item.wasteKg ?? "NA"} kg · {item.butts ?? "NA"} {fr ? "mégots" : "butts"}
      </li>)}</ul></details>}
    {view && (["wasteKg", "butts"] as const).map(key => <div key={key}>
      <h4>{key === "wasteKg" ? (fr ? "Déchets (kg)" : "Waste (kg)") : (fr ? "Mégots" : "Cigarette butts")}</h4>
      <p>{fr ? "Historique" : "Historical"} {view[key].historical ?? "NA"} · {fr ? "Attribué" : "Assigned"} {view[key].assigned ?? "NA"}</p>
      {view.history && <p>
        {fr ? "Maintenu dans le collectif" : "Retained collectively"} {view.history.reduce((sum, item) => sum + (item.decision === "collective" ? item[key] ?? 0 : 0), 0)}
        {" · "}{fr ? "Apporté aux structures" : "Contributed to organizations"} {view.history.reduce((sum, item) => sum + (item.decision === "organization" ? item[key] ?? 0 : 0), 0)}
      </p>}
      <p>{fr ? "Actions renseignées / inconnues" : "Known / unknown actions"} {view[key].known} / {view[key].unknown}</p>
      <p>{fr ? "Mobilisé" : "Mobilized"} {view[key].mobilized ?? "NA"} · {fr ? "Disponible" : "Available"} {view[key].available ?? "NA"}</p>
    </div>)}
  </section>;
}
