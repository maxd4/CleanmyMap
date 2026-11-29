"use client";

import { useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CmmCard } from "@/components/ui/cmm-card";
import type { OrganizationWorkspace } from "@/lib/organizations/contracts";

type Summary = {
  actions?: number;
  massDeclaredKg?: { value?: number | null; known?: number; total?: number };
  participationsCumulative?: { value?: number | null; known?: number; total?: number };
  annual?: Record<string, { actions?: number }>;
  comparison?: Summary;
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

export function OrganizationOverviewPanel({
  active, locale, organizationId, workspace, onOpen,
}: {
  active: boolean;
  locale: "fr" | "en";
  organizationId: string;
  workspace: OrganizationWorkspace;
  onOpen: (tab: "collections" | "sites" | "campaigns" | "reports") => void;
}) {
  const en = locale === "en";
  const [compareSite, setCompareSite] = useState("");
  const [result, setResult] = useState<{ key: string; summary: Summary } | null>(null);
  const [errorKey, setErrorKey] = useState("");
  const key = `${organizationId}|${workspace.site_id ?? ""}|${compareSite}`;
  const today = new Date().toISOString().slice(0, 10);
  const from = `${today.slice(0, 4)}-01-01`;

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const requestKey = key;
    void fetch("/api/reports/organization", {
      method: "POST", cache: "no-store", signal: controller.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        scope: { organizationId, siteId: workspace.site_id, campaignId: null, from, to: today },
        ...(compareSite ? { comparisonScope: { organizationId, siteId: compareSite, campaignId: null, from, to: today } } : {}),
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
  }, [active, compareSite, from, key, organizationId, today, workspace.site_id]);

  const summary = result?.key === key ? result.summary : null;
  const loading = active && result?.key !== key && errorKey !== key;
  const error = errorKey === key;
  const futureActions = [...new Map(workspace.actions
    .filter(action => action.action_date >= today)
    .map(action => [action.id, action])).values()]
    .sort((a, b) => a.action_date.localeCompare(b.action_date) || a.id.localeCompare(b.id));
  const activeCampaigns = workspace.campaigns.filter(campaign => campaign.state === "active");
  const sites = workspace.sites.filter(site => !site.archived_at && site.id !== workspace.site_id);
  const labels = en
    ? { title: "Overview", loading: "Loading organization results…", error: "Organization results are unavailable.", noData: "No completed eligible collections in this period.", upcoming: "Upcoming collections", noUpcoming: "No upcoming collections on this page.", campaigns: "Active campaigns", noCampaigns: "No active campaigns.", results: "Year to date", collections: "Completed eligible collections", participation: "Cumulative participation (not unique people)", mass: "Declared mass (kg)", compare: "Compare locations", organization: "Organization", site: "Location", openCollections: "View collections", openCampaigns: "Manage campaigns", openReports: "Open reports", openSites: "Compare locations", progress: "eligible completed actions" }
    : { title: "Vue d’ensemble", loading: "Chargement des résultats de l’organisation…", error: "Résultats de l’organisation indisponibles.", noData: "Aucune collecte terminée admissible sur cette période.", upcoming: "Prochaines collectes", noUpcoming: "Aucune prochaine collecte sur cette page.", campaigns: "Campagnes en cours", noCampaigns: "Aucune campagne en cours.", results: "Depuis le début de l’année", collections: "Collectes terminées admissibles", participation: "Participations cumulées (pas des personnes uniques)", mass: "Masse déclarée (kg)", compare: "Comparer les établissements", organization: "Organisation", site: "Établissement", openCollections: "Voir les collectes", openCampaigns: "Gérer les campagnes", openReports: "Ouvrir les bilans", openSites: "Comparer les établissements", progress: "collectes terminées admissibles" };
  const annual = Object.entries(summary?.annual ?? {}).sort(([left], [right]) => left.localeCompare(right)).map(([year, values]) => ({ year, actions: values.actions ?? 0 }));
  const annualTitle = en ? "Annual completed collections" : "Collectes terminées par année";

  return <div className="grid gap-4 xl:grid-cols-2">
    <CmmCard className="space-y-3">
      <h2 className="font-bold">{labels.title}</h2>
      <h3 className="font-semibold">{labels.upcoming}</h3>
      {futureActions.length ? <ul className="divide-y divide-border">{futureActions.slice(0, 8).map(action => <li key={action.id} className="py-2"><time dateTime={action.action_date}>{action.action_date}</time>{" · "}{action.title}</li>)}</ul> : <p>{labels.noUpcoming}</p>}
      <button type="button" onClick={() => onOpen("collections")}>{labels.openCollections}</button>
    </CmmCard>
    <CmmCard className="space-y-3">
      <h3 className="font-semibold">{labels.campaigns}</h3>
      {activeCampaigns.length ? <ul className="space-y-3">{activeCampaigns.map(campaign => {
        const progress = campaign.target_actions === null ? null : Math.min(100, Math.round(campaign.completed_actions / campaign.target_actions * 100));
        return <li key={campaign.id}>
          <div className="flex justify-between gap-2"><span>{campaign.title}</span><span>{campaign.completed_actions}{campaign.target_actions === null ? "" : ` / ${campaign.target_actions}`}</span></div>
          {progress !== null ? <div className="h-3 rounded bg-slate-200" role="progressbar" aria-label={`${campaign.title}: ${labels.progress}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}><div className="h-3 rounded bg-emerald-700" style={{ width: `${progress}%` }} /></div> : null}
          <p className="text-sm">{campaign.starts_on} – {campaign.ends_on} · {campaign.completed_actions} {labels.progress}</p>
        </li>;
      })}</ul> : <p>{labels.noCampaigns}</p>}
      <button type="button" onClick={() => onOpen("campaigns")}>{labels.openCampaigns}</button>
    </CmmCard>
    <CmmCard className="space-y-3 xl:col-span-2">
      <div className="flex flex-wrap items-end justify-between gap-3"><div><h3 className="font-semibold">{labels.results}</h3><p>{from} – {today}</p></div>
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
          <div className="overflow-x-auto"><table className="w-full text-left"><caption className="sr-only">{annualTitle}</caption><thead><tr><th scope="col">{en ? "Year" : "Année"}</th><th scope="col">{labels.collections}</th></tr></thead><tbody>{annual.map(row => <tr key={row.year}><th scope="row">{row.year}</th><td>{row.actions}</td></tr>)}</tbody></table></div>
        </section> : null}
        <div className="grid gap-3 sm:grid-cols-3">
          <article className="rounded border border-border p-3"><h4>{labels.collections}</h4><p className="text-2xl font-bold">{summary.actions}</p></article>
          <article className="rounded border border-border p-3"><h4>{labels.participation}</h4><p className="text-2xl font-bold">{formatValue(summary.participationsCumulative?.value, locale)}</p></article>
          <article className="rounded border border-border p-3"><h4>{labels.mass}</h4><p className="text-2xl font-bold">{formatValue(summary.massDeclaredKg?.value, locale)}</p></article>
        </div>
        {summary.comparison ? <div className="overflow-x-auto"><table className="w-full border-collapse text-left"><caption className="sr-only">{labels.compare}</caption><thead><tr><th scope="col">{labels.site}</th><th scope="col">{labels.collections}</th><th scope="col">{labels.participation}</th><th scope="col">{labels.mass}</th></tr></thead><tbody>
          <tr><th scope="row">{workspace.sites.find(site => site.id === workspace.site_id)?.name ?? labels.organization}</th><td>{summary.actions}</td><td>{formatValue(summary.participationsCumulative?.value, locale)}</td><td>{formatValue(summary.massDeclaredKg?.value, locale)}</td></tr>
          <tr><th scope="row">{workspace.sites.find(site => site.id === compareSite)?.name}</th><td>{summary.comparison.actions}</td><td>{formatValue(summary.comparison.participationsCumulative?.value, locale)}</td><td>{formatValue(summary.comparison.massDeclaredKg?.value, locale)}</td></tr>
        </tbody></table></div> : null}
      </> : null}
      <div className="flex flex-wrap gap-3"><button type="button" onClick={() => onOpen("reports")}>{labels.openReports}</button><button type="button" onClick={() => onOpen("sites")}>{labels.openSites}</button></div>
    </CmmCard>
  </div>;
}
