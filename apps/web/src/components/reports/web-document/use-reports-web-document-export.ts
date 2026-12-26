"use client";

import { usePdfExport } from "@/components/ui/pdf-export/use-pdf-export";
import { CheckCircle2, FileText, Loader2, TriangleAlert } from "lucide-react";
import { buildPdfReportFilename, type PdfReportPayload } from "@/lib/pdf-export/simple-pdf";
import { openPrintableReport } from "@/lib/pdf-export/browser-report";
import { isReportGenerationPayload } from "@/lib/reports/report-generation-payload";
import type { ReportExportAvailability } from "@/lib/reports/report-export-quota-contract";
import type { ReportGenerationRequest } from "@/lib/reports/report-generation-request";
import { DEFAULT_REPORT_SELECTION } from "@/lib/reports/report-selection";
import { resolveReportExportStatus } from "./reports-web-document.shared";
import type { useReportsWebDocumentConfig } from "./use-reports-web-document-config";

type ReportConfig = ReturnType<typeof useReportsWebDocumentConfig>;
type ReportGenerationRequestConfig = Pick<ReportConfig, "advancedFilters" | "detailLevel" | "modules" | "periodSelection" | "reportTheme" | "singleAction"> & Partial<Pick<ReportConfig, "selection">> & {
  model: Pick<ReportConfig["model"], "scopeKind" | "scopeValue">;
};

type AiMarkdownRequestConfig = ReportGenerationRequestConfig & Pick<ReportConfig, "aiPresentation">;

export function buildGenerationRequest(config: ReportGenerationRequestConfig): ReportGenerationRequest {
  const { advancedFilters, detailLevel, modules, periodSelection, reportTheme, singleAction } = config;
  return singleAction
    ? { input: { type: "single_action" as const, actionId: singleAction.actionId }, detailLevel, modules, theme: reportTheme }
    : {
        input: {
          type: "multi_action" as const,
          period: periodSelection,
          scope: { kind: config.model.scopeKind, value: config.model.scopeKind === "global" ? null : config.model.scopeValue },
          filters: advancedFilters,
          selection: config.selection ?? DEFAULT_REPORT_SELECTION,
        },
        detailLevel,
        modules,
        theme: reportTheme,
      };
}

export function buildAiMarkdownExportRequest(config: AiMarkdownRequestConfig): ReportGenerationRequest {
  return { ...buildGenerationRequest(config), aiPresentation: config.aiPresentation };
}

async function requestGeneratedPayload(config: ReportConfig): Promise<{ payload: PdfReportPayload; filename?: string; quotaRemaining: number }> {
  const response = await fetch("/api/reports/generations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(buildGenerationRequest(config)),
  });
  const body = (await response.json().catch(() => null)) as { error?: unknown; payload?: unknown; filename?: unknown; quota?: { remaining?: unknown } } | null;
  if (!response.ok) {
    if (response.status === 429) config.setDailyExportAvailability("used");
    throw new Error(typeof body?.error === "string" ? body.error : "Export indisponible.");
  }
  const payload = isReportGenerationPayload(body?.payload) ? body.payload : null;
  if (!payload) throw new Error("Le snapshot serveur du rapport est invalide.");
  const quotaRemaining = typeof body?.quota?.remaining === "number" && Number.isInteger(body.quota.remaining)
    ? body.quota.remaining
    : 0;
  return { payload, filename: typeof body?.filename === "string" ? body.filename : undefined, quotaRemaining };
}

export function useReportsWebDocumentExport(config: ReportConfig) {
  const dailyExportAvailability: ReportExportAvailability = config.dailyExportAvailability;
  const setDailyExportAvailability = config.setDailyExportAvailability;
  const generateReportOnServer = async (_payload: PdfReportPayload, reportWindow?: Window | null): Promise<void> => {
    const result = await requestGeneratedPayload(config);
    setDailyExportAvailability(result.quotaRemaining > 0 ? "available" : "used");
    const renderResult = openPrintableReport(
      result.payload,
      result.filename ?? buildPdfReportFilename(result.payload),
      undefined,
      reportWindow,
      { theme: config.reportTheme },
    );
    if (renderResult === "blocked") {
      throw new Error("La fenêtre du rapport a été bloquée. Autorisez les fenêtres contextuelles puis réessayez depuis l'historique.");
    }
  };
  const pdfExport = usePdfExport({
    rubrique: "reporting",
    periode: config.period,
    organizationType: config.activeScopeLabel,
    defaultTitle: config.defaultTitle,
    data: config.pdfData,
    onGenerate: generateReportOnServer,
    disabled: config.model.isLoading || config.model.hasError || !config.selectionValid || config.scopeNeedsNewSelection || dailyExportAvailability !== "available",
  });
  async function handleGenerate(): Promise<void> {
    config.setHistoryWarning(null);
    await pdfExport.exportRubriquePdf();
  }
  const resolvedExportStatus = resolveReportExportStatus({
    state: pdfExport.state,
    hasData: pdfExport.hasData,
    isLoading: config.model.isLoading,
    hasError: config.model.hasError,
    dailyExportAvailability,
    message: pdfExport.message,
  });
  return {
    ...pdfExport,
    dailyExportAvailability,
    setDailyExportAvailability,
    handleGenerate,
    exportStatus: {
      ...resolvedExportStatus,
      icon: resolvedExportStatus.kind === "success" ? CheckCircle2 : resolvedExportStatus.kind === "ready" ? FileText : resolvedExportStatus.kind === "loading" ? Loader2 : TriangleAlert,
      tone: resolvedExportStatus.kind === "success"
        ? "border-red-200 bg-red-50 text-red-900"
        : resolvedExportStatus.kind === "ready" || resolvedExportStatus.kind === "quota-unavailable" || resolvedExportStatus.kind === "no-data"
          ? "border-slate-200 bg-slate-50 text-slate-900"
          : "border-red-200 bg-red-50 text-red-900",
      iconTone: "text-red-600",
    },
    dataStatusLabel: config.model.isLoading
      ? "Chargement en cours"
      : config.model.hasError
        ? "Erreur de chargement"
        : config.dataAvailabilityNotices.length > 0
          ? "Données partielles"
          : "Données disponibles",
  };
}
