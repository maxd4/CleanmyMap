import type {
  TrashSpotterActionableCandidate,
} from "@/lib/actions/trash-spotter-actionable-candidates";
import {
  isRoutePlannerCandidateEligible,
  routeDistanceKm,
} from "./route-planner-primitives";
import type { RouteGeometry, RouteTopology } from "./route-contract";
import {
  buildRouteCalibrationContext,
  type RouteCalibrationContext,
} from "./route-calibration";
import {
  buildRouteOperationalBudget,
  type RouteOperationalBudget,
  type RouteOperationalBudgetDependency,
} from "./route-operational-budget";
import { compareRouteCandidateFamily } from "./route-group-partition-helpers";
import { buildCleanupWorkload } from "./route-cleanup-workload";
import type { RoutePlannerContribution } from "./route-additionality";
import type {
  RouteObservedEvidence,
  RoutePredictedCandidate,
  RouteRiskFocus,
} from "./route-target-contract";
import type { PlannerWeatherContext } from "@/lib/weather/planner-weather";
import { PLANNER_WALKING_SPEED_KM_PER_HOUR } from "@/lib/actions/route-target-distance";

export { isRoutePlannerCandidateEligible, routeDistanceKm };

export const ROUTE_PLANNER_ENGINE_VERSION = "route-planner-v2" as const;
const WALKING_SPEED_KM_PER_HOUR = PLANNER_WALKING_SPEED_KM_PER_HOUR;

export type RoutePlannerOrigin = {
  latitude: number;
  longitude: number;
  source: "browser" | "map" | "address" | "gps" | "planner" | "approximate_saved_area";
};

export type RoutePlannerCandidate =
  | (TrashSpotterActionableCandidate & {
      score: number;
      reason: string;
      family: "observed";
      evidence: RouteObservedEvidence;
    } & Partial<RoutePlannerContribution>)
  | RoutePredictedCandidate;

export type PlannedRouteStop = {
  candidate: RoutePlannerCandidate;
  incrementalDistanceKm: number;
  incrementalTravelMinutes: number;
  cumulativeTravelMinutes: number;
  returnDistanceKm: number;
  returnTravelMinutes: number;
  loopDistanceKm: number;
  loopTravelMinutes: number;
  loopOperationalMinutes?: number | null;
  operationalBudget?: RouteOperationalBudget | null;
};

export type RoutePlannerResult = {
  stops: PlannedRouteStop[];
  diagnostics: {
    excludedUnsafe: number;
    excludedByTravelBudget: number;
  };
  audit: {
    effectiveRiskFocus?: RouteRiskFocus;
    evaluations: RoutePlannerCandidateEvaluation[];
    selections: RoutePlannerSelection[];
    orderingCriteria: [
      "combined_score_desc",
      "priority_desc",
      "incremental_travel_asc",
      "id_lexicographic",
    ];
  };
};

type RoutePlannerCandidateEvaluation = {
  candidateId: string;
  step: number;
  incrementalDistanceKm: number;
  incrementalTravelMinutes: number;
  cumulativeTravelMinutes: number;
  returnDistanceKm: number;
  returnTravelMinutes: number;
  loopDistanceKm: number;
  loopTravelMinutes: number;
  loopOperationalMinutes?: number | null;
  operationalBudgetAvailable?: boolean;
  operationalBudgetAfterReturnMinutes?: number | null;
  operationalBudget?: RouteOperationalBudget | null;
  budgetAfterReturnMinutes: number;
  normalizedPriority: number;
  normalizedTravel: number;
  combinedScore: number;
  pollutionPriority?: number;
  volunteerAdditionality?: number | null;
  finalPlannerContribution?: number;
  additionalityWeight?: number;
  feasible: boolean;
};

type RoutePlannerSelection = RoutePlannerCandidateEvaluation & {
  budgetBeforeMinutes: number;
  budgetAfterMinutes: number;
  selectionReason: string;
};

