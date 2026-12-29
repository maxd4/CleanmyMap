import { describe, expect, it, vi } from "vitest";
import type { RouteCalibrationContext } from "@/lib/route/route-calibration";
import type { resolveRouteDataLayers } from "@/lib/route/route-data-status";
import type { applyOriginRouteGeometryLegs } from "@/lib/route/route-contract";
import { ROUTE_TERRITORIAL_GUIDED_VERSION } from "@/lib/route/route-planning-mode";
import { buildRouteRecommendationResponse } from "./route.response";
import {
  completeSourceHealth,
  routeGeometry,
} from "./route.response.test-fixtures";


import { readRouteResponse, predictionSummary, candidate, plannedStop, plannerResult, groupPartition, responseInput, guidedBudget, guidedGroupRoute, createPlanningContext, origin } from "./route.response.test-support";

const resolveRouteDataLayersMock = vi.hoisted(() => vi.fn<typeof resolveRouteDataLayers>());
const applyOriginRouteGeometryLegsMock = vi.hoisted(() => vi.fn<typeof applyOriginRouteGeometryLegs>());
const buildHotspotsMock = vi.hoisted(() => vi.fn());
const buildProactiveAssistantMock = vi.hoisted(() => vi.fn());
const defaultRouteAssistantPayloadMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/route/route-data-status", () => ({
  resolveRouteDataLayers: resolveRouteDataLayersMock,
}));
vi.mock("@/lib/route/route-contract", () => ({
  applyOriginRouteGeometryLegs: applyOriginRouteGeometryLegsMock,
}));
vi.mock("@/lib/route/recommendation-assistant", () => ({
  buildHotspots: buildHotspotsMock,
  buildProactiveAssistant: buildProactiveAssistantMock,
  defaultRouteAssistantPayload: defaultRouteAssistantPayloadMock,
}));
vi.mock("@/lib/route/route-planner", () => ({
      ROUTE_PLANNER_ENGINE_VERSION: "route-planner-v2",
  routeDistanceKm: vi.fn(() => 1),
  travelMinutesForDistance: vi.fn(() => 5),
}));

function installDefaultMocks() {
  resolveRouteDataLayersMock.mockImplementation((input) => ({
    observed: input.observed.candidateCount === 0 ? "empty" : "complete",
    prediction: input.prediction.status,
    recommendation:
      input.selectedCount === 0
        ? "empty"
        : input.observed.sourceHealth.partial || input.routeGeometryMode === "fallback"
          ? "degraded"
          : "ok",
  }));
  applyOriginRouteGeometryLegsMock.mockImplementation((stops) => stops);
  buildHotspotsMock.mockReturnValue([]);
  buildProactiveAssistantMock.mockReturnValue({
    actNow: "",
    criticalNearby: "",
    mostUsefulAction: "",
    operationalSignalZones: [],
    upcomingEvents: [],
    hotspots: [],
  });
  defaultRouteAssistantPayloadMock.mockReturnValue({
    actNow: "",
    criticalNearby: "",
    mostUsefulAction: "",
    operationalSignalZones: [],
    upcomingEvents: [],
    hotspots: [],
  });
}

