"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { contributionRow, currencyScale, type ContributionRow } from "@/lib/environmental-impact-estimator/environmental-contribution-contract";
import { ENVIRONMENTAL_CONTRIBUTIONS } from "@/lib/environmental-impact-estimator/environmental-contribution-catalog";
import { CLIMATE_CONTRIBUTION_OFFERS } from "@/lib/environmental-impact-estimator/ai-climate-contributions";

type Scope = { kind: "personal" } | { kind: "organization"; id: string };
type Goal = { id: string; version: number; title: string };
const endpoint = "/api/environmental-goals";
const empty = () => ({ kind: "action" as "action" | "funding", catalogId: "", status: "planned" as "planned" | "declared" | "documented",
  date: new Date().toISOString().slice(0, 10), scope: "operational" as "operational" | "partial_lca", evidence: "",
  milestone: "", quantity: "", unit: "", personalHours: "", collectiveHours: "", administrativeHours: "",
  beneficiary: "", project: "", offerId: "", currency: "EUR", committed: "", paid: "", sourceReference: "" });
function minor(value: string, currency: string) {
  if (!value) return null;
  value = value.replace(",", ".");
  const scale = currencyScale(currency), digits = Math.log10(scale);
  if (!/^\d{1,9}(\.\d{1,3})?$/.test(value)) throw Error();
  const [whole, fraction = ""] = value.split(".");
  if (fraction.length > digits) throw Error();
  return Number(whole) * scale + Number(fraction.padEnd(digits, "0"));
}
function ContributionHistory({ id, org, fr }: { id: string; org: string; fr: boolean }) {
  const [history, setHistory] = useState<{ version: number; at: string; value: { status: string } }[] | null>(null);
  const [failed, setFailed] = useState(false);
  async function load() {
    try {
      const params = new URLSearchParams({ view: "contribution-history", id, ...(org ? { organizationId: org } : {}) });
      const response = await fetch(endpoint + "?" + params, { cache: "no-store" });
      if (!response.ok) throw Error();
      const parsed = z.object({ history: z.array(z.object({ version: z.number(), at: z.string(),
        value: z.object({ status: z.string() }) })) }).parse(await response.json());
      setHistory(parsed.history); setFailed(false);
    } catch { setFailed(true); }
  }
  return <details onToggle={event => { if (event.currentTarget.open) void load(); }}>
    <summary>{fr ? "Historique" : "History"}</summary>
    {failed && <p role="alert">{fr ? "Historique indisponible." : "History unavailable."}</p>}
    <ul>{history?.map(item => <li key={item.version}>v{item.version} · {item.at} · {item.value.status}</li>)}</ul>
  </details>;
}
function optionalNumber(value: string) {
  if (!value) return undefined;
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) throw Error();
  return n;
}
export function EnvironmentalContributions({ scope, locale, goals }: { scope: Scope; locale: "fr" | "en"; goals: Goal[] }) {
  const fr = locale === "fr", org = scope.kind === "organization" ? scope.id : "";
  const [rows, setRows] = useState<ContributionRow[]>([]);
  const [form, setForm] = useState(empty);
  const [editing, setEditing] = useState<ContributionRow | null>(null);
  const [reason, setReason] = useState("");
  const [destination, setDestination] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const pending = useRef<{ key: string; id: string } | null>(null);
  const reload = useCallback(() => setRevision(n => n + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ view: "contributions", ...(org ? { organizationId: org } : {}) });
    fetch(endpoint + "?" + params, { cache: "no-store", signal: controller.signal })
      .then(r => { if (!r.ok) throw Error(); return r.json(); })
      .then(data => { setRows(z.object({ contributions: z.array(contributionRow) }).parse(data).contributions); setError(false); })
      .catch(() => { if (!controller.signal.aborted) { setRows([]); setError(true); } });
    return () => controller.abort();
  }, [org, revision]);
  function field(key: keyof ReturnType<typeof empty>, value: string) {
    setForm(previous => ({ ...previous, [key]: value }));
  }
  async function send(command: object) {
    if (busy || !reason.trim()) { setError(true); return; }
    const body = { ...command, scope, reason };
    const key = JSON.stringify(body);
    if (pending.current?.key !== key) pending.current = { key, id: crypto.randomUUID() };
    setBusy(true);
    try {
      const r = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ operation: "contribution", command: { ...body, requestId: pending.current.id } }) });
      if (!r.ok) throw Error();
      pending.current = null; setEditing(null); setForm(empty()); setReason(""); setError(false); reload();
      window.dispatchEvent(new Event("environmental-goals-updated"));
    } catch { setError(true); } finally { setBusy(false); }
  }
  function save() {
    try {
      const common = { status: form.status, date: form.date, scope: form.scope,
        ...(form.evidence ? { evidence: form.evidence } : {}), ...(form.milestone ? { milestone: form.milestone } : {}) };
      const snapshot = form.kind === "funding" ? { ...common, kind: "funding", project: form.offerId || form.project,
        offerId: form.offerId || null, currency: form.currency, committedMinor: minor(form.committed, form.currency), paidMinor: minor(form.paid, form.currency) }
        : { ...common, kind: "action", catalogId: form.catalogId, quantity: optionalNumber(form.quantity),
          unit: form.unit || undefined, personalHours: optionalNumber(form.personalHours), collectiveHours: optionalNumber(form.collectiveHours),
          administrativeHours: optionalNumber(form.administrativeHours), beneficiary: form.beneficiary || undefined };
      void send(editing ? { operation: "revise", id: editing.id, expected: editing.version, snapshot }
        : { operation: "create", snapshot, ...(form.sourceReference ? { sourceReference: form.sourceReference } : {}) });
    } catch { setError(true); }
  }
  function edit(row: ContributionRow) {
    const s = row.snapshot;
    const value = (key: string) => typeof s[key] === "string" || typeof s[key] === "number" ? String(s[key]) : "";
    const scale = currencyScale(s.currency ?? "EUR");
    const money = (key: string) => typeof s[key] === "number" ? (Number(s[key]) / scale).toFixed(Math.log10(scale)) : "";
    setForm({ ...empty(), kind: s.kind, status: s.status === "documented" ? "documented" : s.status === "planned" ? "planned" : "declared",
      date: s.date, scope: s.scope, evidence: s.evidence ?? "", catalogId: value("catalogId"), milestone: value("milestone"),
      quantity: value("quantity"), unit: value("unit"), personalHours: value("personalHours"), collectiveHours: value("collectiveHours"),
      administrativeHours: value("administrativeHours"), beneficiary: value("beneficiary"), project: s.project ?? "",
      offerId: s.offerId ?? "", currency: s.currency ?? "EUR", committed: money("committedMinor"), paid: money("paidMinor") });
    setEditing(row); setReason("");
  }
  const label = (f: string, e: string) => fr ? f : e;
  const input = (key: keyof ReturnType<typeof empty>, title: string, type = "text") => <label key={key}>{title} <input type={type}
    min={type === "number" ? "0" : undefined} step={type === "number" ? "any" : undefined} maxLength={200}
    value={form[key]} onChange={e => field(key, e.target.value)} /></label>;
  return <section className="space-y-3" aria-label={label("Contributions environnementales", "Environmental contributions")}>
    <h3 className="font-bold">{label("Contributions environnementales", "Environmental contributions")}</h3>
    {error && <p role="alert">{label("Opération indisponible. Vérifiez les données et le solde.", "Operation unavailable. Check the data and balance.")}</p>}
    <ul className="space-y-2">{rows.map(row => <li key={row.id} className="rounded border p-2">
      <p>{row.snapshot.kind === "funding" ? row.snapshot.project : String(row.snapshot.catalogId ?? "")} · {row.snapshot.status} · v{row.version}</p>
      {row.snapshot.kind === "funding" && <p>{label("Versé", "Paid")} · {row.snapshot.paidMinor == null || !row.snapshot.currency ? "NA" :
        (row.snapshot.paidMinor / currencyScale(row.snapshot.currency)).toFixed(Math.log10(currencyScale(row.snapshot.currency)))} {row.snapshot.currency}
        {" · "}{row.snapshot.tariff ? label("Tarif historique", "Historical tariff") + " " + row.snapshot.tariff.version : "CO₂e NA"}</p>}
      <p>{row.goalId ? label("Affectée à un objectif", "Allocated to a goal") : label("Sans affectation", "Unallocated")}</p>
      <ContributionHistory id={row.id} org={org} fr={fr} />
      {row.snapshot.status !== "cancelled" && <>
        <button disabled={busy} onClick={() => edit(row)}>{label("Corriger", "Correct")}</button>{" "}
        <button disabled={busy} onClick={() => void send({ operation: "cancel", id: row.id, expected: row.version })}>{label("Annuler", "Cancel")}</button>{" "}
        {row.goalId ? <button disabled={busy} onClick={() => void send({ operation: "unassign", id: row.id, expected: row.version })}>{label("Révoquer l’affectation", "Revoke allocation")}</button>
          : row.snapshot.status !== "planned" && goals.map(g => <button key={g.id} disabled={busy}
            onClick={() => void send({ operation: "assign", id: row.id, expected: row.version, goalId: g.id, goalVersion: g.version })}>
            {label("Affecter à", "Allocate to")} {g.title}</button>)}
        <label>{label("Organisation destinataire (UUID), ou personnel", "Destination organization (UUID), or personal")}
          <input value={destination} onChange={e => setDestination(e.target.value)} /></label>
        <button disabled={busy} onClick={() => void send({ operation: "transfer", id: row.id, expected: row.version,
          destination: destination ? { kind: "organization", id: destination } : { kind: "personal" } })}>{label("Transférer", "Transfer")}</button>
      </>}
    </li>)}</ul>
    <form className="grid gap-2" onSubmit={e => { e.preventDefault(); save(); }}>
      <label>{label("Nature", "Type")} <select value={form.kind} onChange={e => field("kind", e.target.value)}>
        <option value="action">{label("Action non financière", "Non-financial action")}</option>
        <option value="funding">{label("J’ai versé une contribution", "I made a contribution")}</option></select></label>
      {form.kind === "action" ? <>
        <label>{label("Contribution du catalogue", "Catalogue contribution")} <select required value={form.catalogId} onChange={e => field("catalogId", e.target.value)}>
          <option value="">—</option>{ENVIRONMENTAL_CONTRIBUTIONS.filter(c => c.category !== "climate-finance").map(c =>
            <option key={c.id} value={c.id}>{c.localized[locale].title}</option>)}</select></label>
        {input("quantity", label("Quantité", "Quantity"), "number")}{input("unit", label("Unité", "Unit"))}
        {input("personalHours", label("Heures personnelles", "Personal hours"), "number")}
        {input("collectiveHours", label("Heures collectives", "Collective hours"), "number")}
        {input("administrativeHours", label("Heures administratives", "Administrative hours"), "number")}
        {input("beneficiary", label("Bénéficiaire ou projet", "Recipient or project"))}
      </> : <>
        <label>{label("Référence tarifaire du projet", "Project tariff reference")} <select value={form.offerId} onChange={e => field("offerId", e.target.value)}>
          <option value="">{label("Projet sans tarif compatible", "Project without compatible tariff")}</option>
          {CLIMATE_CONTRIBUTION_OFFERS.map(o => <option key={o.id} value={o.id}>{o.name}</option>)}</select></label>
        {!form.offerId && input("project", label("Projet bénéficiaire", "Recipient project"))}
        <label>{label("Devise", "Currency")} <input required maxLength={3} value={form.currency}
          onChange={e => field("currency", e.target.value.toUpperCase())} /></label>
        {input("committed", label("Montant engagé", "Committed amount"))}{input("paid", label("Montant effectivement versé", "Amount paid"))}
      </>}
      <label>{label("État", "Status")} <select value={form.status} onChange={e => field("status", e.target.value)}>
        <option value="planned">{label("Prévu", "Planned")}</option><option value="declared">{label("Réalisé déclaré", "Declared")}</option>
        <option value="documented">{label("Documenté", "Documented")}</option></select></label>
      {input("date", label("Date", "Date"), "date")}{input("milestone", label("Jalon", "Milestone"))}
      <label>{label("Périmètre volontaire", "Voluntary scope")} <select value={form.scope} onChange={e => field("scope", e.target.value)}>
        <option value="operational">{label("Opérationnel", "Operational")}</option><option value="partial_lca">{label("ACV partielle", "Partial LCA")}</option></select></label>
      {input("evidence", label("Référence privée du justificatif (facultative)", "Private evidence reference (optional)"))}
      {!editing && input("sourceReference", label("Référence unique de l’activité (facultative)", "Unique activity reference (optional)"))}
      <label>{label("Motif", "Reason")} <input required maxLength={500} value={reason} onChange={e => setReason(e.target.value)} /></label>
      <button disabled={busy}>{editing ? label("Enregistrer la correction", "Save correction") : label("Déclarer la contribution", "Record contribution")}</button>
      {editing && <button type="button" onClick={() => { setEditing(null); setForm(empty()); }}>{label("Quitter la correction", "Exit correction")}</button>}
    </form>
    <p>{label("Les équivalences tarifaires sont conventionnelles. Aucun paiement ni vérification climatique n’est effectué.", "Tariff equivalences are conventional. No payment or climate verification is performed.")}</p>
  </section>;
}
