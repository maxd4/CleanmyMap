// @vitest-environment jsdom
import * as React from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ReportsWebDocumentDelivery,
  ReportsWebDocumentDeliveryHistory,
  type ReportsWebDocumentHistoryRow,
} from "./reports-web-document-delivery";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const aiExportProps = {
  aiExportRequest: {
    input: { type: "multi_action" as const, period: { id: "full_history" as const }, scope: { kind: "global" as const } },
    detailLevel: "default" as const,
    modules: { dataAndCartography: true, transparencyAndMethods: true, rawData: false, detailedFiles: true },
    theme: "impact" as const,
  },
  aiExportFallbackFilename: "cleanmymap-multi-action-rapport-ia.md",
  isAiExportDisabled: false,
  dailyExportAvailability: "available" as const,
};

const historyRows: ReportsWebDocumentHistoryRow[] = [
  {
    id: "report-1",
    report: "Rapport d'impact",
      period: "Six mois",
      perimeter: "Global",
    detail: "Par défaut (12 à 16 pages)",
    generatedAt: "01/08/2026 12:00",
  },
];

describe("ReportsWebDocumentDelivery", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("keeps internal history controls private while preserving the delivery surface", () => {
    const controlsSource = readFileSync(resolve(process.cwd(), "src/components/reports/web-document/reports-history-action-controls.tsx"), "utf8");
    const deliverySource = readFileSync(resolve(process.cwd(), "src/components/reports/web-document/reports-web-document-delivery.tsx"), "utf8");

    expect(controlsSource).toContain("export function HistoryActionButtons");
    expect(controlsSource).toContain("export function HistoryActionFeedback");
    expect(controlsSource).not.toContain("export function HistoryActionPrimaryButtons");
    expect(controlsSource).not.toContain("export function HistoryPublicationFeedback");
    expect(deliverySource).not.toContain("export { HistoryActionButtons, HistoryActionFeedback }");
  });

  it("keeps the PDF path locked while leaving the Markdown AI export available", () => {
    const markup = renderToStaticMarkup(
      React.createElement(ReportsWebDocumentDelivery, {
        ...aiExportProps,
        historyWarning: null,
        onGenerate: vi.fn(),
      }),
    );

    expect(markup).toContain("Générer le rapport PDF, verrouillé");
    expect(markup).toContain("Générer les consignes IA");
    expect(markup).not.toContain("Générer le PDF");
  });

  it.each(["idle", "pending", "success", "error"] as const)(
    "keeps the PDF locked and Markdown available in the %s state",
    async (state) => {
      const fetchMock = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          canGeneratePdf: false,
          pdf: { limit: 1, used: 1, remaining: 0, quotaDay: "2026-08-31" },
          markdown: null,
        }),
      });
      vi.stubGlobal("fetch", fetchMock);
      const onGenerate = vi.fn(async () => undefined);
      const container = document.createElement("div");
      document.body.append(container);
      let root: Root | undefined;

      try {
        await act(async () => {
          root = createRoot(container);
          root.render(React.createElement(ReportsWebDocumentDelivery, {
            ...aiExportProps,
            state,
            message: state === "error" ? "Erreur de génération." : null,
            historyWarning: null,
            onGenerate,
          }));
        });

        const pdfTrigger = Array.from(container.querySelectorAll("button")).find((button) =>
          button.getAttribute("aria-label")?.startsWith("Générer le rapport PDF"),
        );
        const markdownTrigger = Array.from(container.querySelectorAll("button")).find((button) =>
          button.textContent === "Générer les consignes IA",
        );
        expect(pdfTrigger).toBeDefined();
        expect(markdownTrigger).toBeDefined();
        expect(markdownTrigger?.disabled).toBe(false);

        await act(async () => {
          pdfTrigger?.click();
          await Promise.resolve();
          await Promise.resolve();
          await Promise.resolve();
        });

        expect(fetchMock).toHaveBeenCalledWith("/api/reports/export-quota", { cache: "no-store" });
        const generatePdfButton = Array.from(document.body.querySelectorAll("button")).find((button) =>
          button.getAttribute("aria-label") === "Générer le PDF",
        );
        expect(generatePdfButton?.disabled).toBe(true);
        expect(onGenerate).not.toHaveBeenCalled();
        expect(document.body.textContent).toContain("0 sur 1 exports PDF restants");

        if (state === "error") {
          expect(document.body.querySelector('[role="alert"]')?.textContent).toBe("Erreur de génération.");
        }
      } finally {
        if (root) act(() => root?.unmount());
        container.remove();
      }
    },
  );

  it("renders persisted history fields with explicit replay actions", () => {
    const markup = renderToStaticMarkup(
      React.createElement(ReportsWebDocumentDeliveryHistory, {
        recentRows: historyRows,
        onView: vi.fn(),
        onReexport: vi.fn(),
      }),
    );

    expect(markup).toContain("Mes fichiers");
    expect(markup).toContain("Tous vos rapports générés et leurs métadonnées.");
    expect(markup).toContain("Rapport d&#x27;impact");
    expect(markup).toContain("Six mois");
    expect(markup).toContain("Global");
    expect(markup).toContain("Par défaut (12 à 16 pages)");
    expect(markup).toContain("01/08/2026 12:00");
    expect(markup).toContain("Actions");
    expect(markup).toContain("Voir");
    expect(markup).toContain("Télécharger PDF");
    expect(markup).toContain("Partager le PDF");
    expect(markup).toContain("Imprimer");
    expect(markup).toContain("Créer une nouvelle version");
    expect(markup).toContain("Copier la référence");
    expect(markup).toContain("Exporter JSON");
    expect(markup).toContain("Exporter CSV");
    expect(markup).not.toContain("Réexporter");
    expect(markup).toContain('min-h-11');
  });

  it("uses the canonical warning feedback for explicit publication confirmation", () => {
    const markup = renderToStaticMarkup(
      React.createElement(ReportsWebDocumentDeliveryHistory, {
        recentRows: historyRows,
        publicationPreviewById: {
          "report-1": {
            title: "Rapport d'impact",
            period: "Six mois",
            scope: "Global",
            theme: "impact",
            artifactReady: true,
            documentUrl: "/reports/report-1",
            communicatedContent: "Contenu prêt à publier.",
          },
        },
        onView: vi.fn(),
        onReexport: vi.fn(),
      }),
    );

    expect(markup).toContain('data-feedback-tone="warning"');
    expect(markup).toContain("Confirmer la publication");
    expect(markup).toContain("Contenu prêt à publier.");
  });

  it("renders the real empty state without synthetic rows", () => {
    const markup = renderToStaticMarkup(
      React.createElement(ReportsWebDocumentDeliveryHistory, {
        recentRows: [],
        onView: vi.fn(),
        onReexport: vi.fn(),
      }),
    );

    expect(markup).toContain("Aucun rapport généré");
    expect(markup).toContain('data-state-variant="empty"');
    expect(markup).not.toContain("Rapport d&#x27;impact");
  });

  it("distinguishes an unavailable history from a successful empty read", () => {
    const markup = renderToStaticMarkup(
      React.createElement(ReportsWebDocumentDeliveryHistory, {
        recentRows: [],
        historyAvailability: "unavailable",
        onView: vi.fn(),
        onReexport: vi.fn(),
      }),
    );

    expect(markup).toContain("Historique temporairement indisponible");
    expect(markup).toContain('data-feedback-tone="warning"');
    expect(markup).toContain('role="alert"');
    expect(markup).not.toContain("Aucun rapport généré");
  });
});
