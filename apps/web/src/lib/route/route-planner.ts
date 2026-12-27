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
import {
  compareRouteCandidateFamily,
} from "./route-group-partition-helpers";
import {
  clamp,
  plannerContribution,
  refineRouteStops,
  type RouteOrderContext,
} from "./route-planner-refinement";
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

export type RoutePlannerCandidateEvaluation = {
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

export type EvaluatedRoutePlannerCandidate = Omit<RoutePlannerCandidateEvaluation, "candidateId" | "step"> & {
  candidate: RoutePlannerCandidate;
};

export type EvaluatedRouteOrder = {
  evaluations: EvaluatedRoutePlannerCandidate[];
  stops: PlannedRouteStop[];
};

type RoutePlannerPrefixCost = Omit<
  EvaluatedRoutePlannerCandidate,
  "normalizedPriority" | "normalizedTravel" | "combinedScore"
>;

function evaluateRoutePrefixCost(input: {
  candidate: RoutePlannerCandidate;
  current: { latitude: number; longitude: number };
  origin: RoutePlannerOrigin;
  arrival?: RoutePlannerOrigin;
  routeTopology: RouteTopology;
  cumulativeDistanceKm: number;
  cumulativeTravelMinutes: number;
  previousCandidates: readonly RoutePlannerCandidate[];
  budgetMinutes: number;
  buildOperationalBudget: (
    candidates: readonly RoutePlannerCandidate[],
    travelMinutes: number,
  ) => RouteOperationalBudget | null;
}): RoutePlannerPrefixCost {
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
    feasible,
    operationalBudget,
  };
}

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
  const prefixCost = evaluateRoutePrefixCost(input);
  const finalPlannerContribution = plannerContribution(input.candidate);
  const normalizedPriority = clamp(finalPlannerContribution / 100, 0, 1);
  const normalizedTravel = clamp(
    1 - prefixCost.loopTravelMinutes / Math.max(1, input.budgetMinutes),
    0,
    1,
  );
  return {
    ...prefixCost,
    normalizedPriority,
    normalizedTravel,
    combinedScore: input.priorityWeight * normalizedPriority + (1 - input.priorityWeight) * normalizedTravel,
    pollutionPriority: clamp(input.candidate.pollutionPriority ?? input.candidate.score, 0, 100),
    volunteerAdditionality: input.candidate.volunteerAdditionality ?? null,
    finalPlannerContribution,
    additionalityWeight: input.candidate.additionalityWeight ?? 0,
  };
}

function plannedStopFromEvaluation(
  evaluation: EvaluatedRoutePlannerCandidate,
): PlannedRouteStop {
  return {
    candidate: evaluation.candidate,
    incrementalDistanceKm: evaluation.incrementalDistanceKm,
    incrementalTravelMinutes: evaluation.incrementalTravelMinutes,
    cumulativeTravelMinutes: evaluation.cumulativeTravelMinutes,
    returnDistanceKm: evaluation.returnDistanceKm,
    returnTravelMinutes: evaluation.returnTravelMinutes,
    loopDistanceKm: evaluation.loopDistanceKm,
    loopTravelMinutes: evaluation.loopTravelMinutes,
    loopOperationalMinutes: evaluation.loopOperationalMinutes,
    ...(evaluation.operationalBudget
      ? { operationalBudget: evaluation.operationalBudget }
      : {}),
  };
}

