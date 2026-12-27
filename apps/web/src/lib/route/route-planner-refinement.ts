import { routeDistanceKm } from "./route-planner-primitives";
import { compareRouteCandidateFamily, uniqueOrderedCandidates } from "./route-group-partition-helpers";
import type { RouteTopology } from "./route-contract";
import type { RouteOperationalBudget } from "./route-operational-budget";
import type {
  EvaluatedRouteOrder,
  PlannedRouteStop,
  RoutePlannerCandidate,
  RoutePlannerOrigin,
} from "./route-planner";

type RouteOrderOptimization = { state: EvaluatedRouteOrder; improved: boolean };

export type RouteOrderContext = {
  origin: RoutePlannerOrigin;
  arrival?: RoutePlannerOrigin;
  routeTopology: RouteTopology;
  budgetMinutes: number;
  priorityWeight: number;
  buildOperationalBudget: (
    candidates: readonly RoutePlannerCandidate[],
    travelMinutes: number,
  ) => RouteOperationalBudget | null;
};

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function plannerContribution(candidate: RoutePlannerCandidate): number {
  return clamp(candidate.finalPlannerContribution ?? candidate.score, 0, 100);
}

function totalPathDistanceKm(
  stops: readonly PlannedRouteStop[],
  origin: RoutePlannerOrigin,
  end: RoutePlannerOrigin | null,
): number {
  let distance = 0;
  let previous: { latitude: number; longitude: number } = origin;
  for (const stop of stops) {
    distance += routeDistanceKm(previous, stop.candidate);
    previous = stop.candidate;
  }
  return distance + (end ? routeDistanceKm(previous, end) : 0);
}

export function optimizeSelectedStopsOrder(params: RouteOrderContext & {
  stops: PlannedRouteStop[];
  evaluateOrder: (candidates: readonly RoutePlannerCandidate[]) => EvaluatedRouteOrder | null;
  maxPasses?: number;
}): RouteOrderOptimization {
  const { stops, origin, arrival, routeTopology } = params;
  const originalState = params.evaluateOrder(stops.map(({ candidate }) => candidate)) ?? {
    evaluations: [],
    stops,
  };
  if (stops.length < 2) return { state: originalState, improved: false };
  const end = routeTopology === "loop" ? origin : arrival ?? null;
  let bestOrder = [...stops];
  let bestDistance = totalPathDistanceKm(bestOrder, origin, end);
  const initialDistance = bestDistance;
  const maxPasses = params.maxPasses ?? stops.length * stops.length;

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
  if (bestDistance >= initialDistance - 1e-9) return { state: originalState, improved: false };
  const optimizedState = params.evaluateOrder(bestOrder.map(({ candidate }) => candidate));
  return optimizedState
    ? { state: optimizedState, improved: true }
    : { state: originalState, improved: false };
}

type RouteInsertionOption = {
  candidate: RoutePlannerCandidate;
  position: number;
  state: EvaluatedRouteOrder;
  combinedScore: number;
  priority: number;
  marginalDistanceKm: number;
};

function compareInsertionOptions(left: RouteInsertionOption, right: RouteInsertionOption): number {
  if (Math.abs(left.combinedScore - right.combinedScore) > Number.EPSILON) {
    return right.combinedScore - left.combinedScore;
  }
  const familyOrder = compareRouteCandidateFamily(left.candidate, right.candidate);
  if (familyOrder !== 0) return familyOrder;
  if (Math.abs(left.priority - right.priority) > Number.EPSILON) return right.priority - left.priority;
  if (Math.abs(left.marginalDistanceKm - right.marginalDistanceKm) > 1e-9) {
    return left.marginalDistanceKm - right.marginalDistanceKm;
  }
  return left.candidate.id.localeCompare(right.candidate.id, "en") || left.position - right.position;
}

