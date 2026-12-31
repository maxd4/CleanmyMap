"use client";

import { useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CmmCard } from "@/components/ui/cmm-card";
import type { OrganizationWorkspace } from "@/lib/organizations/contracts";

type Summary = {
  actions?: number;
  massDeclaredKg?: ReportMetric;
  massCalculatedKg?: ReportMetric;
  butts?: ReportMetric;
  participationsCumulative?: ReportMetric;
  actionDurationMinutes?: ReportMetric;
  dataCoverage?: Record<string, number | null>;
  provenance?: Record<string, MetricProvenance>;
  annual?: Record<string, { actions?: number }>;
  comparison?: Summary;
};
type MetricProvenance = {
  counts?: Record<string, number>;
  known?: number;
  total?: number;
};
type ReportMetric = {
  value?: number | null;
  known?: number;
  total?: number;
  coverage?: number | null;
};

function readSummary(value: unknown): Summary | null {
  if (!value || typeof value !== "object") return null;
  const summary = value as Summary;
  return typeof summary.actions === "number" ? summary : null;
}

function formatValue(value: number | null | undefined, locale: "fr" | "en") {
  if (typeof value !== "number") return locale === "fr" ? "Inconnu" : "Unknown";
  return new Intl.NumberFormat(locale === "fr" ? "fr-FR" : "en-GB", { maximumFractionDigits: 1 }).format(value);
}

const overviewText = {
  en: {
    title: "Overview", loading: "Loading organization results…", error: "Organization results are unavailable.",
    noData: "No completed eligible collections in this period.", upcoming: "Upcoming collections",
    noUpcoming: "No upcoming collections on this page.", campaigns: "Challenges and supported campaigns",
    noCampaigns: "No active campaign or challenge.", results: "RSE impact dashboard",
    collections: "Completed eligible collections", participation: "Cumulative participation (not unique people)",
    mass: "Declared mass (kg)", calculatedMass: "Distinct calculated mass (kg)", butts: "Cigarette butts",
    duration: "Action duration (minutes)", compare: "Compare locations", organization: "Organization", site: "Location",
    openCollections: "View collections", openCampaigns: "Manage campaigns and support",
    openReports: "Open private RSE reports", openSites: "Compare locations", openOpportunities: "Find support opportunities",
    from: "From", to: "To", coverage: "Coverage", provenance: "Provenance", progress: "eligible completed actions",
  },
  fr: {
    title: "Vue d’ensemble", loading: "Chargement des résultats de l’organisation…",
    error: "Résultats de l’organisation indisponibles.", noData: "Aucune collecte terminée admissible sur cette période.",
    upcoming: "Prochaines collectes", noUpcoming: "Aucune prochaine collecte sur cette page.",
    campaigns: "Challenges et campagnes soutenues", noCampaigns: "Aucune campagne ou challenge en cours.",
    results: "Tableau de bord RSE", collections: "Collectes terminées admissibles",
    participation: "Participations cumulées (pas des personnes uniques)", mass: "Masse déclarée (kg)",
    calculatedMass: "Masse calculée distincte (kg)", butts: "Mégots", duration: "Durée des actions (minutes)",
    compare: "Comparer les établissements", organization: "Organisation", site: "Établissement",
    openCollections: "Voir les collectes", openCampaigns: "Suivre campagnes et soutien",
    openReports: "Ouvrir les bilans RSE privés", openSites: "Comparer les établissements",
    openOpportunities: "Voir les opportunités de soutien", from: "Du", to: "Au", coverage: "Couverture",
    provenance: "Provenance", progress: "collectes terminées admissibles",
  },
} as const;
type OverviewLabels = { [Key in keyof (typeof overviewText)["en"]]: string };

function ImpactMetricGrid({ summary, locale, labels }: { summary: Summary; locale: "fr" | "en"; labels: OverviewLabels }) {
  const metrics = [
    { label: labels.collections, value: summary.actions, metric: null },
    { label: labels.participation, value: summary.participationsCumulative?.value, metric: summary.participationsCumulative },
    { label: labels.mass, value: summary.massDeclaredKg?.value, metric: summary.massDeclaredKg },
    { label: labels.calculatedMass, value: summary.massCalculatedKg?.value, metric: summary.massCalculatedKg },
    { label: labels.butts, value: summary.butts?.value, metric: summary.butts },
    { label: labels.duration, value: summary.actionDurationMinutes?.value, metric: summary.actionDurationMinutes },
  ];
  return <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
    {metrics.map(({ label, value, metric }) => <article key={label} className="rounded border border-border p-3">
      <h4>{label}</h4>
      <p className="text-2xl font-bold">{formatValue(typeof value === "number" ? value : null, locale)}</p>
      {metric ? <p className="text-sm">{labels.coverage}: {typeof metric.coverage === "number" ? `${Math.round(metric.coverage * 100)}%` : locale === "fr" ? "inconnue" : "unknown"} · {metric.known ?? 0}/{metric.total ?? 0}</p> : null}
    </article>)}
  </div>;
}

