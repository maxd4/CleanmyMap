"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { z } from "zod";
import { GOAL_METRIC_SCALE, projectGoalMetricBalance, toDisplayGoalMetricBalance, type GoalMetric } from "@/lib/environmental-impact-estimator/goal-balance-projection";
import { EnvironmentalGoalRecognition } from "./environmental-goal-recognition";
import { EnvironmentalContributions } from "./environmental-contributions";

type Scope = { kind: "personal" } | { kind: "organization"; id: string };
type Source = { kind: "declaration" | "report"; id: string; version: number | null; revisionId?: string };
const metricValues = z.object({ wasteKg: z.number().optional(), butts: z.number().optional() });
const targets = metricValues.extend({ personHours: z.number().nullable().optional(), carbonKg: z.number().nullable(),
  contract: z.string().optional(), scope: z.enum(["operational", "partial_lca"]).optional(),
  waterLiters: z.number().nullable().optional() });
const footprintProgress = z.object({
  carbon: z.object({ target: z.number(), collection: z.number(), funding: z.number(), remaining: z.number(), surplus: z.number() }),
  conventionalFundingKg: z.number().optional(),
  conditional: z.object({ carbonKg: z.number(), waterLiters: z.number() }).optional(),
  payments: z.record(z.string(), z.number()).optional(),
  water: z.object({ target: z.number(), admissible: z.number().optional(), remaining: z.number(), surplus: z.number() }).nullable(),
  budgets: z.array(z.object({ id: z.string(), currency: z.string(), amount: z.number().nullable() })),
});
const allocation = z.object({ id: z.string().uuid(), metric: z.enum(["wasteKg","butts"]), quantity: z.number().nonnegative(),
  massBreakdown: z.record(z.string(), z.number().nonnegative()).nullable().optional() });
const goal = z.object({
  id: z.string().uuid(), version: z.number().int(), title: z.string(), targets, footprintProgress: footprintProgress.optional(),
  footprintProjectionStatus: z.enum(["available", "unavailable"]).optional(),
  effective: z.boolean().optional(),
  source: z.object({ kind: z.enum(["declaration","report"]), id: z.string().uuid(), version: z.number().int().nullable(),
    revisionId: z.string().uuid().optional() }).nullable(),
  methodology: z.object({ periodStart: z.string().nullable().optional(), periodEnd: z.string().nullable().optional(),
    collection: z.string().optional() }),
  published: z.boolean(), progress: metricValues, allocations: z.array(allocation),
  events: z.array(z.object({ operation: z.string(), at: z.string(), actor: z.string().nullable(),
    payload: z.object({ reason: z.string().optional() }).passthrough() })),
});
const balance = z.object({ goals: z.array(goal), sources: z.array(z.object({
  metric: z.enum(["wasteKg","butts"]), quantity: z.number().nonnegative().nullable(), state: z.enum(["active", "ineligible"]),
})), availableMasses: z.record(z.string(), z.number().nonnegative()).nullable().optional(),
  legacy: z.array(z.object({ id: z.string().uuid(), organizations: z.array(z.string().uuid()) })) });
type Balance = z.infer<typeof balance>;
export const publicGoalSchema = goal.pick({ id: true, version: true, title: true, targets: true })
  .extend({ progress: metricValues.nullable() });
