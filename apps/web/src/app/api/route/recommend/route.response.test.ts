import { describe, expect, it, vi } from "vitest";
import type { PlannerWeatherContext } from "@/lib/weather/planner-weather";
import type { resolveRouteDataLayers } from "@/lib/route/route-data-status";
import type { applyOriginRouteGeometryLegs } from "@/lib/route/route-contract";
import { ROUTE_TERRITORIAL_GUIDED_VERSION } from "@/lib/route/route-planning-mode";
import { buildRouteRecommendationResponse } from "./route.response";
import {
  buildEmptyRouteResponsePayload,
  buildResultRouteResponsePayload,
} from "./route.response.payload";
import {
  buildRouteOperationalContext,
  buildRouteProofContext,
} from "./route.response.builders";
import {
  routeGeometry,
} from "./route.response.test-fixtures";

import { readRouteResponse, candidate, plannedStop, responseInput, guidedBudget, responseProjection, guidedGroupRoute } from "./route.response.test-support";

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

  it("publishes the same versioned projection metadata used by the planner", async () => {
    installDefaultMocks();
    const response = await readRouteResponse(buildRouteRecommendationResponse(responseInput({
      pedestrianRiskProjection: responseProjection(),
      planning: {
        segmentSelection: {
          selectedSegments: 1,
          originResolution: "not_executed",
          originSnapDistanceM: null,
          arrivalResolution: "not_applicable",
          arrivalSnapDistanceM: null,
          safetyStatus: "network_access_not_executed_safety_unknown",
        },
      },
    })));

    expect(response.riskHeatmap).toMatchObject({
      schemaVersion: "route-risk-heatmap-v1",
      projectionVersionId: "projection-response-test",
      segments: [{ projectionSegmentId: "segment-response-test", wasteRisk: 70, cigaretteButtRisk: 30, mixedRisk: 50 }],
    });
    expect(response.plannerRiskContext).toMatchObject({
      schemaVersion: "route-planner-risk-context-v1",
      source: "materialized_pedestrian_risk_projection",
      projectionVersionId: "projection-response-test",
      selectedSegments: 1,
    });
    expect(response.segmentSelection).toMatchObject({
      originResolution: "not_executed",
      originSnapDistanceM: null,
      arrivalResolution: "not_applicable",
      arrivalSnapDistanceM: null,
      safetyStatus: "network_access_not_executed_safety_unknown",
    });
    expect(response.pollutionPotential).toMatchObject({
      schemaVersion: "route-pollution-potential-v1",
      status: "unavailable",
      value: null,
      selectedCategory: "mixed",
      version: {
        projectionVersionId: "projection-response-test",
        riskModelVersion: "paris-pressure-risk-v3-urban-morphology",
      },
    });
    expect(response.pollutionPotential?.limitations).toContain("Catalogue de références pré-calculé absent.");
    expect(response.pollutionRelevance).toMatchObject({
      schemaVersion: "route-pollution-relevance-v1",
      policyVersion: "route-pollution-relevance-v1",
      status: "unavailable",
      warning: "unavailable",
      alternativeSearch: { relevant: false, reason: "unavailable" },
    });
    expect(response.calibrationContext?.plannerSnapshot?.pollutionRelevance).toMatchObject({
      policyVersion: "route-pollution-relevance-v1",
      warning: "unavailable",
    });
  });

  it("publishes an open route even when no scientific stops are selected", async () => {
    installDefaultMocks();
    const openRouteGeometry = {
      ...routeGeometry(),
      isLoop: false as const,
      returnLeg: null,
      coordinates: [[48.85, 2.35], [48.86, 2.36]] as [number, number][],
      legs: [{ fromStopIndex: 0, toStopIndex: 1, distanceKm: 1, estimatedMinutes: 8 }],
      distanceKm: 1,
      durationMinutes: 8,
    };
    const response = await readRouteResponse(buildRouteRecommendationResponse(responseInput({
      routeTopology: "open",
      planning: { routeGeometry: openRouteGeometry },
    })));

    expect(response.stops).toEqual([]);
    expect(response.routeTopology).toBe("open");
    expect(response.isLoop).toBe(false);
    expect(response.trace.routeTopology).toBe("open");
    expect(response.trace.isLoop).toBe(false);
    expect(response.loop.isLoop).toBe(false);
    expect(response.routeGeometry.returnLeg).toBeNull();
    expect(response.travelDistanceKm).toBe(1);
    expect(response.travelMinutes).toBe(8);
  });

  it("describes open guided groups as open routes in the trace", async () => {
    installDefaultMocks();
    const openGroupRoutes = [guidedGroupRoute(1, 4, 20, true), guidedGroupRoute(2, 5, 25, true)].map((group) => ({
      ...group,
      routeGeometry: {
        ...group.routeGeometry,
        isLoop: false as const,
        returnLeg: null,
        coordinates: group.routeGeometry.coordinates.slice(0, -1),
      },
      guidedRouting: { ...group.guidedRouting, loopVerified: false },
    }));
    const response = await readRouteResponse(buildRouteRecommendationResponse(responseInput({
      routeTopology: "open",
      planningMode: {
        type: "territorial-guided",
        version: ROUTE_TERRITORIAL_GUIDED_VERSION,
        budget: guidedBudget,
        groups: [],
      },
      guidedBudget,
      volunteers: 10,
      groupCount: 2,
      planning: {
        groupRoutes: openGroupRoutes,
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
    })));

    expect(response.trace.multiRoute?.constraints).toContain(
      "Chaque groupe conserve une origine commune et un trajet ouvert jusqu’à son arrivée.",
    );
    expect(response.trace.multiRoute?.constraints).not.toContain(
      "Chaque groupe conserve une origine commune et une boucle fermée.",
    );
  });
  it("keeps the operational, proof and payload stages independently aligned", async () => {
    installDefaultMocks();
    const input = responseInput();
    const operational = buildRouteOperationalContext(input);
    const proofs = buildRouteProofContext(input, operational);

    expect(operational.multiRoute.groupCount).toBe(input.groupCount);
    expect(proofs.plannerProof.snapshotHash).toMatch(/^[a-f0-9]{64}$/);
    expect(buildEmptyRouteResponsePayload(input, operational, proofs).stops).toEqual([]);
    expect(buildResultRouteResponsePayload({
      ...input,
      planning: {
        ...input.planning,
        plannedStops: [plannedStop(candidate("observed"))] as unknown as typeof input.planning.plannedStops,
      },
    }, operational, proofs).scoreBreakdown.priority).toBe(82);
  });

  it("exposes an explicit unknown corridor handoff when no side proof exists", async () => {
    installDefaultMocks();

    const response = buildRouteRecommendationResponse(responseInput());
    const payload = await readRouteResponse(response);

    expect(payload.streetCleaningCorridors).toMatchObject({
      schemaVersion: "street-cleaning-corridor-v1",
      status: "unknown",
      sourceStatus: "unavailable",
      fallback: "unknown",
      corridors: [],
    });
  });

  it("carries the forecast snapshot through response, trace and planner snapshot", async () => {
    installDefaultMocks();
    const weatherContext: PlannerWeatherContext = {
      version: "planner-weather-snapshot-v1",
      provider: "open-meteo",
      source: "forecast",
      fetchedAt: "2026-09-14T08:00:00.000Z",
      coveredWindow: {
        startAt: "2026-09-15T10:00",
        endAt: "2026-09-15T12:00",
      },
      status: "available",
      weatherStatus: "available",
      location: { latitude: 48.85, longitude: 2.35, timezone: "Europe/Paris" },
      hourly: [],
      summary: {
        temperatureC: 20,
        apparentTemperatureC: 20,
        precipitationMm: 0,
        precipitationProbabilityPct: 10,
        windKmh: 12,
        gustKmh: 20,
        weatherCode: 1,
      },
    };
    const response = buildRouteRecommendationResponse(responseInput({ weatherContext }));
    const payload = await readRouteResponse(response);

    expect(payload.weatherContext).toEqual(weatherContext);
    expect(payload.trace.weatherContext).toEqual(weatherContext);
    expect(payload.calibrationContext?.plannerSnapshot?.weatherContext).toEqual(weatherContext);
  });
});
