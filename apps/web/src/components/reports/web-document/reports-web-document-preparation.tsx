"use client";

import { CmmCard } from "@/components/ui/cmm-card";

import type { ModuleState, ReportPdfTheme, SelectedPeriodId, ReportAdvancedFilters } from "./reports-web-document.shared";
import type { ReportActionChoice } from "@/lib/reports/report-action-choices";
import type { ReportSelection } from "@/lib/reports/report-selection";
import type { ReportAiLocale, ReportAiPresentationMode } from "@/lib/reports/report-ai-presentation";
import {
  ReportsModuleControls,
  ReportsOptionControls,
  ReportsPeriodControls,
  ReportsSelectionControls,
  ReportsScopeControls,
  ReportsWhoWhereControls,
  type ScopeOptions,
} from "./reports-web-document-preparation-sections";

export type ReportsWebDocumentPreparationProps = {
  period: SelectedPeriodId;
  onPeriodChange: (period: SelectedPeriodId) => void;
  presentationMode?: ReportAiPresentationMode;
  onPresentationModeChange?: (mode: ReportAiPresentationMode) => void;
  presentationLocale?: ReportAiLocale;
  onPresentationLocaleChange?: (locale: ReportAiLocale) => void;
  theme: ReportPdfTheme;
  onThemeChange: (theme: ReportPdfTheme) => void;
  customRange?: { from: string; to: string };
  onCustomRangeChange?: (range: { from: string; to: string }) => void;
  selectedScopeValue: string;
  scopeOptions: ScopeOptions;
  onScopeChange: (value: string) => void;
  singleAction?: { actionId: string; scopeLabel: string };
  selectionMode?: "action" | "period";
  onSelectionModeChange?: (mode: "action" | "period") => void;
  selectedActionId?: string;
  onSelectedActionChange?: (actionId: string) => void;
  actionChoices?: ReportActionChoice[];
  actionChoicesAvailability?: "available" | "unavailable";
  actionCorpusAvailability?: "available" | "unavailable";
  actionRegistrationsAvailability?: "available" | "unavailable";
  reportSelection?: ReportSelection;
  onReportSelectionChange?: (selection: ReportSelection) => void;
  departmentOptions?: Array<{ code: string; name: string; count: number }>;
  selectionCount?: number;
  selectionCountExact?: boolean;
  advancedFilters: ReportAdvancedFilters;
  onAdvancedFiltersChange: (filters: ReportAdvancedFilters) => void;
  modules: ModuleState;
  onModuleToggle: (key: keyof ModuleState) => void;
  resumeNotice?: string[];
  actionMediaAvailability?: "available" | "unavailable";
  advancedFiltersOpen?: boolean;
  onAdvancedFiltersToggle?: () => void;
};

export function ReportsWebDocumentPreparation({
  period,
  onPeriodChange,
  presentationMode = "default",
  onPresentationModeChange = () => undefined,
  presentationLocale = "fr",
  onPresentationLocaleChange = () => undefined,
  theme,
  onThemeChange,
  customRange = { from: "", to: "" },
  onCustomRangeChange = () => undefined,
  selectedScopeValue,
  scopeOptions,
  onScopeChange,
  singleAction,
  selectionMode = singleAction ? "action" : "period",
  onSelectionModeChange = () => undefined,
  selectedActionId = "",
  onSelectedActionChange = () => undefined,
  actionChoices = [],
  actionChoicesAvailability = "unavailable",
  actionCorpusAvailability = "available",
  actionRegistrationsAvailability = "unavailable",
  reportSelection,
  onReportSelectionChange = () => undefined,
  departmentOptions = [],
  selectionCount = 0,
  selectionCountExact = false,
  advancedFilters,
  onAdvancedFiltersChange,
  modules,
  onModuleToggle,
  resumeNotice,
}: ReportsWebDocumentPreparationProps) {
  return (
    <section aria-labelledby="reports-configuration-title" className="min-w-0">
      <CmmCard tone="family" className="space-y-5">
      <div><h3 id="reports-configuration-title" className="text-xl font-bold tracking-tight cmm-text-primary">Configuration</h3><p className="mt-1 text-sm leading-5 cmm-text-secondary">Période, périmètre et modules du rapport.</p></div>
      <div className="mt-5 space-y-5">
        {resumeNotice && resumeNotice.length > 0 ? <div data-testid="reports-resume-notice" role="status" className="space-y-1 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-950"><p className="font-black">Configuration reprise</p>{resumeNotice.map((line) => <p key={line}>{line}</p>)}</div> : null}
        <ReportsSelectionControls mode={selectionMode} onModeChange={onSelectionModeChange} actionId={selectedActionId} onActionChange={onSelectedActionChange} actions={actionChoices} actionAvailability={actionChoicesAvailability} periodAvailability={actionCorpusAvailability} />
        {selectionMode === "period" ? (
          <div className="grid gap-4 sm:grid-cols-2">
            {reportSelection ? <ReportsWhoWhereControls selection={reportSelection} onSelectionChange={onReportSelectionChange} registrationsAvailability={actionRegistrationsAvailability} departments={departmentOptions} selectedAssociation={selectedScopeValue.startsWith("association:") ? selectedScopeValue : "global"} associations={scopeOptions.associations} onAssociationChange={onScopeChange} /> : null}
            <ReportsPeriodControls period={period} onPeriodChange={onPeriodChange} customRange={customRange} onCustomRangeChange={onCustomRangeChange} />
          </div>
        ) : singleAction ? <ReportsScopeControls selectedScopeValue="single_action" scopeOptions={scopeOptions} onScopeChange={onScopeChange} singleAction={singleAction} /> : null}
        {selectionMode === "period" ? <p role="status" className="text-xs leading-5 cmm-text-secondary">{selectionCountExact ? `${selectionCount} action${selectionCount === 1 ? "" : "s"} dans la sélection actuelle.` : "Le nombre exact d’actions n’est pas disponible pour cette sélection."}</p> : null}
        <div className="space-y-4 border-t border-slate-200 pt-4">
          <div><h4 className="font-bold cmm-text-primary">Quoi ? · Contenu et indicateurs</h4><p className="cmm-text-small cmm-text-secondary">Choisissez une catégorie de déchets et les modules déjà pris en charge.</p></div>
          <label htmlFor="reports-waste-category" className="block text-xs font-semibold cmm-text-secondary">Catégorie de déchets</label>
          <select id="reports-waste-category" value={advancedFilters.wasteCategory} onChange={(event) => onAdvancedFiltersChange({ ...advancedFilters, wasteCategory: event.target.value as ReportAdvancedFilters["wasteCategory"] })} className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm">
            <option value="any">Toutes les catégories</option><option value="recyclables">Recyclables</option><option value="glass">Verre</option><option value="household">Déchets ménagers</option><option value="other">Autres</option>
          </select>
          <div className="grid gap-4 sm:grid-cols-2"><ReportsOptionControls mode={presentationMode} onModeChange={onPresentationModeChange} theme={theme} onThemeChange={onThemeChange} locale={presentationLocale} onLocaleChange={onPresentationLocaleChange} /></div>
          <ReportsModuleControls modules={modules} onModuleToggle={onModuleToggle} />
        </div>
      </div>
      </CmmCard>
    </section>
  );
}