export type RoutePlannerInput = {
  origin: RoutePlannerOrigin;
  arrival?: RoutePlannerOrigin;
  routeTopology?: RouteTopology;
  candidates: RoutePlannerCandidate[];
  travelBudgetMinutes: number;
  maxStops: number;
  priorityVsTravel: number;
  effectiveRiskFocus?: RouteRiskFocus;
  operationalBudget?: RouteOperationalBudgetDependency;
  weatherContext?: PlannerWeatherContext;
  volunteersExpected?: number;
  groupCount?: number;
  /** The graph can be usable while volunteer-safety evidence remains unknown. */
  allowUnknownPredictedSafety?: boolean;
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function plannerContribution(candidate: RoutePlannerCandidate): number {
  return clamp(
    candidate.finalPlannerContribution ?? candidate.score,
    0,
    100,
  );
}

export function travelMinutesForDistance(distanceKm: number): number {
  return (Math.max(0, distanceKm) / WALKING_SPEED_KM_PER_HOUR) * 60;
}

function compareCandidates(
  left: PlannedRouteStop,
  right: PlannedRouteStop,
  priorityWeight: number,
  budgetMinutes: number,
): number {
  const familyOrder = compareRouteCandidateFamily(left.candidate, right.candidate);
  if (familyOrder !== 0) return familyOrder;
  const leftPriority = clamp(plannerContribution(left.candidate) / 100, 0, 1);
  const rightPriority = clamp(plannerContribution(right.candidate) / 100, 0, 1);
  const leftCost = left.loopOperationalMinutes ?? left.loopTravelMinutes;
  const rightCost = right.loopOperationalMinutes ?? right.loopTravelMinutes;
  const leftProximity = clamp(
    1 - leftCost / budgetMinutes,
    0,
    1,
  );
  const rightProximity = clamp(
    1 - rightCost / budgetMinutes,
    0,
    1,
  );
  const leftCombined =
    priorityWeight * leftPriority + (1 - priorityWeight) * leftProximity;
  const rightCombined =
    priorityWeight * rightPriority + (1 - priorityWeight) * rightProximity;

  if (Math.abs(leftCombined - rightCombined) > Number.EPSILON) {
    return rightCombined - leftCombined;
  }
  if (Math.abs(leftPriority - rightPriority) > Number.EPSILON) {
    return rightPriority - leftPriority;
  }
  if (
    Math.abs(left.incrementalTravelMinutes - right.incrementalTravelMinutes) >
    Number.EPSILON
  ) {
    return left.incrementalTravelMinutes - right.incrementalTravelMinutes;
  }
  if (left.candidate.id < right.candidate.id) return -1;
  if (left.candidate.id > right.candidate.id) return 1;
  return 0;
}

type EvaluatedRoutePlannerCandidate = Omit<RoutePlannerCandidateEvaluation, "candidateId" | "step"> & {
  candidate: RoutePlannerCandidate;
};

function evaluateRouteCandidate(input: {
  candidate: RoutePlannerCandidate;
  current: { latitude: number; longitude: number };
  origin: RoutePlannerOrigin;
  arrival?: RoutePlannerOrigin;
  routeTopology: RouteTopology;
  cumulativeDistanceKm: number;
  cumulativeTravelMinutes: number;
  previousCandidates: readonly RoutePlannerCandidate[];
  budgetMinutes: number;
  priorityWeight: number;
  buildOperationalBudget: (
    candidates: readonly RoutePlannerCandidate[],
    travelMinutes: number,
  ) => RouteOperationalBudget | null;
}): EvaluatedRoutePlannerCandidate {
  const { candidate } = input;
  const incrementalDistanceKm = routeDistanceKm(input.current, candidate);
  const incrementalTravelMinutes = travelMinutesForDistance(incrementalDistanceKm);
  const returnDistanceKm = input.routeTopology === "loop"
    ? routeDistanceKm(candidate, input.origin)
    : input.arrival ? routeDistanceKm(candidate, input.arrival) : 0;
  const returnTravelMinutes = travelMinutesForDistance(returnDistanceKm);
  const loopDistanceKm = input.cumulativeDistanceKm + incrementalDistanceKm + returnDistanceKm;
  const loopTravelMinutes = input.cumulativeTravelMinutes + incrementalTravelMinutes + returnTravelMinutes;
  const operationalBudget = input.buildOperationalBudget(
    [...input.previousCandidates, candidate],
    loopTravelMinutes,
  );
  const loopOperationalMinutes = operationalBudget?.totalMinutes ?? null;
  const budgetCost = loopOperationalMinutes ?? loopTravelMinutes;
  const finalPlannerContribution = plannerContribution(candidate);
  const normalizedPriority = clamp(finalPlannerContribution / 100, 0, 1);
  const normalizedTravel = clamp(1 - loopTravelMinutes / Math.max(1, input.budgetMinutes), 0, 1);
  const feasible = operationalBudget === null
    ? budgetCost <= input.budgetMinutes + 1e-9
    : operationalBudget.totalMinutes === null
      ? loopTravelMinutes <= input.budgetMinutes + 1e-9
      : operationalBudget.withinBudget === true;
  return {
    candidate,
    incrementalDistanceKm,
    incrementalTravelMinutes,
    cumulativeTravelMinutes: input.cumulativeTravelMinutes + incrementalTravelMinutes,
    returnDistanceKm,
    returnTravelMinutes,
    loopDistanceKm,
    loopTravelMinutes,
    loopOperationalMinutes,
    operationalBudgetAvailable: loopOperationalMinutes !== null,
    budgetAfterReturnMinutes: Math.max(0, input.budgetMinutes - loopTravelMinutes),
    operationalBudgetAfterReturnMinutes: loopOperationalMinutes === null
      ? null
      : Math.max(0, input.budgetMinutes - loopOperationalMinutes),
    normalizedPriority,
    normalizedTravel,
    combinedScore: input.priorityWeight * normalizedPriority + (1 - input.priorityWeight) * normalizedTravel,
    pollutionPriority: clamp(candidate.pollutionPriority ?? candidate.score, 0, 100),
    volunteerAdditionality: candidate.volunteerAdditionality ?? null,
    finalPlannerContribution,
    additionalityWeight: candidate.additionalityWeight ?? 0,
    feasible,
    operationalBudget,
  };
}

function buildRoutePlannerSelection(
  next: EvaluatedRoutePlannerCandidate,
  step: number,
  budgetMinutes: number,
): RoutePlannerSelection {
  return {
    candidateId: next.candidate.id,
    step,
    incrementalDistanceKm: next.incrementalDistanceKm,
    incrementalTravelMinutes: next.incrementalTravelMinutes,
    cumulativeTravelMinutes: next.cumulativeTravelMinutes,
    returnDistanceKm: next.returnDistanceKm,
    returnTravelMinutes: next.returnTravelMinutes,
    loopDistanceKm: next.loopDistanceKm,
    loopTravelMinutes: next.loopTravelMinutes,
    loopOperationalMinutes: next.loopOperationalMinutes,
    operationalBudgetAvailable: next.operationalBudgetAvailable,
    budgetAfterReturnMinutes: next.budgetAfterReturnMinutes,
    normalizedPriority: next.normalizedPriority,
    normalizedTravel: next.normalizedTravel,
    combinedScore: next.combinedScore,
    feasible: true,
    budgetBeforeMinutes: Math.max(0, budgetMinutes - (next.cumulativeTravelMinutes - next.incrementalTravelMinutes)),
    budgetAfterMinutes: next.budgetAfterReturnMinutes,
    operationalBudgetAfterReturnMinutes: next.operationalBudgetAfterReturnMinutes,
    selectionReason: "score_combine_priorite_deplacement",
  };
}

function buildPlannerOperationalBudget(
  input: RoutePlannerInput,
  calibrationGeneratedAt: string,
  budgetMinutes: number,
  candidates: readonly RoutePlannerCandidate[],
  travelMinutes: number,
): RouteOperationalBudget | null {
  if (!input.operationalBudget && !input.weatherContext) return null;
  const context: RouteCalibrationContext = buildRouteCalibrationContext({
    generatedAt: calibrationGeneratedAt,
    routeEngineVersion: ROUTE_PLANNER_ENGINE_VERSION,
    volunteersExpected: input.volunteersExpected ?? 0,
    groupCount: input.groupCount ?? 1,
    candidates: candidates.map((candidate) => ({
      candidateId: candidate.id,
      family: candidate.family,
      cleanupWorkload: buildCleanupWorkload(candidate),
    })),
  });
  return buildRouteOperationalBudget({
    travelMinutes,
    budgetMinutes,
    calibrationContext: context,
    durationDependency: input.operationalBudget,
    weatherContext: input.weatherContext,
  });
}

function createPlannerOperationalBudgetBuilder(
  input: RoutePlannerInput,
  budgetMinutes: number,
): (candidates: readonly RoutePlannerCandidate[], travelMinutes: number) => RouteOperationalBudget | null {
  const generatedAt = input.operationalBudget?.generatedAt ?? new Date().toISOString();
  return (candidates, travelMinutes) => buildPlannerOperationalBudget(
    input,
    generatedAt,
    budgetMinutes,
    candidates,
    travelMinutes,
  );
}

export function planRoute(input: RoutePlannerInput): RoutePlannerResult {
  const effectiveRiskFocus = input.effectiveRiskFocus ?? "all";
  const budgetMinutes = Math.max(0, input.travelBudgetMinutes);
  const priorityWeight = clamp(input.priorityVsTravel, 0, 100) / 100;
  const safeCandidates = input.candidates.filter((candidate) =>
    isRoutePlannerCandidateEligible(candidate, {
      allowUnknownPredictedSafety: input.allowUnknownPredictedSafety,
    }),
  );
  const remaining = [...safeCandidates];
  const stops: PlannedRouteStop[] = [];
  let current: { latitude: number; longitude: number } = input.origin;
  let cumulativeDistanceKm = 0;
  let cumulativeTravelMinutes = 0;
  let excludedByTravelBudget = 0;
  const evaluations: RoutePlannerCandidateEvaluation[] = [];
  const selections: RoutePlannerSelection[] = [];
  const routeTopology = input.routeTopology ?? "loop";
  const buildOperationalBudget = createPlannerOperationalBudgetBuilder(input, budgetMinutes);

  while (stops.length < input.maxStops && remaining.length > 0) {
    const evaluated = remaining
      .map((candidate) => evaluateRouteCandidate({
          candidate,
          current,
          origin: input.origin,
          arrival: input.arrival,
          routeTopology,
          cumulativeDistanceKm,
          cumulativeTravelMinutes,
          previousCandidates: stops.map(({ candidate: stopCandidate }) => stopCandidate),
          budgetMinutes,
          priorityWeight,
          buildOperationalBudget,
        }));
    evaluations.push(
      ...evaluated.map(({ candidate, ...evaluation }) => ({
        candidateId: candidate.id,
        step: stops.length + 1,
        ...evaluation,
      })),
    );
    const feasible = evaluated
      .filter((stop) => stop.feasible)
      .sort((left, right) =>
        compareCandidates(left, right, priorityWeight, Math.max(1, budgetMinutes)),
      );

    if (feasible.length === 0) {
      excludedByTravelBudget += remaining.length;
      break;
    }

    const next = feasible[0];
    if (!next) break;
    stops.push(next);
    selections.push(buildRoutePlannerSelection(next, stops.length, budgetMinutes));
    const nextIndex = remaining.findIndex(
      (candidate) => candidate.id === next.candidate.id,
    );
    if (nextIndex >= 0) remaining.splice(nextIndex, 1);
    current = next.candidate;
    cumulativeDistanceKm = next.loopDistanceKm - next.returnDistanceKm;
    cumulativeTravelMinutes = next.cumulativeTravelMinutes;
    stops[stops.length - 1]!.loopOperationalMinutes = next.loopOperationalMinutes;
    if (next.operationalBudget) {
      stops[stops.length - 1]!.operationalBudget = next.operationalBudget;
    }
  }

  return {
    stops: optimizeSelectedStopsOrder({
      stops,
      origin: input.origin,
      arrival: input.arrival,
      routeTopology,
      budgetMinutes,
      buildOperationalBudget,
    }),
    diagnostics: {
      excludedUnsafe: input.candidates.length - safeCandidates.length,
      excludedByTravelBudget,
    },
    audit: {
      effectiveRiskFocus,
      evaluations,
      selections,
      orderingCriteria: [
        "combined_score_desc",
        "priority_desc",
        "incremental_travel_asc",
        "id_lexicographic",
      ],
    },
  };
}

function totalPathDistanceKm(
  stops: readonly PlannedRouteStop[],
  origin: RoutePlannerOrigin,
  end: { latitude: number; longitude: number } | null,
): number {
  let distance = 0;
  let previous: { latitude: number; longitude: number } = origin;
  for (const stop of stops) {
    distance += routeDistanceKm(previous, stop.candidate);
    previous = stop.candidate;
  }
  if (end) {
    distance += routeDistanceKm(previous, end);
  }
  return distance;
}

/**
 * Deterministic 2-opt pass over already-selected stops to eliminate
 * back-and-forth zig-zags (especially on open routes where a high-priority
 * stop near the arrival is picked greedily first). Preserves budget invariants.
 */
function optimizeSelectedStopsOrder(params: {
  stops: PlannedRouteStop[];
  origin: RoutePlannerOrigin;
  arrival?: RoutePlannerOrigin;
  routeTopology: RouteTopology;
  budgetMinutes: number;
  buildOperationalBudget: (
    candidates: readonly RoutePlannerCandidate[],
    travelMinutes: number,
  ) => RouteOperationalBudget | null;
}): PlannedRouteStop[] {
  const { stops, origin, arrival, routeTopology, budgetMinutes, buildOperationalBudget } = params;
  if (stops.length < 2) return stops;

  const end: { latitude: number; longitude: number } | null =
    routeTopology === "loop" ? origin : (arrival ?? null);

  let bestOrder = [...stops];
  let bestDistance = totalPathDistanceKm(bestOrder, origin, end);
  const initialDistance = bestDistance;
  const maxPasses = stops.length * stops.length;

  for (let pass = 0; pass < maxPasses; pass += 1) {
    let improved = false;
    for (let i = 0; i < bestOrder.length - 1; i += 1) {
      for (let j = i + 1; j < bestOrder.length; j += 1) {
        const candidateOrder = [
          ...bestOrder.slice(0, i),
          ...bestOrder.slice(i, j + 1).reverse(),
          ...bestOrder.slice(j + 1),
        ];
        const candidateDistance = totalPathDistanceKm(candidateOrder, origin, end);
        if (candidateDistance < bestDistance - 1e-9) {
          bestOrder = candidateOrder;
          bestDistance = candidateDistance;
          improved = true;
        }
      }
    }
    if (!improved) break;
  }

  if (bestDistance >= initialDistance - 1e-9) {
    return stops;
  }

  const reordered: PlannedRouteStop[] = [];
  let current: { latitude: number; longitude: number } = origin;
  let cumulativeDistanceKm = 0;
  let cumulativeTravelMinutes = 0;

  for (const stop of bestOrder) {
    const incrementalDistanceKm = routeDistanceKm(current, stop.candidate);
    const incrementalTravelMinutes = travelMinutesForDistance(incrementalDistanceKm);
    const nextCumulativeDistanceKm = cumulativeDistanceKm + incrementalDistanceKm;
    const nextCumulativeTravelMinutes = cumulativeTravelMinutes + incrementalTravelMinutes;
    const returnDistanceKm = end ? routeDistanceKm(stop.candidate, end) : 0;
    const returnTravelMinutes = travelMinutesForDistance(returnDistanceKm);
    const loopDistanceKm = nextCumulativeDistanceKm + returnDistanceKm;
    const loopTravelMinutes = nextCumulativeTravelMinutes + returnTravelMinutes;
    const operationalBudget = buildOperationalBudget(
      [...reordered.map(({ candidate }) => candidate), stop.candidate],
      loopTravelMinutes,
    );
    const loopOperationalMinutes = operationalBudget?.totalMinutes ?? null;
    const feasible = operationalBudget === null
      ? (loopOperationalMinutes ?? loopTravelMinutes) <= budgetMinutes + 1e-9
      : operationalBudget.totalMinutes === null
        ? loopTravelMinutes <= budgetMinutes + 1e-9
        : operationalBudget.withinBudget === true;

    if (!feasible) {
      // Fall back to original greedy order if prefix operational constraints differ.
      return stops;
    }

    reordered.push({
      candidate: stop.candidate,
      incrementalDistanceKm,
      incrementalTravelMinutes,
      cumulativeTravelMinutes: nextCumulativeTravelMinutes,
      returnDistanceKm,
      returnTravelMinutes,
      loopDistanceKm,
      loopTravelMinutes,
      loopOperationalMinutes,
      ...(operationalBudget ? { operationalBudget } : {}),
    });
    current = stop.candidate;
    cumulativeDistanceKm = nextCumulativeDistanceKm;
    cumulativeTravelMinutes = nextCumulativeTravelMinutes;
  }

  return reordered;
}

export function fallbackRoutePrefixWithinBudget<T extends {
  latitude: number;
  longitude: number;
}>(
  origin: RoutePlannerOrigin,
  stops: T[],
  budgetMinutes: number,
  createFallback: (coordinates: [number, number][]) => RouteGeometry,
  topology: RouteTopology = "loop",
  arrival?: RoutePlannerOrigin,
): T[] {
  let prefix = [...stops];
  while (
    prefix.length > 0 &&
    createFallback([
      [origin.latitude, origin.longitude],
      ...prefix.map(
        (stop) => [stop.latitude, stop.longitude] as [number, number],
      ),
      ...(topology === "loop"
        ? [[origin.latitude, origin.longitude] as [number, number]]
        : arrival
          ? [[arrival.latitude, arrival.longitude] as [number, number]]
          : []),
    ]).durationMinutes > budgetMinutes
  ) {
    prefix = prefix.slice(0, -1);
  }
  return prefix;
}
