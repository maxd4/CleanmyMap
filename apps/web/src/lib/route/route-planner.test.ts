import { describe, expect, it, vi } from "vitest";
import { buildActionDataContract } from "@/lib/actions/data-contract";
import {
  buildTrashSpotterActionableCandidates,
} from "@/lib/actions/trash-spotter-actionable-candidates";
import type { WasteCategorySlug } from "@/lib/waste";
import type { PlannerWeatherContext } from "@/lib/weather/planner-weather";
import type { RouteGeometry } from "./route-contract";
import type { RouteCalibrationContext } from "./route-calibration";
import {
  fallbackRoutePrefixWithinBudget,
  planRoute,
  routeDistanceKm,
  travelMinutesForDistance,
  type RoutePlannerCandidate,
  type RoutePlannerInput,
  type RoutePlannerOrigin,
} from "./route-planner";
import { finalPlannerContribution } from "./route-additionality";
import { applyRouteRecentCleaningCooldown } from "./route-recent-cleaning-cooldown";

function origin(latitude = 0, longitude = 0): RoutePlannerOrigin {
  return { latitude, longitude, source: "browser" };
}

function candidate(
  id: string,
  latitude: number,
  longitude: number,
  score: number,
  wasteCategories: WasteCategorySlug[] = ["plastic"],
): RoutePlannerCandidate {
  const contract = buildActionDataContract({
    id,
    type: "spot",
    status: "approved",
    source: "trash_spotter_spots",
    sourceStatus: "validated",
    observedAt: "2026-08-25T10:00:00.000Z",
    locationLabel: id,
    latitude,
    longitude,
    wasteCategories,
  });
  const actionable = buildTrashSpotterActionableCandidates([contract])[0];
  if (!actionable) {
    throw new Error(`Expected actionable candidate: ${id}`);
  }
  return {
    ...actionable,
    score,
    reason: `Priorité ${id}`,
    family: "observed",
    evidence: {
      family: "observed",
      source: "trash_spotter_spots",
      proof: "validated",
      observedAt: actionable.observedAt,
    },
  };
}

function plannerInput(overrides: Partial<RoutePlannerInput> = {}): RoutePlannerInput {
  return {
    origin: origin(),
    candidates: [],
    travelBudgetMinutes: 60,
    maxStops: 6,
    priorityVsTravel: 50,
    ...overrides,
  };
}

function limitedWeatherContext(): PlannerWeatherContext {
  return {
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
      riskLevel: "orange",
      reasons: ["Pluie moderee (>=0.8 mm/h)"],
      ruleVersion: "weather-operational-rules-v1",
      ruleSource: "apps/web/src/lib/weather/ops-weather",
      operationalLimitMinutes: 45,
    },
  };
}

function fallbackGeometry(
  coordinates: [number, number][],
  durationMinutes: number,
): RouteGeometry {
  return {
    isLoop: coordinates.length >= 2 && coordinates[0]?.every((value, index) => value === coordinates.at(-1)?.[index]),
    origin: coordinates[0] ?? null,
    returnLeg: coordinates.length >= 2
      ? {
          fromStopIndex: coordinates.length - 2,
          toStopIndex: coordinates.length - 1,
          distanceKm: 0,
          estimatedMinutes: 0,
        }
      : null,
    coordinates,
    distanceKm: 0,
    durationMinutes,
    legs: [],
    provider: "none",
    profile: null,
    mode: "fallback",
    estimated: true,
  };
}

