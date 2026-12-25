"use client";

import { useState } from "react";
import { Lock, type LucideIcon } from "lucide-react";
import { CmmButton } from "@/components/ui/cmm-button";
import { CmmFeedback } from "@/components/ui/cmm-feedback";
import { CmmPopover } from "@/components/ui/cmm-popover";
import {
  SystemStateLayout,
  SystemStateTitle,
} from "@/components/ui/system-state";
import type { ReportGenerationHistoryRow } from "@/lib/reports/report-generation-history-contract";
import type { ReportExportAvailability } from "@/lib/reports/report-export-quota-contract";
import type { ReportGenerationRequest } from "@/lib/reports/report-generation-request";
import { REPORT_API_RATE_LIMIT, REPORT_EXPORT_DAILY_LIMIT, REPORT_EXPORT_TIME_ZONE } from "@/lib/reports/report-export-quota-contract";
import type { Locale } from "@/lib/ui/preferences";
import { AiMarkdownExportConfirmation } from "@/components/reports/ai-markdown-export-confirmation";
import { ReportsExportConfirmationDetails } from "@/components/reports/reports-export-confirmation-details";
import type { ReportsWebDocumentDeliveryHistoryProps } from "./reports-history-contract";
import { ReportsHistoryRows } from "./reports-history-rows";

export type {
  ReportGenerationHistoryActionState,
  ReportsWebDocumentDeliveryHistoryProps,
} from "./reports-history-contract";
export type ReportsWebDocumentExportStatus = {
  icon: LucideIcon;
  label: string;
  description: string;
  tone: string;
  iconTone: string;
};

export type { ReportGenerationHistoryRow as ReportsWebDocumentHistoryRow };

export type ReportsWebDocumentDeliveryProps = {
  /** Existing action-state props remain accepted, but the locked PDF surface ignores them. */
  state?: "idle" | "pending" | "success" | "error";
  message?: string | null;
  pendingLabel?: string;
  isDisabled?: boolean;
  exportStatus?: ReportsWebDocumentExportStatus;
  historyWarning: string | null;
  dailyExportAvailability: ReportExportAvailability;
  aiExportRequest: ReportGenerationRequest;
  aiExportFallbackFilename: string;
  isAiExportDisabled: boolean;
  locale?: Locale;
  estimatedPageCount?: number;
  onGenerate?: () => void;
};

