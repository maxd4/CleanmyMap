import { NextResponse } from "next/server";
import { getSafeAuthSession } from "@/lib/auth/safe-session";
import { getCurrentUserLocationPreference } from "@/lib/auth/user-location";
import { trackRouteRecommendationUse } from "@/lib/gamification/progression";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import { handleApiError } from "@/lib/http/api-errors";
import {
  createServerRateLimitResponse,
  verifyRateLimit,
} from "@/lib/rate-limit/server";
import {
  loadRouteCandidateData,
  loadRouteEventPressure,
} from "./route.candidates";
import { resolveRouteOrigin } from "./route.origin";
import { selectRouteOriginWithinZone } from "@/lib/route/route-start-location";
import { planRouteRecommendation } from "./route.planning";
import { buildRouteRecommendationResponse } from "./route.response";
import type { RouteRecommendationResponseInput } from "./route.response.builders";
import {
  buildPlannerPollutionRelevance,
} from "./route.response.builders";
import { loadRouteEventCenteredAnchor } from "@/lib/route/route-event-centered-loader";
import { resolveEffectiveRiskFocus } from "@/lib/route/route-risk-focus";
import type { RouteStartSelection } from "@/lib/route/route-response-contract";
import { routeGuidedBudgetForMode } from "@/lib/route/route-planning-mode";
import { fetchPlannerWeatherContext } from "@/lib/weather/planner-weather";
import { loadActivePedestrianNetwork } from "@/lib/route/pedestrian-network-store";
import { loadActivePedestrianRiskProjection } from "@/lib/route/pedestrian-risk-projection-store";
import { isPedestrianRiskProjectionCompatible } from "@/lib/route/pedestrian-segment-route-planner";
import {
  buildRouteNearestRelevantProbePoints,
  createRouteNearestRelevantReference,
  findNearestRelevantRoute,
  ROUTE_NEAREST_RELEVANT_MAX_PROVIDER_CALLS,
} from "@/lib/route/route-nearest-relevant";
import { createRouteRoutingOperationBudget } from "@/lib/route/route-routing-operation-budget";
import {
  parseRouteRecommendationRequest,
  resolvePriorityVsTravel,
  ROUTE_RECOMMENDATION_RATE_LIMIT,
} from "./route.schema";

export const runtime = "nodejs";

function hasNetworkGeometry(planning: { routeGeometry: { mode: "network" | "fallback" }; groupRoutes?: readonly { routeGeometry: { mode: "network" | "fallback" } }[] }): boolean {
  return planning.groupRoutes && planning.groupRoutes.length > 0
    ? planning.groupRoutes.every(({ routeGeometry }) => routeGeometry.mode === "network")
    : planning.routeGeometry.mode === "network";
}

type RouteRecommendationOptions = Extract<ReturnType<typeof parseRouteRecommendationRequest>, { success: true }>["data"];
type RouteRecommendationContext = {
  origin: NonNullable<ReturnType<typeof resolveRouteOrigin>>;
  locationPreference: Awaited<ReturnType<typeof getCurrentUserLocationPreference>>;
  eventPressureContext: Awaited<ReturnType<typeof loadRouteEventPressure>>;
  candidateData: Awaited<ReturnType<typeof loadRouteCandidateData>>;
  planningMode: RouteRecommendationOptions["planningMode"];
  guidedBudget: ReturnType<typeof routeGuidedBudgetForMode>;
  effectiveTravelBudgetMinutes: number;
  eventCenteredAnchor: Awaited<ReturnType<typeof loadRouteEventCenteredAnchor>>;
  pedestrianRiskProjection: Awaited<ReturnType<typeof loadActivePedestrianRiskProjection>>;
  pedestrianNetwork: Awaited<ReturnType<typeof loadActivePedestrianNetwork>>;
  weatherContext: Awaited<ReturnType<typeof fetchPlannerWeatherContext>>;
  nearestRelevantReference: ReturnType<typeof createRouteNearestRelevantReference> | null;
  startZone: Extract<NonNullable<RouteRecommendationOptions["startLocation"]>, { mode: "zone" }>["zone"] | null;
};

