import {
  routeDistanceKm,
  travelMinutesForDistance,
  type RoutePlannerOrigin,
} from "./route-planner";
import { balanceRange, round } from "./route-group-partition-helpers";
import {
  plannedWaypointsForGroup,
  routeGuidedBudgetForMode,
  type RouteGuidedBudget,
  type RoutePlanningMode,
  type RoutePlannedWaypoint,
} from "./route-planning-mode";
import type { RouteTopology } from "./route-contract";
import type {
  RouteGroupAssignment,
  RouteGroupPartitionInput,
  RouteGroupPartitionResult,
} from "./route-group-partition";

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

export function buildTerritorialGuidedResult(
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
