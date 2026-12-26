"use client";

import { useEffect, useRef, useState } from "react";
import { CmmCard } from "@/components/ui/cmm-card";
import type { OrganizationWorkspace } from "@/lib/organizations/contracts";

type Props = {
  active: boolean;
  organizationId: string;
  workspace: OrganizationWorkspace;
  siteId: string;
  onSiteChange: (value: string) => void;
  campaignId: string;
  onCampaignChange: (value: string) => void;
  from: string;
  onFromChange: (value: string) => void;
  to: string;
  onToChange: (value: string) => void;
  onImpactDraft?: () => void;
};

type Metric = { value: number | null; known: number; total: number; coverage?: number | null };
type Summary = Record<string, unknown> & {
  annual?: Record<string, { actions?: number }>;
  eligibleCollections?: Array<{ actionId: string; date: string }>;
};
type HistoryRow = { id: string; report: string; period: string; perimeter: string; detail: string; generatedAt: string };
type HistoryPage = { rows: HistoryRow[] };

const metricLabels = {
  fr: { actions: "Collectes admissibles", massDeclaredKg: "Masse déclarée (kg)", massCalculatedKg: "Masse calculée distincte (kg)", butts: "Mégots", participationsCumulative: "Participations cumulées", collectors: "Ramasseurs déclarés", actionDurationMinutes: "Durées des actions (min)" },
  en: { actions: "Eligible collections", massDeclaredKg: "Declared mass (kg)", massCalculatedKg: "Distinct calculated mass (kg)", butts: "Cigarette butts", participationsCumulative: "Cumulative participations", collectors: "Reported collectors", actionDurationMinutes: "Action durations (min)" },
} as const;

function readMetric(value: unknown): Metric | null {
  if (!value || typeof value !== "object") return null;
  const row = value as Record<string, unknown>;
  if (typeof row.known !== "number" || typeof row.total !== "number") return null;
  return { value: typeof row.value === "number" ? row.value : null, known: row.known, total: row.total, coverage: typeof row.coverage === "number" ? row.coverage : null };
}

function formatMetric(metric: Metric | null, unknown: string, locale: "fr" | "en") {
  if (!metric) return unknown;
  const value = metric.value === null ? unknown : new Intl.NumberFormat(locale === "fr" ? "fr-FR" : "en-GB", { maximumFractionDigits: 1 }).format(metric.value);
  const coverage = metric.coverage === null || metric.coverage === undefined ? unknown : `${Math.round(metric.coverage * 100)}%`;
  return `${value} · ${metric.known}/${metric.total} (${coverage})`;
}

