import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MonthlyAnalyticsPoint } from "@/lib/pilotage/analytics-data-utils";
import type { MethodDefinition } from "@/lib/pilotage/overview.types";
import type { ReportModel } from "@/lib/reports/report-model/types";
import type { ReportsSummaryKpi } from "@/lib/reports/page-data";
import { ReportsAnalysisDashboard } from "./reports-analysis-dashboard";

const displayPreferences = vi.hoisted(() => ({
  displayMode: "exhaustif" as "exhaustif" | "minimaliste" | "sobre",
  locale: "fr" as const,
}));

vi.mock("@/components/ui/site-preferences-provider", () => ({
  useSitePreferences: () => displayPreferences,
  useOptionalSiteLocale: () => displayPreferences.locale,
}));

vi.mock("@/components/ui/page-header", () => ({
  PageHeader: ({ title, subtitle, action, headingLevel = "h1" }: { title: React.ReactNode; subtitle?: React.ReactNode; action?: React.ReactNode; headingLevel?: "h1" | "h2" }) =>
    React.createElement("header", null, React.createElement(headingLevel, null, title), subtitle, action),
}));

vi.mock("@/components/reports/analytics-cockpit", () => ({
  AnalyticsCockpit: () => React.createElement("div", { "data-testid": "analytics-cockpit" }),
}));

const report = {
  generatedAt: "2026-08-26T12:00:00.000Z",
  totals: { actions: 2, kg: 12.3, butts: 4, volunteers: 3, hours: 4.5, knownWasteActions: 2, buttsKnownActions: 2, volunteersKnownActions: 2 },
  terrain: { actionCount: 2, spotCount: 0, cleanPlaceCount: 0 },
  map: { points: 2, traces: 1, polylines: 1, polygons: 0, geoCoverage: 81.2, traceCoverage: 63.4 },
  quality: { completenessScore: 91.3, coherenceScore: 87.6, freshnessDays: 2.5, geolocRate: 81.2 },
  recycling: { recyclableKg: 6.7, triIndex: 72.4 },
  climate: {
    six: { actions: 2, kg: 12.3, butts: 4 },
    twelve: { actions: 2, kg: 12.3, butts: 4 },
    waterProtectedLiters: 250,
    co2AvoidedKg: 14.4,
  },
  community: {
    conversion: {
      eventsCount: 2,
      rsvpYesTotal: 10,
      attendanceTotalKnown: 8,
      linkedActionsTotal: 3,
      rsvpToAttendanceRate: 80,
      attendanceToActionRate: 37.5,
      rsvpToActionRate: 30,
    },
  },
} as unknown as ReportModel;

const method: MethodDefinition = {
  id: "co2",
  kpi: "Émissions potentiellement évitées (estimation)",
  formula: "Σ(quantité triée × facteur d’émission)",
  source: "Calculateur d’impact existant",
  recalc: "Déclenché lors du rafraîchissement de l’overview.",
  limits: "Proxy, non mesure instrumentale.",
};

const monthlyData: MonthlyAnalyticsPoint[] = [{
  month: "2026-08",
  kg: 12.3,
  actionCount: 1,
  wasteKnownActions: 1,
  wasteCoverageRate: 100,
  volunteers: 3,
}];

function renderAnalysisDashboard(model = report, summaryKpis: ReportsSummaryKpi[] = []) {
  return renderToStaticMarkup(
    React.createElement(ReportsAnalysisDashboard, {
      locale: "fr",
      roleLabel: "Bénévole",
      primaryAction: { href: "/actions/new", label: { fr: "Déclarer", en: "Declare" }, description: { fr: "", en: "" } },
      secondaryAction: null,
      summaryKpis,
      methods: [method],
      report: model,
      periodDays: 90,
      monthlyData,
    }),
  );
}