const endpoint = "/api/environmental-goals";
const scale = GOAL_METRIC_SCALE;
type Metric = GoalMetric;
function format(n: number, locale: "fr" | "en") {
  return new Intl.NumberFormat(locale === "fr" ? "fr-FR" : "en-GB", { maximumFractionDigits: 6 }).format(n);
}
async function post(body: object) {
  const response = await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  if (!response.ok) throw Error();
  return response.json() as Promise<unknown>;
}
export function GoalAdoption({ scope, source, locale, revision }: {
  scope: Scope; source: Source; locale: "fr" | "en"; revision?: { id: string; version: number; title: string };
}) {
  const fr = locale === "fr";
  const [title, setTitle] = useState(revision?.title ?? "");
  const [reason, setReason] = useState("");
  const [footprintScope, setFootprintScope] = useState<"" | "operational" | "partial_lca">("");
  const [opened, setOpened] = useState(false);
  const [revisionId, setRevisionId] = useState(source.revisionId ?? "");
  const [scientificRevisions, setScientificRevisions] = useState<{ id: string; methodology_version: string; factor_version: string }[]>([]);
  const [revisionUnavailable, setRevisionUnavailable] = useState(false);
  useEffect(() => {
    if (!opened || scope.kind !== "personal" || source.kind !== "declaration") return;
    const controller = new AbortController();
    void fetch("/api/personal-ai/declarations/" + source.id + "/revisions", { cache: "no-store", signal: controller.signal })
      .then(response => { if (!response.ok) throw Error(); return response.json(); })
      .then((data: { items: { id: string; methodology_version: string; factor_version: string }[] }) => setScientificRevisions(data.items))
      .catch(() => { if (!controller.signal.aborted) setRevisionUnavailable(true); });
    return () => controller.abort();
  }, [opened, scope.kind, source.kind, source.id]);
  const [status, setStatus] = useState<"idle" | "busy" | "saved" | "error">("idle");
  const pending = useRef<{ key: string; id: string } | null>(null);
  async function adopt() {
    if (status === "busy") return;
    if (!footprintScope) return;
    const selectedSource = { kind: source.kind, id: source.id, version: source.version,
      ...(revisionId ? { revisionId } : {}) };
    const body = { operation: "adopt", scope, source: selectedSource, title, reason, footprintScope, goalId: revision?.id ?? null, expected: revision?.version ?? null };
    const key = JSON.stringify(body);
    if (pending.current?.key !== key) pending.current = { key, id: crypto.randomUUID() };
    setStatus("busy");
    try { await post({ ...body, requestId: pending.current.id }); pending.current = null; setStatus("saved");
      window.dispatchEvent(new Event("environmental-goals-updated"));
    } catch { setStatus("error"); }
  }
  return <details className="space-y-2" onToggle={event => setOpened(event.currentTarget.open)}><summary>{revision ? (fr ? "Réviser cet objectif" : "Revise this goal") : (fr ? "Adopter un objectif issu de ce plan" : "Adopt a goal from this plan")}</summary>
    <p>{fr ? "L’objectif commence sans contribution affectée." : "The goal starts without any allocated contribution."}</p>
    <form onSubmit={e => { e.preventDefault(); void adopt(); }} className="grid gap-2">
      <label>{fr ? "Titre" : "Title"} <input required maxLength={120} value={title} onChange={e => setTitle(e.target.value)} /></label>
      {scientificRevisions.length > 0 && <label>{fr ? "Version scientifique" : "Scientific version"}
        <select value={revisionId} onChange={e => setRevisionId(e.target.value)}>
          <option value="">{fr ? "Snapshot original" : "Original snapshot"}</option>
          {scientificRevisions.map(item => <option key={item.id} value={item.id}>{item.methodology_version} · {item.factor_version}</option>)}
        </select>
      </label>}
      {revisionUnavailable && <p role="status">{fr ? "Historique scientifique indisponible." : "Scientific history unavailable."}</p>}
      <label>{fr ? "Périmètre de l’empreinte" : "Footprint scope"} <select required value={footprintScope}
        onChange={e => { if (e.target.value === "" || e.target.value === "operational" || e.target.value === "partial_lca") setFootprintScope(e.target.value); }}>
        <option value="">{fr ? "Sélectionner" : "Select"}</option>
        <option value="operational">{fr ? "Émissions opérationnelles" : "Operational emissions"}</option>
        {source.kind === "declaration" && <option value="partial_lca">{fr ? "ACV partielle" : "Partial LCA"}</option>}
      </select></label>
      <label>{fr ? "Motif de l’adoption" : "Reason"} <input required maxLength={500} value={reason} onChange={e => setReason(e.target.value)} /></label>
      <button disabled={status === "busy" || status === "saved"}>{fr ? "Adopter cet objectif" : "Adopt this goal"}</button>
    </form>
    {status === "saved" && <p role="status">{fr ? "Objectif créé." : "Goal created."}</p>}
    {status === "error" && <p role="alert">{fr ? "Adoption refusée ou indisponible." : "Adoption unavailable or refused."}</p>}
  </details>;
}

