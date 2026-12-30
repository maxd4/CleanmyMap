import type { PedestrianNetworkGraph } from "./pedestrian-network";
import { travelMinutesForDistance, type RoutePlannerOrigin } from "./route-planner";
import { ROUTE_POLLUTION_RELEVANCE_POLICY, type RoutePollutionRelevanceAssessment } from "./route-pollution-relevance";
import { nodeCoordinates, candidateNodesForRadius } from "./route-nearest-candidate-selection";
import type { RouteNearestRelevantReference } from "./route-nearest-candidate-contract";
import { createRouteRoutingOperationBudget, type RouteRoutingOperationBudget } from "./route-routing-operation-budget";

const ROUTE_NEAREST_RELEVANT_POLICY_VERSION = "route-nearest-relevant-v1" as const;

export const ROUTE_NEAREST_RELEVANT_RADII_KM = [0.5, 1, 2, 3, 5] as const;
const ROUTE_NEAREST_RELEVANT_MAX_PLAN_EVALUATIONS = 40;
export const ROUTE_NEAREST_RELEVANT_MAX_PROVIDER_CALLS = 4;
const ROUTE_NEAREST_RELEVANT_PLAN_TIMEOUT_MS = 3_000;
const ROUTE_NEAREST_RELEVANT_SEARCH_TIMEOUT_MS = 12_000;

type RouteNearestRelevantBestAttempt = {
  score: number | null;
  confidenceScore: number | null;
  sufficient: false;
  radiusKm: number;
  accessDistanceKm: number;
  rendezvous: RoutePlannerOrigin;
  routingStatus: "network" | "fallback";
};

export type RouteNearestRelevantSearch = {
  schemaVersion: typeof ROUTE_NEAREST_RELEVANT_POLICY_VERSION;
  status: "found" | "not_found" | "unavailable";
  reason:
    | "found"
    | "no_admissible_route"
    | "score_below_threshold"
    | "group_below_threshold"
    | "confidence_insufficient"
    | "score_unavailable"
    | "network_unavailable"
    | "no_candidate"
    | "quota_exhausted"
    | "evaluation_failed";
  requestedOrigin: {
    kind: "precise" | "zone";
    center: { latitude: number; longitude: number };
    source: RoutePlannerOrigin["source"] | "zone";
    label?: string;
    radiusKm?: number;
  };
  rendezvous: {
    latitude: number;
    longitude: number;
    source: "planner";
  } | null;
  accessDistanceKm: number | null;
  accessDurationMinutes: number | null;
  radiusKm: number | null;
  scoreBefore: number | null;
  scoreAfter: number | null;
  confidenceBefore: number | null;
  confidenceAfter: number | null;
  routingStatus: "network" | "fallback" | "unavailable";
  triedRadiiKm: number[];
  candidatesEvaluated: number;
  plansEvaluated: number;
  bestAttempt: RouteNearestRelevantBestAttempt | null;
  policy: {
    version: typeof ROUTE_NEAREST_RELEVANT_POLICY_VERSION;
    acceptanceScore: 65;
    minimumConfidenceScore: number;
    radiiKm: readonly number[];
  };
  limitations: string[];
};

type PlanEvaluation = {
  relevance: RoutePollutionRelevanceAssessment;
  withinBudget: boolean;
  loopVerified: boolean;
  routingStatus: "network" | "fallback";
  providerCalls?: number;
};

type TimedEvaluation = {
  result: PlanEvaluation | null;
  timedOut: boolean;
  failed: boolean;
  aborted: boolean;
};

type CandidateEvaluation = {
  origin: RoutePlannerOrigin;
  radiusKm: number;
  accessDistanceKm: number;
  result: PlanEvaluation;
};

export type RouteNearestRelevantSearchResult = {
  search: RouteNearestRelevantSearch;
  selected: CandidateEvaluation | null;
};

function round(value: number, digits = 2): number {
  return Number(value.toFixed(digits));
}
function assessmentIsSufficient(assessment: RoutePollutionRelevanceAssessment): boolean {
  const groupAssessments =
    assessment.groups.length > 0
      ? assessment.groups
      : [
          {
            score: assessment.score,
            confidence: assessment.confidence,
            status: assessment.status === "evaluated" ? "available" : "unavailable",
            warning: assessment.warning,
          },
        ];
  return (
    assessment.status === "evaluated" &&
    assessment.score !== null &&
    assessment.score >= 65 &&
    assessment.confidence.score !== null &&
    assessment.confidence.score >= ROUTE_POLLUTION_RELEVANCE_POLICY.minimumConfidenceScore &&
    groupAssessments.every(
      (group) =>
        group.status !== "unavailable" &&
        group.score !== null &&
        group.score >= 65 &&
        group.confidence.score !== null &&
        group.confidence.score >= ROUTE_POLLUTION_RELEVANCE_POLICY.minimumConfidenceScore &&
        group.warning === "none",
    )
  );
}

