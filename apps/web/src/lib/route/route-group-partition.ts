import {
  isRoutePlannerCandidateEligible,
  planRoute,
  routeDistanceKm,
  travelMinutesForDistance,
  type PlannedRouteStop,
  type RoutePlannerCandidate,
  type RoutePlannerOrigin,
  type RoutePlannerResult,
} from "./route-planner";
import {
  clamp,
  groupDistance,
  groupDuration,
  groupOperationalDuration,
  groupAssignment,
  plannerValue,
  predictiveZoneId,
  round,
  uniqueOrderedCandidates,
  compareRouteCandidateFamily,
} from "./route-group-partition-helpers";
import type { RouteRiskFocus } from "./route-predicted-targets";
import { buildRouteCalibrationContext } from "./route-calibration";
import {
  buildRouteOperationalBudget,
  type RouteOperationalBudget,
  type RouteOperationalBudgetDependency,
} from "./route-operational-budget";
import { buildCleanupWorkload } from "./route-cleanup-workload";
import {
  plannedWaypointsForGroup,
  routeGuidedBudgetForMode,
  MAX_ROUTE_GUIDED_GROUP_COUNT,
  MAX_ROUTE_GUIDED_VOLUNTEERS,
  type RouteGuidedBudget,
  type RouteGuidedSector,
  type RoutePlanningMode,
  type RoutePlannedWaypoint,
} from "./route-planning-mode";
import type { RouteTopology } from "./route-contract";
import type { PlannerWeatherContext } from "@/lib/weather/planner-weather";

export const MAX_ROUTE_VOLUNTEERS = MAX_ROUTE_GUIDED_VOLUNTEERS;
export const MAX_ROUTE_GROUP_COUNT = MAX_ROUTE_GUIDED_GROUP_COUNT;
export const MAX_ROUTE_PARTITION_CANDIDATES = 72;
const ROUTE_GROUP_SHARED_ORIGIN_RADIUS_KM = 0.35;
const ROUTE_GROUP_CORRIDOR_OVERLAP_RADIUS_KM = 0.35;

export type HypotheticalGroupPlan =
  | { kind: "compatible"; counts: number[] }
  | { kind: "exception"; counts: number[]; reason: string }
  | { kind: "incompatible"; reason: string };

/** Chooses the smallest number of hypothetical teams with 5–8 participants each. */
export function resolveHypotheticalGroupPlan(participants: number): HypotheticalGroupPlan {
  if (!Number.isInteger(participants) || participants < 5) {
    return { kind: "incompatible", reason: "Effectif connu inférieur à 5 participants." };
  }
  if (participants === 9) {
    return {
      kind: "exception",
      counts: [5, 4],
      reason: "Effectif de 9 participants réparti en [5,4] : un groupe de 4 est une exception explicite.",
    };
  }
  for (let groupCount = 1; groupCount <= MAX_ROUTE_GROUP_COUNT; groupCount += 1) {
    const base = Math.floor(participants / groupCount);
    const remainder = participants % groupCount;
    const counts = Array.from({ length: groupCount }, (_, index) => base + (index < remainder ? 1 : 0));
    if (counts.every((count) => count >= 5 && count <= 8)) {
      return { kind: "compatible", counts };
    }
  }
  return {
    kind: "incompatible",
    reason: "Effectif connu incompatible avec des groupes hypothétiques de 5 à 8 participants.",
  };
}

export type RouteGroupPartitionInput = {
  origin: RoutePlannerOrigin;
  arrival?: RoutePlannerOrigin;
  routeTopology?: RouteTopology;
  candidates: readonly RoutePlannerCandidate[];
  volunteers: number;
  groupCount: number;
  travelBudgetMinutes: number;
  maxStops: number;
  priorityVsTravel: number;
  planningMode?: RoutePlanningMode;
  guidedBudget?: RouteGuidedBudget;
  plannerResult?: RoutePlannerResult;
  effectiveRiskFocus?: RouteRiskFocus;
  operationalBudget?: RouteOperationalBudgetDependency;
  weatherContext?: PlannerWeatherContext;
  allowUnknownPredictedSafety?: boolean;
};