async function loadRoutingNetworkContext(
  supabase: ReturnType<typeof getSupabaseServerClient>,
  options: RouteRecommendationOptions,
  origin: NonNullable<ReturnType<typeof resolveRouteOrigin>>,
  spatialCandidates: Awaited<ReturnType<typeof loadRouteCandidateData>>["spatialCandidates"],
  nearestRelevantProbePoints: ReturnType<typeof buildRouteNearestRelevantProbePoints>,
) {
  const points = [
    origin,
    ...(options.arrival ? [options.arrival] : []),
    ...spatialCandidates.map((candidate) => ({ latitude: candidate.latitude, longitude: candidate.longitude })),
    ...nearestRelevantProbePoints,
  ];
  const loadedPedestrianNetwork = await loadActivePedestrianNetwork(supabase, points);
  const pedestrianRiskProjection = await loadActivePedestrianRiskProjection(supabase, points);
  const pedestrianNetwork = loadedPedestrianNetwork
    && (!pedestrianRiskProjection || isPedestrianRiskProjectionCompatible(loadedPedestrianNetwork, pedestrianRiskProjection))
    ? loadedPedestrianNetwork
    : null;
  const weatherContext = await fetchPlannerWeatherContext({
    latitude: origin.latitude,
    longitude: origin.longitude,
    scheduledStartAt: options.scheduledStartAt,
    scheduledEndAt: options.scheduledEndAt,
  });
  return { pedestrianNetwork, pedestrianRiskProjection, weatherContext };
}

function resolveInitialRouteOrigin(
  options: RouteRecommendationOptions,
  locationPreference: RouteRecommendationContext["locationPreference"],
  startZone: RouteRecommendationContext["startZone"],
): { origin: ReturnType<typeof resolveRouteOrigin> } | { response: Response } {
  const preciseOrigin = options.startLocation?.mode === "precise" ? options.startLocation.origin : options.origin;
  const origin = resolveRouteOrigin(preciseOrigin, locationPreference?.arrondissement);
  return origin || startZone
    ? { origin }
    : { response: NextResponse.json({ error: "A route origin is required." }, { status: 422 }) };
}

function resolveOriginWithinConfirmedZone(
  origin: ReturnType<typeof resolveRouteOrigin>,
  startZone: RouteRecommendationContext["startZone"],
  candidateData: Awaited<ReturnType<typeof loadRouteCandidateData>>,
): { origin: NonNullable<ReturnType<typeof resolveRouteOrigin>> } | { response: Response } {
  const resolvedOrigin = startZone ? selectRouteOriginWithinZone(startZone, candidateData.spatialCandidates) : origin;
  if (!resolvedOrigin) {
    const message = startZone
      ? "Aucun départ piéton admissible n’a été trouvé dans la zone confirmée."
      : "A route origin is required.";
    return { response: NextResponse.json({ error: message }, { status: 422 }) };
  }
  return { origin: resolvedOrigin };
}

function createNearestRelevantReference(
  options: RouteRecommendationOptions,
  startZone: RouteRecommendationContext["startZone"],
  origin: RouteRecommendationContext["origin"],
) {
  if (options.searchMode !== "nearest_relevant") return null;
  return createRouteNearestRelevantReference({
    origin: startZone ? undefined : {
      ...origin,
      ...(options.startLocation?.mode === "precise" ? { label: options.startLocation.label } : {}),
    },
    zone: startZone ? {
      label: options.startLocation?.label ?? "Zone demandée",
      center: startZone.center,
      radiusKm: startZone.radiusKm,
      bounds: startZone.bounds,
    } : undefined,
  });
}

