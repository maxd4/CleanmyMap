import { toActionListItem, toActionMapItem } from "@/lib/actions/data-contract";
import { loadCachedReportCommunityEventsWithAvailability } from "@/lib/community/report-events";
import { aggregateMonthlyAnalytics } from "@/lib/pilotage/analytics-data-utils";
import { filterContractsToWindow } from "@/lib/pilotage/metrics";
import { loadPilotageOverview } from "@/lib/pilotage/overview";
import { REPORT_DATA_BUDGET } from "@/lib/reports/budget";
import { computeReportModel } from "@/lib/reports/report-model";
import { loadLandingSummary } from "@/lib/accueil/data";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { loadActionMediaReportReadiness } from "@/lib/actions/action-media/action-media-report";
import { loadConfirmedReportActionIds } from "@/lib/reports/report-action-participation";
import { loadConfirmedReportRegistrationActionIds } from "@/lib/reports/report-action-registration";
import type { EnvironmentalComparisonAssessment, EnvironmentalComparisonEvidence } from "@/lib/reports/environmental-comparability";
export { toReportsExportRow } from "./page-data-export";

export type ReportsSummaryKpi = {
  label: string;
  value: string;
  previousValue: string;
  deltaAbsolute: string;
  deltaPercent: string;
  interpretation: "positive" | "negative" | "neutral";
  environmentalComparison?: EnvironmentalComparisonAssessment;
  environmentalComparisonEvidence?: EnvironmentalComparisonEvidence;
};

export type ReportsPublicSummary = {
  visibleActions: number;
  distinctLocations: number;
  wasteKg: number;
  cigaretteButts: number;
  volunteers: number;
};

async function loadReportCommunityEventsWithAvailability(limit: number) {
  return loadCachedReportCommunityEventsWithAvailability(limit).catch(() => ({
    items: [],
    availability: "unavailable" as const,
  }));
}

export async function loadReportsPublicSummary(): Promise<ReportsPublicSummary | null> {
  const summary = await loadLandingSummary();
  if (!summary) {
    return null;
  }
  return {
    visibleActions: summary.activity.visibleActions,
    distinctLocations: summary.activity.distinctLocations,
    wasteKg: summary.counters.wasteKg,
    cigaretteButts: summary.counters.butts,
    volunteers: summary.counters.volunteers,
  };
}

export async function loadReportsAnalysisData(now = new Date()) {
  const [overview, communityEventsResult] = await Promise.all([
    loadPilotageOverview({
      periodDays: REPORT_DATA_BUDGET.pilotage.periodDays,
      limit: REPORT_DATA_BUDGET.pilotage.contractLimit,
    }),
    loadReportCommunityEventsWithAvailability(REPORT_DATA_BUDGET.communityEvents.limit),
  ]);
  const communityEvents = communityEventsResult.items;
  const activeContracts = filterContractsToWindow(overview.contracts, overview.periodDays, now);
  const historicalContracts = filterContractsToWindow(overview.contracts, 365, now);

  const actionListItems = activeContracts.map((contract) =>
    toActionListItem(contract),
  );
  const actionMapItems = activeContracts.map((contract) =>
    toActionMapItem(contract),
  );

  return {
    overview,
    communityEvents,
    communityEventsAvailability: communityEventsResult.availability,
    report: computeReportModel({
      allItems: actionListItems,
      approvedItems: actionListItems,
      mapItems: actionMapItems,
      events: communityEvents,
      moderationAvailability: "unavailable",
      now,
    }),
    monthlyData: aggregateMonthlyAnalytics(historicalContracts),
  };
}