export type RouteGroupAssignment = {
  groupIndex: number;
  label?: string;
  volunteerCount: number;
  origin: RoutePlannerOrigin;
  candidateIds: string[];
  estimatedDistanceKm: number;
  estimatedDurationMinutes: number;
  estimatedOperationalDurationMinutes?: number | null;
  targetCount: number;
  plannedWaypoints?: RoutePlannedWaypoint[];
  plannedSector?: RouteGuidedSector;
  guidedBudget?: RouteGuidedBudget;
};

export type RoutePartitionMetrics = {
  /** Ratio of selected targets assigned to more than one group. */
  sharedTargetRatio: number;
  /** Sum of selected planner contribution points, expressed in 0-1 units. */
  coverageGain: number;
  /** Max-min estimated closed-loop distance between groups. */
  balanceDistance: number;
  /** Max-min estimated closed-loop travel duration between groups. */
  balanceDuration: number;
  balanceOperationalDuration?: number | null;
  /** Max-min number of targets between groups. */
  balanceTargetCount: number;
};

export type RoutePartitionAssignmentAudit = {
  candidateId: string;
  groupIndex: number;
  plannerValue: number;
  estimatedLoopDistanceKm: number;
  estimatedLoopDurationMinutes: number;
  estimatedOperationalDurationMinutes?: number | null;
  overlapCost: number;
  sameTargetCost: number;
  samePredictiveZoneCost: number;
  nearbyCorridorCost: number;
  balancePenalty: number;
};

export type RoutePartitionAudit = {
  mode: "single-group-compatible" | "coordinated-multi-group";
  planningMode: RoutePlanningMode["type"];
  effectiveRiskFocus?: RouteRiskFocus;
  consideredCandidateIds: string[];
  excludedUnsafeCandidateIds: string[];
  excludedByPartitionBoundCandidateIds: string[];
  assignments: RoutePartitionAssignmentAudit[];
  overlapCosts: {
    sameTarget: number;
    samePredictiveZone: number;
    nearbyCorridor: number;
    networkSharedDistanceKm: number | null;
    networkDistanceMeasured: boolean;
  };
};

export type RouteGroupPartitionResult = {
  volunteers: number;
  groupCount: number;
  groups: RouteGroupAssignment[];
  metrics: RoutePartitionMetrics;
  audit: RoutePartitionAudit;
};

export type InternalGroup = {
  groupIndex: number;
  volunteerCount: number;
  stops: PlannedRouteStop[];
};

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

function balanceRange(values: readonly number[]): number {
  if (values.length === 0) return 0;
  return Math.max(...values) - Math.min(...values);
}

export function balancedVolunteerCounts(
  volunteers: number,
  groupCount: number,
): number[] {
  validateRouteGroupInput(volunteers, groupCount);
  const quotient = Math.floor(volunteers / groupCount);
  const remainder = volunteers % groupCount;
  return Array.from({ length: groupCount }, (_, index) =>
    quotient + (index < remainder ? 1 : 0),
  );
}

export function validateRouteGroupInput(
  volunteers: number,
  groupCount: number,
): void {
  if (!Number.isInteger(volunteers) || volunteers < 1 || volunteers > MAX_ROUTE_VOLUNTEERS) {
    throw new RangeError(`volunteers must be an integer between 1 and ${MAX_ROUTE_VOLUNTEERS}`);
  }
  if (!Number.isInteger(groupCount) || groupCount < 1 || groupCount > MAX_ROUTE_GROUP_COUNT) {
    throw new RangeError(`groupCount must be an integer between 1 and ${MAX_ROUTE_GROUP_COUNT}`);
  }
  if (groupCount > volunteers) {
    throw new RangeError("groupCount cannot exceed volunteers");
  }
}

