import type { RouteRecommendationResponse } from "@/lib/route/route-response-contract";

import type { PedestrianRiskProjectionSnapshot } from "@/lib/geo/pedestrian-risk-projection";

import type { RouteGroupPartitionResult } from "@/lib/route/route-group-partition";
import {
  completeSourceHealth,
  emptyRecentCleaningAudit,
  emptyRecentCleaningHistory,
  recentCleaningAsOf,
  routeGeometry,
} from "./route.response.test-fixtures";

export async function readRouteResponse(response: Response): Promise<RouteRecommendationResponse> {
  const raw: unknown = await response.json();
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)
    || !["isLoop", "planningMode", "status", "dataStatus", "dataLayers", "sourceHealth", "origin", "stops", "prediction", "trace", "routeGeometry"].every((key) => key in raw)) {
    throw new Error("La réponse de recommandation de route est invalide.");
  }
  return raw as RouteRecommendationResponse;
}

export const origin = { latitude: 48.85, longitude: 2.35, source: "browser" as const };

export function predictionSummary(
  status: "available" | "partial" | "unavailable" = "unavailable",
) {
  return {
    status,
    source: "urban-pressure-model" as const,
    modelVersion: status === "unavailable" ? null : "paris-pressure-v1",
    snapshot: null,
    riskFocus: "all" as const,
    zonesConsidered: 0,
    candidatesConsidered: 0,
    admitted: 0,
    admittedCandidateIds: [],
    passedToPlanner: 0,
    excludedByPreselection: 0,
    excludedByPlannerBudget: 0,
    excludedByFinalRoutingBudget: 0,
    preselectionExcludedCandidateIds: [],
    preselectionExclusionReasons: {},
    finalRoutingBudgetExcludedCandidateIds: [],
    selected: 0,
    selectedCandidateIds: [],
    excludedByCorridor: 0,
    deduplicated: 0,
    warnings: [],
  };
}
export function candidate(family: "observed" | "predicted") {
  return {
    id: `${family}-1`,
    label: family === "observed" ? "Spot observé" : "Zone prédite",
    latitude: 48.86,
    longitude: 2.36,
    score: 82,
    reason: family === "observed" ? "Signalement validé" : "Pression estimée",
    family,
    safety: { isEligible: true, specializationReason: null },
    ...(family === "predicted"
      ? { evidence: { family: "predicted" as const } }
      : {
          evidence: {
            family: "observed" as const,
            source: "trash_spotter_spots" as const,
            proof: "validated" as const,
            observedAt: "2026-08-20T10:00:00.000Z",
          },
        }),
  };
}

export function plannedStop(candidateValue: ReturnType<typeof candidate>) {
  return {
    candidate: candidateValue,
    incrementalDistanceKm: 1,
    incrementalTravelMinutes: 5,
    cumulativeTravelMinutes: 5,
  };
}

export function plannerResult(candidateId?: string) {
  const orderingCriteria = [
    "combined_score_desc",
    "priority_desc",
    "incremental_travel_asc",
    "id_lexicographic",
  ] satisfies [
    "combined_score_desc",
    "priority_desc",
    "incremental_travel_asc",
    "id_lexicographic",
  ];
  return {
    stops: [],
    diagnostics: { excludedUnsafe: 0, excludedByTravelBudget: 0 },
    audit: {
      evaluations: [],
      selections: candidateId
        ? [{
            candidateId,
            step: 1,
            incrementalDistanceKm: 1,
            incrementalTravelMinutes: 5,
            cumulativeTravelMinutes: 5,
            returnDistanceKm: 1,
            returnTravelMinutes: 5,
            loopDistanceKm: 2,
            loopTravelMinutes: 10,
            budgetAfterReturnMinutes: 50,
            normalizedPriority: 0.82,
            normalizedTravel: 0.9,
            combinedScore: 0.85,
            feasible: true,
            budgetBeforeMinutes: 60,
            budgetAfterMinutes: 55,
            selectionReason: "Sélectionné dans le budget.",
          }]
        : [],
      orderingCriteria,
    },
  };
}