function evaluateRouteOrder(input: {
  candidates: readonly RoutePlannerCandidate[];
  origin: RoutePlannerOrigin;
  arrival?: RoutePlannerOrigin;
  routeTopology: RouteTopology;
  budgetMinutes: number;
  priorityWeight: number;
  buildOperationalBudget: (
    candidates: readonly RoutePlannerCandidate[],
    travelMinutes: number,
  ) => RouteOperationalBudget | null;
}): EvaluatedRouteOrder | null {
  const evaluations: EvaluatedRoutePlannerCandidate[] = [];
  for (const candidate of input.candidates) {
    const previous = evaluations.at(-1);
    const evaluation = evaluateRouteCandidate({
      candidate,
      current: previous?.candidate ?? input.origin,
      origin: input.origin,
      arrival: input.arrival,
      routeTopology: input.routeTopology,
      cumulativeDistanceKm: previous
        ? previous.loopDistanceKm - previous.returnDistanceKm
        : 0,
      cumulativeTravelMinutes: previous?.cumulativeTravelMinutes ?? 0,
      previousCandidates: evaluations.map(({ candidate: stopCandidate }) => stopCandidate),
      budgetMinutes: input.budgetMinutes,
      priorityWeight: input.priorityWeight,
      buildOperationalBudget: input.buildOperationalBudget,
    });
    if (!evaluation.feasible) return null;
    evaluations.push(evaluation);
  }
  return { evaluations, stops: evaluations.map(plannedStopFromEvaluation) };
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

function applyRouteOrderRefinement(input: {
  stops: PlannedRouteStop[];
  remaining: RoutePlannerCandidate[];
  maxStops: number;
  excludedByTravelBudget: number;
  context: RouteOrderContext;
}): { state: EvaluatedRouteOrder; excludedByTravelBudget: number } {
  const evaluateOrder = (candidates: readonly RoutePlannerCandidate[]) =>
    evaluateRouteOrder({ ...input.context, candidates });
  return refineRouteStops({
    stops: input.stops,
    remainingCandidates: input.remaining,
    maxStops: input.maxStops,
    excludedByTravelBudget: input.excludedByTravelBudget,
    context: input.context,
    evaluateOrder,
    plannerContribution,
  });
}

function selectGreedyRoute(input: {
  candidates: RoutePlannerCandidate[];
  plannerInput: RoutePlannerInput;
  routeTopology: RouteTopology;
  budgetMinutes: number;
  priorityWeight: number;
  buildOperationalBudget: RouteOrderContext["buildOperationalBudget"];
}): {
  stops: PlannedRouteStop[];
  remaining: RoutePlannerCandidate[];
  excludedByTravelBudget: number;
  evaluations: RoutePlannerCandidateEvaluation[];
  selections: RoutePlannerSelection[];
} {
  const { plannerInput, budgetMinutes, priorityWeight, routeTopology, buildOperationalBudget } = input;
  const remaining = [...input.candidates];
  const stops: PlannedRouteStop[] = [];
  let current: { latitude: number; longitude: number } = plannerInput.origin;
  let cumulativeDistanceKm = 0;
  let cumulativeTravelMinutes = 0;
  let excludedByTravelBudget = 0;
  const evaluations: RoutePlannerCandidateEvaluation[] = [];
  const selections: RoutePlannerSelection[] = [];

  while (stops.length < plannerInput.maxStops && remaining.length > 0) {
    const evaluated = remaining.map((candidate) => evaluateRouteCandidate({
      candidate,
      current,
      origin: plannerInput.origin,
      arrival: plannerInput.arrival,
      routeTopology,
      cumulativeDistanceKm,
      cumulativeTravelMinutes,
      previousCandidates: stops.map(({ candidate: stopCandidate }) => stopCandidate),
      budgetMinutes,
      priorityWeight,
      buildOperationalBudget,
    }));
    evaluations.push(...evaluated.map(({ candidate, ...evaluation }) => ({
      candidateId: candidate.id,
      step: stops.length + 1,
      ...evaluation,
    })));
    const feasible = evaluated
      .filter((stop) => stop.feasible)
      .sort((left, right) => compareCandidates(
        left,
        right,
        priorityWeight,
        Math.max(1, budgetMinutes),
      ));
    const next = feasible[0];
    if (!next) {
      excludedByTravelBudget += remaining.length;
      break;
    }
    stops.push(next);
    selections.push(buildRoutePlannerSelection(next, stops.length, budgetMinutes));
    const nextIndex = remaining.findIndex(({ id }) => id === next.candidate.id);
    if (nextIndex >= 0) remaining.splice(nextIndex, 1);
    current = next.candidate;
    cumulativeDistanceKm = next.loopDistanceKm - next.returnDistanceKm;
    cumulativeTravelMinutes = next.cumulativeTravelMinutes;
  }
  return { stops, remaining, excludedByTravelBudget, evaluations, selections };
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
  const routeTopology = input.routeTopology ?? "loop";
  const buildOperationalBudget = createPlannerOperationalBudgetBuilder(input, budgetMinutes);
  const selected = selectGreedyRoute({
    candidates: safeCandidates,
    plannerInput: input,
    routeTopology,
    budgetMinutes,
    priorityWeight,
    buildOperationalBudget,
  });
  const { stops, remaining, excludedByTravelBudget, evaluations, selections } = selected;

  const routeOrderContext = {
    origin: input.origin,
    arrival: input.arrival,
    routeTopology,
    budgetMinutes,
    priorityWeight,
    buildOperationalBudget,
  };
  const refined = applyRouteOrderRefinement({
    stops,
    remaining,
    maxStops: input.maxStops,
    excludedByTravelBudget,
    context: routeOrderContext,
  });
  const finalSelections = refined.state.evaluations.length === refined.state.stops.length
    ? refined.state.evaluations.map((evaluation, index) =>
        buildRoutePlannerSelection(evaluation, index + 1, budgetMinutes),
      )
    : selections;

  return {
    stops: refined.state.stops,
    diagnostics: {
      excludedUnsafe: input.candidates.length - safeCandidates.length,
      excludedByTravelBudget: refined.excludedByTravelBudget,
    },
    audit: {
      effectiveRiskFocus,
      evaluations,
      selections: finalSelections,
      orderingCriteria: [
        "combined_score_desc",
        "priority_desc",
        "incremental_travel_asc",
        "id_lexicographic",
      ],
    },
  };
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
