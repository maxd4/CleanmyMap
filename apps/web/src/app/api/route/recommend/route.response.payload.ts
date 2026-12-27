import {
  buildHotspots,
  buildProactiveAssistant,
  defaultRouteAssistantPayload,
} from "@/lib/route/recommendation-assistant";
import { ROUTE_PLANNER_ENGINE_VERSION } from "@/lib/route/route-planner";
import {
  buildUnknownStreetCleaningCorridorHandoff,
} from "@/lib/route/street-cleaning-corridor";
import type { RouteStop } from "@/lib/route/route-contract";
import type { RouteRecommendationResponse } from "@/lib/route/route-response-contract";
import { ROUTE_ORGANIZATION_MARGIN_MINUTES } from "@/lib/route/route-operational-budget";
import { buildRouteRiskHeatmap } from "@/lib/route/route-risk-heatmap-contract";
import {
  type OperationalContext,
  type ProofContext,
  type RouteRecommendationResponseInput,
} from "./route.response.builders";

type CommonPayloadInput = {
  input: RouteRecommendationResponseInput;
  context: OperationalContext;
  proofs: ProofContext;
  withinBudget: boolean;
  travelDistanceKm: number;
  travelMinutes: number;
  stops: RouteStop[];
  scoreBreakdown: RouteRecommendationResponse["scoreBreakdown"];
  tradeoffs: string[];
  proactiveAssistant: RouteRecommendationResponse["proactiveAssistant"];
};

function finalGeometryTotals(context: OperationalContext): {
  distanceKm: number;
  durationMinutes: number;
} {
  if (context.groupRoutes.length === 0) {
    return {
      distanceKm: context.multiRoute.totalDistanceKm,
      durationMinutes: context.multiRoute.totalDurationMinutes,
    };
  }
  return context.groupRoutes.reduce(
    (totals, group) => ({
      distanceKm: totals.distanceKm + Math.max(0, group.routeGeometry.distanceKm),
      durationMinutes: totals.durationMinutes + Math.max(0, group.routeGeometry.durationMinutes),
    }),
    { distanceKm: 0, durationMinutes: 0 },
  );
}

function guidedGroupsWithinBudget(
  input: RouteRecommendationResponseInput,
  context: OperationalContext,
): boolean | null {
  if (input.planningMode?.type !== "territorial-guided") return null;
  return context.groupRoutes.length > 0 && context.groupRoutes.every((group) =>
    group.withinBudget && group.guidedRouting?.budget.withinBudget === true,
  );
}

function buildPlannerRiskContext(input: RouteRecommendationResponseInput) {
  if (!input.pedestrianRiskProjection) return undefined;
  return {
    schemaVersion: "route-planner-risk-context-v1" as const,
    riskFocus: input.planning.predictionSummary.riskFocus,
    source: "materialized_pedestrian_risk_projection" as const,
    modelVersion: input.pedestrianRiskProjection.sourceVersions.riskModelVersion,
    projectionKey: input.pedestrianRiskProjection.projectionKey,
    projectionVersionId: input.pedestrianRiskProjection.projectionVersionId,
    networkVersionId: input.pedestrianRiskProjection.networkVersionId,
    predictionStatus: input.planning.predictionSummary.status,
    consideredSegments: input.pedestrianRiskProjection.counts.projectedSegments,
    selectedSegments: input.planning.segmentSelection?.selectedSegments ?? 0,
    generatedAt: input.pedestrianRiskProjection.generatedAt,
  };
}

function buildArrival(input: RouteRecommendationResponseInput) {
  if (input.arrival) return { ...input.arrival, source: input.arrival.source };
  if (input.planning.routeGeometry.isLoop) return { ...input.origin, source: "planner" as const };
  const endpoint = input.planning.routeGeometry.coordinates.at(-1);
  return endpoint
    ? { latitude: endpoint[0], longitude: endpoint[1], source: "planner" as const }
    : null;
}

function buildLoopSummary(input: RouteRecommendationResponseInput, routeTopology: "loop" | "open") {
  const { routeGeometry } = input.planning;
  return {
    isLoop: routeTopology === "loop",
    origin: input.origin,
    ...(input.startLocation ? { startLocation: structuredClone(input.startLocation) } : {}),
    returnDistanceKm: routeTopology === "loop" ? routeGeometry.returnLeg?.distanceKm ?? 0 : 0,
    returnMinutes: routeTopology === "loop" ? routeGeometry.returnLeg?.estimatedMinutes ?? 0 : 0,
    budgetRemainingMinutes: Math.max(0, input.travelBudgetMinutes - Math.max(0, routeGeometry.durationMinutes)),
  };
}

