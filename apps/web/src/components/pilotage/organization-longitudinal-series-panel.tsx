"use client";

import { useEffect, useMemo, useState } from "react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { OrganizationReportComparison } from "@/lib/organizations/report-comparison";
import { environmentalComparisonReasonLabel } from "@/lib/reports/environmental-comparability";

type Metric = { value: number | null; status: string };
type Collection = {
  id: string;
  date: string;
  measures: {
    massKg: Metric;
    wasteCount: Metric;
    massPerKm: Metric;
    categoryShares: Record<string, Metric>;
  };
  comparisonToPrevious: { status: string } | null;
};
type Series = {
  collections: Collection[];
  breaks: Array<{
    previousId: string;
    collectionId: string;
    reasons: Array<{ dimension: string; kind: string }>;
  }>;
  interpretationLimits: string[];
};
type SeriesResponse = { longitudinalSeries: Series[]; comparison?: OrganizationReportComparison };
type Indicator = "massKg" | "wasteCount" | "massPerKm";
type Point = {
  date: string;
  value: number | null;
  chartValue: number | null;
  status: string;
};
type RequestState = {
  key: string;
  status: "loading" | "ready" | "forbidden" | "unavailable";
  series: Series[];
  comparison: OrganizationReportComparison | null;
};

function initialFrom() {
  const date = new Date();
  date.setUTCFullYear(date.getUTCFullYear() - 10);
  return date.toISOString().slice(0, 10);
}