describe("route planner V1", () => {
  it("selects a comparable target outside the recent route cooldown first", () => {
    const recent = candidate("recent", 48.8566, 2.3572, 90);
    const clear = candidate("clear", 48.8566, 2.4, 50);
    const adjusted = applyRouteRecentCleaningCooldown({
      candidates: [recent, clear],
      routes: [{
        actionDate: "2026-12-17",
        segments: [[[48.8566, 2.3522], [48.8566, 2.3622]]],
      }],
      asOf: "2026-12-27T12:00:00.000Z",
      sourceStatus: "available",
    }).candidates;

    const result = planRoute(plannerInput({
      origin: origin(48.8566, 2.3522),
      candidates: adjusted,
      maxStops: 1,
      priorityVsTravel: 100,
      travelBudgetMinutes: 180,
    }));

    expect(result.stops[0]?.candidate.id).toBe("clear");
    expect(adjusted[0]?.recentCleaningCooldown.outcome).toBe("recently_cleaned_within_cooldown");
  });

  it("keeps the main travel-only selection when calibration is data-insufficient", () => {
    const candidates = [candidate("first", 0.001, 0, 80), candidate("second", 0.002, 0, 70)];
    const withoutDependency = planRoute(plannerInput({ candidates, maxStops: 1 }));
    const withInsufficientCalibration = planRoute(plannerInput({
      candidates,
      maxStops: 1,
      operationalBudget: {
        generatedAt: "2026-09-12T00:00:00.000Z",
        estimateDuration: () => ({
          contractVersion: "route-cleanup-duration-v1",
          minutes: null,
          uncertaintyMinutes: null,
          modelVersion: "route-cleanup-duration-v1",
          calibrationStatus: "data_insufficient",
          reason: "no_active_calibrated_artifact",
          provenance: {
            source: "route-calibration",
            contextVersion: "action-route-calibration-v2",
            artifactVersion: null,
          },
        }),
      },
    }));

    expect(withInsufficientCalibration.stops.map(({ candidate: item }) => item.id))
      .toEqual(withoutDependency.stops.map(({ candidate: item }) => item.id));
    expect(withInsufficientCalibration.audit.evaluations.every((evaluation) =>
      evaluation.loopOperationalMinutes === null,
    )).toBe(true);
  });

  it("uses the injected operational cost for admission while retaining the return leg", () => {
    const cheap = candidate("cheap", 0.001, 0, 70);
    const expensive = candidate("expensive", 0.002, 0, 99);
    const result = planRoute(plannerInput({
      candidates: [expensive, cheap],
      travelBudgetMinutes: 50,
      maxStops: 1,
      operationalBudget: {
        generatedAt: "2026-09-12T00:00:00.000Z",
        estimateDuration: ({ context }) => ({
          contractVersion: "route-cleanup-duration-v1",
          minutes: context.candidates.some(({ candidateId }) => candidateId === "expensive") ? 50 : 10,
          uncertaintyMinutes: 5,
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

    expect(result.stops[0]?.candidate.id).toBe("cheap");
    const expensiveEvaluation = result.audit.evaluations.find(({ candidateId }) => candidateId === "expensive");
    const cheapEvaluation = result.audit.evaluations.find(({ candidateId }) => candidateId === "cheap");
    expect(expensiveEvaluation?.feasible).toBe(false);
    expect(cheapEvaluation?.feasible).toBe(true);
    expect(cheapEvaluation?.loopOperationalMinutes).toBeGreaterThan(
      cheapEvaluation?.incrementalTravelMinutes ?? 0,
    );
  });

  it("uses the shared weather context only to reduce operational admission budget", () => {
    const candidateValue = candidate("weather-limited", 0.001, 0, 90);
    const dependency = {
      generatedAt: "2026-09-12T00:00:00.000Z",
      estimateDuration: () => ({
        contractVersion: "route-cleanup-duration-v1" as const,
        minutes: 40,
        uncertaintyMinutes: null,
        modelVersion: "fixture-weather-v1",
        calibrationStatus: "calibrated" as const,
        reason: "fixture",
        provenance: {
          source: "route-calibration" as const,
          contextVersion: "action-route-calibration-v2" as const,
          artifactVersion: "fixture-weather-v1",
        },
      }),
    };

    const nominal = planRoute(plannerInput({
      candidates: [candidateValue],
      travelBudgetMinutes: 60,
      maxStops: 1,
      operationalBudget: dependency,
    }));
    const weatherLimited = planRoute(plannerInput({
      candidates: [candidateValue],
      travelBudgetMinutes: 60,
      maxStops: 1,
      operationalBudget: dependency,
      weatherContext: limitedWeatherContext(),
    }));

    expect(nominal.stops).toHaveLength(1);
    expect(weatherLimited.stops).toHaveLength(0);
    expect(weatherLimited.audit.evaluations[0]).toMatchObject({
      loopOperationalMinutes: 55,
      feasible: false,
    });
    expect(weatherLimited.audit.evaluations[0]?.loopTravelMinutes)
      .toBe(nominal.audit.evaluations[0]?.loopTravelMinutes);
  });

  it("lets a changed volunteer count change the operationally feasible proposal", () => {
    const nearby = candidate("nearby", 0.001, 0, 70);
    const hotspot = candidate("hotspot-butts", 0.01, 0, 99);
    const dependency = {
      generatedAt: "2026-09-12T00:00:00.000Z",
      estimateDuration: ({ context }: { context: RouteCalibrationContext }) => ({
        contractVersion: "route-cleanup-duration-v1" as const,
        minutes: context.candidates.some(({ candidateId }) => candidateId === "hotspot-butts")
          ? context.volunteersExpected >= 6 ? 50 : 10
          : 10,
        uncertaintyMinutes: null,
        modelVersion: "fixture-volunteer-count-v1",
        calibrationStatus: "calibrated" as const,
        reason: "fixture",
        provenance: {
          source: "route-calibration" as const,
          contextVersion: "action-route-calibration-v2" as const,
          artifactVersion: "fixture-volunteer-count-v1",
        },
      }),
    };

    const lowCount = planRoute(plannerInput({
      candidates: [hotspot, nearby],
      priorityVsTravel: 100,
      maxStops: 1,
      operationalBudget: dependency,
      volunteersExpected: 2,
    }));
    const highCount = planRoute(plannerInput({
      candidates: [hotspot, nearby],
      priorityVsTravel: 100,
      maxStops: 1,
      operationalBudget: dependency,
      volunteersExpected: 6,
    }));

    expect(lowCount.stops[0]?.candidate.id).toBe("hotspot-butts");
    expect(highCount.stops[0]?.candidate.id).toBe("nearby");
    expect(highCount.audit.evaluations.find(({ candidateId }) => candidateId === "hotspot-butts")?.feasible).toBe(false);
  });
  it("arbitre deux pollutions proches avec une additionnalité bornée et confiante", () => {
    const municipal = candidate("municipal-frequent", 0.001, 0, 92);
    const complementary = candidate("complementary", 0.001, 0, 84);
    const first = {
      ...municipal,
      pollutionPriority: 92,
      volunteerAdditionality: 10,
      finalPlannerContribution: finalPlannerContribution({
        pollutionPriority: 92,
        volunteerAdditionality: 10,
        confidence: 1,
      }),
    };
    const second = {
      ...complementary,
      pollutionPriority: 84,
      volunteerAdditionality: 100,
      finalPlannerContribution: finalPlannerContribution({
        pollutionPriority: 84,
        volunteerAdditionality: 100,
        confidence: 1,
      }),
    };

    expect(second.finalPlannerContribution).toBeGreaterThan(first.finalPlannerContribution);
    expect(planRoute(plannerInput({ candidates: [first, second], maxStops: 1 })).stops[0]?.candidate.id).toBe("complementary");
    expect(second.finalPlannerContribution).toBeLessThanOrEqual(100);
  });

  it("neutre l'additionnalité inconnue sans la transformer en absence de nettoyage", () => {
    const spot = candidate("unknown-coverage", 0.001, 0, 72);
    const contribution = finalPlannerContribution({
      pollutionPriority: spot.score,
      volunteerAdditionality: null,
      confidence: null,
    });
    expect(contribution).toBe(72);
  });

  it("la sécurité exclut une zone dangereuse même avec une additionnalité maximale", () => {
    const dangerous = {
      ...candidate("dangerous", 0.001, 0, 99),
      pollutionPriority: 99,
      volunteerAdditionality: 100,
      finalPlannerContribution: 100,
      volunteerSafety: {
        status: "excluded" as const,
        suitability: 1,
        confidence: 1,
        exclusionReasons: ["active_roadway" as const],
      },
    };
    const result = planRoute(plannerInput({ candidates: [dangerous], maxStops: 1 }));
    expect(result.stops).toHaveLength(0);
    expect(result.diagnostics.excludedUnsafe).toBe(1);
  });

  it("accepte les prédictions seules et donne priorité à l'observé sur une prédiction plus forte", () => {
    const predicted = {
      family: "predicted" as const,
      id: "predicted:station",
      label: "Zone prédite · station",
      latitude: 0.001,
      longitude: 0,
      score: 78,
      reason: "Zone prédite, facteurs calculés.",
      evidence: { family: "predicted" as const } as never,
    } satisfies RoutePlannerCandidate;
    const observed = candidate("observed:equivalent", 0.001, 0, 78);
    const result = planRoute(plannerInput({ candidates: [predicted], maxStops: 1 }));
    const strongerPrediction = { ...predicted, score: 99, finalPlannerContribution: 99 };
    const observedPriority = { ...observed, score: 12, finalPlannerContribution: 12 };
    const priority = planRoute(plannerInput({ candidates: [strongerPrediction, observedPriority], maxStops: 1 }));

    expect(result.stops[0]?.candidate.family).toBe("predicted");
    expect(priority.stops[0]?.candidate.family).toBe("observed");
    expect(priority.stops[0]?.candidate.id).toBe("observed:equivalent");
    expect(priority.audit.evaluations.map(({ candidateId }) => candidateId)).toEqual([
      "predicted:station",
      "observed:equivalent",
    ]);
  });

  it("accepte une zone prédite comme cible distincte sans la faire passer pour un spot observé", () => {
    const predicted = {
      family: "predicted" as const,
      id: "predicted:station",
      label: "Zone prédite · station",
      latitude: 0.001,
      longitude: 0,
      score: 78,
      reason: "Zone prédite, facteurs calculés.",
      evidence: { family: "predicted" as const } as never,
    } satisfies RoutePlannerCandidate;
    const result = planRoute(plannerInput({ candidates: [predicted], maxStops: 1 }));

    expect(result.stops[0]?.candidate.family).toBe("predicted");
    expect(result.diagnostics.excludedUnsafe).toBe(0);

    const observed = candidate("observed:equivalent", 0.001, 0, 78);
    const tie = planRoute(plannerInput({
      candidates: [predicted, observed],
      maxStops: 1,
    }));
    expect(tie.stops[0]?.candidate.family).toBe("observed");
  });

});

describe("route planner V1 — budgets de déplacement", () => {
  it("can change the first stop when the origin changes", () => {
    const candidates = [
      candidate("near-origin-a", 0.01, 0, 50),
      candidate("near-origin-b", 0.1, 0, 50),
    ];

    const fromA = planRoute(
      plannerInput({ candidates, priorityVsTravel: 0, maxStops: 1 }),
    );
    const fromB = planRoute(
      plannerInput({
        origin: origin(0.1, 0),
        candidates,
        priorityVsTravel: 0,
        maxStops: 1,
      }),
    );

    expect(fromA.stops[0]?.candidate.id).toBe("near-origin-a");
    expect(fromB.stops[0]?.candidate.id).toBe("near-origin-b");
  });

  it("counts the origin-to-first-stop movement at 3 km/h", () => {
    const stop = candidate("first", 0.01, 0, 80);
    const result = planRoute(
      plannerInput({ candidates: [stop], maxStops: 1, travelBudgetMinutes: 50 }),
    );
    const planned = result.stops[0];

    expect(planned).toBeDefined();
    expect(planned?.incrementalDistanceKm).toBe(routeDistanceKm(origin(), stop));
    expect(planned?.incrementalDistanceKm).toBeGreaterThan(0);
    expect(planned?.incrementalTravelMinutes).toBe(
      travelMinutesForDistance(planned?.incrementalDistanceKm ?? 0),
    );
    expect(planned?.cumulativeTravelMinutes).toBe(planned?.incrementalTravelMinutes);
    expect(planned?.returnDistanceKm).toBe(routeDistanceKm(stop, origin()));
    expect(planned?.loopTravelMinutes).toBe(
      planned?.incrementalTravelMinutes + planned?.returnTravelMinutes,
    );
    expect(planned?.loopTravelMinutes).toBeLessThanOrEqual(50);
  });

  it("plans an open route without reserving a fictitious return", () => {
    const stop = candidate("open-stop", 0.01, 0, 80);
    const result = planRoute(plannerInput({
      candidates: [stop],
      maxStops: 1,
      travelBudgetMinutes: 50,
      routeTopology: "open",
    }));
    const planned = result.stops[0];
    expect(planned).toBeDefined();
    expect(planned?.returnDistanceKm).toBe(0);
    expect(planned?.returnTravelMinutes).toBe(0);
    expect(planned?.loopTravelMinutes).toBe(planned?.incrementalTravelMinutes);
    expect(planned?.loopTravelMinutes).toBeLessThanOrEqual(50);
  });

  it("refuses a distant stop when the return would exceed the budget", () => {
    const result = planRoute(
      plannerInput({
        candidates: [candidate("distant", 0.1, 0, 100)],
        travelBudgetMinutes: 10,
      }),
    );

    expect(result.stops).toHaveLength(0);
    expect(result.audit.evaluations[0]).toMatchObject({
      feasible: false,
      returnTravelMinutes: expect.any(Number),
      loopTravelMinutes: expect.any(Number),
    });
  });

  it("reserves the return while adding multiple stops", () => {
    const result = planRoute(
      plannerInput({
        candidates: [
          candidate("one", 0.005, 0, 80),
          candidate("two", 0.01, 0, 70),
        ],
        travelBudgetMinutes: 80,
        maxStops: 2,
      }),
    );

    expect(result.stops.length).toBeGreaterThan(0);
    expect(result.stops.every((stop) => stop.loopTravelMinutes <= 80)).toBe(true);
    expect(result.stops.at(-1)?.returnTravelMinutes).toBeGreaterThan(0);
  });

  it("returns no stop when the first movement cannot fit a very short budget", () => {
    const result = planRoute(
      plannerInput({
        candidates: [candidate("far", 0.1, 0, 100)],
        travelBudgetMinutes: 1,
      }),
    );

    expect(result.stops).toHaveLength(0);
  });

  it("never exceeds the cumulative travel budget", () => {
    const result = planRoute(
      plannerInput({
        candidates: [
          candidate("one", 0.005, 0, 80),
          candidate("two", 0.01, 0, 70),
          candidate("three", 0.015, 0, 60),
        ],
        travelBudgetMinutes: 80,
      }),
    );

    expect(result.stops.every((stop) => stop.cumulativeTravelMinutes <= 80)).toBe(
      true,
    );
  });

  it("honors maxStops = 1", () => {
    const result = planRoute(
      plannerInput({
        candidates: [
          candidate("one", 0.001, 0, 90),
          candidate("two", 0.002, 0, 80),
        ],
        maxStops: 1,
      }),
    );

    expect(result.stops).toHaveLength(1);
  });

  it("makes priorityVsTravel observable between priority and movement cost", () => {
    const candidates = [
      candidate("near-low-priority", 0.001, 0, 10),
      candidate("far-high-priority", 0.02, 0, 100),
    ];

    const travelFirst = planRoute(
      plannerInput({ candidates, priorityVsTravel: 0, maxStops: 1, travelBudgetMinutes: 180 }),
    );
    const priorityFirst = planRoute(
      plannerInput({ candidates, priorityVsTravel: 100, maxStops: 1, travelBudgetMinutes: 180 }),
    );

    expect(travelFirst.stops[0]?.candidate.id).toBe("near-low-priority");
    expect(priorityFirst.stops[0]?.candidate.id).toBe("far-high-priority");
  });

  it("resolves equal scores and movements deterministically by id", () => {
    const first = candidate("a", 0.01, 0, 50);
    const second = candidate("b", 0.01, 0, 50);
    const input = plannerInput({
      candidates: [second, first],
      maxStops: 1,
    });

    const firstRun = planRoute(input);
    const secondRun = planRoute({ ...input, candidates: [first, second] });

    expect(firstRun.stops[0]?.candidate.id).toBe("a");
    expect(secondRun.stops[0]?.candidate.id).toBe("a");
  });

  it("defensively excludes unsafe volunteer candidates", () => {
    const unsafe = candidate("unsafe", 0.001, 0, 100, ["sharps"]);
    const result = planRoute(plannerInput({ candidates: [unsafe] }));

    expect(result.stops).toHaveLength(0);
    expect(result.diagnostics.excludedUnsafe).toBe(1);
  });

  it("keeps every selected loop within budget and deterministic across candidate order", () => {
    const candidates = Array.from({ length: 12 }, (_, index) =>
      candidate(
        `grid-${String(index).padStart(2, "0")}`,
        0.001 + (index % 4) * 0.002,
        (Math.floor(index / 4) - 1) * 0.002,
        50 + (index % 5) * 10,
      ),
    );
    const input = plannerInput({
      candidates,
      travelBudgetMinutes: 20,
      maxStops: 6,
      priorityVsTravel: 55,
    });

    const first = planRoute(input);
    const reversed = planRoute({ ...input, candidates: [...candidates].reverse() });

    expect(first.stops.map(({ candidate: item }) => item.id)).toEqual(
      reversed.stops.map(({ candidate: item }) => item.id),
    );
    expect(first.stops.length).toBeLessThanOrEqual(input.maxStops);
    expect(new Set(first.stops.map(({ candidate: item }) => item.id)).size).toBe(
      first.stops.length,
    );
    for (const stop of first.stops) {
      expect(stop.returnTravelMinutes).toBeGreaterThanOrEqual(0);
      expect(stop.loopTravelMinutes).toBeLessThanOrEqual(input.travelBudgetMinutes);
      expect(stop.cumulativeTravelMinutes + stop.returnTravelMinutes)
        .toBeLessThanOrEqual(input.travelBudgetMinutes + 1e-9);
    }
  });

  it("does not call a provider while evaluating a pure planner input", () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    try {
      planRoute(plannerInput({ candidates: [candidate("pure", 0.001, 0, 80)] }));
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });
});

describe("route planner 2-opt stop ordering", () => {
  it("reorders open-route stops with 2-opt to avoid backtracking from arrival", () => {
    const pantheon = origin(48.8462, 2.3464);
    const jardinDesPlantes = origin(48.8439, 2.3587);
    const candidates = [
      candidate("rue-saint-jacques", 48.8438, 2.3453, 68),
      candidate("mouffetard", 48.8415, 2.3495, 88),
      candidate("contrescarpe", 48.8442, 2.3497, 92),
      candidate("jardin-plantes-entree", 48.8441, 2.3568, 95),
    ];
    const input = plannerInput({
      origin: pantheon,
      arrival: jardinDesPlantes,
      routeTopology: "open",
      candidates,
      travelBudgetMinutes: 60,
      maxStops: 6,
      priorityVsTravel: 65,
    });

    const forward = planRoute(input);
    const reversed = planRoute({ ...input, candidates: [...candidates].reverse() });
    const ids = forward.stops.map(({ candidate: item }) => item.id);

    expect(ids).toEqual(reversed.stops.map(({ candidate: item }) => item.id));
    expect(ids.at(-1)).toBe("jardin-plantes-entree");
    expect(ids[0]).not.toBe("jardin-plantes-entree");
    expect(forward.stops.at(-1)?.loopDistanceKm).toBeLessThan(2);
    expect(forward.stops.at(-1)?.loopTravelMinutes).toBeLessThanOrEqual(60);
  });

  it("reorders loop stops with 2-opt to shorten the tour while staying within budget", () => {
    const pantheon = origin(48.8462, 2.3464);
    const candidates = [
      candidate("east-high", 48.8462, 2.3550, 99),
      candidate("east-mid", 48.8462, 2.3505, 65),
      candidate("west-high", 48.8462, 2.3380, 95),
      candidate("west-mid", 48.8462, 2.3420, 62),
    ];
    const result = planRoute(plannerInput({
      origin: pantheon,
      routeTopology: "loop",
      candidates,
      travelBudgetMinutes: 80,
      maxStops: 4,
      priorityVsTravel: 90,
    }));
    const ids = result.stops.map(({ candidate: item }) => item.id);

    expect(ids).toHaveLength(4);
    // Avoids crossing east-high -> west-high -> east-mid -> west-mid.
    const naiveCrossedOrder = ["east-high", "west-high", "east-mid", "west-mid"];
    expect(ids).not.toEqual(naiveCrossedOrder);
    expect(result.stops.at(-1)?.loopTravelMinutes).toBeLessThanOrEqual(80);
    // East stops stay contiguous and west stops stay contiguous.
    expect(Math.abs(ids.indexOf("east-high") - ids.indexOf("east-mid"))).toBe(1);
  });
});

describe("route planner closed-loop fallback helper", () => {
  it("keeps the fallback prefix and includes the real origin in provider input", () => {
    const stops = [
      { id: "one", latitude: 0.01, longitude: 0 },
      { id: "two", latitude: 0.02, longitude: 0 },
    ];
    const createFallback = vi.fn((coordinates: [number, number][]) =>
      fallbackGeometry(coordinates, coordinates.length === 4 ? 20 : 8),
    );

    const result = fallbackRoutePrefixWithinBudget(
      origin(),
      stops,
      10,
      createFallback,
    );

    expect(result.map((stop) => stop.id)).toEqual(["one"]);
    expect(createFallback).toHaveBeenCalledWith([
      [0, 0],
      [0.01, 0],
      [0.02, 0],
      [0, 0],
    ]);
    expect(createFallback).toHaveBeenLastCalledWith([
      [0, 0],
      [0.01, 0],
      [0, 0],
    ]);
  });
});

describe("route planner budget refill after 2-opt", () => {
  function corridorInput(overrides: Partial<RoutePlannerInput> = {}): RoutePlannerInput {
    const pantheon = origin(48.8462, 2.3464);
    const jardinDesPlantes = origin(48.8437, 2.3565);
    const spots = [
      ["spot-a", 0.8, 100],
      ["spot-b", 0.2, 90],
      ["spot-c", 0.6, 80],
      ["spot-d", 0.4, 70],
      ["spot-e", 0.9, 60],
      ["spot-f", 0.1, 50],
    ] as const;
    const candidates = spots.map(([id, fraction, score]) =>
      candidate(
        id,
        pantheon.latitude + (jardinDesPlantes.latitude - pantheon.latitude) * fraction,
        pantheon.longitude + (jardinDesPlantes.longitude - pantheon.longitude) * fraction,
        score,
      ),
    );
    return plannerInput({
      origin: pantheon,
      arrival: jardinDesPlantes,
      routeTopology: "open",
      candidates,
      travelBudgetMinutes: 44,
      maxStops: 6,
      priorityVsTravel: 100,
      ...overrides,
    });
  }

  it("refills 2-opt savings deterministically for an open Panthéon–Jardin des Plantes route", () => {
    const input = corridorInput();
    const normal = planRoute(input);
    const reversed = planRoute({ ...input, candidates: [...input.candidates].reverse() });
    const expectedOrder = ["spot-f", "spot-b", "spot-d", "spot-c", "spot-a", "spot-e"];

    expect(normal.stops.map(({ candidate: stop }) => stop.id)).toEqual(expectedOrder);
    expect(reversed.stops.map(({ candidate: stop }) => stop.id)).toEqual(expectedOrder);
    expect(normal.stops).toHaveLength(6);
    expect(normal.stops.at(-1)?.loopTravelMinutes).toBeLessThanOrEqual(input.travelBudgetMinutes);
    expect(normal.diagnostics.excludedByTravelBudget).toBe(
      input.candidates.length - normal.stops.length,
    );
    expect(normal.audit.selections.map(({ candidateId }) => candidateId)).toEqual(expectedOrder);
    expect(normal.stops.at(-1)?.cumulativeTravelMinutes).toBeCloseTo(
      normal.stops.at(-1)!.incrementalTravelMinutes +
        normal.stops.slice(0, -1).at(-1)!.cumulativeTravelMinutes,
      10,
    );
  });

  it("does not reinsert a dangerous candidate located on the optimized corridor", () => {
    const input = corridorInput();
    const dangerous = candidate("sharps-on-corridor", 48.84495, 2.35145, 110, ["sharps"]);
    const result = planRoute({ ...input, candidates: [...input.candidates, dangerous] });

    expect(result.stops.map(({ candidate: stop }) => stop.id)).not.toContain(dangerous.id);
    expect(result.stops).toHaveLength(6);
    expect(result.diagnostics.excludedUnsafe).toBe(1);
  });

  it("rejects insertions that exceed the calibrated operational budget", () => {
    const input = corridorInput({
      travelBudgetMinutes: 60,
      operationalBudget: {
        generatedAt: "2026-09-12T00:00:00.000Z",
        estimateDuration: ({ context }) => ({
          contractVersion: "route-cleanup-duration-v1",
          minutes: context.candidates.length >= 5 ? 46 : 20,
          uncertaintyMinutes: 0,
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
    });
    const withFourStops = planRoute({ ...input, maxStops: 4 });
    const refillAttempt = planRoute(input);

    expect(refillAttempt.stops.map(({ candidate: stop }) => stop.id)).toEqual(
      withFourStops.stops.map(({ candidate: stop }) => stop.id),
    );
    expect(refillAttempt.stops).toHaveLength(4);
    expect(refillAttempt.diagnostics.excludedByTravelBudget).toBe(2);
    expect(refillAttempt.stops.at(-1)?.operationalBudget?.withinBudget).toBe(true);
  });
});
