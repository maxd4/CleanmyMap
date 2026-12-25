"use client";

import { CmmCard } from "@/components/ui/cmm-card";

import type { ModuleState, DetailLevelId, ReportPdfTheme, SelectedPeriodId, ReportAdvancedFilters } from "./reports-web-document.shared";
import type { ReportActionChoice } from "@/lib/reports/report-action-choices";
import {
  ReportsModuleControls,
  ReportsOptionControls,
  ReportsPeriodControls,
  ReportsSelectionControls,
  ReportsScopeControls,
  type ScopeOptions,
} from "./reports-web-document-preparation-sections";

export type ReportsWebDocumentPreparationProps = {
  period: SelectedPeriodId;
  onPeriodChange: (period: SelectedPeriodId) => void;
  detailLevel: DetailLevelId;
  onDetailLevelChange: (detailLevel: DetailLevelId) => void;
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
  modules: ModuleState;
  onModuleToggle: (key: keyof ModuleState) => void;
  advancedFilters: ReportAdvancedFilters;
  onAdvancedFiltersChange: (filters: ReportAdvancedFilters) => void;
  resumeNotice?: string[];
  actionMediaAvailability?: "available" | "unavailable";
  advancedFiltersOpen?: boolean;
  onAdvancedFiltersToggle?: () => void;
};

export function ReportsWebDocumentPreparation({
  period,
  onPeriodChange,
  detailLevel,
  onDetailLevelChange,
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
  modules,
  onModuleToggle,
  resumeNotice,
}: ReportsWebDocumentPreparationProps) {
  return (
    <section aria-labelledby="reports-configuration-title" className="min-w-0">
      <CmmCard tone="family" className="space-y-5">
      <div><p className="cmm-text-caption font-semibold cmm-text-danger">Étape 1 · Sélection</p><h3 id="reports-configuration-title" className="mt-1 text-xl font-bold tracking-tight cmm-text-primary">Configuration</h3><p className="mt-1 text-sm leading-5 cmm-text-secondary">Période, périmètre et modules du rapport.</p></div>
      <div className="mt-5 space-y-5">
        {resumeNotice && resumeNotice.length > 0 ? <div data-testid="reports-resume-notice" role="status" className="space-y-1 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm leading-6 text-amber-950"><p className="font-black">Configuration reprise</p>{resumeNotice.map((line) => <p key={line}>{line}</p>)}</div> : null}
        <ReportsSelectionControls mode={selectionMode} onModeChange={onSelectionModeChange} actionId={selectedActionId} onActionChange={onSelectedActionChange} actions={actionChoices} actionAvailability={actionChoicesAvailability} periodAvailability={actionCorpusAvailability} />
        {selectionMode === "period" ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <ReportsScopeControls selectedScopeValue={selectedScopeValue} scopeOptions={scopeOptions} onScopeChange={onScopeChange} />
            <ReportsPeriodControls period={period} onPeriodChange={onPeriodChange} customRange={customRange} onCustomRangeChange={onCustomRangeChange} />
          </div>
        ) : singleAction ? <ReportsScopeControls selectedScopeValue="single_action" scopeOptions={scopeOptions} onScopeChange={onScopeChange} singleAction={singleAction} /> : null}
        <div className="space-y-4 border-t border-slate-200 pt-4">
          <div><h4 className="font-bold cmm-text-primary">Composition du document</h4><p className="cmm-text-small cmm-text-secondary">Le niveau et le thème modifient la restitution, pas les actions retenues.</p></div>
          <div className="grid gap-4 sm:grid-cols-2"><ReportsOptionControls detailLevel={detailLevel} onDetailLevelChange={onDetailLevelChange} theme={theme} onThemeChange={onThemeChange} /></div>
          <ReportsModuleControls modules={modules} onModuleToggle={onModuleToggle} />
        </div>
      </div>
      </CmmCard>
    </section>
  );
}