function compareAcceptable(left: CandidateEvaluation, right: CandidateEvaluation): number {
  return (
    left.accessDistanceKm - right.accessDistanceKm ||
    (right.result.relevance.score ?? -1) - (left.result.relevance.score ?? -1) ||
    left.origin.latitude - right.origin.latitude ||
    left.origin.longitude - right.origin.longitude
  );
}

function compareBestAttempt(left: CandidateEvaluation, right: CandidateEvaluation): number {
  return (
    (right.result.relevance.score ?? -1) - (left.result.relevance.score ?? -1) ||
    left.accessDistanceKm - right.accessDistanceKm ||
    left.origin.latitude - right.origin.latitude ||
    left.origin.longitude - right.origin.longitude
  );
}

function isAborted(signal: AbortSignal | undefined): boolean {
  return Boolean(signal?.aborted);
}

async function evaluateWithTimeout(
  evaluate: (origin: RoutePlannerOrigin, signal: AbortSignal, budget: RouteRoutingOperationBudget) => Promise<PlanEvaluation | null>,
  origin: RoutePlannerOrigin,
  timeoutMs: number,
  routingBudget: RouteRoutingOperationBudget,
  parentSignal?: AbortSignal,
): Promise<TimedEvaluation> {
  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
  const controller = new AbortController();
  if (parentSignal?.aborted) return { result: null, timedOut: false, failed: false, aborted: true };
  const abortExternal = () => controller.abort();
  parentSignal?.addEventListener("abort", abortExternal, { once: true });
  try {
    const evaluation = evaluationPromise(evaluate, origin, routingBudget, controller.signal);
    const timeout = timeoutPromise(timeoutMs, controller, (handle) => (timeoutHandle = handle));
    const aborted = abortPromise(parentSignal);
    return await Promise.race(aborted ? [evaluation, timeout, aborted] : [evaluation, timeout]);
  } finally {
    if (timeoutHandle) clearTimeout(timeoutHandle);
    parentSignal?.removeEventListener("abort", abortExternal);
  }
}

function evaluationPromise(
  evaluate: NearestSearchInput["evaluate"],
  origin: RoutePlannerOrigin,
  budget: RouteRoutingOperationBudget,
  signal: AbortSignal,
): Promise<TimedEvaluation> {
  return Promise.resolve()
    .then(() => evaluate(origin, signal, budget))
    .then((result) => ({ result, timedOut: false, failed: false, aborted: false }))
    .catch(() => ({ result: null, timedOut: false, failed: !signal.aborted, aborted: signal.aborted }));
}

function timeoutPromise(timeoutMs: number, controller: AbortController, setHandle: (handle: ReturnType<typeof setTimeout>) => void): Promise<TimedEvaluation> {
  return new Promise((resolve) => {
    setHandle(
      setTimeout(() => {
        controller.abort();
        resolve({ result: null, timedOut: true, failed: false, aborted: false });
      }, timeoutMs),
    );
  });
}

function abortPromise(parentSignal: AbortSignal | undefined): Promise<TimedEvaluation> | null {
  if (!parentSignal) return null;
  return new Promise((resolve) => {
    parentSignal.addEventListener("abort", () => resolve({ result: null, timedOut: false, failed: false, aborted: true }), { once: true });
  });
}

function emptySearch(
  reference: RouteNearestRelevantReference,
  baseline: PlanEvaluation,
  reason: RouteNearestRelevantSearch["reason"],
  status: RouteNearestRelevantSearch["status"],
  overrides: Partial<RouteNearestRelevantSearch> = {},
): RouteNearestRelevantSearch {
  return {
    schemaVersion: ROUTE_NEAREST_RELEVANT_POLICY_VERSION,
    status,
    reason,
    requestedOrigin: {
      kind: reference.kind,
      center: { latitude: reference.center[0], longitude: reference.center[1] },
      source: reference.source,
      ...(reference.label ? { label: reference.label } : {}),
      ...(reference.radiusKm !== undefined ? { radiusKm: reference.radiusKm } : {}),
      ...(reference.bounds ? { bounds: { ...reference.bounds } } : {}),
    },
    rendezvous: null,
    accessDistanceKm: null,
    accessDurationMinutes: null,
    radiusKm: null,
    scoreBefore: baseline.relevance.score,
    scoreAfter: null,
    confidenceBefore: baseline.relevance.confidence.score,
    confidenceAfter: null,
    routingStatus: "unavailable",
    triedRadiiKm: [],
    candidatesEvaluated: 0,
    plansEvaluated: 0,
    bestAttempt: null,
    policy: {
      version: ROUTE_NEAREST_RELEVANT_POLICY_VERSION,
      acceptanceScore: 65,
      minimumConfidenceScore: ROUTE_POLLUTION_RELEVANCE_POLICY.minimumConfidenceScore,
      radiiKm: ROUTE_NEAREST_RELEVANT_RADII_KM,
    },
    limitations: [],
    ...overrides,
  };
}

