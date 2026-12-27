import {
  routeDistanceKm,
  travelMinutesForDistance,
  type RoutePlannerCandidate,
  type RoutePlannerOrigin,
} from "./route-planner";
import {
  balanceRange,
  clamp,
  compareRouteCandidateFamily,
  groupDistance,
  groupDuration,
  groupOperationalDuration,
  plannerValue,
  predictiveZoneId,
  round,
} from "./route-group-partition-helpers";
import { buildRouteCalibrationContext } from "./route-calibration";
import {
  buildRouteOperationalBudget,
  type RouteOperationalBudget,
} from "./route-operational-budget";
import { buildCleanupWorkload } from "./route-cleanup-workload";
import type {
  InternalGroup,
  RouteGroupPartitionInput,
  RoutePartitionAssignmentAudit,
} from "./route-group-partition";

const ROUTE_GROUP_SHARED_ORIGIN_RADIUS_KM = 0.35;
const ROUTE_GROUP_CORRIDOR_OVERLAP_RADIUS_KM = 0.35;

type CandidateAssignmentEvaluation = {
  candidate: RoutePlannerCandidate;
  incrementalDistanceKm: number;
  incrementalTravelMinutes: number;
  returnDistanceKm: number;
  returnTravelMinutes: number;
  loopDistanceKm: number;
  loopTravelMinutes: number;
  loopOperationalMinutes: number | null;
  operationalBudget?: ReturnType<typeof buildRouteOperationalBudget>;
  plannerValue: number;
  overlapCost: number;
  sameTargetCost: number;
  samePredictiveZoneCost: number;
  nearbyCorridorCost: number;
  balancePenalty: number;
  pairScore: number;
};

function overlapEvaluation(
  candidate: RoutePlannerCandidate,
  group: InternalGroup,
  groups: readonly InternalGroup[],
  origin: RoutePlannerOrigin,
): Pick<
  CandidateAssignmentEvaluation,
  | "overlapCost"
  | "sameTargetCost"
  | "samePredictiveZoneCost"
  | "nearbyCorridorCost"
> {
  const zoneId = predictiveZoneId(candidate);
  const sameTargetCost = groups.some((otherGroup) =>
    otherGroup.stops.some(
      ({ candidate: assigned }) => assigned.id === candidate.id,
    ),
  )
    ? 1000
    : 0;
  let samePredictiveZoneCost = 0;
  let nearbyCorridorCost = 0;
  for (const otherGroup of groups) {
    if (otherGroup.groupIndex === group.groupIndex) continue;
    for (const stop of otherGroup.stops) {
      if (zoneId !== null && zoneId === predictiveZoneId(stop.candidate)) {
        samePredictiveZoneCost += 40;
      }
      const candidateNearOrigin =
        routeDistanceKm(candidate, origin) <=
        ROUTE_GROUP_SHARED_ORIGIN_RADIUS_KM;
      const stopNearOrigin =
        routeDistanceKm(stop.candidate, origin) <=
        ROUTE_GROUP_SHARED_ORIGIN_RADIUS_KM;
      if (
        !candidateNearOrigin &&
        !stopNearOrigin &&
        routeDistanceKm(candidate, stop.candidate) <=
          ROUTE_GROUP_CORRIDOR_OVERLAP_RADIUS_KM
      ) {
        nearbyCorridorCost += 12;
      }
    }
  }
  return {
    overlapCost: sameTargetCost + samePredictiveZoneCost + nearbyCorridorCost,
    sameTargetCost,
    samePredictiveZoneCost,
    nearbyCorridorCost,
  };
}

function operationalBudgetForAssignment(
  candidate: RoutePlannerCandidate,
  group: InternalGroup,
  loopTravelMinutes: number,
  input: RouteGroupPartitionInput,
): RouteOperationalBudget | null {
  if (!input.operationalBudget && !input.weatherContext) return null;
  const candidates = [
    ...group.stops.map(({ candidate: assigned }) => assigned),
    candidate,
  ];
  return buildRouteOperationalBudget({
    travelMinutes: loopTravelMinutes,
    budgetMinutes: input.travelBudgetMinutes,
    calibrationContext: buildRouteCalibrationContext({
      generatedAt:
        input.operationalBudget?.generatedAt ?? new Date().toISOString(),
      routeEngineVersion: "route-planner-v2",
      volunteersExpected: group.volunteerCount,
      groupCount: input.groupCount,
      candidates: candidates.map((item) => ({
        candidateId: item.id,
        family: item.family,
        cleanupWorkload: buildCleanupWorkload(item),
      })),
    }),
    durationDependency: input.operationalBudget,
    weatherContext: input.weatherContext,
  });
}

