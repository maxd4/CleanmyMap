import { describe, expect, it } from "vitest";
import type { RouteResponse } from "@/lib/route/route-response-contract";
import { buildRoutePdfHtml, countRoutePdfStops } from "./route-pdf-export";

const stop = (
  id: string,
  latitude: number,
  longitude: number,
  overrides: { label?: string; priorityReason?: string; score?: number } = {},
) => ({
  id,
  label: overrides.label ?? `Zone ${id}`,
  latitude,
  longitude,
  segmentKm: 0.8,
  estimatedMinutes: 6,
  priorityReason: overrides.priorityReason ?? "Signalement observé",
  score: overrides.score ?? 82,
});
const geometry = (coordinates: [number, number][]) => ({
  isLoop: true as const,
  origin: coordinates[0] ?? null,
  returnLeg: { fromStopIndex: 2, toStopIndex: 3, distanceKm: 0.8, estimatedMinutes: 6 },
  coordinates,
  distanceKm: 2.4,
  durationMinutes: 18,
  legs: [],
  provider: "osrm" as const,
  profile: "foot" as const,
  mode: "network" as const,
  estimated: false,
});

function buildFixture(groupCount = 1): RouteResponse {
  const origin = { latitude: 48.8566, longitude: 2.3522, source: "browser" as const };
  const firstStops = [stop("a", 48.857, 2.353), stop("b", 48.858, 2.354)];
  const firstGeometry = geometry([
    [origin.latitude, origin.longitude],
    [48.857, 2.353],
    [48.858, 2.354],
    [origin.latitude, origin.longitude],
  ]);
  const groupRoutes = groupCount === 1
    ? [{
        groupIndex: 1,
        volunteerCount: 6,
        origin,
        candidateIds: ["a", "b"],
        estimatedDistanceKm: 2.4,
        estimatedDurationMinutes: 18,
        targetCount: 2,
        reservedCandidateIds: [],
        stops: firstStops,
        routeGeometry: firstGeometry,
        travelDistanceKm: 2.4,
        travelMinutes: 18,
        travelBudgetMinutes: 60,
        withinBudget: true,
      }]
    : [1, 2, 3].map((groupIndex) => ({
        groupIndex,
        volunteerCount: 2,
        origin,
        candidateIds: [`group-${groupIndex}`],
        estimatedDistanceKm: 2.4,
        estimatedDurationMinutes: 18,
        targetCount: 1,
        reservedCandidateIds: [],
        stops: [stop(`g${groupIndex}`, 48.857 + groupIndex / 1000, 2.353 + groupIndex / 1000)],
        routeGeometry: geometry([
          [origin.latitude, origin.longitude],
          [48.857 + groupIndex / 1000, 2.353 + groupIndex / 1000],
          [origin.latitude, origin.longitude],
        ]),
        travelDistanceKm: 2.4,
        travelMinutes: 18,
        travelBudgetMinutes: 60,
        withinBudget: true,
      }));

  return {
    isLoop: true,
    routeTopology: "loop",
    planningMode: { type: "free" },
    status: "ok",
    dataStatus: "complete",
    dataLayers: {} as RouteResponse["dataLayers"],
    isTruncated: false,
    sourceHealth: {
      partial: false,
      failedSources: [],
      availableSources: ["spots"],
      warnings: [],
    },
    origin,
    arrival: origin,
    travelDistanceKm: 2.4,
    travelMinutes: 18,
    travelBudgetMinutes: 60,
    volunteers: 6,
    groupCount,
    constraintsApplied: { pickupPreference: "balanced" },
    loop: {
      isLoop: true,
      origin,
      returnDistanceKm: 0.8,
      returnMinutes: 6,
      budgetRemainingMinutes: 42,
    },
    meetingPoint: {
      coordinates: [48.8566, 2.3522],
      cumulativeDistanceKm: 0,
      progress: 0,
      estimatedDurationMinutes: 0,
      provenance: "manual_midpoint",
    },
    withinBudget: true,
    serviceMinutesEstimate: null,
    totalMinutesEstimate: null,
    diagnostics: {} as RouteResponse["diagnostics"],
    generatedAt: "2026-09-08T10:30:00.000Z",
    engineVersion: "route-planner-v2",
    stops: firstStops,
    prediction: {} as RouteResponse["prediction"],
    trace: {
      warnings: [],
      segments: [],
      eventCentered: null,
    } as unknown as RouteResponse["trace"],
    routeGeometry: firstGeometry,
    scoreBreakdown: { priority: 82, distance: 18 },
    tradeoffs: [],
    proactiveAssistant: {} as RouteResponse["proactiveAssistant"],
    groups: [],
    groupRoutes,
    multiRoute: {
      groupCount,
      volunteers: 6,
      totalDistanceKm: groupCount === 1 ? 2.4 : 7.2,
      totalDurationMinutes: groupCount === 1 ? 18 : 54,
      coverageGain: 0.9,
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
    partition: {} as RouteResponse["partition"],
  };
}
describe("route PDF export", () => {
  it("preserves the stop-count helper contract without printing its analysis", () => {
    const data = buildFixture();
    const counts = countRoutePdfStops(data.groupRoutes[0]!);
    const html = buildRoutePdfHtml(data, "colors", data.generatedAt);

    expect(counts).toMatchObject({ predictedTargets: 0, validatedObservations: 0, plannedPassages: 0 });
    expect(html).not.toContain("cibles prédites");
    expect(html).not.toContain("observations validées");
  });

  it("creates a concise loop sheet with meetup, route totals and exact GPS steps", () => {
    const html = buildRoutePdfHtml(buildFixture(), "colors", "2026-09-08T10:30:00.000Z");

    expect(html).toContain("Itinéraire CleanMyMap");
    expect(html).toContain("Vue générale — 1 boucle");
    expect(html).toContain("Point de rendez-vous");
    expect(html).toContain("6 · <strong>Groupes :</strong> 1");
    expect(html).toContain("2,4 km");
    expect(html).toContain("18 min");
    expect(html).toContain("Zone a");
    expect(html).toContain("48.85700, 2.35300");
    expect(html).toContain("0,8 km · 6 min");
    expect(html).toContain("Ouvrir GPS (nouvel onglet)");
    expect(html.indexOf("1. Zone a")).toBeLessThan(html.indexOf("2. Zone b"));
    expect(html).toContain('size: A4 landscape');
  });

  it("keeps an open route open in the map and its title", () => {
    const data = buildFixture();
    data.isLoop = false;
    data.routeTopology = "open";
    data.arrival = { latitude: 48.858, longitude: 2.354, source: "planner" };
    data.routeGeometry = { ...data.routeGeometry, isLoop: false, returnLeg: null, coordinates: data.routeGeometry.coordinates.slice(0, -1) };

    const html = buildRoutePdfHtml(data, "colors", data.generatedAt);

    expect(html).toContain("Vue générale — 1 trajet ouvert");
    expect(html).toContain(">D<");
    expect(html).not.toContain(">D/A<");
  });

  it("keeps multi-group motif legends and steps while omitting internal analysis", () => {
    const data = buildFixture(3);
    data.tradeoffs = ["DO_NOT_RENDER_TRADEOFF"];
    data.plannerRiskContext = {
      schemaVersion: "route-planner-risk-context-v1",
      riskFocus: "all",
      source: "materialized_pedestrian_risk_projection",
      modelVersion: "DO_NOT_RENDER_MODEL_NAME",
      projectionKey: "DO_NOT_RENDER_PROJECTION_KEY",
      projectionVersionId: "DO_NOT_RENDER_PROJECTION_VERSION",
      networkVersionId: "network-v1",
      predictionStatus: "available",
      consideredSegments: 3,
      selectedSegments: 2,
      generatedAt: data.generatedAt,
    };
    Object.assign(data, { pollutionRelevance: { certainty: "DO_NOT_RENDER_CERTAINTY" } });

    const html = buildRoutePdfHtml(data, "patterns", data.generatedAt);

    expect(html).toContain("Vue générale — 3 groupes");
    expect(html).toContain("Groupe 1 — 2 bénévoles");
    expect(html).toContain("Groupe 2 — 2 bénévoles");
    expect(html).toContain("Groupe 3 — 2 bénévoles");
    expect(html).toContain("2,4 km");
    expect(html).toContain("18 min");
    expect(html).toContain("Trait pointillés");
    expect(html).toContain('stroke-dasharray="12 8"');
    expect(html).toContain('stroke-dasharray="3 7"');
    expect(html).toContain("Zone g1");
    expect(html).toContain("48.85800, 2.35400");
    expect(html).not.toContain("DO_NOT_RENDER_TRADEOFF");
    expect(html).not.toContain("DO_NOT_RENDER_MODEL");
    expect(html).not.toContain("DO_NOT_RENDER_PROJECTION");
    expect(html).not.toContain("DO_NOT_RENDER_CERTAINTY");
    expect(html).not.toContain("Risques théoriques retenus");
    expect(html.match(/Fiche terrain/g)).toHaveLength(3);
    expect(html).toContain("break-after: page");
  });

  it("escapes stop identifiers and labels without exporting priority reasons", () => {
    const unsafe = "\"&<>'";
    const data = buildFixture();
    data.groupRoutes[0]!.stops[0] = {
      ...data.groupRoutes[0]!.stops[0]!,
      id: unsafe,
      label: unsafe,
      priorityReason: "DO_NOT_RENDER_PRIORITY_REASON",
    };

    const html = buildRoutePdfHtml(data, "colors", data.generatedAt);

    expect(html).toContain('data-route-stop="&quot;&amp;&lt;&gt;&#39;"');
    expect(html).toContain(`<strong>1. &quot;&amp;&lt;&gt;&#39;</strong>`);
    expect(html).not.toContain("DO_NOT_RENDER_PRIORITY_REASON");
    expect(html).not.toContain(unsafe);
  });

  it("returns a clear non-printable document when there are no steps", () => {
    const data = buildFixture();
    data.stops = [];
    data.groupRoutes = data.groupRoutes.map((route) => ({ ...route, stops: [] }));

    const html = buildRoutePdfHtml(data, "patterns", data.generatedAt);

    expect(html).toContain("Aucune étape disponible à exporter.");
    expect(html).not.toContain("<svg");
    expect(html).not.toContain("window.print()");
  });
});
