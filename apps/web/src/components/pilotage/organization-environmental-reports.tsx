"use client";
import { useEffect, useState } from "react";
import { z } from "zod";
import { EnvironmentalGoalRecognition } from "@/components/reports/environmental-goal-recognition";
import { GoalAdoption, GoalBalance, publicGoalSchema } from "@/components/reports/environmental-goal-workspace";

const aggregate = z.object({
  source: z.enum(["cleanmymap_2027","authorized_declarations","organization_impact"]),
  status: z.string(), carbonKg: z.number().nullable(),
  carbonLowKg: z.number().optional(), carbonHighKg: z.number().optional(), tokens: z.number().optional(),
  wasteTargetKg: z.number().nullable(), buttsTarget: z.number().nullable(),
  personHoursTarget: z.number().nullable(), financialTargetEur: z.number().nullable(),
  realized: z.null(), paidEur: z.null(),
  impact: z.object({ actions: z.number(), massDeclaredKg: z.object({ value: z.number().nullable(), known: z.number(), total: z.number() }),
    butts: z.object({ value: z.number().nullable(), known: z.number(), total: z.number() }),
    participationsCumulative: z.object({ value: z.number().nullable(), known: z.number(), total: z.number() }),
    actionDurationMinutes: z.object({ value: z.number().nullable(), known: z.number(), total: z.number() }) }).optional(),
});
const report = z.object({ id: z.string().uuid(), title: z.string(), version: z.number().int().positive(),
  aggregate, published: z.boolean().nullable().optional(), organizationName: z.string().optional(),
  open: z.boolean().optional(), progress: z.object({
    planned: z.number(), completed: z.number(),
    wasteKg: z.object({ value: z.number().nullable(), known: z.number(), total: z.number() }),
    butts: z.object({ value: z.number().nullable(), known: z.number(), total: z.number() }),
    personHours: z.object({ value: z.number().nullable(), known: z.number(), total: z.number() }),
    environmentalBenefits: z.null(), confirmedPaymentsEur: z.null(),
    scenario: z.object({ status: z.string(), wasteKg: z.number().nullable(), buttsCount: z.number().nullable(), personHours: z.number().nullable() }).nullable(),
  }).optional() });