function buildOptionalPayloadParts(
  input: RouteRecommendationResponseInput,
  riskHeatmap: ReturnType<typeof buildRouteRiskHeatmap>,
  plannerRiskContext: ReturnType<typeof buildPlannerRiskContext>,
): Partial<RouteRecommendationResponse> {
  const { planning } = input;
  return {
    ...(input.weatherContext ? { weatherContext: input.weatherContext } : {}),
    streetCleaningCorridors: planning.streetCleaningCorridors ?? buildUnknownStreetCleaningCorridorHandoff(),
    ...(input.nearestRelevantSearch ? { nearestRelevantSearch: input.nearestRelevantSearch } : {}),
    ...(riskHeatmap ? { riskHeatmap } : {}),
    ...(plannerRiskContext ? { plannerRiskContext } : {}),
    ...(planning.segmentSelection ? { segmentSelection: planning.segmentSelection } : {}),
    ...(planning.observedEnrichment ? { observedEnrichment: planning.observedEnrichment } : {}),
  };
}

function buildMeetingDetails(context: OperationalContext) {
  const singleGroup = context.groupRoutes.length === 1;
  const route = singleGroup ? context.groupRoutes[0] : undefined;
  return {
    meetingPoint: singleGroup ? route?.meetingPoint ?? null : null,
    meetingOpportunities: singleGroup ? route?.meetingOpportunities ?? [] : [],
    meetingOpportunityTrace: singleGroup ? route?.meetingOpportunityTrace : undefined,
  };
}

function buildCommonPayload({
  input,
  context,
  proofs,
  withinBudget,
  travelDistanceKm,
  travelMinutes,
  stops,
  scoreBreakdown,
  tradeoffs,
  proactiveAssistant,
}: CommonPayloadInput): RouteRecommendationResponse {
  const { candidateData, planning } = input;
  const routeTopology = input.routeTopology ?? (planning.routeGeometry.isLoop ? "loop" : "open");
  const riskHeatmap = buildRouteRiskHeatmap(input.pedestrianRiskProjection);
  const plannerRiskContext = buildPlannerRiskContext(input);
  const arrival = buildArrival(input);
  const loop = buildLoopSummary(input, routeTopology);
  return {
    isLoop: routeTopology === "loop",
    routeTopology,
    status: proofs.dataLayers.recommendation,
    planningMode: input.planningMode ?? { type: "free" },
    dataStatus: candidateData.dataStatus,
    dataLayers: proofs.dataLayers,
    isTruncated: candidateData.isTruncated,
    sourceHealth: candidateData.sourceHealth,
    origin: input.origin,
    arrival,
    travelDistanceKm,
    travelMinutes,
    travelBudgetMinutes: input.travelBudgetMinutes,
    ...(input.guidedBudget ? { guidedBudget: input.guidedBudget } : {}),
    volunteers: input.volunteers,
    groupCount: input.groupCount,
    constraintsApplied: { pickupPreference: input.pickupPreference },
    loop,
    withinBudget,
    serviceMinutesEstimate: context.operationalBudget.serviceMinutes,
    actionMinutesEstimate: context.operationalBudget.actionMinutes,
    eventBudgetMinutes: context.operationalBudget.eventBudgetMinutes ?? input.travelBudgetMinutes,
    actionBudgetMinutes: context.operationalBudget.actionBudgetMinutes ?? Math.max(0, input.travelBudgetMinutes - ROUTE_ORGANIZATION_MARGIN_MINUTES),
    organizationMarginMinutes: context.operationalBudget.organizationMarginMinutes,
    totalMinutesEstimate: context.operationalBudget.totalMinutes,
    operationalBudget: context.operationalBudget,
    diagnostics: {
      loaded: candidateData.contracts.length,
      eligible: candidateData.candidates.length,
      excluded: Math.max(0, candidateData.contracts.length - candidateData.candidates.length),
      selected: planning.plannedStops.length,
      sourcePartial: candidateData.sourceHealth.partial,
      truncated: candidateData.isTruncated,
      ...planning.plannerResult.diagnostics,
    },
    generatedAt: context.generatedAt,
    engineVersion: ROUTE_PLANNER_ENGINE_VERSION,
    calibrationContext: proofs.calibrationContext,
    plannerSnapshot: proofs.plannerSnapshot,
    plannerProof: proofs.plannerProof,
    ...buildOptionalPayloadParts(input, riskHeatmap, plannerRiskContext),
    stops,
    prediction: proofs.predictionSummary,
    pollutionPotential: proofs.pollutionPotential,
    pollutionRelevance: proofs.pollutionRelevance,
    trace: proofs.trace,
    routeGeometry: planning.routeGeometry,
    scoreBreakdown,
    tradeoffs,
    proactiveAssistant,
    groups: planning.groupPartition.groups,
    partition: {
      metrics: planning.groupPartition.metrics,
      audit: planning.groupPartition.audit,
    },
    groupRoutes: context.groupRoutes,
    ...buildMeetingDetails(context),
    multiRoute: context.multiRoute,
  };
}

