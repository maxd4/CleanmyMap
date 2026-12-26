"use client";

import { FileText } from "lucide-react";
import { CmmButton } from "@/components/ui/cmm-button";
import type { ReportExportRole } from "@/lib/reports/report-export-quota-contract";
import type { ReportGenerationRequest } from "@/lib/reports/report-generation-request";
import type { Locale } from "@/lib/ui/preferences";
import { AiMarkdownExportConfirmation } from "@/components/reports/ai-markdown-export-confirmation";

export type ReportsWebDocumentExportControlsProps = {
  request: ReportGenerationRequest;
  fallbackFilename: string;
  disabled: boolean;
  reportRole: ReportExportRole;
  locale: Locale;
  effectiveConfiguration: {
    actionCount: number | null;
    scope: string;
    period: string;
    detailLevel: string;
    style: string;
    language?: string;
    includedParts: string[];
    omissions: string[];
  };
};

export function ReportsWebDocumentExportControls({
  request,
  fallbackFilename,
  disabled,
  reportRole,
  locale,
  effectiveConfiguration,
}: ReportsWebDocumentExportControlsProps) {
  const isFrench = locale === "fr";
  const hasPrivilegedDailyQuota = reportRole === "admin" || reportRole === "max";

  return (
    <div className="space-y-4 border-t border-slate-200 pt-5">
      <div className="grid gap-3 sm:grid-cols-2">
        <section aria-labelledby="reports-integrated-pdf-title" className="rounded-xl border border-slate-200 bg-slate-50 p-3">
          <h4 id="reports-integrated-pdf-title" className="font-semibold cmm-text-primary">
            {isFrench ? "Export PDF intégré" : "Integrated PDF export"}
          </h4>
          <CmmButton disabled tone="secondary" size="lg" variant="pill" className="mt-2 min-h-11 w-full" ariaLabel={isFrench ? "Export PDF intégré indisponible sur ce parcours" : "Integrated PDF export unavailable in this flow"}>
            <FileText size={17} aria-hidden="true" />
            {isFrench ? "PDF indisponible ici" : "PDF unavailable here"}
          </CmmButton>
          <p className="mt-2 text-xs leading-5 cmm-text-secondary">
            {isFrench
              ? "Indisponible sur ce parcours par choix produit. Le moteur PDF reste disponible pour ses autres usages; aucun quota PDF n’est consommé ici."
              : "Unavailable in this flow by product choice. The PDF engine remains available for its other uses; no PDF quota is consumed here."}
          </p>
        </section>

        <section aria-labelledby="reports-markdown-export-title" className="rounded-xl border border-rose-200 bg-rose-50 p-3">
          <h4 id="reports-markdown-export-title" className="font-semibold cmm-text-primary">
            {isFrench ? "Export Markdown actif" : "Active Markdown export"}
          </h4>
          <AiMarkdownExportConfirmation
            request={request}
            fallbackFilename={fallbackFilename}
            triggerLabel={isFrench ? "Générer le rapport Markdown" : "Generate the Markdown report"}
            disabled={disabled}
            tone="primary"
            className="mt-2 min-h-11 w-full px-3"
            locale={locale}
            effectiveConfiguration={effectiveConfiguration}
            dailyQuotaRequired={hasPrivilegedDailyQuota}
          />
        </section>
      </div>

      <details className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm">
        <summary className="cursor-pointer rounded-md py-1 font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-700">
          {isFrench ? "Comment utiliser le générateur Markdown" : "How to use the Markdown generator"}
        </summary>
        <ol className="mt-2 list-inside list-decimal space-y-1 leading-5 text-slate-700">
          <li>{isFrench ? "Téléchargez le Markdown (.md) seul, ou un ZIP (.zip) contenant le brief, le manifeste et le CSV agrégé si une pièce utile et autorisée est produite. Aucune carte, photo ni gabarit n’est incluse." : "Download Markdown (.md) alone, or a ZIP (.zip) containing the brief, manifest, and aggregate CSV when a useful, authorized attachment is produced. No map, photo, or template is included."}</li>
          <li>{isFrench ? "Importez le fichier dans une conversation avec un service d’IA." : "Import the file into a conversation with an AI service."}</li>
          <li>{isFrench ? "Choisissez un modèle et un niveau de raisonnement adaptés parmi ceux disponibles dans ce service." : "Choose a suitable model and reasoning level from those available in that service."}</li>
          <li>{isFrench ? "Demandez la production du PDF en suivant les consignes du fichier." : "Ask for a PDF following the instructions in the file."}</li>
          <li>{isFrench ? "Si un problème survient, précisez vos attentes et ce qui n’a pas fonctionné." : "If a problem occurs, describe your expectations and what did not work."}</li>
        </ol>
        <p className="mt-2 text-xs leading-5 text-slate-600">
          {isFrench
            ? "Le service externe peut ne pas produire de PDF; les modèles peuvent rendre des résultats différents."
            : "The external service may not produce a PDF; different models may produce different results."}
        </p>
      </details>
    </div>
  );
}
