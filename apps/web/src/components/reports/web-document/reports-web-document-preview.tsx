"use client";

import type { RefObject } from "react";
import { CmmButton } from "@/components/ui/cmm-button";
import type { ReportModel } from "@/lib/reports/report-model/types";

export type ReportsWebDocumentPreviewProps = {
  report: ReportModel;
  activeScopeLabel: string;
  showPreview?: boolean;
  previewRef?: RefObject<HTMLDivElement | null>;
  onTogglePreview?: () => void;
  periodDisplayLabel: string;
  coverageRangeLabel: string;
  isTruncated: boolean;
  hasPartialSources?: boolean;
  isSelectionValid?: boolean;
  modulesLabel: string;
  dataStatusLabel: string;
  chapterCount: number;
};

function SummaryValue({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-3 py-3">
      <dt className="text-xs font-semibold text-slate-900">{label}</dt>
      <dd className="mt-1 break-words text-sm font-bold leading-5 text-slate-950">{value}</dd>
    </div>
  );
}

export function ReportsWebDocumentPreview({
  report,
  activeScopeLabel,
  periodDisplayLabel,
  coverageRangeLabel,
  isTruncated,
  hasPartialSources = false,
  isSelectionValid = true,
  modulesLabel,
  dataStatusLabel,
}: ReportsWebDocumentPreviewProps) {
  const actionCount = report.totals.actions;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 id="reports-summary-title" className="mt-1 text-xl font-bold tracking-tight cmm-text-primary">
            Résumé du rapport
          </h3>
          <p className="mt-1 text-sm leading-5 cmm-text-secondary">
            Vérifiez la sélection et les données avant de choisir un export.
          </p>
        </div>
        <CmmButton asChild tone="secondary" size="md" className="max-w-full">
          <a href="/reports/report-page-type-synthetic.v1.svg" target="_blank" rel="noopener noreferrer" aria-describedby="cmm-new-tab-hint">
            Voir la première page
          </a>
        </CmmButton>
      </div>

      <div aria-live="polite" className="rounded-xl border border-rose-200 bg-rose-50 p-4">
        <p className="cmm-text-caption font-semibold text-rose-900">Actions incluses</p>
        <p className="mt-1 text-3xl font-bold tabular-nums text-rose-950">{isSelectionValid ? `${actionCount} ${actionCount === 1 ? "action" : "actions"}` : "Non disponible"}</p>
        <p className="mt-1 cmm-text-small text-rose-900">{!isSelectionValid ? "Vérifiez les paramètres ou attendez le chargement." : actionCount === 0 ? "Aucune action dans la sélection courante. Les indicateurs sans mesure restent non renseignés." : "Le serveur vérifie à nouveau l’admissibilité des actions à la génération."}</p>
      </div>
      <dl className="grid gap-3 sm:grid-cols-2">
        <SummaryValue label="Périmètre actif" value={activeScopeLabel} />
        <SummaryValue label="Période" value={periodDisplayLabel} />
        <SummaryValue
          label="Couverture du chargement"
          value={!isSelectionValid ? "Indisponible" : isTruncated || hasPartialSources ? "Couverture partielle" : "Aucune limite de chargement signalée"}
        />
        <SummaryValue label="Plage réelle" value={isSelectionValid ? coverageRangeLabel : "Indisponible"} />
        <SummaryValue label="Modules inclus" value={modulesLabel} />
        <SummaryValue label="État des données" value={isSelectionValid && actionCount === 0 && !isTruncated && !hasPartialSources ? "Sélection vide" : dataStatusLabel} />
      </dl>
      <p className="text-xs leading-5 cmm-text-secondary">
        Exemple synthétique commun, sans données personnelles et sans génération par utilisateur. Il ne prédit pas le rendu du rapport.
      </p>
    </div>
  );
}