async function loadRouteRecommendationContext(
  supabase: ReturnType<typeof getSupabaseServerClient>,
  options: RouteRecommendationOptions,
): Promise<{ response: Response } | { context: RouteRecommendationContext }> {
  const eventPressurePromise = loadRouteEventPressure(supabase);
  const [locationPreference, eventPressureContext] = await Promise.all([
    getCurrentUserLocationPreference(),
    eventPressurePromise,
  ]);
  const startZone = options.startLocation?.mode === "zone" ? options.startLocation.zone : null;
  const initialOrigin = resolveInitialRouteOrigin(options, locationPreference, startZone);
  if ("response" in initialOrigin) return { response: initialOrigin.response };

  const planningMode = options.planningMode;
  const guidedBudget = routeGuidedBudgetForMode(planningMode, options.travelBudgetMinutes);
  const effectiveTravelBudgetMinutes = guidedBudget?.totalMinutes ?? options.travelBudgetMinutes;
  const eventCenteredAnchor = planningMode.type === "event-centered"
    ? await loadRouteEventCenteredAnchor(supabase, planningMode.eventId)
    : null;
  if (planningMode.type === "event-centered" && !eventCenteredAnchor) {
    return { response: NextResponse.json({ error: "A geolocated event is required for event-centered planning." }, { status: 422 }) };
  }

  const candidateData = await loadRouteCandidateData(
    supabase,
    eventCenteredAnchor ? [eventCenteredAnchor.id] : [],
  );
  const candidateOrigin = resolveOriginWithinConfirmedZone(initialOrigin.origin, startZone, candidateData);
  if ("response" in candidateOrigin) return { response: candidateOrigin.response };
  const { origin } = candidateOrigin;
  const nearestRelevantReference = createNearestRelevantReference(options, startZone, origin);
  const nearestRelevantProbePoints = nearestRelevantReference
    ? buildRouteNearestRelevantProbePoints(nearestRelevantReference)
    : [];
  const routingContext = await loadRoutingNetworkContext(
    supabase,
    options,
    origin,
    candidateData.spatialCandidates,
    nearestRelevantProbePoints,
  );
  return {
    context: {
      origin,
      locationPreference,
      eventPressureContext,
      candidateData,
      planningMode,
      guidedBudget,
      effectiveTravelBudgetMinutes,
      eventCenteredAnchor,
      ...routingContext,
      nearestRelevantReference,
      startZone,
    },
  };
}

