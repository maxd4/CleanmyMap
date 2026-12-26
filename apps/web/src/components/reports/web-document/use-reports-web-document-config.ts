"use client";

import { useMemo, useState } from "react";
import { useReportsWebDocumentModel } from "./use-reports-web-document-model";
import {
  DEFAULT_REPORT_DETAIL_LEVEL,
  DEFAULT_REPORT_MODULES,
  DEFAULT_REPORT_PDF_THEME,
  REPORT_ADVANCED_FILTER_DEFAULTS,
  buildCoverageRangeLabel,
  buildScopeSelectValue,
  parseScopeSelectValue,
  type DetailLevelId,
  type ModuleState,
  type ReportAdvancedFilters,
  type ReportPdfTheme,
  type SelectedPeriodId,
} from "./reports-web-document.shared";
import { buildReportDataAvailabilityNotices } from "@/lib/reports/data-availability";
import { IMPACT_PROXY_CONFIG } from "@/lib/gamification/progression/impact-proxy-config";
import {
  getReportGenerationPeriodTimeZone,
  filterReportGenerationContracts,
  isValidReportGenerationPeriodSelection,
  type ReportGenerationPeriodSelection,
} from "@/lib/reports/generation-period";
import type { ReportScopeKind } from "@/lib/reports/scope";
import { buildPdfData, buildReportTitle } from "./reports-web-document.shared";
import {
  buildResumeNoticeLines,
  resolveResumedPeriod,
} from "./reports-web-document-config";
import type { ReportsWebDocumentProps } from "./reports-web-document.types";
import { buildReportActionChoices, isEligibleReportActionContract } from "@/lib/reports/report-action-choices";
import { buildReportDepartmentOptions, DEFAULT_REPORT_SELECTION, filterContractsByReportSelection, type ReportSelection } from "@/lib/reports/report-selection";
import {
  resolveReportAiPresentation,
  type ReportAiLocale,
  type ReportAiPresentationMode,
} from "@/lib/reports/report-ai-presentation";

