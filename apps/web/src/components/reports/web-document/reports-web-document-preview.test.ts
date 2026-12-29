import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import {
  ReportsWebDocumentPreview,
  type ReportsWebDocumentPreviewProps,
} from "./reports-web-document-preview";
import type { ReportModel } from "@/lib/reports/report-model/types";

const report = {
  generatedAt: "23/08/2026",
  executive: { summary: "Résumé", watchouts: [], budgetUseCases: [] },
  totals: { actions: 4, kg: 12, volunteers: 3, butts: 2, hours: 5 },
  map: { geoCoverage: 80, traceCoverage: 70, points: 4 },
  areas: [],
} as unknown as ReportModel;

function createProps(
  overrides: Partial<ReportsWebDocumentPreviewProps> = {},
): ReportsWebDocumentPreviewProps {
  return {
    report,
    activeScopeLabel: "Global",
    showPreview: false,
    previewRef: { current: null },
    onTogglePreview: vi.fn(),
    periodDisplayLabel: "Six mois",
    coverageRangeLabel: "01/01/2026 → 23/08/2026",
    isTruncated: false,
    modulesLabel: "Données & cartographie",
    dataStatusLabel: "Données disponibles",
    chapterCount: 6,
    ...overrides,
  };
}

describe("ReportsWebDocumentPreview", () => {
  it("links to the shared synthetic page type without presenting it as the future report", () => {
    const closedMarkup = renderToStaticMarkup(
      React.createElement(
        ReportsWebDocumentPreview,
        createProps(),
      ),
    );

    expect(closedMarkup).toContain("Voir la première page");
    expect(closedMarkup).toContain('href="/reports/report-page-type-synthetic.v1.svg"');
    expect(closedMarkup).toContain('target="_blank"');
    expect(closedMarkup).toContain('rel="noopener noreferrer"');
    expect(closedMarkup).toContain('aria-describedby="cmm-new-tab-hint"');
    expect(closedMarkup).toContain("Périmètre actif");
    expect(closedMarkup).toContain("Actions incluses");
    expect(closedMarkup).toContain("4 actions");
    expect(closedMarkup).toContain("Six mois");
    expect(closedMarkup).toContain("01/01/2026 → 23/08/2026");
    expect(closedMarkup).toContain("Données &amp; cartographie");
    expect(closedMarkup).toContain("Données disponibles");
    expect(closedMarkup).not.toMatch(/6 à 8 pages|12 à 16 pages|20 à 28 pages/);
    expect(closedMarkup).not.toContain("Étape 2");
    expect(closedMarkup).toContain("Exemple synthétique commun");
    expect(closedMarkup).toContain("Il ne prédit pas le rendu du rapport.");
    expect(closedMarkup).not.toContain("synthese-executive");
  });

  it("keeps the preview focused on the actual report summary", () => {
    const markup = renderToStaticMarkup(
      React.createElement(
        ReportsWebDocumentPreview,
        createProps({
          modulesLabel: "Transparence & méthodes",
        }),
      ),
    );

    expect(markup).toContain("Résumé du rapport");
    expect(markup).toContain("Transparence &amp; méthodes");
    expect(markup).not.toContain("Ce qui sortira dans le PDF");
    expect(markup).not.toContain("Par défaut");
  });

  it("states a partial coverage with the real available range", () => {
    const markup = renderToStaticMarkup(
      React.createElement(
        ReportsWebDocumentPreview,
        createProps({ isTruncated: true }),
      ),
    );

    expect(markup).toContain("Couverture partielle");
    expect(markup).toContain("01/01/2026 → 23/08/2026");
    expect(markup).not.toContain("couverture conforme");
  });

  it("marks incomplete sources, invalid selection and an empty result separately", () => {
    const render = (overrides: Partial<ReportsWebDocumentPreviewProps>) => renderToStaticMarkup(React.createElement(ReportsWebDocumentPreview, createProps(overrides)));
    expect(render({ hasPartialSources: true })).toContain("Couverture partielle");
    const invalid = render({ isSelectionValid: false });
    expect(invalid).toContain("Non disponible");
    expect(invalid).not.toContain("4 actions");
    const empty = render({ report: { ...report, totals: { ...report.totals, actions: 0 } } });
    expect(empty).toContain("0 actions");
    expect(empty).toContain("Sélection vide");
    expect(empty).not.toContain("Couverture complète");
  });
});
