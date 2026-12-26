import type { ActionDataContract } from "@/lib/actions/data-contract";
import {
  filterReportCommunityEventsByPeriod,
  filterReportGenerationContracts,
  isValidReportGenerationPeriodSelection,
  type ReportGenerationPeriodSelection,
} from "@/lib/reports/generation-period";
import { loadReportsGenerationData } from "@/lib/reports/page-data";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { loadConfirmedReportRegistrationActionIds } from "@/lib/reports/report-action-registration";
import {
  buildReportScopeOptions,
  filterActionContractsByScope,
  filterCommunityEventsByScope,
  InvalidReportScopeError,
  normalizeReportScope,
  type ReportScope,
} from "@/lib/reports/scope";
import {
  filterActionContractsByAdvancedFilters,
  normalizeReportAdvancedFilters,
  type ReportAdvancedFilters,
} from "@/lib/reports/report-advanced-filters";
import type { MultiActionReportRequest } from "@/lib/reports/multi-action-report";
import { buildReportDepartmentOptions, DEFAULT_REPORT_SELECTION, filterContractsByReportSelection, normalizeReportSelection } from "@/lib/reports/report-selection";
import { isEligibleReportActionContract } from "@/lib/reports/report-action-choices";
import {
  MultiActionReportEmptyError,
  MultiActionReportPeriodInvalidError,
  MultiActionReportScopeUnavailableError,
  MultiActionReportSourceUnavailableError,
} from "@/lib/reports/multi-action-report-errors";

type GenerationData = Awaited<ReturnType<typeof loadReportsGenerationData>>;

export type MultiActionReportSelection = {
  generationData: GenerationData;
  scope: ReportScope;
  scopeOptions: ReturnType<typeof buildReportScopeOptions>;
  filters: ReportAdvancedFilters;
  selection: ReturnType<typeof normalizeReportSelection>;
  period: ReportGenerationPeriodSelection;
  filteredContracts: ActionDataContract[];
  scopedEvents: GenerationData["communityEvents"];
};

function hasScopeValue(
  scope: ReportScope,
  options: ReturnType<typeof buildReportScopeOptions>,
): boolean {
  if (scope.kind === "global") return !scope.value;
  const values = options[
    scope.kind === "account"
      ? "accounts"
      : scope.kind === "association"
        ? "associations"
        : "arrondissements"
  ];
  return Boolean(scope.value && values.some((option) => option.value === scope.value));
}

function filterPeriodEvents(
  events: GenerationData["communityEvents"],
  period: ReportGenerationPeriodSelection,
  scope: ReportScope,
  now: Date,
) {
  return filterCommunityEventsByScope(
    filterReportCommunityEventsByPeriod(events, period, now),
    scope,
  );
}

export async function resolveMultiActionReportSelection(params: {
  request: MultiActionReportRequest;
  now: Date;
  readerUserId?: string;
}): Promise<MultiActionReportSelection> {
  if (!isValidReportGenerationPeriodSelection(params.request.period)) {
    throw new MultiActionReportPeriodInvalidError();
  }

  const generationData = await loadReportsGenerationData(params.readerUserId);
  if (generationData.isTruncated || generationData.sourceHealth.partial || generationData.sourceHealth.failedSources.includes("actions")) {
    throw new MultiActionReportSourceUnavailableError();
  }

  const canonicalContracts = generationData.contracts.filter(isEligibleReportActionContract);
  let scope: ReportScope;
  try {
    scope = normalizeReportScope(params.request.scope);
  } catch (error) {
    if (error instanceof InvalidReportScopeError) {
      throw new MultiActionReportScopeUnavailableError();
    }
    throw error;
  }

  const scopeOptions = buildReportScopeOptions(
    canonicalContracts.map((contract) => ({
      created_by_clerk_id: contract.createdByClerkId,
      actor_name: contract.metadata.actorName,
      association_name: contract.metadata.associationName,
      location_label: contract.location.label,
    })),
  );
  if (!hasScopeValue(scope, scopeOptions)) {
    throw new MultiActionReportScopeUnavailableError();
  }

  const periodContracts = filterReportGenerationContracts(canonicalContracts, params.request.period, params.now);
  const scopedContracts = filterActionContractsByScope(periodContracts, scope);
  const selection = normalizeReportSelection(params.request.selection ?? DEFAULT_REPORT_SELECTION);
  const departmentOptions = buildReportDepartmentOptions(canonicalContracts);
  if (selection.where.departmentCodes.some((code) => !departmentOptions.some((option) => option.code === code))) {
    throw new MultiActionReportScopeUnavailableError();
  }
  let confirmedRegistrationActionIds = new Set<string>();
  if (selection.who.confirmedRegistrationsOnly) {
    if (!params.readerUserId) throw new MultiActionReportSourceUnavailableError();
    confirmedRegistrationActionIds = await loadConfirmedReportRegistrationActionIds(getSupabaseServerClient(true), {
      userId: params.readerUserId,
      eligibleActionIds: canonicalContracts.map((contract) => contract.id),
    });
  }
  const selectedContracts = filterContractsByReportSelection(scopedContracts, selection, confirmedRegistrationActionIds);
  const filters = normalizeReportAdvancedFilters(params.request.filters);
  const filteredContracts = filterActionContractsByAdvancedFilters({
    contracts: selectedContracts,
    filters,
    now: params.now,
    actionMediaReadyCountByActionId: new Map(
      Object.entries(generationData.actionMediaReadyCountByActionId ?? {})
        .map(([id, count]) => [id, Number(count)] as const),
    ),
    actionMediaAvailability: generationData.actionMediaAvailability ?? "available",
  });
  if (filteredContracts.length === 0) {
    throw new MultiActionReportEmptyError();
  }

  return {
    generationData,
    scope,
    scopeOptions,
    filters,
    selection,
    period: params.request.period,
    filteredContracts,
    scopedEvents: filterPeriodEvents(generationData.communityEvents, params.request.period, scope, params.now),
  };
}