function deriveSearchFailureReason(input: {
  candidateCount: number;
  evaluatedCount: number;
  networkAccessFailures: number;
  failedAttempts: number;
  quotaExhausted: boolean;
  hasScore: boolean;
  hasConfidence: boolean;
  bestAttempt: CandidateEvaluation | null;
}): RouteNearestRelevantSearch["reason"] {
  const earlyFailure = noEvaluationFailureReason(input);
  if (earlyFailure) return earlyFailure;
  if (input.evaluatedCount > 0 && !input.hasScore) return "score_unavailable";
  if (!input.hasConfidence) return "confidence_insufficient";
  if (input.bestAttempt?.result.relevance.groups.some((group) => group.score === null || group.score < 65 || group.warning !== "none")) return "group_below_threshold";
  if (input.bestAttempt && (input.bestAttempt.result.relevance.score ?? 0) < 65) return "score_below_threshold";
  return "no_admissible_route";
}

function noEvaluationFailureReason(input: {
  candidateCount: number;
  evaluatedCount: number;
  networkAccessFailures: number;
  failedAttempts: number;
  quotaExhausted: boolean;
}): RouteNearestRelevantSearch["reason"] | null {
  if (input.candidateCount === 0) return "no_candidate";
  if (input.quotaExhausted && input.evaluatedCount === 0) return "quota_exhausted";
  if (input.failedAttempts > 0 && input.evaluatedCount === 0) return "evaluation_failed";
  if (input.evaluatedCount === 0 && input.networkAccessFailures > 0) return "network_unavailable";
  return null;
}

type NearestSearchInput = {
  graph: PedestrianNetworkGraph | null;
  reference: RouteNearestRelevantReference;
  baseline: PlanEvaluation;
  evaluate: (origin: RoutePlannerOrigin, signal: AbortSignal, budget: RouteRoutingOperationBudget) => Promise<PlanEvaluation | null>;
  signal?: AbortSignal;
  routingBudget?: RouteRoutingOperationBudget;
};

type SearchProgress = {
  evaluated: CandidateEvaluation[];
  triedRadiiKm: number[];
  attemptsEvaluated: number;
  providerCalls: number;
  timedOutAttempts: number;
  failedAttempts: number;
  networkAccessFailures: number;
  candidateCount: number;
  quotaExhausted: boolean;
  searchTimedOut: boolean;
  searchAborted: boolean;
};

function newSearchProgress(providerCalls: number): SearchProgress {
  return {
    evaluated: [],
    triedRadiiKm: [],
    attemptsEvaluated: 0,
    providerCalls,
    timedOutAttempts: 0,
    failedAttempts: 0,
    networkAccessFailures: 0,
    candidateCount: 0,
    quotaExhausted: false,
    searchTimedOut: false,
    searchAborted: false,
  };
}

async function evaluateRadiusCandidates(
  input: NearestSearchInput,
  nodes: ReturnType<typeof nodeCoordinates>,
  radiusKm: number,
  previousRadiusKm: number,
  startedAt: number,
  routingBudget: RouteRoutingOperationBudget,
  progress: SearchProgress,
): Promise<CandidateEvaluation | null> {
  const graph = input.graph;
  if (!graph) return null;
  const candidateResult = candidateNodesForRadius(nodes, input.reference, previousRadiusKm, radiusKm, graph, {
    signal: input.signal,
    deadlineMs: startedAt + ROUTE_NEAREST_RELEVANT_SEARCH_TIMEOUT_MS,
  });
  progress.candidateCount += candidateResult.considered;
  progress.networkAccessFailures += candidateResult.networkAccessFailures;
  progress.searchTimedOut ||= candidateResult.timedOut;
  progress.searchAborted ||= candidateResult.aborted;
  const successfulPlans: CandidateEvaluation[] = [];

  for (const candidate of candidateResult.candidates) {
    const evaluation = await evaluateCandidate(input, candidate, radiusKm, startedAt, routingBudget, progress);
    if (evaluation === "stop") break;
    if (!evaluation) continue;
    progress.evaluated.push(evaluation);
    if (evaluation.result.routingStatus === "network" && assessmentIsSufficient(evaluation.result.relevance) && evaluation.result.withinBudget && evaluation.result.loopVerified) successfulPlans.push(evaluation);
    if (routingBudget.remaining() === 0) break;
  }
  return [...successfulPlans].sort(compareAcceptable)[0] ?? null;
}