export async function loadReportsGenerationData(readerUserId?: string) {
  const [contractsResult, communityEventsResult] = await Promise.all([
    import("@/lib/actions/unified-source/unified-source-cache").then(
      ({ fetchCachedUnifiedActionContracts }) =>
        fetchCachedUnifiedActionContracts({
          limit: null,
          status: "approved",
          floorDate: null,
          requireCoordinates: false,
          types: ["action"],
          requirePublicCompletedActions: true,
        }),
    ),
    loadReportCommunityEventsWithAvailability(REPORT_DATA_BUDGET.communityEvents.limit),
  ]);
  const communityEvents = communityEventsResult.items;
  const actionMediaReadiness = await Promise.resolve()
    .then(() => loadActionMediaReportReadiness(
      getSupabaseServerClient(true),
      contractsResult.items.map((contract) => contract.id),
      readerUserId,
    ))
    .catch(() => ({
      readyCountByActionId: new Map<string, number>(),
      availability: "unavailable" as const,
    }));
  const actionParticipation = readerUserId
    ? await Promise.resolve().then(async () => ({
        availability: "available" as const,
        actionIds: [...await loadConfirmedReportActionIds(getSupabaseServerClient(true), {
          userId: readerUserId,
          eligibleActionIds: contractsResult.items.map((contract) => contract.id),
        })],
      })).catch(() => ({ availability: "unavailable" as const, actionIds: [] as string[] }))
    : { availability: "unavailable" as const, actionIds: [] as string[] };
  const actionRegistrations = readerUserId
    ? await Promise.resolve().then(async () => ({
        availability: "available" as const,
        actionIds: [...await loadConfirmedReportRegistrationActionIds(getSupabaseServerClient(true), {
          userId: readerUserId,
          eligibleActionIds: contractsResult.items.map((contract) => contract.id),
        })],
      })).catch(() => ({ availability: "unavailable" as const, actionIds: [] as string[] }))
    : { availability: "unavailable" as const, actionIds: [] as string[] };
  const actionCorpusAvailability = !contractsResult.isTruncated && !contractsResult.sourceHealth.partial && !contractsResult.sourceHealth.failedSources.includes("actions")
    ? "available" as const
    : "unavailable" as const;

  return {
    contracts: contractsResult.items,
    isTruncated: contractsResult.isTruncated,
    sourceHealth: contractsResult.sourceHealth,
    communityEvents,
    communityEventsAvailability: communityEventsResult.availability,
    actionMediaReadyCountByActionId: Object.fromEntries(actionMediaReadiness.readyCountByActionId),
    actionMediaAvailability: actionMediaReadiness.availability,
    actionParticipation,
    actionRegistrations,
    actionCorpusAvailability,
  };
}

export function buildReportsSummaryKpis(
  overview: Awaited<ReturnType<typeof loadPilotageOverview>> | null,
): [ReportsSummaryKpi, ReportsSummaryKpi, ReportsSummaryKpi] {
  if (!overview) {
    return [
      {
        label: "Impact terrain",
        value: "n/a",
        previousValue: "n/a",
        deltaAbsolute: "n/a",
        deltaPercent: "n/a",
        interpretation: "neutral",
        environmentalComparison: { status: "unavailable", reasons: ["value_unavailable"] },
      },
      {
        label: "Mobilisation",
        value: "n/a",
        previousValue: "n/a",
        deltaAbsolute: "n/a",
        deltaPercent: "n/a",
        interpretation: "neutral",
      },
      {
        label: "Qualité data",
        value: "n/a",
        previousValue: "n/a",
        deltaAbsolute: "n/a",
        deltaPercent: "n/a",
        interpretation: "neutral",
      },
    ];
  }

  return overview.summary.kpis.map((kpi) => ({
    label: kpi.label,
    value: kpi.value,
    previousValue: kpi.previousValue,
    deltaAbsolute: kpi.deltaAbsolute ?? "",
    deltaPercent: kpi.deltaPercent ?? "",
    interpretation: kpi.interpretation ?? "neutral",
    ...(kpi.environmentalComparison ? { environmentalComparison: kpi.environmentalComparison } : {}),
    ...(kpi.environmentalComparisonEvidence ? { environmentalComparisonEvidence: kpi.environmentalComparisonEvidence } : {}),
  })) as [ReportsSummaryKpi, ReportsSummaryKpi, ReportsSummaryKpi];
}