function createRoutePlanningOperations(options: RouteRecommendationOptions, context: RouteRecommendationContext) {
  const priorityVsTravel = resolvePriorityVsTravel(options);
  const effectiveRiskFocus = resolveEffectiveRiskFocus({ pickupPreference: options.pickupPreference, riskFocus: options.riskFocus });
  const buildPlanning = (
    candidateOrigin: typeof context.origin,
    candidateArrival: typeof options.arrival,
    candidateTopology: typeof options.routeTopology,
    signal?: AbortSignal,
    routingBudget?: import("@/lib/route/route-routing-operation-budget").RouteRoutingOperationBudget,
  ) => planRouteRecommendation({
    origin: candidateOrigin,
    arrival: candidateArrival,
    routeTopology: candidateTopology,
    spatialCandidates: context.candidateData.spatialCandidates,
    parisPressureSnapshot: null,
    pedestrianRiskProjection: context.pedestrianRiskProjection,
    municipalCleaningSnapshot: context.candidateData.municipalCleaningSnapshot,
    travelBudgetMinutes: context.effectiveTravelBudgetMinutes,
    maxStops: options.maxStops,
    priorityVsTravel,
    volunteers: options.volunteers,
    groupCount: options.groupCount,
    effectiveRiskFocus,
    planningMode: context.planningMode,
    guidedBudget: context.guidedBudget ?? undefined,
    eventCenteredAnchor: context.eventCenteredAnchor,
    eventSignalContext: context.candidateData.routeEventSignalContext,
    recentCleaningRoutes: context.candidateData.recentCleaningCooldownHistory.routes,
    recentCleaningSourceStatus: context.candidateData.recentCleaningCooldownHistory.sourceStatus,
    recentCleaningAsOf: context.candidateData.recentCleaningAsOf,
    weatherContext: context.weatherContext,
    pedestrianNetwork: context.pedestrianNetwork,
    signal,
    routingBudget,
  });
  const buildResponseInput = (
    candidateOrigin: typeof context.origin,
    candidateArrival: typeof options.arrival,
    candidateTopology: typeof options.routeTopology,
    planning: Awaited<ReturnType<typeof buildPlanning>>,
    nearestRelevantSearch?: RouteRecommendationResponseInput["nearestRelevantSearch"],
    startLocation: RouteStartSelection | undefined = options.startLocation,
  ): RouteRecommendationResponseInput => ({
    origin: candidateOrigin,
    arrival: candidateArrival,
    routeTopology: candidateTopology,
    locationPreference: context.locationPreference,
    eventPressureContext: context.eventPressureContext,
    candidateData: context.candidateData,
    planning,
    planningMode: context.planningMode,
    guidedBudget: context.guidedBudget ?? undefined,
    maxStops: options.maxStops,
    travelBudgetMinutes: context.effectiveTravelBudgetMinutes,
    priorityVsTravel,
    volunteers: options.volunteers,
    groupCount: options.groupCount,
    pickupPreference: options.pickupPreference,
    weatherContext: context.weatherContext,
    startLocation,
    pedestrianRiskProjection: context.pedestrianRiskProjection,
    ...(nearestRelevantSearch ? { nearestRelevantSearch } : {}),
  });
  return { buildPlanning, buildResponseInput, priorityVsTravel };
}

async function selectNearestRelevantResponseInput(params: {
  request: Request;
  options: RouteRecommendationOptions;
  context: RouteRecommendationContext;
  buildPlanning: ReturnType<typeof createRoutePlanningOperations>["buildPlanning"];
  buildResponseInput: ReturnType<typeof createRoutePlanningOperations>["buildResponseInput"];
  initialPlanning: Awaited<ReturnType<ReturnType<typeof createRoutePlanningOperations>["buildPlanning"]>>;
  initialResponseInput: RouteRecommendationResponseInput;
  routingBudget?: ReturnType<typeof createRouteRoutingOperationBudget>;
}): Promise<RouteRecommendationResponseInput> {
  const { request, options, context, buildPlanning, buildResponseInput, initialPlanning, initialResponseInput, routingBudget } = params;
  if (options.searchMode !== "nearest_relevant" || !context.nearestRelevantReference) return initialResponseInput;
  const alternativePlans = new Map<string, typeof initialPlanning>();
  const nearestSearch = await findNearestRelevantRoute({
    graph: context.pedestrianNetwork,
    reference: context.nearestRelevantReference,
    baseline: {
      relevance: buildPlannerPollutionRelevance(initialResponseInput),
      withinBudget: initialPlanning.routeGeometry.durationMinutes <= context.effectiveTravelBudgetMinutes,
      loopVerified: initialPlanning.routeGeometry.isLoop,
      routingStatus: hasNetworkGeometry(initialPlanning) ? "network" : "fallback",
      providerCalls: initialPlanning.finalRoutingReconciliation?.providerCalls ?? 0,
    },
    evaluate: async (candidateOrigin, signal, routingBudget) => {
      if (signal.aborted) return null;
      const candidatePlanning = await buildPlanning(candidateOrigin, undefined, "loop", signal, routingBudget);
      if (signal.aborted) return null;
      const candidateInput = buildResponseInput(candidateOrigin, undefined, "loop", candidatePlanning);
      alternativePlans.set(`${candidateOrigin.latitude.toFixed(7)}:${candidateOrigin.longitude.toFixed(7)}`, candidatePlanning);
      const candidateGroupRoutes = candidatePlanning.groupRoutes ?? [];
      return {
        relevance: buildPlannerPollutionRelevance(candidateInput),
        withinBudget: candidateGroupRoutes.length > 0
          ? candidateGroupRoutes.every((group) => group.withinBudget)
          : candidatePlanning.routeGeometry.durationMinutes <= context.effectiveTravelBudgetMinutes,
        loopVerified: candidatePlanning.routeGeometry.isLoop && candidateGroupRoutes.every((group) => group.routeGeometry.isLoop),
        routingStatus: hasNetworkGeometry(candidatePlanning) ? "network" : "fallback",
        providerCalls: candidatePlanning.finalRoutingReconciliation?.providerCalls ?? 0,
      };
    },
    signal: request.signal,
    routingBudget,
  });
  if (!nearestSearch.selected) return buildResponseInput(
    context.origin,
    options.arrival,
    options.routeTopology,
    initialPlanning,
    nearestSearch.search,
  );
  const selectedOrigin = nearestSearch.selected.origin;
  const selectedPlanning = alternativePlans.get(`${selectedOrigin.latitude.toFixed(7)}:${selectedOrigin.longitude.toFixed(7)}`);
  if (!selectedPlanning) return initialResponseInput;
  return buildResponseInput(
    selectedOrigin,
    undefined,
    "loop",
    selectedPlanning,
    nearestSearch.search,
    options.startLocation ? { ...options.startLocation, resolvedOrigin: selectedOrigin } : undefined,
  );
}