export function useReportsWebDocumentConfig(props: ReportsWebDocumentProps) {
  const {
    contracts,
    isTruncated = false,
    sourceHealth,
    communityEvents,
    communityEventsAvailability,
    dailyExportAvailability: initialDailyExportAvailability = "unavailable",
    actionMediaReadyCountByActionId = {},
    actionMediaAvailability = "available",
    resumeConfig,
    resumeStatus,
    singleAction,
    actionParticipation = { availability: "unavailable", actionIds: [] },
    actionRegistrations = { availability: "unavailable", actionIds: [] },
    actionCorpusAvailability = "available",
  } = props;
  const [showPreview, setShowPreview] = useState(false);
  const [historyWarning, setHistoryWarning] = useState<string | null>(null);
  const [resumeScopeSelectionDone, setResumeScopeSelectionDone] = useState(false);
  const [dailyExportAvailability, setDailyExportAvailability] = useState(initialDailyExportAvailability);
  const [selectionMode, setSelectionMode] = useState<"action" | "period">(
    singleAction || resumeConfig?.scope?.kind === "single_action" ? "action" : "period",
  );
  const [selectedActionId, setSelectedActionId] = useState(
    singleAction?.actionId ?? (resumeConfig?.scope?.kind === "single_action" ? resumeConfig.scope.value : ""),
  );
  const [period, setPeriod] = useState<SelectedPeriodId>(resolveResumedPeriod(resumeConfig));
  const [customRange, setCustomRange] = useState({ from: resumeConfig?.period.from ?? "", to: resumeConfig?.period.to ?? "" });
  const [detailLevel, setDetailLevel] = useState<DetailLevelId>(resumeConfig?.detailLevel ?? DEFAULT_REPORT_DETAIL_LEVEL);
  const [reportTheme, setReportTheme] = useState<ReportPdfTheme>(resumeConfig?.theme ?? DEFAULT_REPORT_PDF_THEME);
  const [presentationMode, setPresentationMode] = useState<ReportAiPresentationMode>(() =>
    resolveReportAiPresentation({ legacyDetailLevel: resumeConfig?.detailLevel, legacyTheme: resumeConfig?.theme }).mode,
  );
  const [presentationLocale, setPresentationLocale] = useState<ReportAiLocale>("fr");
  const aiPresentation = {
    mode: presentationMode,
    style: reportTheme === "scientific" ? "monochrome" as const : "colorful" as const,
    locale: presentationLocale,
  };
  const [modules, setModules] = useState<ModuleState>(resumeConfig?.modules ?? DEFAULT_REPORT_MODULES);
  const [advancedFilters, setAdvancedFilters] = useState<ReportAdvancedFilters>(resumeConfig?.filters ?? REPORT_ADVANCED_FILTER_DEFAULTS);
  const [selection, setSelection] = useState<ReportSelection>(resumeConfig?.selection ?? DEFAULT_REPORT_SELECTION);
  const [advancedFiltersOpen, setAdvancedFiltersOpen] = useState(false);
  const reportNow = useMemo(() => new Date(), []);
  const periodSelection = useMemo<ReportGenerationPeriodSelection>(
    () => period === "custom_range" || period === "custom_range_v2" ? { id: period, from: customRange.from, to: customRange.to } : { id: period },
    [customRange.from, customRange.to, period],
  );
  const periodSelectionValid = isValidReportGenerationPeriodSelection(periodSelection);
  const actionChoices = useMemo(
    () => buildReportActionChoices(contracts, new Set(actionParticipation.actionIds)),
    [actionParticipation.actionIds, contracts],
  );
  const selectedActionChoice = selectionMode === "action"
    ? actionChoices.find((choice) => choice.actionId === selectedActionId)
    : undefined;
  const activeSingleAction = selectedActionChoice
    ? { actionId: selectedActionChoice.actionId, scopeLabel: selectedActionChoice.label }
    : singleAction && selectionMode === "action" && selectedActionId === singleAction.actionId
      ? singleAction
      : undefined;
  const selectionValid = selectionMode === "action"
    ? actionCorpusAvailability === "available" && actionParticipation.availability === "available" && Boolean(activeSingleAction)
    : actionCorpusAvailability === "available" && periodSelectionValid && (!selection.who.confirmedRegistrationsOnly || actionRegistrations.availability === "available");
  const initialScope = resumeConfig?.scope && resumeConfig.scope.kind !== "single_action"
    ? { kind: resumeConfig.scope.kind as ReportScopeKind, value: resumeConfig.scope.value }
    : undefined;
  const filteredContracts = useMemo(
    () => selectionMode === "action"
      ? contracts.filter((contract) => isEligibleReportActionContract(contract) && contract.id === selectedActionId)
      : filterContractsByReportSelection(
          filterReportGenerationContracts(contracts.filter(isEligibleReportActionContract), periodSelection, reportNow),
          selection,
          new Set(actionRegistrations.actionIds),
        ),
    [actionRegistrations.actionIds, contracts, periodSelection, reportNow, selectedActionId, selection, selectionMode],
  );
  const departmentOptions = useMemo(() => buildReportDepartmentOptions(contracts.filter(isEligibleReportActionContract)), [contracts]);
  const model = useReportsWebDocumentModel({
    initialContracts: filteredContracts,
    initialIsTruncated: isTruncated,
    initialSourceHealth: sourceHealth,
    initialCommunityEvents: communityEvents,
    initialCommunityEventsAvailability: communityEventsAvailability,
    initialPeriod: periodSelection,
    initialNow: reportNow,
    initialScopeContracts: contracts,
    initialScope,
    advancedFilters,
    actionMediaReadyCountByActionId,
    actionMediaAvailability,
  });
  const coverageRangeLabel = useMemo(
    () => buildCoverageRangeLabel(model.filteredContracts ?? filteredContracts),
    [filteredContracts, model.filteredContracts],
  );
  const selectionCount = model.filteredContracts?.length ?? filteredContracts.length;
  const selectionCountExact = !isTruncated && !sourceHealth?.partial && !(sourceHealth?.failedSources.length) &&
    (!selection.who.confirmedRegistrationsOnly || actionRegistrations.availability === "available");
  const resumedScopeIsAvailable = resumeConfig?.scope
    ? resumeConfig.scope.kind === "single_action"
      ? Boolean(singleAction)
      : resumeConfig.scope.kind === "global" || (resumeConfig.scope.kind === "association" && model.scopeOptions.associations.some((option) => option.value === resumeConfig.scope?.value))
    : false;
  const scopeNeedsNewSelection = Boolean(resumeStatus || (resumeConfig && (!resumeConfig.scope || !resumedScopeIsAvailable))) && !resumeScopeSelectionDone;
  const resumeNoticeLines = buildResumeNoticeLines({ resumeConfig, resumeStatus, scopeNeedsNewSelection });
  const dataAvailabilityNotices = buildReportDataAvailabilityNotices(model.dataAvailability);
  const report = model.report;
  const activeScopeLabel = activeSingleAction?.scopeLabel ?? model.activeScopeLabel;
  const wasteKnown = report.totals.knownWasteActions === undefined || report.totals.knownWasteActions > 0;
  const volunteersKnown = (report.totals.volunteersKnownActions ?? 0) > 0;
  const surfaceProxy = wasteKnown && volunteersKnown
    ? report.totals.kg * IMPACT_PROXY_CONFIG.factors.surfaceM2PerWasteKg + report.totals.hours * 60 * IMPACT_PROXY_CONFIG.factors.surfaceM2PerVolunteerMinute
    : null;
  const selectedScopeValue = activeSingleAction ? "single_action" : scopeNeedsNewSelection ? "" : buildScopeSelectValue(model.scopeKind, model.scopeValue);
  const defaultTitle = buildReportTitle(activeScopeLabel, detailLevel);
  const activeSingleActionId = activeSingleAction?.actionId;
  const pdfData = useMemo(
    () => buildPdfData({
      reportTitle: defaultTitle,
      scopeLabel: activeScopeLabel,
      period: activeSingleActionId ? "full_history" : period,
      periodRange: !activeSingleActionId && (period === "custom_range" || period === "custom_range_v2") && periodSelectionValid ? { from: customRange.from, to: customRange.to, timeZone: getReportGenerationPeriodTimeZone(period) } : undefined,
      detailLevel,
      modules,
      model,
      surfaceProxy,
      generatedAt: reportNow.toISOString(),
    }),
    [activeScopeLabel, activeSingleActionId, customRange.from, customRange.to, defaultTitle, detailLevel, model, modules, period, periodSelectionValid, reportNow, surfaceProxy],
  );
  function handleScopeChange(value: string): void {
    const next = parseScopeSelectValue(value);
    model.setScopeKind(next.kind);
    model.setScopeValue(next.value);
    setResumeScopeSelectionDone(true);
  }
  function toggleModule(key: keyof ModuleState): void {
    setModules((current) => ({ ...current, [key]: !current[key] }));
  }
  return {
    model, report, period, setPeriod, selectionMode, setSelectionMode, selectedActionId, setSelectedActionId,
    actionChoices, actionChoicesAvailability: actionCorpusAvailability === "available" ? actionParticipation.availability : "unavailable",
    actionRegistrationsAvailability: actionCorpusAvailability === "available" ? actionRegistrations.availability : "unavailable",
    selection, setSelection, departmentOptions,
    selectionCount, selectionCountExact,
    actionCorpusAvailability, customRange, setCustomRange, detailLevel, setDetailLevel,
    selectionValid, reportTheme, setReportTheme, presentationMode, setPresentationMode, presentationLocale, setPresentationLocale, aiPresentation, modules, advancedFilters, setAdvancedFilters, advancedFiltersOpen,
    setAdvancedFiltersOpen, reportNow, periodSelection, periodSelectionValid, scopeNeedsNewSelection,
    resumeNoticeLines, dataAvailabilityNotices, activeScopeLabel, coverageRangeLabel, selectedScopeValue,
    defaultTitle, pdfData, showPreview, setShowPreview, historyWarning, setHistoryWarning,
    dailyExportAvailability, setDailyExportAvailability, toggleModule, handleScopeChange,
    singleAction: activeSingleAction,
  };
}