export function ReportsWebDocumentDelivery({
  historyWarning,
  dailyExportAvailability,
  aiExportRequest,
  aiExportFallbackFilename,
  isAiExportDisabled,
  locale = "fr",
  estimatedPageCount = 1,
}: ReportsWebDocumentDeliveryProps) {
  const isFrench = locale === "fr";
  const pdfPopoverId = "reports-pdf-locked-information";
  const [pdfInfoOpen, setPdfInfoOpen] = useState(false);
  return (
    <div className="space-y-4 border-t border-slate-200 pt-5">
      <div className="flex min-w-0 flex-col gap-3">
        <div className="min-w-0">
          <h4 className="font-bold cmm-text-primary">{isFrench ? "Étape 3 · Générer" : "Step 3 · Generate"}</h4>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <CmmPopover
            id={pdfPopoverId}
            ariaLabel={isFrench ? "Informations sur le PDF verrouillé" : "Locked PDF information"}
            ariaLabelledBy={`${pdfPopoverId}-title`}
            open={pdfInfoOpen}
            onOpenChange={setPdfInfoOpen}
            panelAlignment="start"
            wrapperClassName="min-w-0"
            panelClassName="max-h-[calc(100dvh-1rem)] w-[min(28rem,calc(100vw-1rem))] overflow-y-auto rounded-2xl border border-slate-300 bg-white p-4 text-slate-950 shadow-xl sm:p-5"
            renderTrigger={(triggerProps) => (
              <CmmButton asChild tone="secondary" size="lg" variant="pill" className="min-h-11 w-full px-2">
                <button {...triggerProps} aria-label={isFrench
                  ? "Générer le rapport PDF — verrouillé. Ouvrir les informations."
                  : "Generate PDF report — locked. Open information."}>
                  <Lock size={17} aria-hidden="true" />
                  <span className="blur-[0.7px] opacity-75">{isFrench ? "Générer le rapport PDF" : "Generate PDF report"}</span>
                </button>
              </CmmButton>
            )}
          >
            <section className="space-y-3">
              <h3 id={`${pdfPopoverId}-title`} className="text-base font-semibold">
                {isFrench ? "Génération PDF verrouillée" : "PDF generation is locked"}
              </h3>
              <p className="text-sm leading-5 text-slate-700">
                {isFrench
                  ? "Le renderer PDF et ses routes restent dans le code. Ce parcours est temporairement verrouillé et ne lance aucune génération."
                  : "The PDF renderer and its routes remain in the code. This UI path is temporarily locked and does not start generation."}
              </p>
              <ReportsExportConfirmationDetails
                locale={locale}
                estimatedPageCount={estimatedPageCount}
                isMarkdown={false}
                quotaSummary={isFrench
                  ? `${REPORT_EXPORT_DAILY_LIMIT} export détaillé par personne et par jour civil (${REPORT_EXPORT_TIME_ZONE}); limite API distincte de ${REPORT_API_RATE_LIMIT.limit} demandes par ${REPORT_API_RATE_LIMIT.windowSeconds} secondes.`
                  : `${REPORT_EXPORT_DAILY_LIMIT} detailed export per person per calendar day (${REPORT_EXPORT_TIME_ZONE}); separate API limit of ${REPORT_API_RATE_LIMIT.limit} requests per ${REPORT_API_RATE_LIMIT.windowSeconds} seconds.`}
              />
              {dailyExportAvailability === "used" ? (
                <p className="text-sm text-amber-800" role="status">{isFrench ? "Quota quotidien déjà utilisé aujourd’hui." : "Daily quota already used today."}</p>
              ) : dailyExportAvailability === "unavailable" ? (
                <p className="text-sm text-amber-800" role="status">{isFrench ? "Disponibilité du quota temporairement indéterminée." : "Quota availability is temporarily unknown."}</p>
              ) : null}
              <div className="grid grid-cols-2 gap-2 pt-1">
                <CmmButton onClick={() => setPdfInfoOpen(false)} tone="secondary" variant="pill" className="min-h-11">
                  {isFrench ? "Retour" : "Back"}
                </CmmButton>
                <CmmButton disabled tone="primary" variant="pill" className="min-h-11" ariaLabel={isFrench ? "Générer — désactivé tant que le PDF est verrouillé" : "Generate — disabled while PDF is locked"}>
                  {isFrench ? "Générer" : "Generate"}
                </CmmButton>
              </div>
            </section>
          </CmmPopover>
          <AiMarkdownExportConfirmation
            request={aiExportRequest}
            fallbackFilename={aiExportFallbackFilename}
            triggerLabel={isFrench ? "Générer les consignes IA" : "Generate AI instructions"}
            disabled={isAiExportDisabled}
            tone="secondary"
            className="min-h-11 w-full px-2"
            locale={locale}
            estimatedPageCount={estimatedPageCount}
          />
        </div>
      </div>
      {historyWarning ? (
        <CmmFeedback tone="warning">{historyWarning}</CmmFeedback>
      ) : null}
    </div>
  );
}

export function ReportsWebDocumentDeliveryHistory({
  recentRows,
  theme = "impact",
  historyAvailability = "available",
  actionStateById = {},
  onView,
  onReexport,
  onPrint = () => undefined,
  onDerive = () => undefined,
  onCopyReference = () => undefined,
  onExportJson = () => undefined,
  onExportCsv = () => undefined,
  onResume = () => undefined,
  publicationPreviewById = {},
  onPublish = () => undefined,
  onConfirmPublication = () => undefined,
  onCancelPublication = () => undefined,
  onRevokePublication = () => undefined,
}: ReportsWebDocumentDeliveryHistoryProps) {
  return (
    <section
      id="reports-history"
      aria-labelledby="reports-history-title"
      className="rounded-[1.75rem] border border-slate-200 bg-white p-5 shadow-[0_10px_24px_-18px_rgba(15,23,42,0.22)]"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3
            id="reports-history-title"
            className="text-lg font-semibold text-slate-950"
          >
            Mes fichiers
          </h3>
          <p className="mt-1 text-sm text-slate-500">
            Tous vos rapports générés et leurs métadonnées.
          </p>
        </div>
      </div>
      {historyAvailability === "unavailable" ? (
        <CmmFeedback tone="warning" className="mt-4">
          Historique temporairement indisponible
        </CmmFeedback>
      ) : recentRows.length === 0 ? (
        <SystemStateLayout variant="empty" className="mt-4">
          <SystemStateTitle variant="empty">
            Aucun rapport généré
          </SystemStateTitle>
        </SystemStateLayout>
      ) : (
        <div className="mt-4">
          <ReportsHistoryRows
            recentRows={recentRows}
            theme={theme}
            actionStateById={actionStateById}
            onView={onView}
            onReexport={onReexport}
            onPrint={onPrint}
            onDerive={onDerive}
            onCopyReference={onCopyReference}
            onExportJson={onExportJson}
            onExportCsv={onExportCsv}
            onResume={onResume}
            publicationPreviewById={publicationPreviewById}
            onPublish={onPublish}
            onConfirmPublication={onConfirmPublication}
            onCancelPublication={onCancelPublication}
            onRevokePublication={onRevokePublication}
          />
        </div>
      )}
    </section>
  );
}