describe("ReportsAnalysisDashboard contract", () => {
  beforeEach(() => {
    displayPreferences.displayMode = "exhaustif";
  });

  it.each(["exhaustif", "minimaliste", "sobre"] as const)("keeps the KPI reference available across display modes: %s", (displayMode) => {
    displayPreferences.displayMode = displayMode;
    const markup = renderAnalysisDashboard();

    expect(markup).toContain('id="method"');
    expect(markup).toContain("Source");
    expect(markup).toContain("Proxy, non mesure instrumentale.");
    if (displayMode === "exhaustif") expect(markup).toContain('<details id="method" open');
    else expect(markup).not.toContain('<details id="method" open');
  });

  it("keeps the report submodule heading secondary", () => {
    const markup = renderAnalysisDashboard();

    expect(markup).toContain("Analyse des résultats");
    expect(markup).not.toMatch(/<h1\b/);
  });

  it("hides values when the environmental comparison is unavailable and gives its exact reason", () => {
    const markup = renderAnalysisDashboard(report, [{
      label: "Impact terrain", value: "12 kg", previousValue: "8 kg", deltaAbsolute: "+4 kg", deltaPercent: "+50%", interpretation: "positive",
      environmentalComparison: { status: "unavailable", reasons: ["coverage_insufficient", "method_mismatch"] },
    }]);
    expect(markup).toContain("Comparaison non disponible");
    expect(markup).toContain("couverture incomplète");
    expect(markup).toContain("méthodes ou versions différentes");
    expect(markup).not.toContain("8 kg →");
    expect(markup).not.toContain("+50%");
  });

  it("shows samples, coverage, provenance, method, scope, and limits for an available comparison", () => {
    const markup = renderAnalysisDashboard(report, [{
      label: "Impact terrain", value: "12 kg", previousValue: "8 kg", deltaAbsolute: "+4 kg", deltaPercent: "+50%", interpretation: "positive",
      environmentalComparison: { status: "comparable", reasons: [] },
      environmentalComparisonEvidence: {
        methodVersion: "pilotage-v2", scope: "global-pilotage-scope",
        current: { sampleSize: 2, coveragePercent: 100, provenance: "action.metadata.wasteKg" },
        previous: { sampleSize: 2, coveragePercent: 100, provenance: "action.metadata.wasteKg" },
        limits: ["declared-mass-is-not-total-pollution-stock", "period-change-is-not-causal"],
      },
    }]);
    expect(markup).toContain("Échantillon");
    expect(markup).toContain("100% → 100%");
    expect(markup).toContain("action.metadata.wasteKg");
    expect(markup).toContain("pilotage-v2");
    expect(markup).toContain("Périmètre global Rapports");
    expect(markup).toContain("ne mesurent pas le stock total de pollution");
  });

  it("renders ReportModel fields with qualified labels and native units", () => {
    const markup = renderAnalysisDashboard();

    expect(markup).toContain("Émissions potentiellement évitées (estimation)");
    expect(markup).toContain("14,4");
    expect(markup).toContain("kg CO₂e");
    expect(markup).toContain("Eau potentiellement préservée (estimation)");
    expect(markup).toContain("250");
    expect(markup).toContain("250 L");
    expect(markup).toContain("Masse recyclable estimée");
    expect(markup).toContain("6,7");
    expect(markup).toContain("6,7 kg");
    expect(markup).toContain("Indice de tri (estimation)");
    expect(markup).toContain("72,4");
    expect(markup).toContain("2/2 actions renseignées");
    expect(markup).toContain("Complétude des données");
    expect(markup).toContain("Cohérence des données");
    expect(markup).toContain("Couverture géolocalisée");
    expect(markup).toContain("Couverture des traces");
    expect(markup).toContain("90 jours glissants");
    expect(markup).toContain("12 derniers mois");
    expect(markup).toContain("90 jours précédents");
    expect(markup).toContain("Engagement des événements communautaires");
    expect(markup).toContain("Conversion RSVP → présence");
  });

  it("keeps quality metrics distinct from environmental impact claims", () => {
    const markup = renderAnalysisDashboard();

    expect(markup).not.toContain("Pollution de l’air évitée");
    expect(markup).not.toContain("Pollution des sols évitée");
    expect(markup).not.toContain("Incertitudes");
    expect(markup).not.toContain("78%");
    expect(markup).not.toContain("45%");
    expect(markup).not.toContain("92%");
    expect(markup).not.toContain("65%");
  });

  it("does not present empty or missing measurements as physical zeros", () => {
    const empty = renderAnalysisDashboard({ ...report, totals: { ...report.totals, actions: 0, knownWasteActions: 0, buttsKnownActions: 0, volunteersKnownActions: 0 }, terrain: { actionCount: 0, spotCount: 0, cleanPlaceCount: 0 } });
    expect(empty).toContain("Aucune action approuvée");
    expect(empty).toContain("Non renseigné");
    expect(empty).toContain("Non comparable");
    expect(empty).not.toContain("14,4 kg CO₂e");
    const partial = renderAnalysisDashboard({ ...report, totals: { ...report.totals, knownWasteActions: 1 } });
    expect(partial).toContain("1/2 actions renseignées");
    expect(partial).toContain("Non comparable");
  });

  it("exposes keyboard-navigable disclosure markup for the methodology", () => {
    const markup = renderAnalysisDashboard();

    expect(markup).toContain("<details");
    expect(markup).toContain("<summary");
    expect(markup).toContain("Source");
    expect(markup).toContain("Recalcul");
    expect(markup).toContain("Limites");
    expect(markup).toContain("90 jours glissants");
  });
});