function ProvenanceDetails({ summary, locale, label }: { summary: Summary; locale: "fr" | "en"; label: string }) {
  if (!summary.provenance) return null;
  return <details><summary>{label}</summary><ul className="list-disc pl-5">
    {Object.entries(summary.provenance).map(([metric, source]) => <li key={metric}>
      {metric}: {Object.entries(source.counts ?? {}).map(([name, count]) => `${name} (${count})`).join(", ") || (locale === "fr" ? "aucune donnée connue" : "no known data")}
    </li>)}
  </ul></details>;
}

function ActiveCampaignsCard({ campaigns, labels, onOpen }: {
  campaigns: OrganizationWorkspace["campaigns"];
  labels: OverviewLabels;
  onOpen: () => void;
}) {
  return <CmmCard className="space-y-3">
    <h3 className="font-semibold">{labels.campaigns}</h3>
    {campaigns.length ? <ul className="space-y-3">{campaigns.map(campaign => {
      const progress = campaign.target_actions === null
        ? null
        : Math.min(100, Math.round(campaign.completed_actions / campaign.target_actions * 100));
      return <li key={campaign.id}>
        <div className="flex justify-between gap-2">
          <span>{campaign.title}</span>
          <span>{campaign.completed_actions}{campaign.target_actions === null ? "" : ` / ${campaign.target_actions}`}</span>
        </div>
        {progress !== null ? <div
          className="h-3 rounded bg-slate-200"
          role="progressbar"
          aria-label={`${campaign.title}: ${labels.progress}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress}
        ><div className="h-3 rounded bg-emerald-700" style={{ width: `${progress}%` }} /></div> : null}
        <p className="text-sm">{campaign.starts_on} – {campaign.ends_on} · {campaign.completed_actions} {labels.progress}</p>
      </li>;
    })}</ul> : <p>{labels.noCampaigns}</p>}
    <button type="button" onClick={onOpen}>{labels.openCampaigns}</button>
  </CmmCard>;
}

export function OrganizationOverviewPanel({
  active, locale, organizationId, workspace, onOpen,
}: {
  active: boolean;
  locale: "fr" | "en";
  organizationId: string;
  workspace: OrganizationWorkspace;
  onOpen: (tab: "collections" | "sites" | "campaigns" | "reports" | "opportunities") => void;
}) {
  const labels = overviewText[locale];
  const [compareSite, setCompareSite] = useState("");
  const [period, setPeriod] = useState(() => {
    const today = new Date().toISOString().slice(0, 10);
    return { from: `${today.slice(0, 4)}-01-01`, to: today };
  });
  const { from, to } = period;
  const [result, setResult] = useState<{ key: string; summary: Summary } | null>(null);
  const [errorKey, setErrorKey] = useState("");
  const key = `${organizationId}|${workspace.site_id ?? ""}|${compareSite}|${from}|${to}`;

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const requestKey = key;
    void fetch("/api/reports/organization", {
      method: "POST", cache: "no-store", signal: controller.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scope: { organizationId, siteId: workspace.site_id, campaignId: null, from, to },
        ...(compareSite ? { comparisonScope: { organizationId, siteId: compareSite, campaignId: null, from, to } } : {}),
        format: "summary",
      }),
    }).then(async response => {
      if (!response.ok) throw new Error("overview unavailable");
      return readSummary(await response.json());
    }).then(summary => {
      if (!controller.signal.aborted) {
        if (!summary) throw new Error("invalid report projection");
        setResult({ key: requestKey, summary });
      }
    }).catch(() => { if (!controller.signal.aborted) setErrorKey(requestKey); });
    return () => controller.abort();
  }, [active, compareSite, from, key, organizationId, to, workspace.site_id]);

  const summary = result?.key === key ? result.summary : null;
  const loading = active && result?.key !== key && errorKey !== key;
  const error = errorKey === key;
  const today = new Date().toISOString().slice(0, 10);
  const futureActions = [...new Map(workspace.actions
    .filter(action => action.action_date >= today)
    .map(action => [action.id, action])).values()]
    .sort((a, b) => a.action_date.localeCompare(b.action_date) || a.id.localeCompare(b.id));
  const activeCampaigns = workspace.campaigns.filter(campaign => campaign.state === "active");
  const sites = workspace.sites.filter(site => !site.archived_at && site.id !== workspace.site_id);
  const annual = Object.entries(summary?.annual ?? {}).sort(([left], [right]) => left.localeCompare(right)).map(([year, values]) => ({ year, actions: values.actions ?? 0 }));
  const annualTitle = locale === "en" ? "Annual completed collections" : "Collectes terminées par année";

  return <div className="grid gap-4 xl:grid-cols-2">
    <CmmCard className="space-y-3">
      <h2 className="font-bold">{labels.title}</h2>
      <h3 className="font-semibold">{labels.upcoming}</h3>
      {futureActions.length ? <ul className="divide-y divide-border">{futureActions.slice(0, 8).map(action => <li key={action.id} className="py-2"><time dateTime={action.action_date}>{action.action_date}</time>{" · "}{action.title}</li>)}</ul> : <p>{labels.noUpcoming}</p>}
      <button type="button" onClick={() => onOpen("collections")}>{labels.openCollections}</button>
    </CmmCard>
    <ActiveCampaignsCard campaigns={activeCampaigns} labels={labels} onOpen={() => onOpen("campaigns")} />
    <CmmCard className="space-y-3 xl:col-span-2">
      <div className="flex flex-wrap items-end justify-between gap-3"><div><h3 className="font-semibold">{labels.results}</h3><p>{from} – {to}</p></div>
        <div className="flex flex-wrap gap-2"><label className="grid gap-1">{labels.from}<input type="date" value={from} max={to} onChange={event => setPeriod(value => ({ ...value, from: event.target.value }))} /></label><label className="grid gap-1">{labels.to}<input type="date" value={to} min={from} onChange={event => setPeriod(value => ({ ...value, to: event.target.value }))} /></label></div>
        {workspace.role !== "site_manager" && workspace.role !== "member" ? <label className="grid gap-1">{labels.compare}<select value={compareSite} onChange={event => setCompareSite(event.target.value)}><option value="">{labels.organization}</option>{sites.map(site => <option key={site.id} value={site.id}>{site.name}</option>)}</select></label> : null}
      </div>
      {loading ? <p role="status">{labels.loading}</p> : null}
      {error ? <p role="alert">{labels.error}</p> : null}
      {summary ? <>
        {summary.actions === 0 ? <p>{labels.noData}</p> : null}
        {annual.length ? <section aria-label={annualTitle} className="space-y-2">
          <h4 className="font-semibold">{annualTitle}</h4>
          <div className="h-52 min-w-0 w-full" role="img" aria-label={annualTitle}>
            <ResponsiveContainer width="100%" height="100%"><BarChart data={annual} margin={{ top: 8, right: 8, bottom: 8, left: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} />
              <XAxis dataKey="year" />
              <YAxis allowDecimals={false} />
              <Tooltip />
              <Bar dataKey="actions" name={labels.collections} fill="#047857" isAnimationActive={false} />
            </BarChart></ResponsiveContainer>
          </div>
          <div className="overflow-x-auto"><table className="w-full text-left"><caption className="sr-only">{annualTitle}</caption><thead><tr><th scope="col">{locale === "en" ? "Year" : "Année"}</th><th scope="col">{labels.collections}</th></tr></thead><tbody>{annual.map(row => <tr key={row.year}><th scope="row">{row.year}</th><td>{row.actions}</td></tr>)}</tbody></table></div>
        </section> : null}
        <ImpactMetricGrid summary={summary} locale={locale} labels={labels} />
        <ProvenanceDetails summary={summary} locale={locale} label={labels.provenance} />
        {summary.comparison ? <div className="overflow-x-auto"><table className="w-full border-collapse text-left"><caption className="sr-only">{labels.compare}</caption><thead><tr><th scope="col">{labels.site}</th><th scope="col">{labels.collections}</th><th scope="col">{labels.participation}</th><th scope="col">{labels.mass}</th></tr></thead><tbody>
          <tr><th scope="row">{workspace.sites.find(site => site.id === workspace.site_id)?.name ?? labels.organization}</th><td>{summary.actions}</td><td>{formatValue(summary.participationsCumulative?.value, locale)}</td><td>{formatValue(summary.massDeclaredKg?.value, locale)}</td></tr>
          <tr><th scope="row">{workspace.sites.find(site => site.id === compareSite)?.name}</th><td>{summary.comparison.actions}</td><td>{formatValue(summary.comparison.participationsCumulative?.value, locale)}</td><td>{formatValue(summary.comparison.massDeclaredKg?.value, locale)}</td></tr>
        </tbody></table></div> : null}
      </> : null}
      <div className="flex flex-wrap gap-3"><button type="button" onClick={() => onOpen("reports")}>{labels.openReports}</button><button type="button" onClick={() => onOpen("sites")}>{labels.openSites}</button><button type="button" onClick={() => onOpen("opportunities")}>{labels.openOpportunities}</button></div>
    </CmmCard>
  </div>;
}
