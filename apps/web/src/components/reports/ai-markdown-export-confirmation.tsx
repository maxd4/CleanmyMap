"use client";

import { useEffect, useState } from "react";
import { CmmButton } from "@/components/ui/cmm-button";
import { CmmPopover } from "@/components/ui/cmm-popover";
import { useOptionalSiteLocale } from "@/components/ui/site-preferences-provider";
import { prepareReportWindow } from "@/lib/pdf-export/browser-report";
import {
  REPORT_API_RATE_LIMIT,
  REPORT_EXPORT_TIME_ZONE,
  REPORT_PRIVILEGED_EXPORT_DAILY_LIMIT,
  type ReportsExportQuotaSnapshot,
} from "@/lib/reports/report-export-quota-contract";
import type { ReportDailyQuota } from "@/lib/reports/report-export-quota-contract";
import type { ReportGenerationRequest } from "@/lib/reports/report-generation-request";
import type { Locale } from "@/lib/ui/preferences";
import { buildReportProductionFootprintReference } from "@/lib/reports/report-production-footprint";
import { ReportsExportConfirmationDetails } from "./reports-export-confirmation-details";

type ExportState = "idle" | "pending" | "success" | "error";

export type AiMarkdownExportConfirmationProps = {
  request: ReportGenerationRequest;
  triggerLabel: string;
  fallbackFilename: string;
  disabled?: boolean;
  tone?: "primary" | "secondary";
  className?: string;
  locale?: Locale;
  effectiveConfiguration?: {
    actionCount: number | null;
    scope: string;
    period: string;
    detailLevel: string;
    style: string;
    language?: string;
    includedParts: string[];
    omissions: string[];
  };
  dailyQuota?: ReportDailyQuota | null;
  dailyQuotaRequired?: boolean;
  quotaUnavailable?: boolean;
  onDailyQuotaChanged?: (remaining: number) => void;
};

function getDownloadFilename(response: Response, fallback: string): string {
  const disposition = response.headers.get("Content-Disposition");
  const filename = disposition?.match(/filename="([a-zA-Z0-9._-]+)"/i)?.[1];
  return filename ?? fallback;
}

function triggerDownload(url: string, filename: string): void {
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
}

async function requestMarkdown(request: ReportGenerationRequest, fallbackFilename: string, isFrench: boolean): Promise<{ blob: Blob; filename: string; quotaRemaining?: number }> {
  const response = await fetch("/api/reports/ai-export", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request),
  });
  if (!response.ok) {
    throw new Error(response.status === 413
      ? isFrench ? "Le fichier dépasse la taille maximale et n’a pas été tronqué." : "The file exceeds the maximum size and was not truncated."
      : response.status === 429
        ? isFrench ? "Trop de demandes. Réessayez dans un instant." : "Too many requests. Try again shortly."
      : isFrench ? "Le fichier de synthèse n’a pas pu être généré. Vérifiez les données et réessayez." : "The report brief could not be generated. Check the data and try again.");
  }
  return {
    blob: await response.blob(),
    filename: getDownloadFilename(response, fallbackFilename),
    ...(Number.isInteger(Number(response.headers.get("X-Report-Daily-Remaining"))) && response.headers.has("X-Report-Daily-Remaining")
      ? { quotaRemaining: Number(response.headers.get("X-Report-Daily-Remaining")) }
      : {}),
  };
}