export function groupPartition(): RouteGroupPartitionResult {
  return {
    volunteers: 1,
    groupCount: 1,
    groups: [{
      groupIndex: 1,
      volunteerCount: 1,
      origin,
      candidateIds: [],
      estimatedDistanceKm: 0,
      estimatedDurationMinutes: 0,
      targetCount: 0,
    }],
    metrics: {
      sharedTargetRatio: 0,
      coverageGain: 0,
      balanceDistance: 0,
      balanceDuration: 0,
      balanceTargetCount: 0,
    },
    audit: {
      mode: "single-group-compatible",
      planningMode: "free",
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

export function createPlanningContext(overrides: Record<string, unknown> = {}) {
  return {
    plannedStops: [],
    routeGeometry: routeGeometry(),
    plannerResult: plannerResult(),
    predictionSummary: predictionSummary(),
    effectiveRiskFocus: "all",
    eventCenteredContext: null,
    budgetPrefixApplied: false,
    groupPartition: groupPartition(),
    recentCleaningCooldown: emptyRecentCleaningAudit,
    ...overrides,
  };
}

export function responseInput(overrides: Record<string, unknown> = {}) {
  const base = {
    origin,
    locationPreference: { arrondissement: 4 },
    eventPressureContext: { pressureByArrondissement: new Map(), eventSignals: [] },
    candidateData: {
      candidates: [],
      spatialCandidates: [],
      actionableCandidates: [],
      parisPressureSnapshot: null,
      contracts: [],
      routeEventSignalContext: {
        candidatePressureById: new Map(),
        completedEventsConsidered: 0,
        geolocatedCompletedEvents: 0,
        eventsWithoutCoordinates: 0,
        futureEventSignals: [],
        sourceAvailable: false,
        warnings: [],
      },
      dataStatus: "empty",
      isTruncated: false,
      sourceHealth: completeSourceHealth,
      recentCleaningCooldownHistory: emptyRecentCleaningHistory,
      recentCleaningAsOf,
    },
    maxStops: 3,
    travelBudgetMinutes: 60,
    priorityVsTravel: 65,
    volunteers: 1,
    groupCount: 1,
    pickupPreference: "balanced",
  };
  return {
    ...base,
    ...overrides,
    planning: createPlanningContext(overrides.planning as Record<string, unknown> | undefined),
  } as Parameters<typeof import("./route.response").buildRouteRecommendationResponse>[0];
}

export const guidedBudget = {
  totalMinutes: 90,
  organizationMarginMinutes: 15,
  minimumCollectionMinutes: 45,
  travelMaxMinutes: 30,
} as const;

export function responseProjection(): PedestrianRiskProjectionSnapshot {
  return {
    schemaVersion: "paris-pedestrian-risk-projection-v1",
    projectionKey: "paris-pantheon-jardin-des-plantes",
    policyVersion: "segment-zonal-neutral-v1",
    projectionVersionId: "projection-response-test",
    networkVersionId: "network-response-test",
    generatedAt: "2026-11-04T10:00:00.000Z",
    sourceVersions: {
      networkKey: "pilot",
      networkImporterVersion: "importer-v1",
      networkSourceSha256: "sha",
      networkSourceRetrievedAt: "2026-11-04T09:00:00.000Z",
      pressureSnapshotId: "pressure-1",
      pressureSchemaVersion: "paris-pressure-v1",
      pressureGeneratedAt: "2026-11-04T08:00:00.000Z",
      pressureRefreshedAt: "2026-11-04T08:30:00.000Z",
      riskModelVersion: "paris-pressure-risk-v3-urban-morphology",
      serviceabilitySnapshotId: null,
      serviceabilitySchemaVersion: null,
      serviceabilityModelVersion: null,
      serviceabilityGeneratedAt: null,
      serviceabilityRefreshedAt: null,
    },
    counts: { sourceEdges: 1, projectedSegments: 1, predictedSegments: 1, unavailableSegments: 0, zonesIntersected: 1 },
    segments: [{
      projectionSegmentId: "segment-response-test",
      edgeKey: "edge-response-test",
      osmWayId: "way-response-test",
      segmentIndex: 0,
      direction: "forward",
      fromNodeId: "a",
      toNodeId: "b",
      lengthM: 100,
      intersectionLengthM: 100,
      coordinates: [[48.85, 2.35], [48.851, 2.351]],
      midpoint: [48.8505, 2.3505],
      zoneId: "iris-response-test",
      intersectedZoneIds: ["iris-response-test"],
      effectiveResolution: "iris",
      riskStatus: "predicted",
      wasteRisk: 70,
      cigaretteButtRisk: 30,
      mixedRisk: 50,
      wasteConfidence: null,
      cigaretteButtConfidence: null,
      wasteFactors: null,
      cigaretteButtFactors: null,
      availableFactors: { waste: [], cigaretteButts: [] },
      missingFactors: { waste: [], cigaretteButts: [] },
      serviceability: null,
      sourceVersions: {} as PedestrianRiskProjectionSnapshot["sourceVersions"],
      provenance: [],
      notes: [],
    }],
  };
}

export function guidedGroupRoute(
  groupIndex: number,
  distanceKm: number,
  durationMinutes: number,
  withinBudget: boolean,
) {
  const waypoint = {
    id: `group-${groupIndex}-waypoint`,
    label: `Passage ${groupIndex}`,
    latitude: 48.851 + groupIndex / 1000,
    longitude: 2.351,
    order: 0,
  };
  const geometry = {
    ...routeGeometry("network"),
    coordinates: [
      [48.85, 2.35],
      [waypoint.latitude, waypoint.longitude],
      [48.85, 2.35],
    ] as [number, number][],
    distanceKm,
    durationMinutes,
  };
  return {
    groupIndex,
    label: `Groupe ${groupIndex}`,
    volunteerCount: 5,
    origin,
    candidateIds: [],
    reservedCandidateIds: [],
    estimatedDistanceKm: distanceKm,
    estimatedDurationMinutes: durationMinutes,
    targetCount: 0,
    stops: [],
    routeGeometry: geometry,
    travelDistanceKm: distanceKm,
    travelMinutes: durationMinutes,
    travelBudgetMinutes: guidedBudget.travelMaxMinutes,
    withinBudget,
    plannedWaypoints: [waypoint],
    plannedSector: { center: { latitude: 48.85, longitude: 2.35 }, radiusKm: 1 },
    guidedBudget,
    guidedRouting: {
      availability: "network" as const,
      loopVerified: true,
      originVerified: true,
      waypointOrderVerified: true,
      waypointIds: [waypoint.id],
      sectorDeviationKm: null,
      sectorWithinBounds: false,
      sectorStatus: "unknown" as const,
      warning: withinBudget ? null : "La boucle guidée ne respecte pas le budget utilisateur déclaré.",
      budget: {
        ...guidedBudget,
        travelMinutes: durationMinutes,
        collectionMinutesAvailable: Math.max(0, guidedBudget.totalMinutes - guidedBudget.organizationMarginMinutes - durationMinutes),
        withinBudget,
      },
    },
  };
}
