"use client";

import { useCallback, useState } from "react";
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
import {
  REPORT_API_RATE_LIMIT,
  REPORT_EXPORT_DAILY_LIMIT,
  REPORT_EXPORT_TIME_ZONE,
  isPrivilegedReportExportRole,
  getReportExportDailyLimit,
  type ReportDailyQuota,
  type ReportExportRole,
  type ReportsExportQuotaSnapshot,
} from "@/lib/reports/report-export-quota-contract";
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
  reportRole?: ReportExportRole;
  initialReportQuota?: ReportsExportQuotaSnapshot | null;
  onGenerate?: () => Promise<void>;
  locale?: Locale;
  estimatedPageCount?: number;
};

export function ReportsWebDocumentDelivery({
  historyWarning,
  aiExportRequest,
  aiExportFallbackFilename,
  isAiExportDisabled,
  reportRole = "benevole",
  initialReportQuota = null,
  onGenerate,
  locale = "fr",
  estimatedPageCount = 1,
  state = "idle",
  message = null,
}: ReportsWebDocumentDeliveryProps) {
  const isFrench = locale === "fr";
  const isPrivileged = isPrivilegedReportExportRole(reportRole);
  const pdfPopoverId = "reports-pdf-locked-information";
  const [pdfInfoOpen, setPdfInfoOpen] = useState(false);
  const [quota, setQuota] = useState<ReportsExportQuotaSnapshot | null>(initialReportQuota);
  const [quotaLoading, setQuotaLoading] = useState(false);
  const [quotaUnavailable, setQuotaUnavailable] = useState(false);

  const refreshQuota = useCallback(async () => {
    try {
      const response = await fetch("/api/reports/export-quota", { cache: "no-store" });
      if (!response.ok) throw new Error("quota unavailable");
      const snapshot = await response.json() as ReportsExportQuotaSnapshot;
      setQuota(snapshot);
      setQuotaUnavailable(false);
    } catch {
      setQuota(null);
      setQuotaUnavailable(true);
    } finally {
      setQuotaLoading(false);
    }
  }, []);

  function handlePdfPopoverOpenChange(nextOpen: boolean): void {
    setPdfInfoOpen(nextOpen);
    if (nextOpen) {
      setQuotaLoading(true);
      void refreshQuota();
    }
  }

  function updateMarkdownQuota(remaining: number): void {
    setQuota((current) => current?.markdown
      ? { ...current, markdown: { ...current.markdown, used: Math.max(0, current.markdown.limit - remaining), remaining } }
      : current);
  }

  async function generatePdf(): Promise<void> {
    if (!isPrivileged || quotaUnavailable || !quota?.canGeneratePdf || quota.pdf.remaining <= 0 || !onGenerate) return;
    setQuotaLoading(true);
    await onGenerate();
    await refreshQuota();
  }

  const pdfLimit = quota?.pdf.limit ?? getReportExportDailyLimit("pdf", reportRole) ?? REPORT_EXPORT_DAILY_LIMIT;
  const pdfRemaining = quota?.pdf.remaining;
  const pdfCanGenerate = isPrivileged && quota?.canGeneratePdf === true && pdfRemaining !== undefined && pdfRemaining > 0;
  const markdownQuota: ReportDailyQuota | null = quota?.markdown ?? null;
  return (
    <div className="space-y-4 border-t border-slate-200 pt-5">
      <div className="flex min-w-0 flex-col gap-3">
        <div className="min-w-0">
          <h4 className="font-bold cmm-text-primary">{isFrench ? "Étape 3 · Générer" : "Step 3 · Generate"}</h4>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <CmmPopover
            id={pdfPopoverId}
            ariaLabel={isFrench
              ? isPrivileged ? "Informations sur le quota PDF" : "Informations sur le PDF verrouillé"
              : isPrivileged ? "PDF quota information" : "Locked PDF information"}
            ariaLabelledBy={`${pdfPopoverId}-title`}
            open={pdfInfoOpen}
            onOpenChange={handlePdfPopoverOpenChange}
            panelAlignment="start"
            wrapperClassName="min-w-0"
            panelClassName="max-h-[calc(100dvh-1rem)] w-[min(28rem,calc(100vw-1rem))] overflow-y-auto rounded-2xl border border-slate-300 bg-white p-4 text-slate-950 shadow-xl sm:p-5"
            renderTrigger={(triggerProps) => (
              <CmmButton asChild tone="secondary" size="lg" variant="pill" className="min-h-11 w-full px-2">
                <button {...triggerProps} aria-label={isFrench
                  ? `Générer le rapport PDF${isPrivileged ? `, ${pdfRemaining ?? "…"} sur ${pdfLimit} restants` : ", verrouillé"}. Ouvrir les informations.`
                  : `Generate PDF report${isPrivileged ? `, ${pdfRemaining ?? "…"} of ${pdfLimit} remaining` : ", locked"}. Open information.`}>
                  {!isPrivileged ? <Lock size={17} aria-hidden="true" /> : null}
                  <span className={isPrivileged ? "" : "blur-[0.7px] opacity-75"}>{isFrench ? "Générer le rapport PDF" : "Generate PDF report"}</span>
                  {isPrivileged ? <span className="block text-[0.65rem] font-semibold leading-4">{pdfRemaining === undefined ? "…" : isFrench ? `${pdfRemaining} restant${pdfRemaining === 1 ? "" : "s"} / ${pdfLimit}` : `${pdfRemaining} / ${pdfLimit} left`}</span> : null}
                </button>
              </CmmButton>
            )}
          >
            <section className="space-y-3">
              <h3 id={`${pdfPopoverId}-title`} className="text-base font-semibold">
                {isFrench
                  ? isPrivileged ? "Générer le rapport PDF" : "Génération PDF verrouillée"
                  : isPrivileged ? "Generate PDF report" : "PDF generation is locked"}
              </h3>
              <p className="text-sm leading-5 text-slate-700">
                {isFrench
                  ? isPrivileged
                    ? "Le moteur PDF existant est disponible pour votre rôle serveur."
                    : "Le renderer PDF et ses routes restent dans le code. Ce parcours est verrouillé pour votre rôle et ne lance aucune génération."
                  : isPrivileged
                    ? "The existing PDF engine is available for your server role."
                    : "The PDF renderer and its routes remain in the code. This path is locked for your role and cannot start generation."}
              </p>
              <ReportsExportConfirmationDetails
                locale={locale}
                estimatedPageCount={estimatedPageCount}
                isMarkdown={false}
                quotaSummary={isFrench
                  ? `${pdfRemaining ?? (quotaLoading ? "…" : "indisponible")} sur ${pdfLimit} exports PDF restants par personne et par jour civil (${REPORT_EXPORT_TIME_ZONE}); rate limit serveur distinct de ${REPORT_API_RATE_LIMIT.limit} demandes par ${REPORT_API_RATE_LIMIT.windowSeconds} secondes.`
                  : `${pdfRemaining ?? (quotaLoading ? "…" : "unavailable")} of ${pdfLimit} PDF exports remaining per person and calendar day (${REPORT_EXPORT_TIME_ZONE}); separate server rate limit of ${REPORT_API_RATE_LIMIT.limit} requests per ${REPORT_API_RATE_LIMIT.windowSeconds} seconds.`}
              />
              {quotaUnavailable ? <p className="text-sm text-amber-800" role="status">{isFrench ? "Quota indisponible; réessayez plus tard." : "Quota unavailable; try again later."}</p> : null}
              {message ? <p className="text-sm text-red-800" role="alert">{message}</p> : null}
              <div className="grid grid-cols-2 gap-2 pt-1">
                <CmmButton onClick={() => setPdfInfoOpen(false)} tone="secondary" variant="pill" className="min-h-11">
                  {isFrench ? "Retour" : "Back"}
                </CmmButton>
                <CmmButton onClick={() => void generatePdf()} disabled={!pdfCanGenerate || quotaLoading || quotaUnavailable || isAiExportDisabled || state === "pending"} loading={state === "pending"} tone="primary" variant="pill" className="min-h-11" ariaLabel={isFrench ? "Générer le PDF" : "Generate PDF"}>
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
            dailyQuota={markdownQuota}
            dailyQuotaRequired={isPrivileged}
            quotaUnavailable={quotaUnavailable}
            onDailyQuotaChanged={updateMarkdownQuota}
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