function previousPeriod(from: string, to: string) {
  const start = Date.parse(`${from}T00:00:00Z`);
  const end = Date.parse(`${to}T00:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
  const day = 86_400_000;
  const duration = Math.floor((end - start) / day) + 1;
  const previousEnd = start - day;
  return {
    from: new Date(previousEnd - (duration - 1) * day).toISOString().slice(0, 10),
    to: new Date(previousEnd).toISOString().slice(0, 10),
  };
}

const PANEL_TEXT = {
  fr: {
    title: "Séries longitudinales des collectes",
    from: "Du",
    to: "Au",
    indicator: "Indicateur",
    mass: "Masse (kg)",
    butts: "Mégots",
    normalizedMass: "Masse normalisée (kg/km)",
    category: "Catégorie",
    allCategories: "Toutes / indicateur choisi",
    missing: "Donnée manquante",
    noReference: "Sans référence",
    missingData: "Données manquantes : certaines collectes n’ont pas de valeur pour l’indicateur choisi.",
    refused: "Accès refusé à ces données de structure.",
    unavailable: "Séries indisponibles pour ce périmètre ou cette période.",
    empty: "Aucune collecte dans cette période.",
    loading: "Chargement des séries…",
    titleMass: "Masse collectée (kg)",
    titleButts: "Mégots déclarés",
    titleRate: "Masse normalisée (kg/km)",
    coverage: "Couverture",
    collections: "collectes renseignées",
    tableDate: "Date",
    status: "Statut",
    comparability: "Comparabilité",
    chart: "Graphique temporel des collectes",
    comparisonUnavailable: "Comparaison non disponible",
    missingNote: "les données manquantes restent vides",
  },
  en: {
    title: "Longitudinal collection series",
    from: "From",
    to: "To",
    indicator: "Indicator",
    mass: "Mass (kg)",
    butts: "Cigarette butts",
    normalizedMass: "Normalized mass (kg/km)",
    category: "Category",
    allCategories: "All / selected indicator",
    missing: "Missing",
    noReference: "No reference",
    missingData: "Missing data: some collections have no value for the selected indicator.",
    refused: "Access to this organization data was refused.",
    unavailable: "Series are unavailable for this scope or period.",
    empty: "No collections in this period.",
    loading: "Loading series…",
    titleMass: "Collected mass (kg)",
    titleButts: "Reported cigarette butts",
    titleRate: "Normalized mass (kg/km)",
    coverage: "Coverage",
    collections: "collections reported",
    tableDate: "Date",
    status: "Status",
    comparability: "Comparability",
    chart: "Collection time series chart",
    comparisonUnavailable: "Comparison unavailable",
    missingNote: "missing data remains blank",
  },
} as const;

function panelText(locale: "fr" | "en") {
  return PANEL_TEXT[locale];
}

function useSeriesRequest(organizationId: string, siteId: string | null, from: string, to: string) {
  const key = [organizationId, siteId ?? "", from, to].join("|");
  const [request, setRequest] = useState<RequestState>({ key: "", status: "loading", series: [], comparison: null });
  useEffect(() => {
    const controller = new AbortController();
    const previous = previousPeriod(from, to);
    fetch("/api/reports/organization", { method: "POST", cache: "no-store", signal: controller.signal,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scope: { organizationId, siteId, campaignId: null, from, to },
        ...(previous ? { comparisonScope: { organizationId, siteId, campaignId: null, ...previous } } : {}), format: "summary" }) })
      .then(async (response) => {
        if (response.status === 403) throw new Error("forbidden");
        if (!response.ok) throw new Error("unavailable");
        return response.json() as Promise<SeriesResponse>;
      })
      .then((data) => setRequest({ key, status: "ready", series: data.longitudinalSeries ?? [], comparison: data.comparison ?? null }))
      .catch((cause: unknown) => {
        if (!controller.signal.aborted) setRequest({ key,
          status: cause instanceof Error && cause.message === "forbidden" ? "forbidden" : "unavailable", series: [], comparison: null });
      });
    return () => controller.abort();
  }, [organizationId, siteId, from, to, key]);
  return request.key === key ? request : { key, status: "loading" as const, series: [], comparison: null };
}

function seriesCollections(series: Series[]) {
  return series.flatMap((item) => item.collections);
}

function seriesCategories(collections: Collection[]) {
  return [...new Set(collections.flatMap((item) => Object.keys(item.measures.categoryShares)))].sort();
}

function selectedMetricLabel(category: string, indicator: Indicator, text: ReturnType<typeof panelText>) {
  if (category) return category;
  if (indicator === "massKg") return text.titleMass;
  if (indicator === "wasteCount") return text.titleButts;
  return text.titleRate;
}

function chartPoints(collections: Collection[], indicator: Indicator, category: string): Point[] {
  return collections.map((item) => {
    const selected = category ? item.measures.categoryShares[category] : item.measures[indicator];
    const value = selected?.value ?? null;
    return { date: item.date, value,
      chartValue: item.comparisonToPrevious?.status === "non_comparable" ? null : value,
      status: selected?.status ?? "missing" };
  });
}

function breakReasonLabel(dimension: string, kind: string, fr: boolean): string {
  const dimensionLabels: Record<string, readonly [string, string]> = {
    scopeKey: ["périmètre", "scope"], plannedRouteKey: ["parcours prévu", "planned route"],
    completedRouteKey: ["parcours réalisé", "completed route"], categorySchemeKey: ["référentiel de catégories", "category scheme"],
    massUnit: ["unité de masse", "mass unit"], countUnit: ["unité de comptage", "count unit"],
    protocolKey: ["méthode ou version", "method or version"], durationDefinitionKey: ["définition de durée", "duration definition"],
    participantDefinitionKey: ["définition des participants", "participant definition"], effortDefinitionKey: ["définition de l’effort", "effort definition"],
    route_execution: ["exécution du parcours", "route execution"], measurement_status: ["statut de mesure", "measurement status"],
    indicator: ["identité d’indicateur", "indicator identity"], unit: ["unité", "unit"], method: ["méthode", "method"],
    period: ["période", "period"], category: ["catégorie", "category"], aggregation: ["agrégation", "aggregation"],
  };
  const label = dimensionLabels[dimension]?.[fr ? 0 : 1] ?? dimension;
  if (kind === "changed") return fr ? `${label} différente` : `${label} differs`;
  if (kind === "planned_route_not_completed") return fr ? `${label} prévu mais non réalisé` : `${label} was planned but not completed`;
  return fr ? `${label} inconnue` : `${label} is unknown`;
}

type SeriesResultsProps = {
  series: Series[];
  indicator: Indicator;
  category: string;
  fr: boolean;
};

function SeriesResults({ series, indicator, category, fr }: SeriesResultsProps) {
  const text = panelText(fr ? "fr" : "en");
  const collections = useMemo(() => seriesCollections(series), [series]);
  const points = useMemo(() => chartPoints(collections, indicator, category), [collections, indicator, category]);
  const metricLabel = selectedMetricLabel(category, indicator, text);
  const known = points.filter((point) => point.value !== null).length;
  const hasBreaks = series.some((item) => item.breaks.length > 0);
  return <>
    <p className="text-sm">{metricLabel} · {text.missingNote}</p>
    <div className="h-64 min-w-0" aria-label={text.chart}>
      <ResponsiveContainer width="100%" height="100%"><LineChart data={points}>
        <CartesianGrid strokeDasharray="3 3" /><XAxis dataKey="date" /><YAxis /><Tooltip />
        <Line type="monotone" dataKey="chartValue" stroke="#9a3412" connectNulls={false} dot />
      </LineChart></ResponsiveContainer>
    </div>
    {hasBreaks ? <div role="status" className="rounded border border-amber-700 p-3"><p className="font-semibold">{text.unavailable}</p>
      <ul className="list-disc pl-5">{series.flatMap((item) => item.breaks).flatMap((item) => item.reasons).map((reason, index) => <li key={`${reason.dimension}-${reason.kind}-${index}`}>{breakReasonLabel(reason.dimension, reason.kind, fr)}</li>)}</ul>
    </div> : null}
    {known < points.length ? <p role="status" className="rounded border border-slate-400 p-3">{text.missingData}</p> : null}
    <p className="text-sm">{text.coverage}: {known}/{points.length} {text.collections}.</p>
    <div className="overflow-x-auto"><table className="w-full text-left text-sm">
      <caption className="sr-only">{fr ? "Valeurs et statuts par collecte" : "Values and status by collection"}</caption>
      <thead><tr><th>{text.tableDate}</th><th>{metricLabel}</th><th>{text.status}</th><th>{text.comparability}</th></tr></thead>
      <tbody>{collections.map((item, index) => {
        const point = points[index];
        return <tr key={`${item.id}-${item.date}`}><td>{item.date}</td><td>{point?.value ?? text.missing}</td>
          <td>{point?.status ?? "missing"}</td><td>{item.comparisonToPrevious?.status ?? text.noReference}</td></tr>;
      })}</tbody>
    </table></div>
    <ul className="list-disc pl-5 text-sm">{(series[0]?.interpretationLimits ?? []).map((limit) => <li key={limit}>{limit}</li>)}</ul>
  </>;
}

function PeriodComparison({ comparison, fr }: { comparison: OrganizationReportComparison | null; fr: boolean }) {
  if (!comparison) return null;
  const metrics = [
    [fr ? "Masse déclarée" : "Declared mass", comparison.metrics.massDeclaredKg],
    [fr ? "Mégots comptés" : "Cigarette butts", comparison.metrics.butts],
  ] as const;
  return <section aria-label={fr ? "Comparaison de périodes" : "Period comparison"} className="space-y-2 rounded border p-3">
    <h3 className="font-semibold">{fr ? "Comparaison de périodes" : "Period comparison"}</h3>
    <p className="text-sm">{comparison.period.previous.from} – {comparison.period.previous.to} → {comparison.period.current.from} – {comparison.period.current.to}</p>
    <p className="text-sm">{fr ? "Périmètre : " : "Scope: "}{comparison.scope.current.siteId ? (fr ? "site sélectionné" : "selected site") : (fr ? "tous les sites" : "all sites")}{comparison.scope.current.campaignId ? (fr ? " · campagne sélectionnée" : " · selected campaign") : (fr ? " · toutes les campagnes" : " · all campaigns")}</p>
    {metrics.map(([label, metric]) => <div key={label} className="text-sm">
      <strong>{label}: </strong>
      {metric.assessment.status === "comparable" && metric.current !== null && metric.previous !== null
        ? <span>{metric.previous} → {metric.current} · {fr ? "couverture" : "coverage"} {metric.coverage.previous.known}/{metric.coverage.previous.total}, {metric.coverage.current.known}/{metric.coverage.current.total} · provenance {metric.provenance.previous.join(", ")} / {metric.provenance.current.join(", ")}</span>
        : <span><span className="font-semibold">{fr ? "Comparaison non disponible" : "Comparison unavailable"}</span><ul className="list-disc pl-5">{metric.assessment.reasons.map((reason) => <li key={reason}>{environmentalComparisonReasonLabel(reason, fr ? "fr" : "en")}</li>)}</ul></span>}
    </div>)}
    <ul className="list-disc pl-5 text-xs">{comparison.interpretationLimits.map((limit) => <li key={limit}>{limit === "declared-actions-are-not-total-pollution-stock"
      ? (fr ? "Les valeurs décrivent les actions déclarées et ne mesurent pas le stock total de pollution." : "Values describe declared actions and do not measure total pollution stock.")
      : (fr ? "La variation entre périodes ne démontre aucun lien causal." : "Period change does not demonstrate causality.")}</li>)}</ul>
  </section>;
}

export function OrganizationLongitudinalSeriesPanel({ organizationId, siteId = null, locale = "fr" }: {
  organizationId: string; siteId?: string | null; locale?: "fr" | "en";
}) {
  const fr = locale === "fr";
  const text = panelText(locale);
  const [from, setFrom] = useState(initialFrom);
  const [to, setTo] = useState(() => new Date().toISOString().slice(0, 10));
  const [indicator, setIndicator] = useState<Indicator>("massKg");
  const [category, setCategory] = useState("");
  const request = useSeriesRequest(organizationId, siteId, from, to);
  const collections = useMemo(() => seriesCollections(request.series), [request.series]);
  const categories = useMemo(() => seriesCategories(collections), [collections]);
  const loading = request.status === "loading";
  const failed = request.status === "forbidden" || request.status === "unavailable";
  const errorMessage = request.status === "forbidden" ? text.refused : text.unavailable;

  return <section className="space-y-3" aria-labelledby="organization-longitudinal-title">
    <h2 id="organization-longitudinal-title" className="font-bold">{text.title}</h2>
    <div className="flex flex-wrap gap-3">
      <label>{text.from} <input type="date" value={from} max={to} onChange={(event) => setFrom(event.target.value)} /></label>
      <label>{text.to} <input type="date" value={to} min={from} onChange={(event) => setTo(event.target.value)} /></label>
      <label>{text.indicator} <select value={indicator} onChange={(event) => setIndicator(event.target.value as Indicator)}>
        <option value="massKg">{text.mass}</option><option value="wasteCount">{text.butts}</option>
        <option value="massPerKm">{text.normalizedMass}</option>
      </select></label>
      <label>{text.category} <select value={category} onChange={(event) => setCategory(event.target.value)}>
        <option value="">{text.allCategories}</option>{categories.map((name) => <option key={name} value={name}>{name}</option>)}
      </select></label>
    </div>
    {loading ? <p role="status">{text.loading}</p> : null}
    {failed ? <p role="alert">{errorMessage}</p> : null}
    {!loading && !failed && collections.length === 0 ? <p role="status">{text.empty}</p> : null}
    {!loading && !failed && collections.length > 0
      ? <SeriesResults series={request.series} indicator={indicator} category={category} fr={fr} />
      : null}
    {!loading && !failed ? <PeriodComparison comparison={request.comparison} fr={fr} /> : null}
  </section>;
}