describe("route recommendation response trace contract", () => {



  it("returns a trace and aligned data layers for an empty response", async () => {
    installDefaultMocks();
    const response = buildRouteRecommendationResponse(responseInput());
    const payload = await readRouteResponse(response);

    expect(payload.trace.ordering.stopIds).toEqual([]);
    expect(payload.trace.selectedStops).toEqual([]);
    expect(payload.calibrationContext).toMatchObject({
      version: "action-route-calibration-v3",
      routeEngineVersion: "route-planner-v2",
      volunteersExpected: 1,
      groupCount: 1,
      candidates: [],
      plannerSnapshotIntegrity: {
        status: "server_verified",
        proofVersion: "route-planner-proof-v1",
      },
    });
    expect(payload.plannerSnapshot).toEqual(payload.calibrationContext?.plannerSnapshot);
    expect(payload.plannerProof?.proofVersion).toBe("route-planner-proof-v1");
    expect(payload.plannerProof?.snapshotHash).toMatch(/^[a-f0-9]{64}$/);
    expect(payload.calibrationContext?.plannerSnapshot).toMatchObject({
      version: "route-planner-snapshot-v1",
      generatedAt: payload.generatedAt,
      engineVersion: "route-planner-v2",
      cleanupWorkloadVersion: "route-cleanup-workload-v1",
      selectedCandidateIds: [],
      parameters: {
        travelBudgetMinutes: 60,
        maxStops: 3,
        priorityVsTravel: 65,
        volunteers: 1,
        groupCount: 1,
      },
      distance: {
        totalKm: 2,
        travelMinutes: 12,
        returnDistanceKm: 0.8,
        returnMinutes: 4,
      },
      groups: [{ groupIndex: 1, volunteerCount: 1, targetCount: 0 }],
    });
    expect(payload.dataLayers.observed).toBe("empty");
    expect(payload.status).toBe(payload.dataLayers.recommendation);
    expect(payload).toMatchObject({
      isLoop: true,
      volunteers: 1,
      groupCount: 1,
      constraintsApplied: { pickupPreference: "balanced" },
      groups: [{ groupIndex: 1 }],
      loop: {
        isLoop: true,
        returnDistanceKm: 0.8,
        returnMinutes: 4,
      },
    });
  });

  it("returns final observed selection evidence for a non-empty response", async () => {
    installDefaultMocks();
    const observed = candidate("observed");
    const response = buildRouteRecommendationResponse(responseInput({
      candidateData: {
        candidates: [observed],
        spatialCandidates: [observed],
        actionableCandidates: [observed],
        parisPressureSnapshot: null,
        contracts: [{}],
        dataStatus: "complete",
        isTruncated: false,
        sourceHealth: completeSourceHealth,
      },
      planning: createPlanningContext({
        plannedStops: [plannedStop(observed)],
        plannerResult: plannerResult(observed.id),
      }),
    }));
    const payload = await readRouteResponse(response);

    expect(payload.trace.selectedStops[0]).toMatchObject({
      id: observed.id,
      targetFamily: "observed",
      evidence: observed.evidence,
    });
    expect(payload.calibrationContext?.candidates).toHaveLength(1);
    expect(payload.calibrationContext?.candidates[0]).toMatchObject({
      candidateId: observed.id,
      family: "observed",
      cleanupWorkload: {
        modelVersion: "route-cleanup-workload-v1",
        status: "excluded",
      },
    });
    expect(payload.calibrationContext?.plannerSnapshot?.selectedCandidateIds).toEqual([
      observed.id,
    ]);
    expect(payload.calibrationContext?.plannerSnapshot?.observedCandidateIds).toEqual([
      observed.id,
    ]);
    expect(payload.calibrationContext?.plannerSnapshot?.selectedStops[0]).toMatchObject({
      id: observed.id,
      label: observed.label,
      score: observed.score,
    });
    expect(payload.dataLayers.recommendation).toBe("ok");
    expect(payload.status).toBe(payload.dataLayers.recommendation);
  });

  it("returns a complete response for an observed stop added after predictive selection", async () => {
    installDefaultMocks();
    const observed = candidate("observed");
    const response = buildRouteRecommendationResponse(responseInput({
      candidateData: {
        candidates: [observed],
        spatialCandidates: [observed],
        actionableCandidates: [observed],
        parisPressureSnapshot: null,
        contracts: [{}],
        dataStatus: "complete",
        isTruncated: false,
        sourceHealth: completeSourceHealth,
      },
      planning: createPlanningContext({
        plannedStops: [plannedStop(observed)],
        observedEnrichment: {
          source: "validated_trash_spotter_spots",
          predictedCandidatesRetained: 0,
          considered: 1,
          accepted: 1,
          rejected: 0,
          rejectedByReason: {},
          acceptedCandidateIds: [observed.id],
          evaluations: [{
            candidateId: observed.id,
            accepted: true,
            distanceToCorridorKm: 0.1,
            detourDistanceKm: 0.2,
            detourMinutes: 1,
            reason: "accepted",
          }],
          totalDetourDistanceKm: 0.2,
          totalDetourMinutes: 1,
          routeBudgetMinutes: 60,
          routeDurationBeforeMinutes: 5,
          routeDurationAfterMinutes: 6,
          observedDoesNotReplacePrediction: true,
        },
      }),
    }));
    const payload = await readRouteResponse(response);

    expect(response.status).toBe(200);
    expect(payload.stops.map(({ id }) => id)).toEqual([observed.id]);
    expect(payload.trace.selectedStops[0]).toMatchObject({
      id: observed.id,
      selectionSource: "observed_enrichment",
      combinedScore: null,
      enrichmentEvaluation: { accepted: true, reason: "accepted" },
      evidence: observed.evidence,
    });
    expect(payload.plannerProof?.snapshotHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it("keeps per-group provenance for predictive and enriched stops", async () => {
    installDefaultMocks();
    const predictedOne = { ...candidate("predicted"), id: "predicted-1" };
    const predictedTwo = { ...candidate("predicted"), id: "predicted-2" };
    const excluded = { ...candidate("predicted"), id: "predicted-excluded" };
    const observed = candidate("observed");
    const firstPlanned = plannedStop(predictedOne);
    const secondPlanned = plannedStop(predictedTwo);
    const observedPlanned = plannedStop(observed);
    const basePlannerResult = plannerResult(predictedOne.id);
    const firstSelection = basePlannerResult.audit.selections[0];
    if (!firstSelection) throw new Error("Expected the planner to retain its first audit selection.");
    basePlannerResult.audit.selections.push({
      ...firstSelection,
      candidateId: predictedTwo.id,
      step: 2,
    });
    basePlannerResult.audit.selections.push({
      ...firstSelection,
      candidateId: excluded.id,
      step: 3,
    });
    const toRouteStop = (value: ReturnType<typeof candidate>) => ({
      id: value.id,
      label: value.label,
      latitude: value.latitude,
      longitude: value.longitude,
      segmentKm: 1,
      estimatedMinutes: 5,
      priorityReason: value.reason,
      score: value.score,
      evidence: value.evidence,
    });
    const groupOne = {
      ...guidedGroupRoute(1, 4, 20, true),
      candidateIds: [predictedOne.id],
      targetCount: 1,
      stops: [toRouteStop(predictedOne)],
    };
    const groupTwo = {
      ...guidedGroupRoute(2, 5, 25, true),
      candidateIds: [predictedTwo.id, observed.id],
      targetCount: 2,
      stops: [toRouteStop(predictedTwo), toRouteStop(observed)],
    };
    const assignment = (candidateId: string, groupIndex: number) => ({
      candidateId,
      groupIndex,
      plannerValue: 82,
      estimatedLoopDistanceKm: 2,
      estimatedLoopDurationMinutes: 10,
      overlapCost: 0,
      sameTargetCost: 0,
      samePredictiveZoneCost: 0,
      nearbyCorridorCost: 0,
      balancePenalty: 0,
    });
    const response = buildRouteRecommendationResponse(responseInput({
      groupCount: 2,
      volunteers: 2,
      candidateData: {
        candidates: [predictedOne, predictedTwo, excluded, observed],
        spatialCandidates: [predictedOne, predictedTwo, excluded, observed],
        actionableCandidates: [predictedOne, predictedTwo, excluded, observed],
        parisPressureSnapshot: null,
        contracts: [{}, {}, {}, {}],
        dataStatus: "complete",
        isTruncated: false,
        sourceHealth: completeSourceHealth,
      },
      planning: {
        plannedStops: [firstPlanned, secondPlanned, observedPlanned],
        plannerResult: basePlannerResult,
        groupRoutes: [groupOne, groupTwo],
        groupPartition: {
          ...groupPartition(),
          groupCount: 2,
          groups: [groupOne, groupTwo],
          audit: {
            ...groupPartition().audit,
            mode: "coordinated-multi-group",
            assignments: [assignment(predictedOne.id, 1), assignment(predictedTwo.id, 2)],
          },
        },
        routeGeometry: routeGeometry(),
        predictionSummary: predictionSummary("available"),
        effectiveRiskFocus: "all",
        eventCenteredContext: null,
        budgetPrefixApplied: false,
        observedEnrichment: {
          source: "validated_trash_spotter_spots",
          predictedCandidatesRetained: 2,
          considered: 1,
          accepted: 1,
          rejected: 0,
          rejectedByReason: {},
          acceptedCandidateIds: [observed.id],
          evaluations: [{
            candidateId: observed.id,
            accepted: true,
            distanceToCorridorKm: 0.1,
            detourDistanceKm: 0.2,
            detourMinutes: 1,
            reason: "accepted",
          }],
          totalDetourDistanceKm: 0.2,
          totalDetourMinutes: 1,
          routeBudgetMinutes: 60,
          routeDurationBeforeMinutes: 5,
          routeDurationAfterMinutes: 6,
          observedDoesNotReplacePrediction: true,
        },
      },
    }));
    const payload = await readRouteResponse(response);
    const groups = payload.trace.multiRoute?.groups ?? [];

    expect(payload.trace.selectedStops).toEqual([]);
    expect(groups[0]?.selectedStops.map(({ id, selectionSource }) => ({ id, selectionSource }))).toEqual([
      { id: predictedOne.id, selectionSource: "planner_selection" },
    ]);
    expect(groups[1]?.selectedStops.map(({ id, selectionSource }) => ({ id, selectionSource }))).toEqual([
      { id: predictedTwo.id, selectionSource: "planner_selection" },
      { id: observed.id, selectionSource: "observed_enrichment" },
    ]);
    expect(groups[0]?.selectedStops[0]?.partitionAssignment?.groupIndex).toBe(1);
    expect(groups[1]?.selectedStops[0]?.partitionAssignment?.groupIndex).toBe(2);
    expect(groups[1]?.selectedStops[1]).toMatchObject({
      enrichmentEvaluation: { accepted: true, reason: "accepted" },
      combinedScore: null,
      normalizedScoreComponents: { priority: null, travel: null },
    });
    expect(groups[1]?.selectedStops[1]?.partitionAssignment).toBeUndefined();
    expect(groups.flatMap(({ selectedStops }) => selectedStops.map(({ id }) => id))).not.toContain(excluded.id);
  });

  it("publishes real guided loops without turning planned waypoints into scientific stops", async () => {
    installDefaultMocks();
    const response = buildRouteRecommendationResponse(responseInput({
      planningMode: {
        type: "territorial-guided",
        version: ROUTE_TERRITORIAL_GUIDED_VERSION,
        budget: guidedBudget,
        groups: [
          { sector: { center: { latitude: 48.85, longitude: 2.35 }, radiusKm: 1 }, waypoints: [{ id: "group-1-waypoint", label: "Passage 1", latitude: 48.852, longitude: 2.351 }] },
          { sector: { center: { latitude: 48.85, longitude: 2.35 }, radiusKm: 1 }, waypoints: [{ id: "group-2-waypoint", label: "Passage 2", latitude: 48.853, longitude: 2.351 }] },
        ],
      },
      guidedBudget,
      volunteers: 10,
      groupCount: 2,
      planning: {
        groupRoutes: [guidedGroupRoute(1, 4, 20, true), guidedGroupRoute(2, 5, 25, true)],
        multiRouteMetrics: {
          groupCount: 2,
          volunteers: 10,
          totalDistanceKm: 9,
          totalDurationMinutes: 45,
          coverageGain: 0,
          sharedTargetRatio: 0,
          sharedDistanceKm: null,
          sharedDistanceRatio: null,
          balanceDistance: 1,
          balanceDuration: 5,
          balanceTargetCount: 0,
          balanceVolunteerCount: 0,
          fallbackGroupCount: 0,
          networkDistanceMeasured: true,
        },
      },
    }));
    const payload = await readRouteResponse(response);

    expect(payload.travelDistanceKm).toBe(9);
    expect(payload.travelMinutes).toBe(45);
    expect(payload.withinBudget).toBe(true);
    expect(payload.stops).toEqual([]);
    expect(payload.scoreBreakdown).toEqual({ priority: 0, distance: 0 });
    expect(payload.groupRoutes.map(({ travelDistanceKm, travelMinutes }) => ({ travelDistanceKm, travelMinutes })))
      .toEqual([{ travelDistanceKm: 4, travelMinutes: 20 }, { travelDistanceKm: 5, travelMinutes: 25 }]);
    expect(payload.groupRoutes.map(({ guidedRouting }) => ({
      sectorStatus: guidedRouting?.sectorStatus,
      sectorDeviationKm: guidedRouting?.sectorDeviationKm,
      sectorWithinBounds: guidedRouting?.sectorWithinBounds,
    }))).toEqual([
      { sectorStatus: "unknown", sectorDeviationKm: null, sectorWithinBounds: false },
      { sectorStatus: "unknown", sectorDeviationKm: null, sectorWithinBounds: false },
    ]);
    expect(payload.plannerSnapshot?.groups.map(({ guidedRouting }) => ({
      sectorStatus: guidedRouting?.sectorStatus,
      sectorDeviationKm: guidedRouting?.sectorDeviationKm,
      sectorWithinBounds: guidedRouting?.sectorWithinBounds,
    }))).toEqual([
      { sectorStatus: "unknown", sectorDeviationKm: null, sectorWithinBounds: false },
      { sectorStatus: "unknown", sectorDeviationKm: null, sectorWithinBounds: false },
    ]);
    expect(payload.trace.multiRoute?.groups.map(({ targetCount, guidedRouting }) => ({
      targetCount,
      warning: guidedRouting?.warning,
    }))).toEqual([{ targetCount: 0, warning: null }, { targetCount: 0, warning: null }]);
  });

  it("uses the guided budget for a single group and rejects a 40-minute loop capped at 30", async () => {
    installDefaultMocks();
    const response = buildRouteRecommendationResponse(responseInput({
      planningMode: {
        type: "territorial-guided",
        version: ROUTE_TERRITORIAL_GUIDED_VERSION,
        budget: guidedBudget,
        groups: [{ sector: { center: { latitude: 48.85, longitude: 2.35 }, radiusKm: 1 }, waypoints: [{ id: "group-1-waypoint", label: "Passage 1", latitude: 48.852, longitude: 2.351 }] }],
      },
      guidedBudget,
      planning: {
        groupRoutes: [guidedGroupRoute(1, 6, 40, false)],
        multiRouteMetrics: {
          groupCount: 1,
          volunteers: 5,
          totalDistanceKm: 6,
          totalDurationMinutes: 40,
          coverageGain: 0,
          sharedTargetRatio: 0,
          sharedDistanceKm: null,
          sharedDistanceRatio: null,
          balanceDistance: 0,
          balanceDuration: 0,
          balanceTargetCount: 0,
          balanceVolunteerCount: 0,
          fallbackGroupCount: 0,
          networkDistanceMeasured: true,
        },
      },
    }));
    const payload = await readRouteResponse(response);

    expect(payload.travelDistanceKm).toBe(6);
    expect(payload.travelMinutes).toBe(40);
    expect(payload.groupRoutes[0]?.withinBudget).toBe(false);
    expect(payload.groupRoutes[0]?.guidedRouting?.budget.withinBudget).toBe(false);
    expect(payload.withinBudget).toBe(false);
    expect(payload.groupRoutes[0]?.guidedRouting?.warning).toContain("budget");
    expect(payload.tradeoffs).toContain(payload.groupRoutes[0]?.guidedRouting?.warning);
  });


  it("returns the explicit pickup preference in constraints and trace", async () => {
    installDefaultMocks();
    const response = buildRouteRecommendationResponse(responseInput({
      pickupPreference: "waste",
      planning: {
        effectiveRiskFocus: "waste",
        predictionSummary: predictionSummary(),
      },
    }));
    const payload = await readRouteResponse(response);

    expect(payload.constraintsApplied).toEqual({ pickupPreference: "waste" });
    expect(payload.trace.parameters.pickupPreference).toBe("waste");
    expect(payload.trace.parameters.effectiveRiskFocus).toBe("waste");
    expect(payload.prediction.riskFocus).toBe("waste");
    expect(payload.trace.prediction?.riskFocus).toBe("waste");
    expect(payload.serviceMinutesEstimate).toBeNull();
    expect(payload.totalMinutesEstimate).toBeNull();
    expect(payload.trace.duration.serviceMinutes).toBeNull();
    expect(payload.trace.duration.uncertaintyReserveMinutes).toBeNull();
    expect(payload.trace.duration.totalMinutes).toBeNull();
  });

  it("composes the API and trace budget only when a calibrated estimator is injected", async () => {
    installDefaultMocks();
    const observed = candidate("observed");
    const response = buildRouteRecommendationResponse(responseInput({
      candidateData: {
        candidates: [observed],
        spatialCandidates: [observed],
        actionableCandidates: [observed],
        parisPressureSnapshot: null,
        contracts: [{}],
        dataStatus: "complete",
        isTruncated: false,
        sourceHealth: completeSourceHealth,
      },
      planning: {
        plannedStops: [plannedStop(observed)],
        routeGeometry: routeGeometry(),
        plannerResult: plannerResult(observed.id),
        predictionSummary: predictionSummary(),
        eventCenteredContext: null,
        budgetPrefixApplied: false,
      },
      operationalBudget: {
        generatedAt: "2026-09-12T00:00:00.000Z",
        estimateDuration: ({ context }: { context: RouteCalibrationContext }) => ({
          contractVersion: "route-cleanup-duration-v1",
          minutes: context.candidates.length === 1 ? 18 : null,
          uncertaintyMinutes: context.candidates.length === 1 ? 4 : null,
          modelVersion: "fixture-calibrated-v1",
          calibrationStatus: "calibrated",
          reason: "fixture",
          provenance: {
            source: "route-calibration",
            contextVersion: context.version,
            artifactVersion: "fixture-artifact-v1",
          },
        }),
      },
    }));
    const payload = await readRouteResponse(response);

    expect(payload.serviceMinutesEstimate).toBe(18);
    expect(payload.actionMinutesEstimate).toBe(18);
    expect(payload.eventBudgetMinutes).toBe(60);
    expect(payload.actionBudgetMinutes).toBe(45);
    expect(payload.organizationMarginMinutes).toBe(15);
    expect(payload.totalMinutesEstimate).toBe(33);
    expect(payload.operationalBudget).toMatchObject({
      contractVersion: "route-operational-budget-v3",
      travelMinutes: 12,
      actionMinutes: 18,
      eventBudgetMinutes: 60,
      actionBudgetMinutes: 45,
      organizationMarginMinutes: 15,
      serviceMinutes: 18,
      uncertaintyReserveMinutes: 4,
      totalMinutes: 33,
      withinBudget: true,
    });
    expect(payload.trace.duration).toMatchObject({
      networkMinutes: 12,
      estimatedMinutes: null,
      serviceMinutes: 18,
      uncertaintyReserveMinutes: 4,
      totalMinutes: 33,
    });
  });

  it("keeps prediction evidence distinct from observed evidence", async () => {
    installDefaultMocks();
    const predicted = candidate("predicted");
    const response = buildRouteRecommendationResponse(responseInput({
      candidateData: {
        candidates: [predicted],
        spatialCandidates: [predicted],
        actionableCandidates: [predicted],
        parisPressureSnapshot: null,
        contracts: [{}],
        dataStatus: "complete",
        isTruncated: false,
        sourceHealth: completeSourceHealth,
      },
      planning: {
        plannedStops: [plannedStop(predicted)],
        routeGeometry: routeGeometry(),
        plannerResult: plannerResult(predicted.id),
        predictionSummary: predictionSummary("available"),
        eventCenteredContext: null,
        budgetPrefixApplied: false,
      },
    }));
    const payload = await readRouteResponse(response);

    expect(payload.trace.selectedStops[0]?.targetFamily).toBe("predicted");
    expect(payload.dataLayers.prediction).toBe("available");
    expect(payload.dataLayers.observed).toBe("complete");
  });

  it("exposes one operational budget per group and calibrated total balance", async () => {
    installDefaultMocks();
    const first = candidate("observed");
    const second = { ...candidate("observed"), id: "observed-2" };
    const response = buildRouteRecommendationResponse(responseInput({
      volunteers: 4,
      groupCount: 2,
      weatherContext: {
        version: "planner-weather-snapshot-v1",
        provider: "open-meteo",
        source: "forecast",
        fetchedAt: "2026-09-14T08:00:00.000Z",
        coveredWindow: null,
        status: "available",
        weatherStatus: "available",
        location: { latitude: 48.85, longitude: 2.35, timezone: "Europe/Paris" },
        hourly: [],
        summary: null,
        operationalRisk: {
          status: "limited",
          riskLevel: "rouge",
          reasons: ["Vent fort (>=45 km/h)"],
          ruleVersion: "weather-operational-rules-v1",
          ruleSource: "apps/web/src/lib/weather/ops-weather",
          operationalLimitMinutes: 45,
        },
      },
      candidateData: {
        candidates: [first, second],
        spatialCandidates: [first, second],
        actionableCandidates: [first, second],
        parisPressureSnapshot: null,
        contracts: [{}, {}],
        dataStatus: "complete",
        isTruncated: false,
        sourceHealth: completeSourceHealth,
      },
      planning: {
        plannedStops: [plannedStop(first), plannedStop(second)],
        routeGeometry: routeGeometry(),
        plannerResult: plannerResult(),
        predictionSummary: predictionSummary(),
        eventCenteredContext: null,
        budgetPrefixApplied: false,
        groupRoutes: [
          {
            groupIndex: 1,
            volunteerCount: 2,
            origin,
            candidateIds: [first.id],
            reservedCandidateIds: [second.id],
            stops: [],
            routeGeometry: routeGeometry(),
            travelDistanceKm: 2,
            travelMinutes: 12,
            travelBudgetMinutes: 60,
            withinBudget: true,
          },
          {
            groupIndex: 2,
            volunteerCount: 2,
            origin,
            candidateIds: [second.id],
            reservedCandidateIds: [first.id],
            stops: [],
            routeGeometry: routeGeometry(),
            travelDistanceKm: 2,
            travelMinutes: 12,
            travelBudgetMinutes: 60,
            withinBudget: true,
          },
        ],
        multiRouteMetrics: {
          groupCount: 2,
          volunteers: 4,
          totalDistanceKm: 4,
          totalDurationMinutes: 24,
          coverageGain: 0.8,
          sharedTargetRatio: 0,
          sharedDistanceKm: null,
          sharedDistanceRatio: null,
          balanceDistance: 0,
          balanceDuration: 0,
          balanceTargetCount: 0,
          balanceVolunteerCount: 0,
          fallbackGroupCount: 0,
          networkDistanceMeasured: true,
        },
      },
      operationalBudget: {
        generatedAt: "2026-09-12T00:00:00.000Z",
        estimateDuration: ({ context }: { context: RouteCalibrationContext }) => ({
          contractVersion: "route-cleanup-duration-v1",
          minutes: 10 * context.candidates.length,
          uncertaintyMinutes: 2,
          modelVersion: "fixture-calibrated-v1",
          calibrationStatus: "calibrated",
          reason: "fixture",
          provenance: {
            source: "route-calibration",
            contextVersion: context.version,
            artifactVersion: "fixture-artifact-v1",
          },
        }),
      },
    }));
    const payload = await readRouteResponse(response);

    expect(payload.groupRoutes.map(({ operationalBudget }) => operationalBudget?.totalMinutes))
      .toEqual([25, 25]);
    expect(payload.groupRoutes.every(({ operationalBudget, withinBudget }) =>
      operationalBudget?.eventBudgetMinutes === 45 &&
      operationalBudget.actionBudgetMinutes === 30 &&
      operationalBudget.withinBudget === true &&
      withinBudget === true,
    )).toBe(true);
    expect(payload.groupRoutes.every(({ operationalBudget }) =>
      operationalBudget?.weather.operationalLimitMinutes === 45 &&
      operationalBudget.weather.weatherLimitedEventMinutes === 45,
    )).toBe(true);
    expect(payload.multiRoute).toMatchObject({
      operationalBudgetAvailable: true,
      totalOperationalMinutes: 25,
      balanceOperationalDuration: 0,
    });
    expect(payload.trace.multiRoute?.groups.every(({ operationalBudget }) =>
      operationalBudget?.totalMinutes === 25,
    )).toBe(true);
  });

  it("keeps degraded status aligned with the recommendation layer", async () => {
    installDefaultMocks();
    const observed = candidate("observed");
    const response = buildRouteRecommendationResponse(responseInput({
      candidateData: {
        candidates: [observed],
        spatialCandidates: [observed],
        actionableCandidates: [observed],
        parisPressureSnapshot: null,
        contracts: [{}],
        dataStatus: "partial",
        isTruncated: true,
        sourceHealth: { ...completeSourceHealth, partial: true },
      },
      planning: {
        plannedStops: [plannedStop(observed)],
        routeGeometry: routeGeometry("fallback"),
        plannerResult: plannerResult(observed.id),
        predictionSummary: predictionSummary("partial"),
        eventCenteredContext: null,
        budgetPrefixApplied: false,
      },
    }));
    const payload = await readRouteResponse(response);

    expect(payload.trace.fallbacks).toContain("fallback_route_geometry");
    expect(payload.status).toBe("degraded");
    expect(payload.status).toBe(payload.dataLayers.recommendation);
  });
});