async function evaluateCandidate(
  input: NearestSearchInput,
  candidate: { point: readonly [number, number]; accessDistanceKm: number },
  radiusKm: number,
  startedAt: number,
  routingBudget: RouteRoutingOperationBudget,
  progress: SearchProgress,
): Promise<CandidateEvaluation | "stop" | null> {
  if (isAborted(input.signal) || progress.attemptsEvaluated >= ROUTE_NEAREST_RELEVANT_MAX_PLAN_EVALUATIONS) {
    progress.searchAborted ||= isAborted(input.signal);
    return "stop";
  }
  if (routingBudget.remaining() < 1) {
    progress.quotaExhausted = true;
    return "stop";
  }
  const remainingMs = ROUTE_NEAREST_RELEVANT_SEARCH_TIMEOUT_MS - (Date.now() - startedAt);
  if (remainingMs <= 0) {
    progress.searchTimedOut = true;
    return "stop";
  }
  const origin: RoutePlannerOrigin = { latitude: candidate.point[0], longitude: candidate.point[1], source: "planner" };
  const evaluation = await evaluateWithTimeout(input.evaluate, origin, Math.min(ROUTE_NEAREST_RELEVANT_PLAN_TIMEOUT_MS, remainingMs), routingBudget, input.signal);
  progress.attemptsEvaluated += 1;
  progress.providerCalls = routingBudget.consumed;
  progress.quotaExhausted ||= routingBudget.remaining() === 0;
  progress.timedOutAttempts += Number(evaluation.timedOut);
  progress.failedAttempts += Number(evaluation.failed);
  progress.searchAborted ||= evaluation.aborted;
  if (evaluation.aborted) return "stop";
  if (!evaluation.result) return null;
  return { origin, radiusKm, accessDistanceKm: round(candidate.accessDistanceKm), result: evaluation.result };
}

function foundSearchResult(input: NearestSearchInput, selected: CandidateEvaluation, progress: SearchProgress): RouteNearestRelevantSearchResult {
  return {
    selected,
    search: {
      ...emptySearch(input.reference, input.baseline, "found", "found"),
      rendezvous: { latitude: selected.origin.latitude, longitude: selected.origin.longitude, source: "planner" },
      accessDistanceKm: selected.accessDistanceKm,
      accessDurationMinutes: Math.round(travelMinutesForDistance(selected.accessDistanceKm)),
      radiusKm: selected.radiusKm,
      scoreAfter: selected.result.relevance.score,
      confidenceAfter: selected.result.relevance.confidence.score,
      routingStatus: selected.result.routingStatus,
      triedRadiiKm: progress.triedRadiiKm,
      candidatesEvaluated: progress.attemptsEvaluated,
      plansEvaluated: progress.attemptsEvaluated,
      limitations: [
        "La recherche est bornée à huit candidats par rayon ; l’accès est mesuré sur le graphe piéton dirigé depuis " +
          (input.reference.kind === "zone" ? "un point d’accès vérifié dans la zone." : "le départ précis demandé."),
      ],
    },
  };
}

function failedSearchResult(input: NearestSearchInput, progress: SearchProgress): RouteNearestRelevantSearchResult {
  const bestAttempt = [...progress.evaluated].filter(({ result }) => result.relevance.score !== null && result.relevance.confidence.score !== null).sort(compareBestAttempt)[0] ?? null;
  const reason = deriveSearchFailureReason({
    candidateCount: progress.candidateCount,
    evaluatedCount: progress.evaluated.length,
    networkAccessFailures: progress.networkAccessFailures,
    failedAttempts: progress.failedAttempts,
    quotaExhausted: progress.quotaExhausted,
    hasScore: progress.evaluated.some(({ result }) => result.relevance.score !== null),
    hasConfidence: progress.evaluated.some(({ result }) => result.relevance.confidence.score !== null),
    bestAttempt,
  });
  const status = (reason === "network_unavailable" || reason === "no_candidate") && progress.evaluated.length === 0 ? "unavailable" : "not_found";
  return {
    selected: null,
    search: {
      ...emptySearch(input.reference, input.baseline, reason, status),
      triedRadiiKm: progress.triedRadiiKm,
      candidatesEvaluated: progress.attemptsEvaluated,
      plansEvaluated: progress.attemptsEvaluated,
      routingStatus: bestAttempt?.result.routingStatus ?? "unavailable",
      bestAttempt: bestAttempt
        ? {
            score: bestAttempt.result.relevance.score,
            confidenceScore: bestAttempt.result.relevance.confidence.score,
            sufficient: false,
            radiusKm: bestAttempt.radiusKm,
            accessDistanceKm: bestAttempt.accessDistanceKm,
            rendezvous: bestAttempt.origin,
            routingStatus: bestAttempt.result.routingStatus,
          }
        : null,
      limitations: failureLimitations(reason, progress),
    },
  };
}

