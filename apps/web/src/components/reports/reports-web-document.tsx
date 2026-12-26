"use client";

import { useRef } from "react";
import { TriangleAlert } from "lucide-react";
import { CmmCard } from "@/components/ui/cmm-card";
import { ReportsWebDocumentExportControls } from "@/components/reports/web-document/reports-web-document-export-controls";
import { ReportsWebDocumentPreparation } from "@/components/reports/web-document/reports-web-document-preparation";
import { ReportsWebDocumentPreview } from "@/components/reports/web-document/reports-web-document-preview";
import {
  buildModuleSelectionLabel,
  reportPeriodLabel,
} from "@/components/reports/web-document/reports-web-document.shared";
import { useReportsWebDocumentConfig } from "@/components/reports/web-document/use-reports-web-document-config";
import { buildAiMarkdownExportRequest, useReportsWebDocumentExport } from "@/components/reports/web-document/use-reports-web-document-export";
import type { ReportsWebDocumentProps } from "@/components/reports/web-document/reports-web-document.types";

export type { ReportsWebDocumentProps } from "@/components/reports/web-document/reports-web-document.types";

export function ReportsWebDocument(props: ReportsWebDocumentProps) {
  const locale = props.locale ?? "fr";
  const previewRef = useRef<HTMLDivElement>(null);
  const config = useReportsWebDocumentConfig(props);
  const exportController = useReportsWebDocumentExport(config);
  const { actionMediaAvailability = "available" } = props;
  const aiExportRequest = buildAiMarkdownExportRequest(config);
  const aiExportFallbackFilename = aiExportRequest.input.type === "single_action"
    ? `cleanmymap-action-${aiExportRequest.input.actionId}-rapport-ia.md`
    : "cleanmymap-multi-action-rapport-ia.md";
  const {
    model,
    report,
    period,
    setPeriod,
    selectionMode,
    setSelectionMode,
    selectedActionId,
    setSelectedActionId,
    actionChoices,
    actionChoicesAvailability,
    actionCorpusAvailability,
    selectionValid,
    singleAction,
    customRange,
    setCustomRange,
    reportTheme,
    setReportTheme,
    presentationMode,
    setPresentationMode,
    presentationLocale,
    setPresentationLocale,
    aiPresentation,
    modules,
    advancedFilters,
    setAdvancedFilters,
    advancedFiltersOpen,
    setAdvancedFiltersOpen,
    resumeNoticeLines,
    dataAvailabilityNotices,
    activeScopeLabel,
    coverageRangeLabel,
    selectedScopeValue,
    showPreview,
    setShowPreview,
  } = config;

  return (
    <section data-testid="reports-generation" className="space-y-5">
      <header className="space-y-1">
        <h2 className="cmm-text-primary text-xl font-bold tracking-tight">Générer un rapport d&apos;impact</h2>
        <p className="cmm-text-body cmm-text-primary">Choisissez les actions, vérifiez les données retenues, puis générez le document ou son brief avec ses pièces autorisées.</p>
      </header>

      {dataAvailabilityNotices.length > 0 ? (
        <div role="status" aria-live="polite" className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm leading-6 text-amber-900">
          <TriangleAlert size={16} className="mt-1 shrink-0 text-amber-600" />
          <p>{dataAvailabilityNotices.join(" ")}</p>
        </div>
      ) : null}

      <div className="space-y-5">
        <ReportsWebDocumentPreparation
          period={period}
          onPeriodChange={setPeriod}
          selectionMode={selectionMode}
          onSelectionModeChange={setSelectionMode}
          selectedActionId={selectedActionId}
          onSelectedActionChange={setSelectedActionId}
          actionChoices={actionChoices}
          actionChoicesAvailability={actionChoicesAvailability}
          actionCorpusAvailability={actionCorpusAvailability}
          presentationMode={presentationMode}
          onPresentationModeChange={setPresentationMode}
          presentationLocale={presentationLocale}
          onPresentationLocaleChange={setPresentationLocale}
          theme={reportTheme}
          onThemeChange={setReportTheme}
          customRange={customRange}
          onCustomRangeChange={setCustomRange}
          selectedScopeValue={selectedScopeValue}
          scopeOptions={model.scopeOptions}
          onScopeChange={config.handleScopeChange}
          modules={modules}
          onModuleToggle={config.toggleModule}
          advancedFilters={advancedFilters}
          onAdvancedFiltersChange={setAdvancedFilters}
          resumeNotice={resumeNoticeLines.length > 0 ? resumeNoticeLines : undefined}
          actionMediaAvailability={actionMediaAvailability}
          advancedFiltersOpen={advancedFiltersOpen}
          onAdvancedFiltersToggle={() => setAdvancedFiltersOpen((open) => !open)}
          singleAction={singleAction}
          actionRegistrationsAvailability={config.actionRegistrationsAvailability}
          reportSelection={config.selection}
          onReportSelectionChange={config.setSelection}
          departmentOptions={config.departmentOptions}
          selectionCount={config.selectionCount}
          selectionCountExact={config.selectionCountExact}
        />

        <section aria-labelledby="reports-summary-title" className="min-w-0">
          <CmmCard tone="family" className="space-y-5">
          <ReportsWebDocumentPreview
            report={report}
            activeScopeLabel={activeScopeLabel}
            showPreview={showPreview}
            previewRef={previewRef}
            onTogglePreview={() => setShowPreview((current) => !current)}
            periodDisplayLabel={singleAction ? "Bilan d’une action" : reportPeriodLabel(period, false, period === "custom_range" || period === "custom_range_v2" ? customRange : undefined)}
            coverageRangeLabel={coverageRangeLabel}
            isTruncated={Boolean(model.dataAvailability.isTruncated)}
            hasPartialSources={Boolean(model.dataAvailability.sourceHealth?.partial || model.dataAvailability.sourceHealth?.failedSources.length)}
            isSelectionValid={selectionValid && !config.scopeNeedsNewSelection && !model.isLoading && !model.hasError}
            modulesLabel={buildModuleSelectionLabel(modules)}
            dataStatusLabel={exportController.dataStatusLabel}
            chapterCount={config.pdfData.chapters.length}
          />

          <ReportsWebDocumentExportControls
            request={aiExportRequest}
            fallbackFilename={aiExportFallbackFilename}
            disabled={config.model.isLoading || config.model.hasError || !selectionValid || config.scopeNeedsNewSelection}
            reportRole={props.reportRole ?? "benevole"}
            locale={locale}
            effectiveConfiguration={{
              actionCount: selectionValid ? report.totals.actions : null,
              scope: activeScopeLabel,
              period: singleAction ? "Bilan d’une action" : reportPeriodLabel(period, false, period === "custom_range" || period === "custom_range_v2" ? customRange : undefined),
              detailLevel: presentationMode === "one_page" ? "Une page" : "Par défaut",
              style: aiPresentation.style === "monochrome" ? "Noir et blanc, sobre" : "Coloré",
              language: aiPresentation.locale === "en" ? "English" : "Français",
              includedParts: ["Synthèse obligatoire", ...config.pdfData.chapters.map((chapter) => chapter.title)],
              omissions: [
                ...dataAvailabilityNotices,
                ...(!modules.dataAndCartography ? ["Données & cartographie décochées"] : []),
                ...(!modules.transparencyAndMethods ? ["Transparence & méthodes décochées"] : []),
                ...(!modules.rawData ? ["Données brutes décochées"] : []),
                ...(!modules.detailedFiles ? ["Fichiers détaillés décochés"] : []),
              ],
            }}
          />
          </CmmCard>
        </section>
      </div>
    </section>
  );
}