function evaluateCandidateForGroup(
  candidate: RoutePlannerCandidate,
  group: InternalGroup,
  groups: readonly InternalGroup[],
  input: RouteGroupPartitionInput,
): CandidateAssignmentEvaluation | null {
  if (group.stops.length >= input.maxStops) return null;
  const current = group.stops.at(-1)?.candidate ?? input.origin;
  const incrementalDistanceKm = routeDistanceKm(current, candidate);
  const incrementalTravelMinutes = travelMinutesForDistance(
    incrementalDistanceKm,
  );
  const returnDistanceKm =
    input.routeTopology === "open"
      ? input.arrival
        ? routeDistanceKm(candidate, input.arrival)
        : 0
      : routeDistanceKm(candidate, input.origin);
  const returnTravelMinutes = travelMinutesForDistance(returnDistanceKm);
  const cumulativeDistanceKm =
    groupDistance(group) - (group.stops.at(-1)?.returnDistanceKm ?? 0);
  const cumulativeTravelMinutes =
    groupDuration(group) - (group.stops.at(-1)?.returnTravelMinutes ?? 0);
  const loopDistanceKm =
    cumulativeDistanceKm + incrementalDistanceKm + returnDistanceKm;
  const loopTravelMinutes =
    cumulativeTravelMinutes + incrementalTravelMinutes + returnTravelMinutes;
  const operationalBudget = operationalBudgetForAssignment(
    candidate,
    group,
    loopTravelMinutes,
    input,
  );
  const budgetCost = operationalBudget?.totalMinutes ?? loopTravelMinutes;
  if (
    operationalBudget?.totalMinutes !== null &&
    operationalBudget?.totalMinutes !== undefined
      ? operationalBudget.withinBudget !== true
      : budgetCost > Math.max(0, input.travelBudgetMinutes) + 1e-9
  )
    return null;

  const overlap = overlapEvaluation(candidate, group, groups, input.origin);
  const projectedDistances = groups.map((item) =>
    item.groupIndex === group.groupIndex ? loopDistanceKm : groupDistance(item),
  );
  const projectedDurations = groups.map((item) =>
    item.groupIndex === group.groupIndex
      ? budgetCost
      : (groupOperationalDuration(item) ?? groupDuration(item)),
  );
  const projectedTargetCounts = groups.map((item) =>
    item.groupIndex === group.groupIndex
      ? item.stops.length + 1
      : item.stops.length,
  );
  const balancePenalty =
    balanceRange(projectedDistances) * 2 +
    balanceRange(projectedDurations) * 0.2 +
    balanceRange(projectedTargetCounts) * 8;
  const priorityWeight = clamp(input.priorityVsTravel, 0, 100) / 100;
  const normalizedTravel = clamp(
    1 - budgetCost / Math.max(1, input.travelBudgetMinutes),
    0,
    1,
  );
  const baseValue =
    priorityWeight * plannerValue(candidate) +
    (1 - priorityWeight) * normalizedTravel * 100;
  return {
    candidate,
    incrementalDistanceKm,
    incrementalTravelMinutes,
    returnDistanceKm,
    returnTravelMinutes,
    loopDistanceKm,
    loopTravelMinutes,
    loopOperationalMinutes: operationalBudget?.totalMinutes ?? null,
    operationalBudget: operationalBudget ?? undefined,
    plannerValue: plannerValue(candidate),
    ...overlap,
    balancePenalty,
    pairScore: baseValue - overlap.overlapCost - balancePenalty,
  };
}