function failureLimitations(reason: RouteNearestRelevantSearch["reason"], progress: SearchProgress): string[] {
  return [
    "Aucune boucle ne respecte simultanément le seuil de pertinence, la confiance, la sécurité et les budgets dans les rayons explorés.",
    ...(reason === "network_unavailable" ? ["Aucun chemin piéton dirigé vérifiable ne relie les candidats à un point d’accès admissible de la zone ou au départ précis."] : []),
    ...(reason === "no_candidate" ? ["Aucun rendez-vous admissible n’a été trouvé dans les rayons explorés."] : []),
    ...(reason === "quota_exhausted" ? ["Le quota fournisseur était épuisé avant une première évaluation."] : []),
    ...(reason === "evaluation_failed" ? ["Les évaluations disponibles ont échoué avant de produire un score."] : []),
    ...(progress.timedOutAttempts > 0 ? [`${progress.timedOutAttempts} évaluation(s) ont expiré après ${ROUTE_NEAREST_RELEVANT_PLAN_TIMEOUT_MS} ms.`] : []),
    ...(progress.failedAttempts > 0 ? [`${progress.failedAttempts} évaluation(s) fournisseur ont échoué et ont été comptées dans le quota.`] : []),
    ...(progress.searchTimedOut ? [`Le budget global de ${ROUTE_NEAREST_RELEVANT_SEARCH_TIMEOUT_MS} ms a été atteint.`] : []),
    ...(progress.searchAborted ? ["La recherche a été annulée avant toute opération de routage ultérieure."] : []),
  ];
}

export async function findNearestRelevantRoute(input: NearestSearchInput): Promise<RouteNearestRelevantSearchResult> {
  if (isAborted(input.signal)) {
    return {
      selected: null,
      search: emptySearch(input.reference, input.baseline, "no_admissible_route", "unavailable", {
        limitations: ["La recherche a été annulée avant toute opération de routage."],
      }),
    };
  }
  if (!input.graph || input.graph.edges.length === 0) {
    return {
      search: emptySearch(input.reference, input.baseline, "network_unavailable", "unavailable", {
        limitations: ["Le graphe piéton actif est indisponible ou ne couvre pas la recherche bornée."],
      }),
      selected: null,
    };
  }

  const nodes = nodeCoordinates(input.graph);
  if (nodes.length === 0) {
    return {
      search: emptySearch(input.reference, input.baseline, "network_unavailable", "unavailable", {
        limitations: ["Aucun départ piéton admissible n’est couvert par le graphe actif dans Paris intra-muros."],
      }),
      selected: null,
    };
  }

  const routingBudget =
    input.routingBudget ??
    createRouteRoutingOperationBudget({
      limit: ROUTE_NEAREST_RELEVANT_MAX_PROVIDER_CALLS,
      consumed: input.baseline.providerCalls ?? 0,
    });
  const progress = newSearchProgress(routingBudget.consumed);
  let previousRadiusKm = 0;
  const startedAt = Date.now();
  for (const radiusKm of ROUTE_NEAREST_RELEVANT_RADII_KM) {
    progress.triedRadiiKm.push(radiusKm);
    const selected = await evaluateRadiusCandidates(input, nodes, radiusKm, previousRadiusKm, startedAt, routingBudget, progress);
    if (selected) return foundSearchResult(input, selected, progress);
    previousRadiusKm = radiusKm;
    if (progress.searchAborted || progress.searchTimedOut || progress.attemptsEvaluated >= ROUTE_NEAREST_RELEVANT_MAX_PLAN_EVALUATIONS || progress.providerCalls >= ROUTE_NEAREST_RELEVANT_MAX_PROVIDER_CALLS) break;
  }
  return failedSearchResult(input, progress);
}
