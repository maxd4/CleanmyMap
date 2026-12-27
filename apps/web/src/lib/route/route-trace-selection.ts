import type { RouteTopology } from "./route-contract";
import type { PlannedRouteStop, RoutePlannerResult } from "./route-planner";
import type { RouteEventSignalContext } from "./route-event-pressure";
import type { ParisPressureAtPoint } from "@/lib/geo/paris-pressure-lookup";
import { buildCleanupWorkload } from "./route-cleanup-workload";
import type { RouteObservedEnrichmentMetrics } from "./route-observed-enrichment";
import type { RoutePartitionAssignmentAudit } from "./route-group-partition";
import type { RouteTraceSelectedStop } from "./route-trace";

export const EMPTY_EVENT_SIGNAL_CONTEXT: RouteEventSignalContext = {
  candidatePressureById: new Map(),
  completedEventsConsidered: 0,
  geolocatedCompletedEvents: 0,
  eventsWithoutCoordinates: 0,
  futureEventSignals: [],
  sourceAvailable: true,
  warnings: [],
};

type RoutePlannerSelectionEvidence = NonNullable<
  NonNullable<RoutePlannerResult["audit"]>["selections"]
>[number];

function selectionValue<T>(
  selected: T | null | undefined,
  fallback: T | null | undefined,
  useFallback: boolean,
): T | null {
  if (selected !== null && selected !== undefined) return selected;
  return useFallback ? (fallback ?? null) : null;
}

function buildSelectionCriteria(
  selection: RoutePlannerSelectionEvidence | undefined,
  routeTopology: RouteTopology,
): RouteTraceSelectedStop["criteriaUsed"] {
  if (!selection) return [];
  return [
    "priority_score",
    "incremental_travel_cost",
    routeTopology === "loop" ? "return_travel_cost" : "arrival_travel_cost",
  ];
}

function buildSelectionScoreDetails(
  selection: RoutePlannerSelectionEvidence | undefined,
  plannerCandidate: PlannedRouteStop["candidate"] | undefined,
) {
  return {
    normalizedScoreComponents: {
      priority: selection?.normalizedPriority ?? null,
      travel: selection?.normalizedTravel ?? null,
    },
    combinedScore: selection?.combinedScore ?? null,
    ...(plannerCandidate
      ? {
          pollutionPriority:
            selection?.pollutionPriority ??
            plannerCandidate.pollutionPriority ??
            plannerCandidate.score,
        }
      : {}),
  };
}

function buildIncrementalSelectionDetails(
  stop: PlannedRouteStop,
  selection: RoutePlannerSelectionEvidence | undefined,
  hasPlannerSelection: boolean,
) {
  return {
    incrementalDistanceKm: selectionValue(
      selection?.incrementalDistanceKm,
      stop.incrementalDistanceKm,
      hasPlannerSelection,
    ),
    incrementalTravelMinutes: selectionValue(
      selection?.incrementalTravelMinutes,
      stop.incrementalTravelMinutes,
      hasPlannerSelection,
    ),
    cumulativeTravelMinutes: selectionValue(
      selection?.cumulativeTravelMinutes,
      stop.cumulativeTravelMinutes,
      hasPlannerSelection,
    ),
  };
}

function buildReturnSelectionDetails(
  stop: PlannedRouteStop,
  selection: RoutePlannerSelectionEvidence | undefined,
  hasPlannerSelection: boolean,
) {
  return {
    returnDistanceKm: selectionValue(
      selection?.returnDistanceKm,
      stop.returnDistanceKm,
      hasPlannerSelection,
    ),
    returnTravelMinutes: selectionValue(
      selection?.returnTravelMinutes,
      stop.returnTravelMinutes,
      hasPlannerSelection,
    ),
    loopDistanceKm: selectionValue(
      selection?.loopDistanceKm,
      stop.loopDistanceKm,
      hasPlannerSelection,
    ),
    loopTravelMinutes: selectionValue(
      selection?.loopTravelMinutes,
      stop.loopTravelMinutes,
      hasPlannerSelection,
    ),
  };
}

function buildBudgetSelectionDetails(
  selection: RoutePlannerSelectionEvidence | undefined,
) {
  return {
    loopOperationalMinutes: selection?.loopOperationalMinutes ?? null,
    operationalBudget: selection?.operationalBudget ?? null,
    budgetAfterReturnMinutes: selection?.budgetAfterReturnMinutes ?? null,
    budgetBeforeMinutes: selection?.budgetBeforeMinutes ?? null,
    budgetAfterMinutes: selection?.budgetAfterMinutes ?? null,
  };
}