export function AiMarkdownExportConfirmation({
  request,
  triggerLabel,
  fallbackFilename,
  disabled = false,
  tone = "secondary",
  className,
  locale,
  effectiveConfiguration,
  dailyQuota = null,
  dailyQuotaRequired = false,
  quotaUnavailable = false,
  onDailyQuotaChanged,
}: AiMarkdownExportConfirmationProps) {
  const contextLocale = useOptionalSiteLocale();
  const currentLocale = locale ?? contextLocale;
  const isFrench = currentLocale === "fr";
  const productionFootprint = buildReportProductionFootprintReference();
  const formatReferenceNumber = (value: number) => new Intl.NumberFormat(isFrench ? "fr-FR" : "en-US", { maximumFractionDigits: 2 }).format(value);
  const scopeKey = request.input.type === "single_action"
    ? request.input.actionId
    : request.input.type === "organization"
      ? request.input.scope.organizationId
      : request.input.scope.kind;
  const popoverId = `ai-export-${request.input.type}-${scopeKey}`;
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<ExportState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [deliveryNotice, setDeliveryNotice] = useState<string | null>(null);
  const [download, setDownload] = useState<{ url: string; filename: string } | null>(null);
  const [quotaSnapshot, setQuotaSnapshot] = useState<ReportsExportQuotaSnapshot | null>(null);
  const [quotaLookupPending, setQuotaLookupPending] = useState(false);
  const [quotaLookupFailed, setQuotaLookupFailed] = useState(false);

  const effectiveDailyQuota = dailyQuotaRequired === true
    ? dailyQuota ?? quotaSnapshot?.markdown ?? null
    : dailyQuotaRequired === false
      ? dailyQuota
      : quotaSnapshot?.markdown ?? null;
  const effectiveQuotaRequired = dailyQuotaRequired ?? (quotaSnapshot?.canGeneratePdf ?? quotaLookupFailed);
  const effectiveQuotaUnavailable = quotaUnavailable || quotaLookupFailed;

  useEffect(() => {
    if (!download) return;
    const url = download.url;
    return () => {
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    };
  }, [download]);

  function onOpenChange(nextOpen: boolean): void {
    setOpen(nextOpen);
    if (nextOpen) {
      setState("idle");
      setError(null);
      setDeliveryNotice(null);
      setDownload(null);
      if (dailyQuotaRequired === undefined || (dailyQuotaRequired && !dailyQuota)) {
        setQuotaLookupPending(true);
        setQuotaLookupFailed(false);
        void fetch("/api/reports/export-quota", { cache: "no-store" })
          .then(async (response) => {
            if (!response.ok) throw new Error("quota unavailable");
            setQuotaSnapshot(await response.json() as ReportsExportQuotaSnapshot);
          })
          .catch(() => setQuotaLookupFailed(true))
          .finally(() => setQuotaLookupPending(false));
      }
    }
  }

  async function confirmDownload(): Promise<void> {
    setState("pending");
    setError(null);
    setDeliveryNotice(null);
    const mobileDownload = window.matchMedia("(max-width: 767px)").matches;
    const reportWindow = mobileDownload ? null : prepareReportWindow();
    try {
      const result = await requestMarkdown(request, fallbackFilename, isFrench);
      const quotaRemaining = result.quotaRemaining;
      if (quotaRemaining !== undefined) {
        onDailyQuotaChanged?.(quotaRemaining);
        setQuotaSnapshot((current) => current?.markdown
          ? { ...current, markdown: { ...current.markdown, used: Math.max(0, current.markdown.limit - quotaRemaining), remaining: quotaRemaining } }
          : current);
      }
      const url = URL.createObjectURL(result.blob);
      setDownload({ url, filename: result.filename });
      const isZip = result.blob.type.split(";")[0]?.trim().toLowerCase() === "application/zip"
        || result.filename.toLowerCase().endsWith(".zip");
      if (isZip) {
        reportWindow?.close();
        triggerDownload(url, result.filename);
        setDeliveryNotice(isFrench
          ? "Le téléchargement du ZIP a été lancé. Le bouton de téléchargement reste disponible ci-dessous."
          : "The ZIP download was started. The download button remains available below.");
      } else if (mobileDownload) {
        triggerDownload(url, result.filename);
        setDeliveryNotice(isFrench
          ? "Le téléchargement a été lancé. Le bouton de téléchargement reste disponible ci-dessous."
          : "The download was started. The download button remains available below.");
      } else if (reportWindow) {
        reportWindow.location.replace(url);
        setDeliveryNotice(isFrench
          ? "Le document est ouvert dans un nouvel onglet. Vous pouvez aussi le télécharger ci-dessous."
          : "The document is open in a new tab. You can also download it below.");
      } else {
        setDeliveryNotice(isFrench
          ? "Le navigateur a bloqué le nouvel onglet. Utilisez le bouton de téléchargement ci-dessous."
          : "The browser blocked the new tab. Use the download button below.");
      }
      setState("success");
    } catch (caught) {
      reportWindow?.close();
      setError(caught instanceof TypeError
        ? isFrench
          ? "Erreur réseau : l’export n’a pas pu être téléchargé. Vérifiez votre connexion puis réessayez."
          : "Network error: the export could not be downloaded. Check your connection and try again."
        : caught instanceof Error
          ? caught.message
          : isFrench
            ? "Erreur réseau : l’export n’a pas pu être téléchargé."
            : "Network error: the export could not be downloaded.");
      setState("error");
    }
  }

  function cancel(): void {
    setOpen(false);
    setState("idle");
    setError(null);
    setDeliveryNotice(null);
    setDownload(null);
  }

  return (
    <CmmPopover
      id={popoverId}
      ariaLabel={isFrench ? "Confirmation du fichier de consignes IA" : "AI instructions file confirmation"}
      ariaLabelledBy={`${popoverId}-title`}
      open={open}
      onOpenChange={onOpenChange}
      panelAlignment="start"
      wrapperClassName="min-w-0 max-w-full"
      panelClassName="max-h-[calc(100dvh-1rem)] w-[min(28rem,calc(100vw-1rem))] overflow-y-auto rounded-2xl border border-slate-300 bg-white p-4 text-slate-950 shadow-xl sm:p-5"
      renderTrigger={(triggerProps) => (
        <CmmButton asChild tone={tone} variant="pill" className={className} disabled={disabled}>
          <button {...triggerProps}>{triggerLabel}</button>
        </CmmButton>
      )}
    >
      <section className="space-y-3">
        <h3 id={`${popoverId}-title`} className="text-base font-semibold">{isFrench ? "Confirmer le fichier de synthèse" : "Confirm report file"}</h3>
        <p className="cmm-text-body cmm-text-primary">
          {isFrench
          ? "Cette action télécharge le Markdown seul si aucune pièce utile n’est nécessaire, sinon un ZIP avec le gabarit adapté. CleanMyMap n’appelle aucun modèle d’IA."
            : "This action downloads Markdown alone when no useful attachment is needed, otherwise a ZIP with the matching template. CleanMyMap does not call an AI model."}
        </p>
        {effectiveConfiguration ? <section aria-labelledby={`${popoverId}-configuration-title`} className="space-y-2 rounded-xl border border-slate-200 p-3 text-sm">
          <h4 id={`${popoverId}-configuration-title`} className="font-semibold">{isFrench ? "Configuration effective" : "Effective configuration"}</h4>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1">
            <dt>Actions</dt><dd className="font-medium">{effectiveConfiguration.actionCount === null ? (isFrench ? "indisponible" : "unavailable") : effectiveConfiguration.actionCount}</dd>
            <dt>{isFrench ? "Périmètre" : "Scope"}</dt><dd className="font-medium">{effectiveConfiguration.scope}</dd>
            <dt>{isFrench ? "Période" : "Period"}</dt><dd className="font-medium">{effectiveConfiguration.period}</dd>
            <dt>{isFrench ? "Détail" : "Detail"}</dt><dd className="font-medium">{effectiveConfiguration.detailLevel}</dd>
            <dt>{isFrench ? "Présentation" : "Presentation"}</dt><dd className="font-medium">{effectiveConfiguration.style}</dd>
            {effectiveConfiguration.language ? <><dt>{isFrench ? "Langue du fichier" : "File language"}</dt><dd className="font-medium">{effectiveConfiguration.language}</dd></> : null}
          </dl>
          <div>
            <p className="font-medium">{isFrench ? "Parties incluses" : "Included parts"}</p>
            {effectiveConfiguration.includedParts.length > 0
              ? <ul className="list-inside list-disc">{effectiveConfiguration.includedParts.map((part) => <li key={part}>{part}</li>)}</ul>
              : <p>{isFrench ? "Synthèse obligatoire" : "Required summary"}</p>}
          </div>
          <div>
            <p className="font-medium">Omissions</p>
            {effectiveConfiguration.omissions.length > 0
              ? <ul className="list-inside list-disc">{effectiveConfiguration.omissions.map((omission) => <li key={omission}>{omission}</li>)}</ul>
              : <p>{isFrench ? "Aucune omission connue à ce stade; le serveur revérifie les données et explique toute partie vide." : "No known omissions at this stage; the server rechecks data and explains any empty part."}</p>}
          </div>
        </section> : null}
        <aside aria-labelledby={`${popoverId}-footprint-title`} className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm">
          <h4 id={`${popoverId}-footprint-title`} className="font-semibold text-slate-950">
            {isFrench ? "Empreinte environnementale de la production du rapport" : "Environmental footprint of report production"}
          </h4>
          <p className="text-slate-700">
            {isFrench
              ? "L’export Markdown de CleanMyMap est indisponible : aucune énergie serveur ni eau par export n’est mesurée. Il n’y a pas d’inférence IA dans ce parcours."
              : "CleanMyMap Markdown export is unavailable: server energy and water per export are not measured. This path performs no AI inference."}
          </p>
          <p className="text-slate-700">
            {isFrench
              ? `Pour une IA externe, le repli CleanMyMap est un scénario d’énergie IT par ${formatReferenceNumber(productionFootprint.externalPdf.referenceVolume.value)} tokens : `
              : `For an external AI, the CleanMyMap fallback is an IT energy scenario per ${formatReferenceNumber(productionFootprint.externalPdf.referenceVolume.value)} tokens: `}
            {productionFootprint.externalPdf.inferenceEnergy.scenarios.map((scenario, index) => `${isFrench ? ["bas", "central", "haut"][index] : ["low", "central", "high"][index]} ${scenario.value === null ? (isFrench ? "indisponible" : "unavailable") : formatReferenceNumber(scenario.value)} ${scenario.unit === "kWh/million_tokens" ? (isFrench ? "kWh / 1 M tokens" : "kWh / 1M tokens") : scenario.unit}`).join(" · ")}. {isFrench ? "Ce sont des scénarios non calibrés, pas des mesures ni un intervalle probabiliste. CO₂e : tokens réels, région physique et facteur réseau compatibles manquants. Eau : région physique, WUE direct et facteur hydrique indirect compatibles manquants." : "These are uncalibrated scenarios, not measurements or a probability interval. CO₂e: actual tokens, physical region, and compatible grid factor are missing. Water: physical region, direct WUE, and compatible indirect water factor are missing."}
          </p>
          <p className="text-xs text-slate-600">
            {isFrench
              ? `Repère publié distinct : Google rapporte ${formatReferenceNumber(productionFootprint.publishedComparator.energy.value)} Wh, ${formatReferenceNumber(productionFootprint.publishedComparator.greenhouseGas.value)} gCO₂e et ${formatReferenceNumber(productionFootprint.publishedComparator.water.value)} mL pour un prompt textuel médian Gemini Apps (${productionFootprint.publishedComparator.workload}). Ce chiffre ne représente pas ce rapport.`
              : `Separate published reference: Google reports ${formatReferenceNumber(productionFootprint.publishedComparator.energy.value)} Wh, ${formatReferenceNumber(productionFootprint.publishedComparator.greenhouseGas.value)} gCO₂e, and ${formatReferenceNumber(productionFootprint.publishedComparator.water.value)} mL for a median Gemini Apps text prompt (${productionFootprint.publishedComparator.workload}). This does not represent this report.`}
          </p>
          {productionFootprint.empiricalObservations.status === "INSUFFICIENT_DATA" ? (
            <p className="text-xs text-slate-600">
              {isFrench
                ? `Référentiel expérimental ${productionFootprint.empiricalObservations.datasetVersion} : données insuffisantes; aucune moyenne, plage ou fréquence n’est affichée.`
                : `Experimental reference ${productionFootprint.empiricalObservations.datasetVersion}: insufficient data; no mean, range, or sample count is displayed.`}
            </p>
          ) : productionFootprint.empiricalObservations.statistics.map((statistic) => (
            statistic.status === "AVAILABLE"
              && statistic.mean !== null
              && statistic.unit !== null
              && statistic.minimum !== null
              && statistic.maximum !== null
              && statistic.dateRange !== null ? (
                <p key={`${statistic.comparisonKey}-${statistic.metricId}`} className="text-xs text-slate-600">
                  {isFrench ? "Observations comparables" : "Comparable observations"}: {statistic.metricId}; {isFrench ? "moyenne" : "mean"} {formatReferenceNumber(statistic.mean)} {statistic.unit}; {isFrench ? "plage" : "range"} {formatReferenceNumber(statistic.minimum)}–{formatReferenceNumber(statistic.maximum)} {statistic.unit}; n={statistic.sampleSize}; {statistic.dateRange.from}–{statistic.dateRange.to}.
                  {statistic.p10 !== null && statistic.p90 !== null ? ` P10–P90: ${formatReferenceNumber(statistic.p10)}–${formatReferenceNumber(statistic.p90)} ${statistic.unit} (${statistic.percentileMethod}).` : ""}
                </p>
              ) : null
          ))}
          <CmmButton asChild tone="secondary" variant="pill" className="min-h-10">
            <a href={productionFootprint.publishedComparator.source} target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint">
              {isFrench ? "Source Google sur l’inférence IA" : "Google AI inference source"}
            </a>
          </CmmButton>
          <p className="text-xs text-slate-600">{isFrench ? `Source des scénarios : registre scientifique CleanMyMap, version ${productionFootprint.version}; facteurs ${productionFootprint.externalPdf.inferenceEnergy.scenarios.map((scenario) => scenario.version).join(", ")}.` : `Scenario source: CleanMyMap scientific registry, version ${productionFootprint.version}; factors ${productionFootprint.externalPdf.inferenceEnergy.scenarios.map((scenario) => scenario.version).join(", ")}.`}</p>
        </aside>
        <ReportsExportConfirmationDetails
              locale={currentLocale}
              quotaSummary={isFrench
                ? `${effectiveQuotaRequired
                  ? `${effectiveQuotaUnavailable ? "indisponible" : effectiveDailyQuota?.remaining ?? "…"} sur ${effectiveDailyQuota?.limit ?? REPORT_PRIVILEGED_EXPORT_DAILY_LIMIT} exports Markdown restants par personne et par jour civil (${REPORT_EXPORT_TIME_ZONE}); `
                  : "aucun quota journalier Markdown; "}limite serveur de ${REPORT_API_RATE_LIMIT.limit} demandes par ${REPORT_API_RATE_LIMIT.windowSeconds} secondes.`
                : `${effectiveQuotaRequired
                  ? `${effectiveQuotaUnavailable ? "unavailable" : effectiveDailyQuota?.remaining ?? "…"} of ${effectiveDailyQuota?.limit ?? REPORT_PRIVILEGED_EXPORT_DAILY_LIMIT} Markdown exports remaining per person and ${REPORT_EXPORT_TIME_ZONE} calendar day; `
                  : "no daily Markdown quota; "}server limit of ${REPORT_API_RATE_LIMIT.limit} requests per ${REPORT_API_RATE_LIMIT.windowSeconds} seconds.`}
        />
        {quotaLookupPending ? <p className="text-sm text-slate-600" role="status">{isFrench ? "Lecture du quota…" : "Loading quota…"}</p> : null}
        {state === "pending" ? <p className="text-sm" role="status" aria-live="polite">{isFrench ? "Préparation du téléchargement…" : "Preparing the download…"}</p> : null}
        {state === "success" ? <p className="text-sm text-green-800" role="status" aria-live="polite">{isFrench ? "Fichier prêt." : "File ready."}</p> : null}
        {deliveryNotice ? <p className="text-sm text-slate-700" role="status">{deliveryNotice}</p> : null}
        {error ? <p className="text-sm text-red-800" role="alert">{error}</p> : null}
        {download ? (
          <CmmButton asChild tone="secondary" variant="pill" className="min-h-11 w-full">
            <a href={download.url} download={download.filename}>{isFrench ? "Télécharger le fichier généré" : "Download the generated file"}</a>
          </CmmButton>
        ) : null}
        <div className="grid grid-cols-2 gap-2 pt-1">
          <CmmButton onClick={cancel} disabled={state === "pending"} tone="secondary" variant="pill" className="min-h-11">
            {isFrench ? "Retour" : "Back"}
          </CmmButton>
          <CmmButton onClick={() => void confirmDownload()} disabled={state === "pending" || state === "success" || quotaLookupPending || (effectiveQuotaRequired && (!effectiveDailyQuota || effectiveDailyQuota.remaining <= 0 || effectiveQuotaUnavailable))} loading={state === "pending"} tone="primary" variant="pill" className="min-h-11">
            {isFrench ? "Générer le fichier de synthèse" : "Generate the report file"}
          </CmmButton>
        </div>
        <p className="text-xs leading-5 text-slate-600">
          {isFrench
            ? "Si une pièce est utile, le ZIP contient le brief, le manifeste et le gabarit de référence adapté; le CSV agrégé est joint lorsqu’il est autorisé. Les pages du gabarit sont imposées, mais les ajouts éventuels de l’outil externe ne sont pas estimés. Aucune carte ni photo n’est jointe sans géométrie, provenance et droits vérifiables."
            : "When an attachment is useful, the ZIP contains the brief, manifest, and matching reference template; an authorized aggregate CSV is included when available. Template pages are fixed, but pages added by the external tool are not estimated. No map or photo is attached without verifiable geometry, provenance, and rights."}
        </p>
      </section>
    </CmmPopover>
  );
}