const responseSchema = z.object({ reports: z.array(report) });
type Report = z.infer<typeof report>;
function display(n: number | null | undefined, locale: "fr" | "en") {
  return n == null ? "NA" : new Intl.NumberFormat(locale === "fr" ? "fr-FR" : "en-GB", { maximumFractionDigits: 2 }).format(n);
}
export function EnvironmentalReportSummary({ row, locale }: { row: Report; locale: "fr" | "en" }) {
  const fr = locale === "fr"; const a = row.aggregate; const p = row.progress;
  if (a.source === "organization_impact") return <article className="space-y-2 border rounded p-3">
    <h3 className="font-semibold">{row.title} · v{row.version}</h3>
    <p>{fr ? "Bilan d’impact agrégé" : "Aggregate impact report"}</p>
    {a.impact && <dl>
      <div><dt>{fr ? "Actions terminées" : "Completed actions"}</dt><dd>{display(a.impact.actions, locale)}</dd></div>
      {([[a.impact.massDeclaredKg, fr ? "Masse déclarée (kg)" : "Reported mass (kg)"],
        [a.impact.butts, fr ? "Mégots" : "Butts"], [a.impact.participationsCumulative, fr ? "Participations cumulées" : "Cumulative participations"],
        [a.impact.actionDurationMinutes, fr ? "Durées des actions (min)" : "Action durations (min)"]] as const).map(([metric, label]) =>
        <div key={label}><dt>{label}</dt><dd>{display(metric.value, locale)} · {metric.known}/{metric.total}</dd></div>)}
    </dl>}
  </article>;
  return <article className="space-y-2 border rounded p-3">
    <h3 className="font-semibold">{row.organizationName ? row.organizationName + " · " : ""}{row.title} · v{row.version}</h3>
    <p>{a.source === "cleanmymap_2027" ? (fr ? "Scénario hypothétique 2027" : "Hypothetical 2027 scenario") : (fr ? "Déclarations autorisées, agrégées" : "Authorized aggregate declarations")}</p>
    <dl className="grid gap-1">
      <div><dt className="font-medium">{fr ? "Empreinte IA initiale" : "Initial AI footprint"}</dt><dd>{display(a.carbonKg, locale)} kgCO₂e</dd></div>
      {a.carbonLowKg != null && <div><dt>{fr ? "Sensibilité carbone" : "Carbon sensitivity"}</dt><dd>{display(a.carbonLowKg, locale)} – {display(a.carbonHighKg, locale)} kgCO₂e</dd></div>}
      <div><dt className="font-medium">{fr ? "Objectifs théoriques" : "Theoretical targets"}</dt><dd>{display(a.wasteTargetKg, locale)} kg · {display(a.buttsTarget, locale)} {fr ? "mégots" : "butts"} · {display(a.personHoursTarget, locale)} h · {display(a.financialTargetEur, locale)} EUR</dd></div>
      {p && (p.planned > 0 || p.completed > 0) && <>
        <div><dt className="font-medium">{fr ? "Anciens liens directs, hors affectations" : "Historical direct links, outside allocations"}</dt>
          <dd>{display(p.planned, locale)} / {display(p.completed, locale)} · {display(p.wasteKg.value, locale)} kg · {display(p.butts.value, locale)} {fr ? "mégots" : "butts"}</dd></div>
        <div><dt>{fr ? "Couverture historique" : "Historical coverage"}</dt><dd>{p.wasteKg.known}/{p.completed} kg · {p.butts.known}/{p.completed} · {p.personHours.known}/{p.completed} h</dd></div>
      </>}
      <div><dt className="font-medium">{fr ? "Bénéfices vérifiés et versements confirmés" : "Verified benefits and confirmed payments"}</dt><dd>NA</dd></div>
      {p?.scenario && <div><dt className="font-medium">{fr ? "Projection conditionnelle du solveur V2" : "Conditional V2 solver projection"}</dt>
        <dd>{display(p.scenario.wasteKg, locale)} kg · {display(p.scenario.buttsCount, locale)} {fr ? "mégots" : "butts"} · {display(p.scenario.personHours, locale)} h · {p.scenario.status}</dd></div>}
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
  const [invitee, setInvitee] = useState("");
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
    <GoalBalance scope={{ kind: "organization", id: organizationId }} locale={locale} />
    {rows.map(row => <div key={row.id + ":" + row.version}><EnvironmentalReportSummary row={row} locale={locale} />
      {row.aggregate.source !== "organization_impact" && <GoalAdoption scope={{ kind: "organization", id: organizationId }}
        source={{ kind: "report", id: row.id, version: row.version }} locale={locale} />}
      {row.aggregate.source !== "organization_impact" && <><button disabled={busy} onClick={() => void send({ operation: "configure", reportId: row.id,
        open: !row.open, invitee: null, allow: null })}>
        {row.open ? (fr ? "Fermer les contributions" : "Close contributions") : (fr ? "Ouvrir les contributions" : "Open contributions")}
      </button>
      <form onSubmit={e => { e.preventDefault(); void send({ operation: "configure", reportId: row.id, open: Boolean(row.open), invitee, allow: true }); }}>
        <label>{fr ? "Identifiant du compte autorisé" : "Authorized account ID"} <input required value={invitee} onChange={e => setInvitee(e.target.value)} /></label>
        <button disabled={busy}>{fr ? "Autoriser" : "Authorize"}</button>
        <button type="button" disabled={busy || !invitee.trim()} onClick={() => void send({ operation: "configure", reportId: row.id, open: Boolean(row.open), invitee, allow: false })}>
          {fr ? "Révoquer l’autorisation" : "Revoke access"}</button>
      </form></>}
      <button disabled={busy} onClick={() => void send({ operation: "publication", reportId: row.id, version: row.published ? null : row.version })}>
        {row.published ? (fr ? "Révoquer la publication" : "Revoke publication") : (fr ? "Publier cette version" : "Publish this version")}
      </button>
      {row.aggregate.source !== "organization_impact" && <button disabled={busy} onClick={() => void send({ operation: "version", reportId: row.id, title: row.title,
        source: row.aggregate.source, expected: Math.max(...rows.filter(r => r.id === row.id).map(r => r.version)), publish: false })}>
        {fr ? "Créer une nouvelle version" : "Create new version"}
      </button>}
    </div>)}
  </section>;
}
export function PublicEnvironmentalReports({ locale = "fr", organizationId, entryId, section }: { locale?: "fr" | "en"; organizationId?: string; entryId?: string; section?: "reports" | "engagements" }) {
  const [rows, setRows] = useState<Report[]>([]); const [error, setError] = useState(false);
  const [goals, setGoals] = useState<z.infer<typeof publicGoalSchema>[]>([]);
  const [active, setActive] = useState<string[]>([]); const [message, setMessage] = useState(""); const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/organizations/environmental-reports/public" + (entryId ? "?entryId=" + encodeURIComponent(entryId) : organizationId ? "?organizationId=" + organizationId : ""),
      { cache: "no-store", signal: controller.signal }).then(r => { if (!r.ok) throw Error(); return r.json(); })
      .then(data => { setRows(responseSchema.parse(data).reports);
        setGoals(z.object({ goals: z.array(publicGoalSchema).default([]) }).parse(data).goals); setError(false); })
      .catch(() => { if (!controller.signal.aborted) { setRows([]); setGoals([]); setError(true); } });
    fetch("/api/organizations/environmental-reports?view=engagements", { cache: "no-store", signal: controller.signal })
      .then(r => r.ok ? r.json() : null)
      .then(data => { const parsed = z.object({ engagements: z.array(z.object({ id: z.string().uuid(), active: z.boolean() })) }).safeParse(data);
        if (parsed.success) setActive(parsed.data.engagements.filter(x => x.active).map(x => x.id)); })
      .catch(() => undefined);
    return () => controller.abort();
  }, [organizationId, entryId, revision]);
  async function engage(id: string) {
    try {
      const r = await fetch("/api/organizations/environmental-reports", { method: "POST",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ operation: "engagement", reportId: id, active: !active.includes(id) }) });
      if (!r.ok) throw Error();
      setMessage(""); setRevision(v => v + 1);
    } catch { setMessage(locale === "fr" ? "Connexion requise ou engagement indisponible." : "Sign in required or engagement unavailable."); }
  }
  const visible = section === "engagements" ? rows.filter(row => row.open || active.includes(row.id)) : rows;
  if (section && !error && !visible.length && (section !== "reports" || !goals.length)) return null;
  return <section className="space-y-3"><h2 className="font-bold">{section === "engagements" ? (locale === "fr" ? "Engagements" : "Commitments") : (locale === "fr" ? "Bilans environnementaux publics" : "Public environmental reports")}</h2>
    {error && <p role="alert">{locale === "fr" ? "Service indisponible." : "Service unavailable."}</p>}
    {!error && rows.length === 0 && <p>{locale === "fr" ? "Aucun bilan public disponible." : "No public reports available."}</p>}
    {message && <p role="alert">{message}</p>}
    {section !== "engagements" && goals.map(goal => <article key={goal.id} className="space-y-1 rounded border p-3">
      <EnvironmentalGoalRecognition targets={goal.targets} progress={goal.progress} locale={locale} />
      <h3>{goal.title} · v{goal.version}</h3>
      {(["wasteKg","butts"] as const).map(metric => {
        const divisor = metric === "wasteKg" ? 1_000_000 : 1;
        const target = goal.targets[metric]; const progress = goal.progress?.[metric] ?? (goal.progress ? 0 : null);
        const display = (n: number | null | undefined) => n == null ? "NA" : (n / divisor).toLocaleString(locale === "fr" ? "fr-FR" : "en-GB");
        return <p key={metric}>{metric === "wasteKg" ? "kg" : locale === "fr" ? "mégots" : "butts"} ·
          {" "}{display(progress)} / {display(target)} · {locale === "fr" ? "reste" : "remaining"} {display(progress == null || target == null ? null : Math.max(0, target - progress))}</p>;
      })}
      <p className="text-sm">{locale === "fr" ? "Équivalence environnementale conditionnelle." : "Conditional environmental equivalence."}</p>
    </article>)}
    {visible.map(row => <div key={row.id + ":" + row.version}>{section === "engagements" ? <h3>{row.title}</h3> : <EnvironmentalReportSummary row={row} locale={locale} />}
      {section !== "reports" && (row.open || active.includes(row.id)) && <button onClick={() => void engage(row.id)}>{active.includes(row.id) ? (locale === "fr" ? "Quitter cet engagement" : "Leave this commitment")
        : (locale === "fr" ? "Rejoindre cet engagement" : "Join this commitment")}</button>}</div>)}
  </section>;
}