function buildSelectionDetails(
  stop: PlannedRouteStop,
  selection: RoutePlannerSelectionEvidence | undefined,
  routeTopology: RouteTopology,
  selectionSource: RouteTraceSelectedStop["selectionSource"],
) {
  const hasPlannerSelection = selectionSource === "planner_selection";
  const plannerCandidate = hasPlannerSelection ? stop.candidate : undefined;
  return {
    selectionSource,
    criteriaUsed: buildSelectionCriteria(selection, routeTopology),
    ...buildSelectionScoreDetails(selection, plannerCandidate),
    volunteerAdditionality: selectionValue(
      selection?.volunteerAdditionality,
      plannerCandidate?.volunteerAdditionality,
      hasPlannerSelection,
    ),
    finalPlannerContribution: selectionValue(
      selection?.finalPlannerContribution,
      plannerCandidate?.finalPlannerContribution,
      hasPlannerSelection,
    ),
    ...buildIncrementalSelectionDetails(stop, selection, hasPlannerSelection),
    ...buildReturnSelectionDetails(stop, selection, hasPlannerSelection),
    ...buildBudgetSelectionDetails(selection),
    reason:
      selectionValue(
        selection?.selectionReason,
        plannerCandidate?.reason ?? "Ajouté par enrichissement observé validé.",
        true,
      ) ?? "Ajouté par enrichissement observé validé.",
  };
}

function buildEventCandidateDetails(
  stop: PlannedRouteStop,
  eventSignalContext: RouteEventSignalContext,
): Pick<
  RouteTraceSelectedStop,
  "eventContributions" | "eventScoreContribution"
> {
  const pressure = eventSignalContext.candidatePressureById.get(
    stop.candidate.id,
  );
  const eventScoreContribution = (
    stop.candidate as { eventScoreContribution?: unknown }
  ).eventScoreContribution;
  return {
    eventContributions: pressure?.contributions ?? [],
    eventScoreContribution:
      typeof eventScoreContribution === "number"
        ? eventScoreContribution
        : (pressure?.scoreBoost ?? 0),
  };
}

function selectionForStop(
  stop: PlannedRouteStop,
  step: number,
  plannerResult: RoutePlannerResult,
  eventSignalContext: RouteEventSignalContext,
  routeTopology: RouteTopology,
  observedEnrichment?: RouteObservedEnrichmentMetrics,
  partitionAssignments?: ReadonlyMap<string, RoutePartitionAssignmentAudit>,
): RouteTraceSelectedStop {
  const selection = plannerResult.audit?.selections.find(
    (item) => item.candidateId === stop.candidate.id,
  );
  const enrichmentEvaluation = observedEnrichment?.evaluations.find(
    (evaluation) =>
      evaluation.candidateId === stop.candidate.id && evaluation.accepted,
  );
  const partitionAssignment = partitionAssignments?.get(stop.candidate.id);
  const selectionSource =
    selection || partitionAssignment
      ? ("planner_selection" as const)
      : ("observed_enrichment" as const);
  if (
    !selection &&
    !partitionAssignment &&
    (!enrichmentEvaluation || stop.candidate.family !== "observed")
  ) {
    throw new Error(
      `Route planner did not provide selection evidence for ${stop.candidate.id}`,
    );
  }
  return {
    step,
    id: stop.candidate.id,
    ...buildSelectionDetails(stop, selection, routeTopology, selectionSource),
    ...(partitionAssignment ? { partitionAssignment } : {}),
    ...(enrichmentEvaluation ? { enrichmentEvaluation } : {}),
    volunteerAdditionalityConfidence:
      stop.candidate.volunteerAdditionalityConfidence ?? null,
    additionalityWeight: stop.candidate.additionalityWeight ?? 0,
    additionality: stop.candidate.additionality,
    ...buildEventCandidateDetails(stop, eventSignalContext),
    parisPressure:
      (stop.candidate as { parisPressure?: ParisPressureAtPoint | null })
        .parisPressure ?? null,
    targetFamily: stop.candidate.evidence?.family,
    evidence: stop.candidate.evidence,
    cleanupWorkload: buildCleanupWorkload(stop.candidate),
  };
}

export function buildRouteTraceSelectedStops(input: {
  plannerResult: RoutePlannerResult;
  selectedStops: PlannedRouteStop[];
  eventSignalContext?: RouteEventSignalContext;
  routeTopology: RouteTopology;
  observedEnrichment?: RouteObservedEnrichmentMetrics;
  partitionAssignments?: ReadonlyMap<string, RoutePartitionAssignmentAudit>;
}): RouteTraceSelectedStop[] {
  return input.selectedStops.map((stop, index) =>
    selectionForStop(
      stop,
      index + 1,
      input.plannerResult,
      input.eventSignalContext ?? EMPTY_EVENT_SIGNAL_CONTEXT,
      input.routeTopology,
      input.observedEnrichment,
      input.partitionAssignments,
    ),
  );
}