export function buildEmptyRouteResponsePayload(
  input: RouteRecommendationResponseInput,
  context: OperationalContext,
  proofs: ProofContext,
): RouteRecommendationResponse {
  return buildCommonPayload({
    input,
    context,
    proofs,
    withinBudget: true,
    travelDistanceKm: 0,
    travelMinutes: 0,
    stops: [],
    scoreBreakdown: { priority: 0, distance: 0 },
    tradeoffs: ["Aucun point géolocalisé disponible dans la source consultée."],
    proactiveAssistant: { ...defaultRouteAssistantPayload() },
  });
}

export function buildResultRouteResponsePayload(
  input: RouteRecommendationResponseInput,
  context: OperationalContext,
  proofs: ProofContext,
): RouteRecommendationResponse {
  const { candidateData, planning } = input;
  const { distanceKm: totalDistance, durationMinutes: finalTravelMinutes } = finalGeometryTotals(context);
  const travelMinutes = Math.max(0, finalTravelMinutes);
  const hasScientificStops = planning.plannedStops.length > 0;
  const averagePriority = hasScientificStops
    ? planning.plannedStops.reduce((acc, { candidate }) => acc + candidate.score, 0) /
      planning.plannedStops.length
    : 0;
  const hotspots = hasScientificStops
    ? buildHotspots({
        candidates: candidateData.candidates,
        pressureByArrondissement: input.eventPressureContext.pressureByArrondissement,
        userArrondissement: input.locationPreference?.arrondissement ?? null,
      })
    : [];
  const proactiveAssistant = hasScientificStops
    ? buildProactiveAssistant({
        stops: planning.plannedStops.map(({ candidate }) => ({
          label: candidate.label,
          score: candidate.score,
        })),
        hotspots,
        eventSignals: input.eventPressureContext.eventSignals,
      })
    : { ...defaultRouteAssistantPayload() };
  const guidedWithinBudget = guidedGroupsWithinBudget(input, context);
  const guidedWarnings = [...new Set(
    context.groupRoutes
      .map(({ guidedRouting }) => guidedRouting?.warning)
      .filter((warning): warning is string => Boolean(warning)),
  )];
  const tradeoffs = hasScientificStops
    ? [
        `Pondération opérationnelle: ${input.priorityVsTravel}% priorité / ${100 - input.priorityVsTravel}% déplacement.`,
        ...guidedWarnings,
      ]
    : ["Parcours guidé planifié sans signalement admissible.", ...guidedWarnings];
  return buildCommonPayload({
    input,
    context,
    proofs,
    withinBudget: guidedWithinBudget ?? (context.groupRoutes.length > 1
      ? context.groupRoutes.every(({ withinBudget }) => withinBudget)
      : context.operationalBudget.withinBudget ?? travelMinutes <= input.travelBudgetMinutes),
    travelDistanceKm: totalDistance,
    travelMinutes,
    stops: proofs.snapshotStops,
    scoreBreakdown: hasScientificStops
      ? {
          priority: Number(averagePriority.toFixed(1)),
          distance: Number(Math.max(0, 100 - totalDistance * 5).toFixed(1)),
        }
      : { priority: 0, distance: 0 },
    tradeoffs,
    proactiveAssistant,
  });
}

function hasRealRouteGeometry(
  context: OperationalContext,
): boolean {
  if (context.groupRoutes.length > 0) {
    return context.groupRoutes.some(({ routeGeometry }) =>
      routeGeometry.distanceKm > 0 || routeGeometry.durationMinutes > 0,
    );
  }
  return context.multiRoute.totalDistanceKm > 0 || context.multiRoute.totalDurationMinutes > 0;
}

export function buildRouteRecommendationPayload(
  input: RouteRecommendationResponseInput,
  context: OperationalContext,
  proofs: ProofContext,
) {
  if (input.planning.plannedStops.length === 0 && !hasRealRouteGeometry(context)) {
    return buildEmptyRouteResponsePayload(input, context, proofs);
  }
  return buildResultRouteResponsePayload(input, context, proofs);
}