function buildSingleGroupResult(
  input: RouteGroupPartitionInput,
  plannerResult: RoutePlannerResult,
): RouteGroupPartitionResult {
  const group: InternalGroup = {
    groupIndex: 1,
    volunteerCount: input.volunteers,
    stops: plannerResult.stops,
  };
  const orderedCandidates = uniqueOrderedCandidates(input.candidates);
  const selectedValue = plannerResult.stops.reduce(
    (total, stop) => total + plannerValue(stop.candidate) / 100,
    0,
  );
  return {
    volunteers: input.volunteers,
    groupCount: 1,
    groups: [groupAssignment(group, input.origin)],
    metrics: {
      sharedTargetRatio: 0,
      coverageGain: round(selectedValue),
      balanceDistance: 0,
      balanceDuration: 0,
      balanceOperationalDuration: groupOperationalDuration(group),
      balanceTargetCount: 0,
    },
    audit: {
      mode: "single-group-compatible",
      planningMode: input.planningMode?.type ?? "free",
      effectiveRiskFocus: input.effectiveRiskFocus ?? "all",
      consideredCandidateIds: orderedCandidates.map(({ id }) => id),
      excludedUnsafeCandidateIds: orderedCandidates
        .filter((candidate) => !isRoutePlannerCandidateEligible(candidate, {
          allowUnknownPredictedSafety: input.allowUnknownPredictedSafety,
        }))
        .map(({ id }) => id),
      excludedByPartitionBoundCandidateIds: [],
      assignments: plannerResult.stops.map((stop) => ({
        candidateId: stop.candidate.id,
        groupIndex: 1,
        plannerValue: round(plannerValue(stop.candidate)),
        estimatedLoopDistanceKm: round(stop.loopDistanceKm),
        estimatedLoopDurationMinutes: round(stop.loopTravelMinutes),
        estimatedOperationalDurationMinutes: stop.loopOperationalMinutes ?? null,
        overlapCost: 0,
        sameTargetCost: 0,
        samePredictiveZoneCost: 0,
        nearbyCorridorCost: 0,
        balancePenalty: 0,
      })),
      overlapCosts: {
        sameTarget: 0,
        samePredictiveZone: 0,
        nearbyCorridor: 0,
        networkSharedDistanceKm: null,
        networkDistanceMeasured: false,
      },
    },
  };
}

function guidedLoopDistance(
  origin: RoutePlannerOrigin,
  waypoints: readonly RoutePlannedWaypoint[],
  topology: RouteTopology = "loop",
  arrival?: RoutePlannerOrigin,
): number {
  const points = [origin, ...waypoints, ...(topology === "loop" ? [origin] : arrival ? [arrival] : [])];
  return points.slice(1).reduce((total, point, index) =>
    total + routeDistanceKm(points[index]!, point), 0);
}

function buildTerritorialGuidedResult(
  input: RouteGroupPartitionInput,
  planningMode: Extract<RoutePlanningMode, { type: "territorial-guided" }>,
): RouteGroupPartitionResult {
  if (planningMode.groups.length !== input.groupCount) {
    throw new RangeError("territorial-guided groups must match groupCount");
  }
  const hasExplicitVolunteerCounts = planningMode.groups.some(
    ({ volunteerCount }) => volunteerCount !== undefined,
  );
  if (hasExplicitVolunteerCounts && planningMode.groups.some(
    ({ volunteerCount }) => volunteerCount === undefined,
  )) {
    throw new RangeError("territorial-guided groups require volunteerCount for every group");
  }
  const volunteerCounts = hasExplicitVolunteerCounts
    ? planningMode.groups.map(({ volunteerCount }) => volunteerCount ?? 0)
    : input.volunteers % input.groupCount === 0
      ? planningMode.groups.map(() => input.volunteers / input.groupCount)
      : [];
  if (volunteerCounts.length === 0 || volunteerCounts.some((count) => count < 1) ||
    volunteerCounts.reduce((total, count) => total + count, 0) !== input.volunteers) {
    throw new RangeError("territorial-guided group volunteer counts must match volunteers");
  }
  const guidedBudget = input.guidedBudget ?? routeGuidedBudgetForMode(
    planningMode,
    input.travelBudgetMinutes,
  );
  if (!guidedBudget) throw new RangeError("territorial-guided budget is unavailable");
  const groups = planningMode.groups.map((guidedGroup, index) => {
    const plannedWaypoints = plannedWaypointsForGroup(guidedGroup);
    const distanceKm = guidedLoopDistance(input.origin, plannedWaypoints, input.routeTopology, input.arrival);
    return {
      groupIndex: index + 1,
      label: guidedGroup.label,
      volunteerCount: volunteerCounts[index]!,
      origin: { ...input.origin },
      candidateIds: [],
      estimatedDistanceKm: round(distanceKm),
      estimatedDurationMinutes: round(travelMinutesForDistance(distanceKm)),
      targetCount: 0,
      plannedWaypoints,
      plannedSector: { ...guidedGroup.sector, center: { ...guidedGroup.sector.center } },
      guidedBudget: { ...guidedBudget },
    } satisfies RouteGroupAssignment;
  });
  return {
    volunteers: input.volunteers,
    groupCount: input.groupCount,
    groups,
    metrics: {
      sharedTargetRatio: 0,
      coverageGain: 0,
      balanceDistance: round(balanceRange(groups.map(({ estimatedDistanceKm }) => estimatedDistanceKm))),
      balanceDuration: round(balanceRange(groups.map(({ estimatedDurationMinutes }) => estimatedDurationMinutes))),
      balanceOperationalDuration: null,
      balanceTargetCount: 0,
    },
    audit: {
      mode: input.groupCount === 1 ? "single-group-compatible" : "coordinated-multi-group",
      planningMode: "territorial-guided",
      effectiveRiskFocus: input.effectiveRiskFocus ?? "all",
      consideredCandidateIds: [],
      excludedUnsafeCandidateIds: [],
      excludedByPartitionBoundCandidateIds: [],
      assignments: [],
      overlapCosts: {
        sameTarget: 0,
        samePredictiveZone: 0,
        nearbyCorridor: 0,
        networkSharedDistanceKm: null,
        networkDistanceMeasured: false,
      },
    },
  };
}