function bestInsertionForCandidate(params: {
  candidate: RoutePlannerCandidate;
  state: EvaluatedRouteOrder;
  context: RouteOrderContext;
  currentDistanceKm: number;
  evaluateOrder: (candidates: readonly RoutePlannerCandidate[]) => EvaluatedRouteOrder | null;
  plannerContribution: (candidate: RoutePlannerCandidate) => number;
}): RouteInsertionOption | null {
  let best: RouteInsertionOption | null = null;
  for (let position = 0; position <= params.state.stops.length; position += 1) {
    const candidates = params.state.stops.map(({ candidate }) => candidate);
    candidates.splice(position, 0, params.candidate);
    const state = params.evaluateOrder(candidates);
    if (!state) continue;
    const end = params.context.routeTopology === "loop"
      ? params.context.origin
      : params.context.arrival ?? null;
    const distanceKm = totalPathDistanceKm(state.stops, params.context.origin, end);
    const marginalDistanceKm = distanceKm - params.currentDistanceKm;
    const lastStop = state.stops.at(-1);
    const priority = params.plannerContribution(params.candidate);
    const normalizedPriority = clamp(priority / 100, 0, 1);
    const normalizedTravel = clamp(
      1 - (lastStop?.loopTravelMinutes ?? 0) / Math.max(1, params.context.budgetMinutes),
      0,
      1,
    );
    const option = {
      candidate: params.candidate,
      position,
      state,
      combinedScore: params.context.priorityWeight * normalizedPriority +
        (1 - params.context.priorityWeight) * normalizedTravel,
      priority,
      marginalDistanceKm,
    };
    if (!best || marginalDistanceKm < best.marginalDistanceKm - 1e-9 ||
        (Math.abs(marginalDistanceKm - best.marginalDistanceKm) <= 1e-9 && position < best.position)) {
      best = option;
    }
  }
  return best;
}

/** Use 2-opt savings for a bounded, budget-safe insertion pass, then lightly tidy its final order. */
export function refillRouteWithBudget(params: {
  optimized: RouteOrderOptimization;
  remainingCandidates: readonly RoutePlannerCandidate[];
  maxStops: number;
  excludedByTravelBudget: number;
  context: RouteOrderContext;
  evaluateOrder: (candidates: readonly RoutePlannerCandidate[]) => EvaluatedRouteOrder | null;
  plannerContribution: (candidate: RoutePlannerCandidate) => number;
}): { state: EvaluatedRouteOrder; excludedByTravelBudget: number } {
  if (!params.optimized.improved || params.optimized.state.stops.length >= params.maxStops) {
    return { state: params.optimized.state, excludedByTravelBudget: params.excludedByTravelBudget };
  }
  let state = params.optimized.state;
  let available = [...params.remainingCandidates];
  while (state.stops.length < params.maxStops && available.length > 0) {
    const end = params.context.routeTopology === "loop"
      ? params.context.origin
      : params.context.arrival ?? null;
    const currentDistanceKm = totalPathDistanceKm(state.stops, params.context.origin, end);
    const options = uniqueOrderedCandidates(available)
      .filter(({ id }) => !state.stops.some(({ candidate }) => candidate.id === id))
      .map((candidate) => bestInsertionForCandidate({
        candidate,
        state,
        context: params.context,
        currentDistanceKm,
        evaluateOrder: params.evaluateOrder,
        plannerContribution: params.plannerContribution,
      }))
      .filter((option): option is RouteInsertionOption => option !== null)
      .sort(compareInsertionOptions);
    const best = options[0];
    if (!best) break;
    state = best.state;
    available = available.filter(({ id }) => id !== best.candidate.id);
  }
  if (state.stops.length > params.optimized.state.stops.length) {
    state = optimizeSelectedStopsOrder({
      ...params.context,
      stops: state.stops,
      evaluateOrder: params.evaluateOrder,
      maxPasses: 2,
    }).state;
  }
  const selectedIds = new Set(state.stops.map(({ candidate }) => candidate.id));
  return {
    state,
    excludedByTravelBudget: params.remainingCandidates.filter(({ id }) => !selectedIds.has(id)).length,
  };
}

export function refineRouteStops(params: {
  stops: PlannedRouteStop[];
  remainingCandidates: readonly RoutePlannerCandidate[];
  maxStops: number;
  excludedByTravelBudget: number;
  context: RouteOrderContext;
  evaluateOrder: (candidates: readonly RoutePlannerCandidate[]) => EvaluatedRouteOrder | null;
  plannerContribution: (candidate: RoutePlannerCandidate) => number;
}): { state: EvaluatedRouteOrder; excludedByTravelBudget: number } {
  const optimized = optimizeSelectedStopsOrder({
    ...params.context,
    stops: params.stops,
    evaluateOrder: params.evaluateOrder,
  });
  return refillRouteWithBudget({
    optimized,
    remainingCandidates: params.remainingCandidates,
    maxStops: params.maxStops,
    excludedByTravelBudget: params.excludedByTravelBudget,
    context: params.context,
    evaluateOrder: params.evaluateOrder,
    plannerContribution: params.plannerContribution,
  });
}
