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
  balanceRange,
  groupOperationalDuration,
  groupAssignment,
  plannerValue,
  round,
  uniqueOrderedCandidates,
} from "./route-group-partition-helpers";
import type { RouteRiskFocus } from "./route-predicted-targets";
import { type RouteOperationalBudgetDependency } from "./route-operational-budget";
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
import { assignCandidatesToGroups } from "./route-group-assignment";

export const MAX_ROUTE_VOLUNTEERS = MAX_ROUTE_GUIDED_VOLUNTEERS;
export const MAX_ROUTE_GROUP_COUNT = MAX_ROUTE_GUIDED_GROUP_COUNT;
export const MAX_ROUTE_PARTITION_CANDIDATES = 72;
export type HypotheticalGroupPlan =
  | { kind: "compatible"; counts: number[] }
  | { kind: "exception"; counts: number[]; reason: string }
  | { kind: "incompatible"; reason: string };

/** Chooses the smallest number of hypothetical teams with 5–8 participants each. */
export function resolveHypotheticalGroupPlan(
  participants: number,
): HypotheticalGroupPlan {
  if (!Number.isInteger(participants) || participants < 5) {
    return {
      kind: "incompatible",
      reason: "Effectif connu inférieur à 5 participants.",
    };
  }
  if (participants === 9) {
    return {
      kind: "exception",
      counts: [5, 4],
      reason:
        "Effectif de 9 participants réparti en [5,4] : un groupe de 4 est une exception explicite.",
    };
  }
  for (
    let groupCount = 1;
    groupCount <= MAX_ROUTE_GROUP_COUNT;
    groupCount += 1
  ) {
    const base = Math.floor(participants / groupCount);
    const remainder = participants % groupCount;
    const counts = Array.from(
      { length: groupCount },
      (_, index) => base + (index < remainder ? 1 : 0),
    );
    if (counts.every((count) => count >= 5 && count <= 8)) {
      return { kind: "compatible", counts };
    }
  }
  return {
    kind: "incompatible",
    reason:
      "Effectif connu incompatible avec des groupes hypothétiques de 5 à 8 participants.",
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

export function balancedVolunteerCounts(
  volunteers: number,
  groupCount: number,
): number[] {
  validateRouteGroupInput(volunteers, groupCount);
  const quotient = Math.floor(volunteers / groupCount);
  const remainder = volunteers % groupCount;
  return Array.from(
    { length: groupCount },
    (_, index) => quotient + (index < remainder ? 1 : 0),
  );
}

export function validateRouteGroupInput(
  volunteers: number,
  groupCount: number,
): void {
  if (
    !Number.isInteger(volunteers) ||
    volunteers < 1 ||
    volunteers > MAX_ROUTE_VOLUNTEERS
  ) {
    throw new RangeError(
      `volunteers must be an integer between 1 and ${MAX_ROUTE_VOLUNTEERS}`,
    );
  }
  if (
    !Number.isInteger(groupCount) ||
    groupCount < 1 ||
    groupCount > MAX_ROUTE_GROUP_COUNT
  ) {
    throw new RangeError(
      `groupCount must be an integer between 1 and ${MAX_ROUTE_GROUP_COUNT}`,
    );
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
        .filter(
          (candidate) =>
            !isRoutePlannerCandidateEligible(candidate, {
              allowUnknownPredictedSafety: input.allowUnknownPredictedSafety,
            }),
        )
        .map(({ id }) => id),
      excludedByPartitionBoundCandidateIds: [],
      assignments: plannerResult.stops.map((stop) => ({
        candidateId: stop.candidate.id,
        groupIndex: 1,
        plannerValue: round(plannerValue(stop.candidate)),
        estimatedLoopDistanceKm: round(stop.loopDistanceKm),
        estimatedLoopDurationMinutes: round(stop.loopTravelMinutes),
        estimatedOperationalDurationMinutes:
          stop.loopOperationalMinutes ?? null,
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
  const points = [
    origin,
    ...waypoints,
    ...(topology === "loop" ? [origin] : arrival ? [arrival] : []),
  ];
  return points
    .slice(1)
    .reduce(
      (total, point, index) => total + routeDistanceKm(points[index]!, point),
      0,
    );
}

function resolveTerritorialVolunteerCounts(
  input: RouteGroupPartitionInput,
  planningMode: Extract<RoutePlanningMode, { type: "territorial-guided" }>,
): number[] {
  if (planningMode.groups.length !== input.groupCount) {
    throw new RangeError("territorial-guided groups must match groupCount");
  }
  const hasExplicitVolunteerCounts = planningMode.groups.some(
    ({ volunteerCount }) => volunteerCount !== undefined,
  );
  if (
    hasExplicitVolunteerCounts &&
    planningMode.groups.some(
      ({ volunteerCount }) => volunteerCount === undefined,
    )
  ) {
    throw new RangeError(
      "territorial-guided groups require volunteerCount for every group",
    );
  }
  const volunteerCounts = hasExplicitVolunteerCounts
    ? planningMode.groups.map(({ volunteerCount }) => volunteerCount ?? 0)
    : input.volunteers % input.groupCount === 0
      ? planningMode.groups.map(() => input.volunteers / input.groupCount)
      : [];
  if (
    volunteerCounts.length === 0 ||
    volunteerCounts.some((count) => count < 1) ||
    volunteerCounts.reduce((total, count) => total + count, 0) !==
      input.volunteers
  ) {
    throw new RangeError(
      "territorial-guided group volunteer counts must match volunteers",
    );
  }
  return volunteerCounts;
}

function buildTerritorialGuidedAssignments(
  input: RouteGroupPartitionInput,
  planningMode: Extract<RoutePlanningMode, { type: "territorial-guided" }>,
  volunteerCounts: readonly number[],
  guidedBudget: RouteGuidedBudget,
): RouteGroupAssignment[] {
  return planningMode.groups.map((guidedGroup, index) => {
    const plannedWaypoints = plannedWaypointsForGroup(guidedGroup);
    const distanceKm = guidedLoopDistance(
      input.origin,
      plannedWaypoints,
      input.routeTopology,
      input.arrival,
    );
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
      plannedSector: {
        ...guidedGroup.sector,
        center: { ...guidedGroup.sector.center },
      },
      guidedBudget: { ...guidedBudget },
    } satisfies RouteGroupAssignment;
  });
}

function buildTerritorialGuidedResult(
  input: RouteGroupPartitionInput,
  planningMode: Extract<RoutePlanningMode, { type: "territorial-guided" }>,
): RouteGroupPartitionResult {
  const volunteerCounts = resolveTerritorialVolunteerCounts(
    input,
    planningMode,
  );
  const guidedBudget =
    input.guidedBudget ??
    routeGuidedBudgetForMode(planningMode, input.travelBudgetMinutes);
  if (!guidedBudget)
    throw new RangeError("territorial-guided budget is unavailable");
  const groups = buildTerritorialGuidedAssignments(
    input,
    planningMode,
    volunteerCounts,
    guidedBudget,
  );
  return {
    volunteers: input.volunteers,
    groupCount: input.groupCount,
    groups,
    metrics: {
      sharedTargetRatio: 0,
      coverageGain: 0,
      balanceDistance: round(
        balanceRange(
          groups.map(({ estimatedDistanceKm }) => estimatedDistanceKm),
        ),
      ),
      balanceDuration: round(
        balanceRange(
          groups.map(
            ({ estimatedDurationMinutes }) => estimatedDurationMinutes,
          ),
        ),
      ),
      balanceOperationalDuration: null,
      balanceTargetCount: 0,
    },
    audit: {
      mode:
        input.groupCount === 1
          ? "single-group-compatible"
          : "coordinated-multi-group",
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

function buildCoordinatedPartitionMetrics(
  groups: readonly RouteGroupAssignment[],
  selectedValue: number,
): RoutePartitionMetrics {
  return {
    sharedTargetRatio: 0,
    coverageGain: round(selectedValue),
    balanceDistance: round(
      balanceRange(
        groups.map(({ estimatedDistanceKm }) => estimatedDistanceKm),
      ),
    ),
    balanceDuration: round(
      balanceRange(
        groups.map(({ estimatedDurationMinutes }) => estimatedDurationMinutes),
      ),
    ),
    balanceOperationalDuration: groups.every(
      ({ estimatedOperationalDurationMinutes }) =>
        estimatedOperationalDurationMinutes !== null &&
        estimatedOperationalDurationMinutes !== undefined,
    )
      ? round(
          balanceRange(
            groups.map(
              ({ estimatedOperationalDurationMinutes }) =>
                estimatedOperationalDurationMinutes ?? 0,
            ),
          ),
        )
      : null,
    balanceTargetCount: balanceRange(
      groups.map(({ targetCount }) => targetCount),
    ),
  };
}

function buildCoordinatedPartitionAudit(
  input: RouteGroupPartitionInput,
  orderedCandidates: readonly RoutePlannerCandidate[],
  preselectionExcluded: readonly RoutePlannerCandidate[],
  remaining: readonly RoutePlannerCandidate[],
  selectedIds: ReadonlySet<string>,
  assignments: RoutePartitionAssignmentAudit[],
  overlapCosts: {
    samePredictiveZone: number;
    sameTarget: number;
    nearbyCorridor: number;
  },
): RoutePartitionAudit {
  return {
    mode: "coordinated-multi-group",
    planningMode: input.planningMode?.type ?? "free",
    effectiveRiskFocus: input.effectiveRiskFocus ?? "all",
    consideredCandidateIds: orderedCandidates.map(({ id }) => id),
    excludedUnsafeCandidateIds: orderedCandidates
      .filter(
        (candidate) =>
          !isRoutePlannerCandidateEligible(candidate, {
            allowUnknownPredictedSafety: input.allowUnknownPredictedSafety,
          }),
      )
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
  };
}

function buildCoordinatedPartitionResult(
  input: RouteGroupPartitionInput,
  groups: InternalGroup[],
  orderedCandidates: RoutePlannerCandidate[],
  preselectionExcluded: RoutePlannerCandidate[],
  remaining: RoutePlannerCandidate[],
  assignments: RoutePartitionAssignmentAudit[],
): RouteGroupPartitionResult {
  const selectedIds = new Set(
    groups.flatMap(({ stops }) => stops.map(({ candidate }) => candidate.id)),
  );
  const overlapCosts = {
    samePredictiveZone: assignments.reduce(
      (total, item) => total + item.samePredictiveZoneCost,
      0,
    ),
    sameTarget: assignments.reduce(
      (total, item) => total + item.sameTargetCost,
      0,
    ),
    nearbyCorridor: assignments.reduce(
      (total, item) => total + item.nearbyCorridorCost,
      0,
    ),
  };
  const selectedValue = groups.reduce(
    (total, group) =>
      total +
      group.stops.reduce(
        (groupTotal, stop) => groupTotal + plannerValue(stop.candidate) / 100,
        0,
      ),
    0,
  );
  const groupAssignments = groups.map((group) =>
    groupAssignment(group, input.origin),
  );
  return {
    volunteers: input.volunteers,
    groupCount: input.groupCount,
    groups: groupAssignments,
    metrics: buildCoordinatedPartitionMetrics(groupAssignments, selectedValue),
    audit: buildCoordinatedPartitionAudit(
      input,
      orderedCandidates,
      preselectionExcluded,
      remaining,
      selectedIds,
      assignments,
      overlapCosts,
    ),
  };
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
    const compatiblePlannerResult =
      input.plannerResult ??
      planRoute({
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
  const preselectedCandidates = eligibleCandidates.slice(
    0,
    MAX_ROUTE_PARTITION_CANDIDATES,
  );
  const preselectionExcluded = eligibleCandidates.slice(
    MAX_ROUTE_PARTITION_CANDIDATES,
  );
  const groups = balancedVolunteerCounts(
    input.volunteers,
    input.groupCount,
  ).map(
    (volunteerCount, index) =>
      ({
        groupIndex: index + 1,
        volunteerCount,
        stops: [],
      }) satisfies InternalGroup,
  );
  const { remaining, assignments } = assignCandidatesToGroups(
    input,
    groups,
    preselectedCandidates,
  );

  return buildCoordinatedPartitionResult(
    input,
    groups,
    orderedCandidates,
    preselectionExcluded,
    remaining,
    assignments,
  );
}