function assignCandidate(
  evaluation: CandidateAssignmentEvaluation,
  group: InternalGroup,
): void {
  const cumulativeTravelMinutes =
    groupDuration(group) -
    (group.stops.at(-1)?.returnTravelMinutes ?? 0) +
    evaluation.incrementalTravelMinutes;
  group.stops.push({
    candidate: evaluation.candidate,
    incrementalDistanceKm: evaluation.incrementalDistanceKm,
    incrementalTravelMinutes: evaluation.incrementalTravelMinutes,
    cumulativeTravelMinutes,
    returnDistanceKm: evaluation.returnDistanceKm,
    returnTravelMinutes: evaluation.returnTravelMinutes,
    loopDistanceKm: evaluation.loopDistanceKm,
    loopTravelMinutes: evaluation.loopTravelMinutes,
    loopOperationalMinutes: evaluation.loopOperationalMinutes,
    ...(evaluation.operationalBudget
      ? { operationalBudget: evaluation.operationalBudget }
      : {}),
  });
}

function deactivateUnavailableRoundGroups(
  activeGroups: Set<number>,
  roundGroups: ReadonlySet<number>,
): void {
  for (const groupIndex of roundGroups) activeGroups.delete(groupIndex);
}

export function assignCandidatesToGroups(
  input: RouteGroupPartitionInput,
  groups: InternalGroup[],
  preselectedCandidates: RoutePlannerCandidate[],
): {
  groups: InternalGroup[];
  remaining: RoutePlannerCandidate[];
  assignments: RoutePartitionAssignmentAudit[];
} {
  const remaining = [...preselectedCandidates];
  const assignments: RoutePartitionAssignmentAudit[] = [];
  const activeGroups = new Set(groups.map(({ groupIndex }) => groupIndex));
  while (activeGroups.size > 0 && remaining.length > 0) {
    const minimumTargetCount = Math.min(
      ...groups
        .filter(({ groupIndex }) => activeGroups.has(groupIndex))
        .map(({ stops }) => stops.length),
    );
    const roundGroups = new Set(
      groups
        .filter(
          ({ groupIndex, stops }) =>
            activeGroups.has(groupIndex) && stops.length === minimumTargetCount,
        )
        .map(({ groupIndex }) => groupIndex),
    );
    if (roundGroups.size === 0) break;
    let assignedInRound = false;
    while (roundGroups.size > 0 && remaining.length > 0) {
      const options = groups.flatMap((group) =>
        roundGroups.has(group.groupIndex)
          ? remaining.flatMap((candidate) => {
              const evaluation = evaluateCandidateForGroup(
                candidate,
                group,
                groups,
                input,
              );
              return evaluation ? [{ group, evaluation }] : [];
            })
          : [],
      );
      if (options.length === 0) {
        deactivateUnavailableRoundGroups(activeGroups, roundGroups);
        break;
      }
      options.sort(
        (left, right) =>
          compareRouteCandidateFamily(
            left.evaluation.candidate,
            right.evaluation.candidate,
          ) ||
          right.evaluation.pairScore - left.evaluation.pairScore ||
          right.evaluation.plannerValue - left.evaluation.plannerValue ||
          left.evaluation.candidate.id.localeCompare(
            right.evaluation.candidate.id,
          ) ||
          left.group.groupIndex - right.group.groupIndex,
      );
      const chosen = options[0];
      if (!chosen) break;
      assignCandidate(chosen.evaluation, chosen.group);
      assignments.push({
        candidateId: chosen.evaluation.candidate.id,
        groupIndex: chosen.group.groupIndex,
        plannerValue: round(chosen.evaluation.plannerValue),
        estimatedLoopDistanceKm: round(chosen.evaluation.loopDistanceKm),
        estimatedLoopDurationMinutes: round(
          chosen.evaluation.loopTravelMinutes,
        ),
        estimatedOperationalDurationMinutes:
          chosen.evaluation.loopOperationalMinutes,
        overlapCost: round(chosen.evaluation.overlapCost),
        sameTargetCost: round(chosen.evaluation.sameTargetCost),
        samePredictiveZoneCost: round(chosen.evaluation.samePredictiveZoneCost),
        nearbyCorridorCost: round(chosen.evaluation.nearbyCorridorCost),
        balancePenalty: round(chosen.evaluation.balancePenalty),
      });
      const candidateIndex = remaining.findIndex(
        ({ id }) => id === chosen.evaluation.candidate.id,
      );
      if (candidateIndex >= 0) remaining.splice(candidateIndex, 1);
      roundGroups.delete(chosen.group.groupIndex);
      assignedInRound = true;
    }
    if (!assignedInRound) break;
  }
  return { groups, remaining, assignments };
}