export function OrganizationRseReportsPanel(props: Props & { locale: "fr" | "en" }) {
  const { locale, active, organizationId, workspace, siteId, campaignId, from, to } = props;
  const isEn = locale === "en";
  const text = isEn
    ? { title: "RSE reports", hint: "Completed eligible collections. One person may be counted more than once.", site: "Location", allSites: "All locations", campaign: "Campaign", allCampaigns: "All campaigns", from: "From", to: "To", compareFrom: "Compare from", compareTo: "Compare to", compareSite: "Compare location", noSiteComparison: "No location comparison", calculate: "Calculate report", export: "Export detailed CSV", generatePdf: "Generate private PDF", history: "Shared report history", download: "Download PDF", downloadCsv: "Export CSV", replay: "Recreate from saved version", loading: "Loading report…", unavailable: "Report unavailable or the scope changed.", unknown: "Unknown", people: "Unique people: unknown", hours: "Demonstrated individual hours: unknown", annual: "Collections by year", eligible: "Eligible collections in this scope", openCollection: "Open collection", comparison: "Comparison", provenance: "Data source", memberNote: "Detailed exports are reserved for organization managers." }
    : { title: "Bilans RSE", hint: "Bilans sur les collectes terminées admissibles. Une personne peut compter plusieurs fois.", site: "Établissement", allSites: "Tous les établissements", campaign: "Campagne", allCampaigns: "Toutes les campagnes", from: "Du", to: "Au", compareFrom: "Comparer depuis", compareTo: "Comparer jusqu’au", compareSite: "Comparer avec l’établissement", noSiteComparison: "Aucune comparaison", calculate: "Calculer le bilan", export: "Exporter le CSV détaillé", generatePdf: "Générer le PDF privé", history: "Historique partagé des rapports", download: "Télécharger le PDF", downloadCsv: "Exporter le CSV", replay: "Recréer depuis la version enregistrée", loading: "Chargement du bilan…", unavailable: "Bilan indisponible ou périmètre modifié.", unknown: "Inconnu", people: "Personnes uniques : inconnues", hours: "Heures individuelles démontrées : inconnues", annual: "Collectes par année", eligible: "Collectes admissibles dans ce périmètre", openCollection: "Ouvrir la collecte", comparison: "Comparaison", provenance: "Source des données", memberNote: "Les exports détaillés sont réservés aux responsables d’organisation." };
  const [compareFrom, setCompareFrom] = useState("");
  const [compareTo, setCompareTo] = useState("");
  const [comparisonSite, setComparisonSite] = useState<{ scope: string; id: string }>({ scope: "", id: "" });
  const [summaryResult, setSummaryResult] = useState<{ signature: string; summary: Summary; comparison: Summary | null } | null>(null);
  const [errorResult, setErrorResult] = useState<{ signature: string; message: string } | null>(null);
  const [busySignature, setBusySignature] = useState<string | null>(null);
  const [historyResult, setHistoryResult] = useState<{ organizationId: string; value: HistoryPage } | null>(null);
  const [historyErrorFor, setHistoryErrorFor] = useState<string | null>(null);
  const controllerRef = useRef<AbortController | null>(null);
  const historyControllerRef = useRef<AbortController | null>(null);
  const scopeSignature = [organizationId, siteId, campaignId, from, to].join("|");
  const comparisonSiteId = comparisonSite.scope === scopeSignature ? comparisonSite.id : "";
  const signature = [scopeSignature, comparisonSiteId, compareFrom, compareTo].join("|");
  const summary = summaryResult?.signature === signature ? summaryResult.summary : null;
  const comparison = summaryResult?.signature === signature ? summaryResult.comparison : null;
  const error = errorResult?.signature === signature ? errorResult.message : "";
  const busy = busySignature === signature;
  const canManage = workspace.role !== "member";
  const [includeEngagements, setIncludeEngagements] = useState(false);
  const canIncludeEngagements = (workspace.role === "owner" || workspace.role === "manager") && !siteId && !campaignId;
  const [draftStatus, setDraftStatus] = useState<"saved" | "error" | null>(null);
  const [draftBusy, setDraftBusy] = useState(false);
  async function createImpactDraft() {
    setDraftBusy(true); setDraftStatus(null);
    try {
      const response = await fetch("/api/organizations/environmental-reports", { method: "POST", cache: "no-store",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ operation: "impact_draft",
          title: (isEn ? "Impact report " : "Bilan d’impact ") + from + " – " + to,
          scope: { organizationId, siteId: siteId || null, campaignId: campaignId || null, from, to } }) });
      if (!response.ok) throw Error();
      setDraftStatus("saved"); props.onImpactDraft?.();
    } catch { setDraftStatus("error"); } finally { setDraftBusy(false); }
  }
  const labels = metricLabels[locale];
  const history = historyResult?.organizationId === organizationId ? historyResult.value : null;
  const historyError = historyErrorFor === organizationId;
  const historyBusy = active && canManage && !history && !historyError;

  useEffect(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
  }, [scopeSignature]);
  useEffect(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
  }, [signature]);

  useEffect(() => () => controllerRef.current?.abort(), []);
  useEffect(() => () => historyControllerRef.current?.abort(), []);
  useEffect(() => {
    if (active) return;
    controllerRef.current?.abort();
    controllerRef.current = null;
  }, [active]);

  useEffect(() => {
    historyControllerRef.current?.abort();
    if (!active || !canManage) return;
    const controller = new AbortController();
    historyControllerRef.current = controller;
    const requestOrganizationId = organizationId;
    void fetch(`/api/reports/generations?organizationId=${encodeURIComponent(requestOrganizationId)}&pageSize=12`, { cache: "no-store", signal: controller.signal })
      .then(async response => {
        if (!response.ok) throw new Error("history_unavailable");
        return await response.json() as HistoryPage;
      })
      .then(value => { if (!controller.signal.aborted && organizationId === requestOrganizationId) setHistoryResult({ organizationId: requestOrganizationId, value }); })
      .catch(() => { if (!controller.signal.aborted && organizationId === requestOrganizationId) setHistoryErrorFor(requestOrganizationId); })
      .finally(() => { if (historyControllerRef.current === controller) historyControllerRef.current = null; });
    return () => controller.abort();
  }, [active, canManage, organizationId]);

  async function load(format: "summary" | "csv") {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    const requestSignature = signature;
    const periodComparison = !comparisonSiteId && compareFrom && compareTo
      ? { organizationId, siteId: siteId || null, campaignId: campaignId || null, from: compareFrom, to: compareTo }
      : null;
    const siteComparison = comparisonSiteId
      ? { organizationId, siteId: comparisonSiteId, campaignId: campaignId || null, from, to }
      : null;
    setBusySignature(requestSignature);
    setErrorResult(null);
    try {
      const response = await fetch("/api/reports/organization", {
        method: "POST", cache: "no-store", signal: controller.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scope: { organizationId, siteId: siteId || null, campaignId: campaignId || null, from, to },
          ...(format === "summary" && (periodComparison || siteComparison) ? { comparisonScope: periodComparison ?? siteComparison } : {}),
          format,
        }),
      });
      if (!response.ok) throw new Error("report_unavailable");
      const result = format === "summary" ? await response.json() as Summary : await response.blob();
      if (controller.signal.aborted || requestSignature !== signature || !active) return;
      if (format === "summary") {
        const payload = result as Summary;
        setSummaryResult({
          signature: requestSignature,
          summary: payload,
          comparison: payload.comparison && typeof payload.comparison === "object" ? payload.comparison as Summary : null,
        });
      } else {
        const url = URL.createObjectURL(result as Blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = "cleanmymap-bilan-entreprise.csv";
        anchor.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    } catch {
      if (!controller.signal.aborted && requestSignature === signature) setErrorResult({ signature: requestSignature, message: text.unavailable });
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null;
        setBusySignature(null);
      }
    }
  }

  async function generatePdf() {
    const requestSignature = signature;
    setBusySignature(requestSignature);
    setErrorResult(null);
    try {
      const response = await fetch("/api/reports/generations", {
        method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          input: { type: "organization", scope: { organizationId, siteId: siteId || null, campaignId: campaignId || null, from, to } },
          detailLevel: "default",
          modules: { dataAndCartography: true, transparencyAndMethods: true, rawData: true, detailedFiles: true },
          theme: "impact",
          includeEngagements: canIncludeEngagements && includeEngagements,
        }),
      });
      const result = await response.json() as { item?: HistoryRow; error?: string };
      if (!response.ok || !result.item?.id) throw new Error(result.error ?? "generation_unavailable");
      if (!active || signature !== requestSignature) return;
      setHistoryResult(current => ({
        organizationId,
        value: { rows: [result.item!, ...(current?.organizationId === organizationId ? current.value.rows : []).filter(row => row.id !== result.item!.id)] },
      }));
    } catch {
      if (active && signature === requestSignature) setErrorResult({ signature: requestSignature, message: text.unavailable });
    } finally {
      setBusySignature(null);
    }
  }

  async function replay(id: string) {
    const requestOrganizationId = organizationId;
    try {
      const response = await fetch(`/api/reports/generations/${encodeURIComponent(id)}`, { method: "POST", cache: "no-store" });
      if (!response.ok) throw new Error("replay_unavailable");
      const body = await response.json() as { item?: HistoryRow };
      if (body.item && organizationId === requestOrganizationId) {
        setHistoryResult(current => ({
          organizationId: requestOrganizationId,
          value: { rows: [body.item!, ...(current?.organizationId === requestOrganizationId ? current.value.rows : []).filter(row => row.id !== body.item!.id)] },
        }));
      }
    } catch {
      if (organizationId === requestOrganizationId) setHistoryErrorFor(requestOrganizationId);
    }
  }

  function renderMetrics(data: Summary, label: string) {
    return <section aria-label={label} className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
      {Object.entries(labels).map(([key, title]) => <article key={key} className="rounded-lg border border-slate-200 p-3">
        <h3 className="text-sm font-semibold">{title}</h3>
        <p>{formatMetric(readMetric(data[key]), text.unknown, locale)}</p>
      </article>)}
      <p className="text-sm">{text.people}</p><p className="text-sm">{text.hours}</p>
    </section>;
  }

  const annual = summary?.annual ? Object.entries(summary.annual).sort(([a], [b]) => a.localeCompare(b)) : [];
  const maxAnnual = Math.max(1, ...annual.map(([, value]) => value.actions ?? 0));
  const massProvenance = summary?.provenance && typeof summary.provenance === "object"
    ? (summary.provenance as Record<string, unknown>).massDeclaredKg
    : null;
  const provenanceCounts = massProvenance && typeof massProvenance === "object"
    ? (massProvenance as Record<string, unknown>).counts
    : null;

  return <CmmCard className="space-y-4">
    <h2 className="font-bold">{text.title}</h2>
    <p>{text.hint}</p>
    {workspace.role !== "site_manager" ? <label className="grid gap-1">{text.site}
      <select aria-label={text.site} value={siteId} onChange={event => props.onSiteChange(event.target.value)}><option value="">{text.allSites}</option>{workspace.sites.filter(site => !site.archived_at).map(site => <option key={site.id} value={site.id}>{site.name}</option>)}</select>
    </label> : null}
    {workspace.role !== "site_manager" && workspace.role !== "member" ? <label className="grid gap-1">{text.compareSite}
      <select aria-label={text.compareSite} value={comparisonSiteId} onChange={event => { setComparisonSite({ scope: scopeSignature, id: event.target.value }); setCompareFrom(""); setCompareTo(""); }}><option value="">{text.noSiteComparison}</option>{workspace.sites.filter(site => !site.archived_at && site.id !== siteId).map(site => <option key={site.id} value={site.id}>{site.name}</option>)}</select>
    </label> : null}
    {workspace.role !== "site_manager" ? <label className="grid gap-1">{text.campaign}
      <select aria-label={text.campaign} value={campaignId} onChange={event => props.onCampaignChange(event.target.value)}><option value="">{text.allCampaigns}</option>{workspace.campaigns.map(campaign => <option key={campaign.id} value={campaign.id}>{campaign.title}</option>)}</select>
    </label> : null}
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1">{text.from}<input aria-label={text.from} type="date" value={from} onChange={event => props.onFromChange(event.target.value)} /></label>
      <label className="grid gap-1">{text.to}<input aria-label={text.to} type="date" value={to} onChange={event => props.onToChange(event.target.value)} /></label>
      {!comparisonSiteId ? <><label className="grid gap-1">{text.compareFrom}<input aria-label={text.compareFrom} type="date" value={compareFrom} onChange={event => setCompareFrom(event.target.value)} /></label>
        <label className="grid gap-1">{text.compareTo}<input aria-label={text.compareTo} type="date" value={compareTo} onChange={event => setCompareTo(event.target.value)} /></label></> : null}
    </div>
    {canIncludeEngagements && <label className="flex items-start gap-2"><input type="checkbox" checked={includeEngagements}
      onChange={event => setIncludeEngagements(event.target.checked)} />
      {isEn ? "Include organization-wide environmental commitments at generation" : "Inclure les engagements de l’organisation entière à la génération"}</label>}
    <div className="flex flex-wrap gap-2"><button type="button" disabled={!active || busy || !from || !to || (Boolean(compareFrom) !== Boolean(compareTo))} onClick={() => void load("summary")}>{text.calculate}</button>
      <button type="button" disabled={!active || busy || !from || !to || !canManage} onClick={() => void load("csv")}>{text.export}</button>
      <button type="button" disabled={!active || busy || !from || !to || !canManage} onClick={() => void generatePdf()}>{text.generatePdf}</button>
      {(workspace.role === "owner" || workspace.role === "manager") && <button type="button" disabled={!active || draftBusy || !from || !to}
        onClick={() => void createImpactDraft()}>{isEn ? "Create aggregate publication draft" : "Créer un brouillon d’impact agrégé"}</button>}
      {draftStatus && <p role={draftStatus === "error" ? "alert" : "status"}>{draftStatus === "saved"
        ? (isEn ? "Private draft created. Review it before publishing." : "Brouillon privé créé. Vérifiez-le avant publication.")
        : (isEn ? "Draft unavailable. At least three eligible actions are required." : "Brouillon indisponible. Trois actions admissibles sont nécessaires.")}</p>}
    </div>
    {!canManage ? <p>{text.memberNote}</p> : null}
    {canManage ? <section aria-label={text.history} className="space-y-2"><h3 className="font-semibold">{text.history}</h3>{historyBusy ? <p role="status">{text.loading}</p> : null}{historyError ? <p role="alert">{text.unavailable}</p> : null}<ul className="space-y-2">{(history?.rows ?? []).map(row => <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-200 p-3"><span>{row.report} · {row.period} · {row.perimeter} · {row.generatedAt}</span><span className="flex gap-2"><a href={`/api/reports/generations/${encodeURIComponent(row.id)}/pdf?theme=impact`}>{text.download}</a><a href={`/api/reports/generations/${encodeURIComponent(row.id)}/csv`}>{text.downloadCsv}</a><button type="button" onClick={() => void replay(row.id)}>{text.replay}</button></span></li>)}</ul></section> : null}
    {busy ? <p role="status">{text.loading}</p> : null}
    {error ? <p role="alert">{error}</p> : null}
    {summary ? <>
      {renderMetrics(summary, text.title)}
      {canManage && summary.eligibleCollections ? <section aria-label={text.eligible}>
        <h3 className="font-semibold">{text.eligible}</h3>
        <ul className="list-disc pl-5">{summary.eligibleCollections.map((collection) => <li key={collection.actionId}>
          <time dateTime={collection.date}>{collection.date}</time>{" · "}
          <a href={`/actions/new?tab=after&actionId=${encodeURIComponent(collection.actionId)}`}>{text.openCollection}</a>
        </li>)}</ul>
      </section> : null}
      {comparison ? <div className="space-y-3"><h3 className="font-semibold">{text.comparison}</h3>{renderMetrics(comparison, text.comparison)}</div> : null}
      {annual.length ? <figure><figcaption className="font-semibold">{text.annual}</figcaption><div role="img" aria-label={`${text.annual}: ${annual.map(([year, row]) => `${year}, ${row.actions ?? 0}`).join("; ")}`} className="flex min-h-32 items-end gap-3 border-b border-l border-slate-300 p-3">
        {annual.map(([year, row]) => <div key={year} className="flex min-w-8 flex-1 flex-col items-center gap-1"><span>{row.actions ?? 0}</span><div className="w-full max-w-16 bg-emerald-700" style={{ height: `${Math.max(4, ((row.actions ?? 0) / maxAnnual) * 112)}px` }} /><span>{year}</span></div>)}
      </div></figure> : null}
      {provenanceCounts && typeof provenanceCounts === "object" ? <details><summary>{text.provenance}</summary>
        <ul className="list-disc pl-5">{Object.entries(provenanceCounts as Record<string, unknown>).map(([source, count]) => <li key={source}>{source}: {typeof count === "number" ? count : text.unknown}</li>)}</ul>
      </details> : null}
    </> : null}
  </CmmCard>;
}