function overlapEvaluation(
  candidate: RoutePlannerCandidate,
  group: InternalGroup,
  groups: readonly InternalGroup[],
  origin: RoutePlannerOrigin,
): Pick<
  CandidateAssignmentEvaluation,
  "overlapCost" | "sameTargetCost" | "samePredictiveZoneCost" | "nearbyCorridorCost"
> {
  const zoneId = predictiveZoneId(candidate);
  const sameTargetCost = groups.some((otherGroup) =>
    otherGroup.stops.some(({ candidate: assigned }) => assigned.id === candidate.id),
  ) ? 1000 : 0;
  let samePredictiveZoneCost = 0;
  let nearbyCorridorCost = 0;
  for (const otherGroup of groups) {
    if (otherGroup.groupIndex === group.groupIndex) continue;
    for (const stop of otherGroup.stops) {
      if (zoneId !== null && zoneId === predictiveZoneId(stop.candidate)) {
        samePredictiveZoneCost += 40;
      }
      const candidateNearOrigin = routeDistanceKm(candidate, origin) <= ROUTE_GROUP_SHARED_ORIGIN_RADIUS_KM;
      const stopNearOrigin = routeDistanceKm(stop.candidate, origin) <= ROUTE_GROUP_SHARED_ORIGIN_RADIUS_KM;
      if (!candidateNearOrigin && !stopNearOrigin &&
        routeDistanceKm(candidate, stop.candidate) <= ROUTE_GROUP_CORRIDOR_OVERLAP_RADIUS_KM) {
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
  const candidates = [...group.stops.map(({ candidate: assigned }) => assigned), candidate];
  return buildRouteOperationalBudget({
    travelMinutes: loopTravelMinutes,
    budgetMinutes: input.travelBudgetMinutes,
    calibrationContext: buildRouteCalibrationContext({
      generatedAt: input.operationalBudget?.generatedAt ?? new Date().toISOString(),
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
  const incrementalTravelMinutes = travelMinutesForDistance(incrementalDistanceKm);
  const returnDistanceKm = input.routeTopology === "open"
    ? input.arrival ? routeDistanceKm(candidate, input.arrival) : 0
    : routeDistanceKm(candidate, input.origin);
  const returnTravelMinutes = travelMinutesForDistance(returnDistanceKm);
  const cumulativeDistanceKm = groupDistance(group) - (group.stops.at(-1)?.returnDistanceKm ?? 0);
  const cumulativeTravelMinutes = groupDuration(group) - (group.stops.at(-1)?.returnTravelMinutes ?? 0);
  const loopDistanceKm = cumulativeDistanceKm + incrementalDistanceKm + returnDistanceKm;
  const loopTravelMinutes = cumulativeTravelMinutes + incrementalTravelMinutes + returnTravelMinutes;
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
  ) return null;

  const overlap = overlapEvaluation(candidate, group, groups, input.origin);
  const projectedDistances = groups.map((item) =>
    item.groupIndex === group.groupIndex ? loopDistanceKm : groupDistance(item),
  );
  const projectedDurations = groups.map((item) =>
    item.groupIndex === group.groupIndex
      ? budgetCost
      : groupOperationalDuration(item) ?? groupDuration(item),
  );
  const projectedTargetCounts = groups.map((item) =>
    item.groupIndex === group.groupIndex ? item.stops.length + 1 : item.stops.length,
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
  const baseValue = priorityWeight * plannerValue(candidate) +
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
  const cumulativeTravelMinutes = groupDuration(group) -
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
    ...(evaluation.operationalBudget ? { operationalBudget: evaluation.operationalBudget } : {}),
  });
}

function deactivateUnavailableRoundGroups(
  activeGroups: Set<number>,
  roundGroups: ReadonlySet<number>,
): void {
  for (const groupIndex of roundGroups) activeGroups.delete(groupIndex);
}

function buildCoordinatedPartitionResult(
  input: RouteGroupPartitionInput,
  groups: InternalGroup[],
  orderedCandidates: RoutePlannerCandidate[],
  preselectionExcluded: RoutePlannerCandidate[],
  remaining: RoutePlannerCandidate[],
  assignments: RoutePartitionAssignmentAudit[],
): RouteGroupPartitionResult {
  const selectedIds = new Set(groups.flatMap(({ stops }) => stops.map(({ candidate }) => candidate.id)));
  const overlapCosts = {
    samePredictiveZone: assignments.reduce((total, item) => total + item.samePredictiveZoneCost, 0),
    sameTarget: assignments.reduce((total, item) => total + item.sameTargetCost, 0),
    nearbyCorridor: assignments.reduce((total, item) => total + item.nearbyCorridorCost, 0),
  };
  const selectedValue = groups.reduce(
    (total, group) => total + group.stops.reduce(
      (groupTotal, stop) => groupTotal + plannerValue(stop.candidate) / 100,
      0,
    ),
    0,
  );
  const groupAssignments = groups.map((group) => groupAssignment(group, input.origin));
  return {
    volunteers: input.volunteers,
    groupCount: input.groupCount,
    groups: groupAssignments,
    metrics: {
      sharedTargetRatio: 0,
      coverageGain: round(selectedValue),
      balanceDistance: round(balanceRange(groupAssignments.map(({ estimatedDistanceKm }) => estimatedDistanceKm))),
      balanceDuration: round(balanceRange(groupAssignments.map(({ estimatedDurationMinutes }) => estimatedDurationMinutes))),
      balanceOperationalDuration:
        groupAssignments.every(({ estimatedOperationalDurationMinutes }) =>
          estimatedOperationalDurationMinutes !== null && estimatedOperationalDurationMinutes !== undefined,
        )
          ? round(balanceRange(groupAssignments.map(({ estimatedOperationalDurationMinutes }) => estimatedOperationalDurationMinutes ?? 0)))
          : null,
      balanceTargetCount: balanceRange(groupAssignments.map(({ targetCount }) => targetCount)),
    },
    audit: {
      mode: "coordinated-multi-group",
      planningMode: input.planningMode?.type ?? "free",
      effectiveRiskFocus: input.effectiveRiskFocus ?? "all",
      consideredCandidateIds: orderedCandidates.map(({ id }) => id),
      excludedUnsafeCandidateIds: orderedCandidates
        .filter((candidate) => !isRoutePlannerCandidateEligible(candidate, {
          allowUnknownPredictedSafety: input.allowUnknownPredictedSafety,
        }))
        .map(({ id }) => id),
      excludedByPartitionBoundCandidateIds: [
        ...preselectionExcluded.map(({ id }) => id),
        ...remaining.filter(({ id }) => !selectedIds.has(id)).map(({ id }) => id),
      ],
      assignments,
      overlapCosts: {
        sameTarget: round(overlapCosts.sameTarget),
        samePredictiveZone: round(overlapCosts.samePredictiveZone),
        nearbyCorridor: round(overlapCosts.nearbyCorridor),
        networkSharedDistanceKm: null,
        networkDistanceMeasured: false,
      },
    },
  };
}

function assignCandidatesToGroups(
  input: RouteGroupPartitionInput,
  preselectedCandidates: RoutePlannerCandidate[],
): { groups: InternalGroup[]; remaining: RoutePlannerCandidate[]; assignments: RoutePartitionAssignmentAudit[] } {
  const groups: InternalGroup[] = balancedVolunteerCounts(input.volunteers, input.groupCount).map((volunteerCount, index) => ({
    groupIndex: index + 1,
    volunteerCount,
    stops: [],
  }));
  const remaining = [...preselectedCandidates];
  const assignments: RoutePartitionAssignmentAudit[] = [];
  const activeGroups = new Set(groups.map(({ groupIndex }) => groupIndex));
  while (activeGroups.size > 0 && remaining.length > 0) {
    const minimumTargetCount = Math.min(...groups
      .filter(({ groupIndex }) => activeGroups.has(groupIndex))
      .map(({ stops }) => stops.length));
    const roundGroups = new Set(groups
      .filter(({ groupIndex, stops }) => activeGroups.has(groupIndex) && stops.length === minimumTargetCount)
      .map(({ groupIndex }) => groupIndex));
    if (roundGroups.size === 0) break;
    let assignedInRound = false;
    while (roundGroups.size > 0 && remaining.length > 0) {
      const options = groups.flatMap((group) => roundGroups.has(group.groupIndex)
        ? remaining.flatMap((candidate) => {
            const evaluation = evaluateCandidateForGroup(candidate, group, groups, input);
            return evaluation ? [{ group, evaluation }] : [];
          })
        : []);
      if (options.length === 0) {
        deactivateUnavailableRoundGroups(activeGroups, roundGroups);
        break;
      }
      options.sort((left, right) =>
        compareRouteCandidateFamily(left.evaluation.candidate, right.evaluation.candidate) ||
        right.evaluation.pairScore - left.evaluation.pairScore ||
        right.evaluation.plannerValue - left.evaluation.plannerValue ||
        left.evaluation.candidate.id.localeCompare(right.evaluation.candidate.id) ||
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
        estimatedLoopDurationMinutes: round(chosen.evaluation.loopTravelMinutes),
        estimatedOperationalDurationMinutes: chosen.evaluation.loopOperationalMinutes,
        overlapCost: round(chosen.evaluation.overlapCost),
        sameTargetCost: round(chosen.evaluation.sameTargetCost),
        samePredictiveZoneCost: round(chosen.evaluation.samePredictiveZoneCost),
        nearbyCorridorCost: round(chosen.evaluation.nearbyCorridorCost),
        balancePenalty: round(chosen.evaluation.balancePenalty),
      });
      const candidateIndex = remaining.findIndex(({ id }) => id === chosen.evaluation.candidate.id);
      if (candidateIndex >= 0) remaining.splice(candidateIndex, 1);
      roundGroups.delete(chosen.group.groupIndex);
      assignedInRound = true;
    }
    if (!assignedInRound) break;
  }
  return { groups, remaining, assignments };
}

export function partitionRouteCandidates(
  input: RouteGroupPartitionInput,
): RouteGroupPartitionResult {
  validateRouteGroupInput(input.volunteers, input.groupCount);
  if (!Number.isInteger(input.maxStops) || input.maxStops < 1) {
    throw new RangeError("maxStops must be a positive integer");
  }

  if (input.planningMode?.type === "territorial-guided") {
    return buildTerritorialGuidedResult(input, input.planningMode);
  }

  if (input.groupCount === 1) {
    const compatiblePlannerResult = input.plannerResult ?? planRoute({
      origin: input.origin,
      arrival: input.arrival,
      routeTopology: input.routeTopology,
      candidates: [...input.candidates],
      travelBudgetMinutes: input.travelBudgetMinutes,
      maxStops: input.maxStops,
      priorityVsTravel: input.priorityVsTravel,
      effectiveRiskFocus: input.effectiveRiskFocus,
      operationalBudget: input.operationalBudget,
      volunteersExpected: input.volunteers,
      groupCount: input.groupCount,
    });
    return buildSingleGroupResult(input, compatiblePlannerResult);
  }

  const orderedCandidates = uniqueOrderedCandidates(input.candidates);
  const eligibleCandidates = orderedCandidates.filter((candidate) =>
    isRoutePlannerCandidateEligible(candidate, {
      allowUnknownPredictedSafety: input.allowUnknownPredictedSafety,
    }),
  );
  const preselectedCandidates = eligibleCandidates.slice(0, MAX_ROUTE_PARTITION_CANDIDATES);
  const preselectionExcluded = eligibleCandidates.slice(MAX_ROUTE_PARTITION_CANDIDATES);
  const { groups, remaining, assignments } = assignCandidatesToGroups(input, preselectedCandidates);

  return buildCoordinatedPartitionResult(
    input,
    groups,
    orderedCandidates,
    preselectionExcluded,
    remaining,
    assignments,
  );
}
