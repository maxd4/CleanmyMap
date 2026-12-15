"use client";
import { useEffect, useState } from "react";
import { z } from "zod";

const aggregate = z.object({
  source: z.enum(["cleanmymap_2027","authorized_declarations"]),
  status: z.string(), carbonKg: z.number().nullable(),
  carbonLowKg: z.number().optional(), carbonHighKg: z.number().optional(), tokens: z.number().optional(),
  wasteTargetKg: z.number().nullable(), buttsTarget: z.number().nullable(),
  personHoursTarget: z.number().nullable(), financialTargetEur: z.number().nullable(),
  realized: z.null(), paidEur: z.null(),
});
const report = z.object({ id: z.string().uuid(), title: z.string(), version: z.number().int().positive(),
  aggregate, published: z.boolean().nullable().optional(), organizationName: z.string().optional() });
const responseSchema = z.object({ reports: z.array(report) });
type Report = z.infer<typeof report>;
function display(n: number | null | undefined, locale: "fr" | "en") {
  return n == null ? "NA" : new Intl.NumberFormat(locale === "fr" ? "fr-FR" : "en-GB", { maximumFractionDigits: 2 }).format(n);
}
export function EnvironmentalReportSummary({ row, locale }: { row: Report; locale: "fr" | "en" }) {
  const fr = locale === "fr"; const a = row.aggregate;
  return <article className="space-y-2 border rounded p-3">
    <h3 className="font-semibold">{row.organizationName ? row.organizationName + " · " : ""}{row.title} · v{row.version}</h3>
    <p>{a.source === "cleanmymap_2027" ? (fr ? "Scénario hypothétique 2027" : "Hypothetical 2027 scenario") : (fr ? "Déclarations autorisées, agrégées" : "Authorized aggregate declarations")}</p>
    <dl className="grid gap-1">
      <div><dt className="font-medium">{fr ? "Empreinte IA initiale" : "Initial AI footprint"}</dt><dd>{display(a.carbonKg, locale)} kgCO₂e</dd></div>
      {a.carbonLowKg != null && <div><dt>{fr ? "Sensibilité carbone" : "Carbon sensitivity"}</dt><dd>{display(a.carbonLowKg, locale)} – {display(a.carbonHighKg, locale)} kgCO₂e</dd></div>}
      <div><dt className="font-medium">{fr ? "Objectifs théoriques" : "Theoretical targets"}</dt><dd>{display(a.wasteTargetKg, locale)} kg · {display(a.buttsTarget, locale)} {fr ? "mégots" : "butts"} · {display(a.personHoursTarget, locale)} h · {display(a.financialTargetEur, locale)} EUR</dd></div>
      <div><dt className="font-medium">{fr ? "Contributions réalisées et Cleanwalks contributives" : "Completed contributions and contributing cleanwalks"}</dt><dd>NA</dd></div>
      <div><dt className="font-medium">{fr ? "Objectifs restants et progression" : "Remaining targets and progress"}</dt><dd>NA</dd></div>
      <div><dt className="font-medium">{fr ? "Versements financiers confirmés" : "Confirmed payments"}</dt><dd>NA</dd></div>
    </dl>
  </article>;
}
export function OrganizationEnvironmentalReports({ organizationId, locale, canManage }: {
  organizationId: string; locale: "fr" | "en"; canManage: boolean;
}) {
  const [rows, setRows] = useState<Report[]>([]);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [title, setTitle] = useState("");
  const [source, setSource] = useState<"cleanmymap_2027" | "authorized_declarations">("authorized_declarations");
  const fr = locale === "fr";
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!canManage) return;
    const controller = new AbortController();
    fetch("/api/organizations/environmental-reports?organizationId=" + organizationId, { cache: "no-store", signal: controller.signal })
      .then(r => { if (!r.ok) throw Error(); return r.json(); })
      .then(data => { setRows(responseSchema.parse(data).reports); setError(false); })
      .catch(() => { if (!controller.signal.aborted) { setRows([]); setError(true); } });
    return () => controller.abort();
  }, [organizationId, canManage, revision]);
  async function send(command: object) {
    setBusy(true); setError(false);
    try {
      const r = await fetch("/api/organizations/environmental-reports", { method: "POST",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...command, organizationId }) });
      if (!r.ok) throw Error();
      setRevision(value => value + 1);
    } catch { setError(true); } finally { setBusy(false); }
  }
  if (!canManage) return null;
  return <section className="space-y-3"><h2 className="font-bold">{fr ? "Bilans environnementaux collectifs" : "Collective environmental reports"}</h2>
    {error && <p role="alert">{fr ? "Opération indisponible ou refusée." : "Operation unavailable or refused."}</p>}
    <form className="space-y-2" onSubmit={e => { e.preventDefault(); void send({ operation: "version", reportId: null,
      title, source, publish: false, expected: null }); }}>
      <label>{fr ? "Titre" : "Title"} <input required maxLength={120} value={title} onChange={e => setTitle(e.target.value)} /></label>
      <label>{fr ? "Source" : "Source"} <select value={source} onChange={e => setSource(e.target.value === "cleanmymap_2027" ? "cleanmymap_2027" : "authorized_declarations")}>
        <option value="authorized_declarations">{fr ? "Déclarations autorisées" : "Authorized declarations"}</option>
        <option value="cleanmymap_2027">{fr ? "Scénario CleanMyMap 2027" : "CleanMyMap 2027 scenario"}</option>
      </select></label>
      <button disabled={busy}>{fr ? "Créer un bilan privé" : "Create private report"}</button>
    </form>
    {rows.map(row => <div key={row.id + ":" + row.version}><EnvironmentalReportSummary row={row} locale={locale} />
      <button disabled={busy} onClick={() => void send({ operation: "publication", reportId: row.id, version: row.published ? null : row.version })}>
        {row.published ? (fr ? "Révoquer la publication" : "Revoke publication") : (fr ? "Publier cette version" : "Publish this version")}
      </button>
      <button disabled={busy} onClick={() => void send({ operation: "version", reportId: row.id, title: row.title,
        source: row.aggregate.source, expected: Math.max(...rows.filter(r => r.id === row.id).map(r => r.version)), publish: false })}>
        {fr ? "Créer une nouvelle version" : "Create new version"}
      </button>
    </div>)}
  </section>;
}
export function PublicEnvironmentalReports({ locale = "fr", organizationId, entryId }: { locale?: "fr" | "en"; organizationId?: string; entryId?: string }) {
  const [rows, setRows] = useState<Report[]>([]); const [error, setError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/organizations/environmental-reports/public" + (entryId ? "?entryId=" + encodeURIComponent(entryId) : organizationId ? "?organizationId=" + organizationId : ""),
      { cache: "no-store", signal: controller.signal }).then(r => { if (!r.ok) throw Error(); return r.json(); })
      .then(data => { setRows(responseSchema.parse(data).reports); setError(false); })
      .catch(() => { if (!controller.signal.aborted) { setRows([]); setError(true); } });
    return () => controller.abort();
  }, [organizationId, entryId]);
  return <section className="space-y-3"><h2 className="font-bold">{locale === "fr" ? "Bilans environnementaux publics" : "Public environmental reports"}</h2>
    {error && <p role="alert">{locale === "fr" ? "Service indisponible." : "Service unavailable."}</p>}
    {!error && rows.length === 0 && <p>{locale === "fr" ? "Aucun bilan public disponible." : "No public reports available."}</p>}
    {rows.map(row => <EnvironmentalReportSummary key={row.id + ":" + row.version} row={row} locale={locale} />)}
  </section>;
}