async function createSelectedRouteResponseInput(request: Request, options: RouteRecommendationOptions, context: RouteRecommendationContext) {
  const operations = createRoutePlanningOperations(options, context);
  const routingBudget = options.searchMode === "nearest_relevant"
    ? createRouteRoutingOperationBudget({ limit: ROUTE_NEAREST_RELEVANT_MAX_PROVIDER_CALLS })
    : undefined;
  const initialPlanning = await operations.buildPlanning(
    context.origin,
    options.arrival,
    options.routeTopology,
    undefined,
    routingBudget,
  );
  const initialResponseInput = operations.buildResponseInput(context.origin, options.arrival, options.routeTopology, initialPlanning);
  return selectNearestRelevantResponseInput({
    request,
    options,
    context,
    ...operations,
    initialPlanning,
    initialResponseInput,
    routingBudget,
  });
}

async function trackRecommendationUse(supabase: ReturnType<typeof getSupabaseServerClient>, userId: string) {
  try {
    await trackRouteRecommendationUse(supabase, { userId });
  } catch (progressionError) {
    console.error("Progression tracking failed for route recommendation", {
      userId,
      message: progressionError instanceof Error ? progressionError.message : String(progressionError),
    });
  }
}

export async function POST(request: Request) {
  const session = await getSafeAuthSession();
  const userId = session.userId;
  if (!userId) {
    return unauthorizedJsonResponse();
  }

  const rateLimit = await verifyRateLimit(
    request,
    ROUTE_RECOMMENDATION_RATE_LIMIT,
  );
  const rateLimitResponse = createServerRateLimitResponse(
    rateLimit.allowed,
    rateLimit.retryAfter,
    rateLimit,
  );
  if (rateLimitResponse) {
    return rateLimitResponse;
  }

  let rawPayload: unknown;
  try {
    rawPayload = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid JSON payload" },
      { status: 400 },
    );
  }

  const parsed = parseRouteRecommendationRequest(rawPayload);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid payload", details: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }

    const options = parsed.data;
  try {
    const supabase = getSupabaseServerClient(true);
    const contextResult = await loadRouteRecommendationContext(supabase, options);
    if ("response" in contextResult) return contextResult.response;
    const responseInput = await createSelectedRouteResponseInput(request, options, contextResult.context);
    const response = buildRouteRecommendationResponse(responseInput);
    await trackRecommendationUse(supabase, userId);
    return response;
  } catch (error) {
    return handleApiError(error, "POST /api/route/recommend");
  }
}