export function GoalBalance({ scope, locale }: { scope: Scope; locale: "fr" | "en" }) {
  const fr = locale === "fr";
  const org = scope.kind === "organization" ? scope.id : "";
  const [result, setResult] = useState<{ scope: string; value: Balance } | null>(null);
  const data = result?.scope === org ? result.value : null;
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const [contributionsOpen, setContributionsOpen] = useState(false);
  const [quantity, setQuantity] = useState("");
  const [reason, setReason] = useState("");
  const [confirmation, setConfirmation] = useState<object | null>(null);
  const reload = useCallback(() => setRevision(n => n + 1), []);
  useEffect(() => {
    const controller = new AbortController();
    fetch(endpoint + (org ? "?organizationId=" + org : ""), { cache: "no-store", signal: controller.signal })
      .then(r => { if (!r.ok) throw Error(); return r.json(); })
      .then(value => { if (!controller.signal.aborted) { setResult({ scope: org, value: balance.parse(value) }); setError(false); } })
      .catch(() => { if (!controller.signal.aborted) { setResult(null); setError(true); } });
    window.addEventListener("environmental-goals-updated", reload);
    return () => { controller.abort(); window.removeEventListener("environmental-goals-updated", reload); };
  }, [org, revision, reload]);
  const metricBalance = (metric: Metric) => data
    ? projectGoalMetricBalance(data.sources, data.goals, metric)
    : { assigned: null, mobilized: 0, available: null, known: 0, unknown: 0 };
  async function confirm() {
    if (!confirmation || busy) return;
    setBusy(true);
    try { await post(confirmation); setConfirmation(null); setQuantity(""); setReason(""); reload(); }
    catch { setError(true); } finally { setBusy(false); }
  }
  function prepare(goalId: string, metric: Metric, all: boolean, allocationId?: string) {
    const q = all ? "all" : Math.round(Number(quantity.replace(",", ".")) * scale[metric]);
    if ((!all && (!Number.isSafeInteger(q) || Number(q) <= 0)) || !reason.trim() || (all && allocationId)) { setError(true); return; }
    setConfirmation({ operation: "mobilize", scope, command: { operation: allocationId ? "revoke" : "allocate",
      goalId, metric, quantity: q, ...(allocationId ? { allocationId } : {}), reason, requestId: crypto.randomUUID() } });
  }
  async function publish(id: string, version: number | null) {
    setBusy(true);
    try { await post({ operation: "publication", goalId: id, version }); reload(); }
    catch { setError(true); } finally { setBusy(false); }
  }
  async function resolveLegacy(id: string, organizationId: string | null) {
    if (!reason.trim()) { setError(true); return; }
    setBusy(true);
    try { await post({ operation: "resolve_legacy", declarationId: id, organizationId, reason }); setReason(""); reload(); }
    catch { setError(true); } finally { setBusy(false); }
  }
  return <section className="space-y-3" aria-label={fr ? "Objectifs environnementaux" : "Environmental goals"}>
    <h2 className="font-bold">{fr ? "Objectifs et contributions affectées" : "Goals and allocated contributions"}</h2>
    {error && <p role="alert">{fr ? "Opération indisponible ou quantité invalide." : "Operation unavailable or invalid quantity."}</p>}
    {!data && !error && <p role="status">{fr ? "Chargement…" : "Loading…"}</p>}
    {data?.goals.length === 0 && <p>{fr ? "Aucun objectif adopté." : "No adopted goals."}</p>}
    {data && <details><summary>{fr ? "Quantités physiques attribuées" : "Assigned physical quantities"}</summary>
      {(["wasteKg", "butts"] as const).map(metric => {
        const b = toDisplayGoalMetricBalance(metricBalance(metric), metric);
        const unit = metric === "wasteKg" ? "kg" : fr ? "mégots" : "butts";
        const amount = (n: number | null) => n === null ? "NA" : format(n, locale) + " " + unit;
        return <p key={metric}>{unit} · {fr ? "Attribué" : "Assigned"} {amount(b.assigned)} ·
          {" "}{fr ? "Mobilisé" : "Allocated"} {amount(b.mobilized)} · {fr ? "Mobilisable" : "Available"} {amount(b.available)}
          {" · "}{fr ? "Sources inconnues" : "Unknown sources"} {b.unknown}</p>;
      })}
    </details>}
    {data?.availableMasses && <details><summary>{fr ? "Ventilation estimée du solde connu" : "Estimated breakdown of known balance"}</summary>
      <ul>{Object.entries(data.availableMasses).map(([key, n]) => <li key={key}>{key.replace(/^(material|category):/, "")} · {format(n / scale.wasteKg, locale)} kg</li>)}</ul>
    </details>}
    {scope.kind === "personal" && data?.legacy.map(item => <article key={item.id} className="space-y-2 border p-3">
      <p>{fr ? "Ancien rattachement multiple à résoudre" : "Historical multiple ownership to resolve"} · {item.id}</p>
      <label>{fr ? "Motif" : "Reason"} <input value={reason} maxLength={500} onChange={e => setReason(e.target.value)} /></label>
      <button disabled={busy} onClick={() => void resolveLegacy(item.id, null)}>{fr ? "Conserver le compte personnel" : "Keep personal ownership"}</button>
      {item.organizations.map(id => <button key={id} disabled={busy} onClick={() => void resolveLegacy(item.id, id)}>
        {fr ? "Conserver l’organisation" : "Keep organization"} {id}</button>)}
    </article>)}
    {data?.goals.map(g => <article key={g.id} className="space-y-2 rounded border p-3">
      <h3 className="font-semibold">{g.title} · v{g.version}</h3>
      {g.effective === false && <p>{fr ? "Objectif historique inactif. Une révision explicite est requise." : "Historical inactive goal. An explicit revision is required."}</p>}
      {g.footprintProjectionStatus === "unavailable" && <p role="status">{fr ? "Progression des contributions indisponible · budgets NA" : "Contribution progress unavailable · budgets NA"}</p>}
      {g.footprintProgress ? <div className="space-y-1">
        <p>CO₂e · {format(g.footprintProgress.carbon.target, locale)} kg · {fr ? "Reste" : "Remaining"} {format(g.footprintProgress.carbon.remaining, locale)} kg</p>
        <p>{fr ? "Collectes" : "Collections"} · {format(g.footprintProgress.carbon.collection, locale)} kg · {fr ? "Financement conventionnel" : "Conventional funding"} · {format(g.footprintProgress.carbon.funding, locale)} kg</p>
        {g.footprintProgress.conditional && <p>{fr ? "Scénario conditionnel de collecte, hors progression admissible" : "Conditional collection scenario, excluded from admissible progress"} · {format(g.footprintProgress.conditional.carbonKg, locale)} kg CO₂e</p>}
        {g.footprintProgress.payments && <p>{fr ? "Versements affectés" : "Allocated payments"} · {Object.entries(g.footprintProgress.payments)
          .map(([currency, amount]) => format(amount, locale) + " " + currency).join(" · ")}</p>}
        <p>{fr ? "Équivalence hydrique" : "Water equivalence"} · {g.footprintProgress.water
          ? <>{format(g.footprintProgress.water.target, locale)} L · {fr ? "Reste" : "Remaining"} {format(g.footprintProgress.water.remaining, locale)} L ·
            {" "}Surplus {format(g.footprintProgress.water.surplus, locale)} L</> : "NA"}</p>
        <p>{fr ? "Budget indicatif par projet, alternatives non cumulables" : "Indicative budget per project, non-additive alternatives"}</p>
        <ul>{g.footprintProgress.budgets.map(b => <li key={b.id}>{b.id} · {b.amount === null ? "NA" : format(b.amount, locale) + " " + b.currency}</li>)}</ul>
        <p>{fr ? "Les quantités de collecte sont des scénarios prévisionnels." : "Collection quantities are forecast scenarios."}</p>
      </div> : g.targets.contract !== "ai-environmental-goal-v2" && <p>{fr ? "Heures-personnes prévues" : "Projected person-hours"} {g.targets.personHours == null ? "NA" : format(g.targets.personHours, locale)}</p>}
      <p className="text-sm">{g.methodology.periodStart ?? "NA"} – {g.methodology.periodEnd ?? "NA"} · {g.methodology.collection ?? "NA"}</p>
      <EnvironmentalGoalRecognition targets={g.targets} progress={g.progress} locale={locale} />
      {(["wasteKg","butts"] as const).map(metric => {
        const target = g.targets[metric]; const progress = g.progress[metric] ?? 0; const unit = metric === "wasteKg" ? "kg" : fr ? "mégots" : "butts";
        const divisor = scale[metric]; const balanceSummary = metricBalance(metric); const free = balanceSummary.available;
        return <div key={metric} className="space-y-1">
          <p>{unit} · {!g.footprintProgress && <>{fr ? "Cible" : "Target"} {format((target ?? 0) / divisor, locale)} · </>}{fr ? "Affecté" : "Allocated"} {format(progress / divisor, locale)}
            {!g.footprintProgress && <>
            {" · "}{fr ? "Reste" : "Remaining"} {format(Math.max(0, (target ?? 0) - progress) / divisor, locale)}
            {" · "}{"Surplus"} {format(Math.max(0, progress - (target ?? 0)) / divisor, locale)}</>}</p>
          {!g.footprintProgress && <p>{fr ? "Progression" : "Progress"} {target ? format(100 * progress / target, locale) + " %" : "NA"}</p>}
          <p>{fr ? "Solde mobilisable" : "Available balance"} {free === null ? "NA" : format(free / divisor, locale)}{balanceSummary.unknown > 0 ? (fr ? ` (hors ${balanceSummary.unknown} action(s) inconnue(s))` : ` (excluding ${balanceSummary.unknown} unknown action(s))`) : ""}</p>
          <label>{fr ? "Quantité" : "Quantity"} <input type="number" min="0" step={metric === "wasteKg" ? ".000001" : "1"} value={quantity} onChange={e => setQuantity(e.target.value)} /></label>
          <button type="button" disabled={busy || free === null || free <= 0} onClick={() => prepare(g.id, metric, false)}>{fr ? "Affecter une contribution" : "Allocate contribution"}</button>{" "}
          <button type="button" disabled={busy || free === null || free <= 0} onClick={() => prepare(g.id, metric, true)}>{fr ? "Mobiliser tout le solde" : "Allocate entire balance"}</button>
          {g.allocations.filter(a => a.metric === metric && a.quantity > 0).map(a => <button key={a.id} type="button" disabled={busy}
            onClick={() => { const q = quantity ? Math.round(Number(quantity.replace(",", ".")) * divisor) : a.quantity;
              if (!reason.trim() || !Number.isSafeInteger(q) || q <= 0 || q > a.quantity) { setError(true); return; }
              setConfirmation({ operation: "mobilize", scope,
              command: { operation: "revoke", goalId: g.id, allocationId: a.id, metric, quantity: q,
                reason, requestId: crypto.randomUUID() } }); }}>
            {fr ? "Révoquer" : "Revoke"} {format(a.quantity / divisor, locale)} {unit}</button>)}
          {metric === "wasteKg" && g.allocations.filter(a => a.quantity > 0).map(a => <details key={a.id}>
            <summary>{fr ? "Ventilation estimée de l’affectation" : "Estimated allocation breakdown"}</summary>
            {a.massBreakdown ? <ul>{Object.entries(a.massBreakdown).map(([key, n]) => <li key={key}>{key.replace(/^(material|category):/, "")} · {format(n / divisor, locale)} kg</li>)}</ul>
              : <p>NA</p>}
          </details>)}
        </div>;
      })}
      <label>{fr ? "Motif de l’affectation" : "Allocation reason"} <input maxLength={500} value={reason} onChange={e => setReason(e.target.value)} /></label>
      <details><summary>{fr ? "Historique" : "History"}</summary><ul>{g.events.map((e, i) => <li key={i}>
        {e.operation} · {e.at} {e.actor ? "· " + e.actor : ""} {e.payload.reason ? "· " + e.payload.reason : ""}</li>)}</ul></details>
      {g.source && <GoalAdoption scope={scope} source={g.source} locale={locale} revision={{ id: g.id, version: g.version, title: g.title }} />}
      {scope.kind === "organization" && <button type="button" disabled={busy || g.effective === false} onClick={() => void publish(g.id, g.published ? null : g.version)}>
        {g.published ? (fr ? "Révoquer la publication" : "Revoke publication") : (fr ? "Publier les agrégats de cet objectif" : "Publish goal aggregates")}</button>}
    </article>)}
    <details onToggle={event => setContributionsOpen(event.currentTarget.open)}>
      <summary>{fr ? "Déclarer et gérer les contributions" : "Record and manage contributions"}</summary>
      {contributionsOpen && <EnvironmentalContributions key={org || "personal"} scope={scope} locale={locale}
        goals={(data?.goals ?? []).filter(g => g.effective !== false)} />}
    </details>
    {confirmation && <div role="alertdialog" aria-label={fr ? "Confirmer l’affectation" : "Confirm allocation"} className="rounded border p-3">
      <p>{fr ? "Confirmer cette opération sur le solde ?" : "Confirm this balance operation?"}</p>
      <button disabled={busy} onClick={() => void confirm()}>{fr ? "Confirmer" : "Confirm"}</button>{" "}
      <button disabled={busy} onClick={() => setConfirmation(null)}>{fr ? "Annuler" : "Cancel"}</button>
    </div>}
    <p className="text-sm">{fr ? "Équivalences conditionnelles. Les affectations ne prouvent aucune compensation climatique." : "Conditional equivalences. Allocations do not establish climate compensation."}</p>
  </section>;
}
