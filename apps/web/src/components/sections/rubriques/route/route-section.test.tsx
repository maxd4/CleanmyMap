import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, create } from "react-test-renderer";

const mocks = vi.hoisted(() => ({
  useUser: vi.fn(),
  requestRecommendation: vi.fn(),
  requestNearestRelevantRoute: vi.fn(),
  routerPush: vi.fn(),
  routeError: null as Error | null,
  routeData: {
    status: "ok",
    dataStatus: "complete",
    routeGeometry: { mode: "fallback", coordinates: [] },
    origin: { source: "browser" },
  } as Record<string, unknown>,
}));

vi.mock("@clerk/nextjs", () => ({ useUser: mocks.useUser }));
vi.mock("next/dynamic", () => ({ default: (loader: () => Promise<unknown>) => { void loader().catch(() => undefined); return () => <div data-route-map />; } }));
vi.mock("next/link", () => ({ default: ({ children }: { children: React.ReactNode }) => <a>{children}</a> }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mocks.routerPush }) }));
vi.mock("@/components/ui/cmm-skeleton", () => ({ CmmSkeleton: () => null }));
vi.mock("@/components/sections/rubriques/shared", () => ({ SectionShell: ({ children }: { children: React.ReactNode }) => <>{children}</> }));
vi.mock("lucide-react", () => ({ FileDown: "span", Info: "span", Navigation: "span", Route: "span", Sparkles: "span", Zap: "span" }));
vi.mock("framer-motion", () => ({ AnimatePresence: ({ children }: { children: React.ReactNode }) => <>{children}</>, motion: { div: "div" } }));
vi.mock("./components/route-summary-cards", () => ({ RouteSummaryCards: () => null }));
vi.mock("./components/route-constraints-form", () => ({ RouteOptionsForm: () => null }));
vi.mock("./components/route-assistant", () => ({ RouteAssistant: () => null }));
vi.mock("./components/route-list", () => ({ RouteList: () => <div data-route-list /> }));
vi.mock("./components/route-event-selector", () => ({ RouteEventSelector: () => <div data-route-event-selector /> }));
vi.mock("./components/route-explanation", () => ({ RouteExplanation: () => <div data-route-explanation /> }));
vi.mock("./components/route-pdf-export", () => ({ RoutePdfExport: ({ onUsePatterns }: { onUsePatterns: () => void }) => <button type="button" data-route-pdf onClick={onUsePatterns}>Use patterns</button> }));
vi.mock("./components/route-weather-summary", () => ({ RouteWeatherSummary: () => <div data-route-weather-summary /> }));
vi.mock("./components/route-alternative-comparison", () => ({ RouteAlternativeComparison: () => <div data-route-alternative-comparison /> }));
vi.mock("./route-origin", () => ({ getRouteOriginLabel: () => "", getRouteRecommendationErrorMessage: () => "Le calcul de l’itinéraire a échoué. Réessayez." }));
vi.mock("./hooks/use-route-data", () => ({
  useRouteData: () => ({
    options: { priorityVsTravel: 65, travelBudgetMinutes: 60, maxStops: 6 },
    setOptions: vi.fn(),
    data: mocks.routeData,
    isLoading: false,
    error: mocks.routeError,
    picks: [],
    totalKm: 0,
    totalMinutes: 0,
    serviceMinutes: null,
    operationalTotalMinutes: null,
    hasData: true,
    hasRoute: Array.isArray(mocks.routeData.groupRoutes) && mocks.routeData.groupRoutes.length > 0,
    fr: true,
    recommendationRequested: false,
    planningMode: { type: "free" },
    setPlanningMode: vi.fn(),
    originMode: "browser",
    setOriginMode: vi.fn(),
    mapOrigin: null,
    setMapOrigin: vi.fn(),
    clearMapOrigin: vi.fn(),
    originSelectionError: null,
    isResolvingOrigin: false,
    isRequestInFlight: false,
    requestRecommendation: mocks.requestRecommendation,
    requestNearestRelevantRoute: mocks.requestNearestRelevantRoute,
    resultSubmission: { id: 8, options: { priorityVsTravel: 65, travelBudgetMinutes: 60, maxStops: 6, volunteers: 1, groupCount: 1, pickupPreference: "balanced" }, planningMode: { type: "free" }, searchMode: "standard" },
  }),
}));

import { EffectiveAuthStateProvider } from "@/hooks/use-effective-auth-state";
import { buildSignInRedirectHref } from "@/lib/auth/redirect-url";
import { buildActionCreationPanelHref } from "@/lib/actions/action-creation-routes";
import { buildPlannerActionHref, RouteSection } from "./route-section";
import { RouteResults } from "./route-section.results";

function buildRouteResults(overrides: Record<string, unknown> = {}) {
  const data = {
    routeTopology: "open",
    isLoop: false,
    volunteers: 8,
    groupCount: 2,
    multiRoute: { totalDistanceKm: 4, coverageGain: 0.8, sharedTargetRatio: 0.25, sharedDistanceRatio: null },
    scoreBreakdown: { priority: 64 },
    constraintsApplied: { pickupPreference: "cigarette_butts" },
    meetingPoint: null,
    meetingOpportunities: [],
    tradeoffs: ["Keep groups separate"],
    plannerRiskContext: { projectionVersionId: "projection-v1", modelVersion: null },
    riskHeatmap: { counts: { predictedSegments: 2 } },
    groupRoutes: [
      {
        groupIndex: 1,
        label: "North",
        volunteerCount: 4,
        travelDistanceKm: 2,
        travelMinutes: 12,
        targetCount: 3,
        stops: [],
        plannedSector: { center: { latitude: 48.85, longitude: 2.35 }, radiusKm: 1.2 },
        plannedWaypoints: [{ id: "north-1", label: "North waypoint", latitude: 48.85, longitude: 2.35, order: 0 }],
        guidedRouting: {
          availability: "network",
          loopVerified: false,
          originVerified: true,
          waypointOrderVerified: true,
          waypointIds: ["north-1"],
          sectorDeviationKm: null,
          sectorWithinBounds: false,
          sectorStatus: "outside",
          warning: null,
          budget: { totalMinutes: 70, organizationMarginMinutes: 10, minimumCollectionMinutes: 30, travelMaxMinutes: 30, travelMinutes: 12, collectionMinutesAvailable: 48, withinBudget: true },
        },
        operationalBudget: { actionMinutes: 40, withinBudget: true },
        meetingPoint: { coordinates: [48.85, 2.35], cumulativeDistanceKm: 1.2, progress: 0.5, estimatedDurationMinutes: 8, provenance: "manual_midpoint" },
        meetingOpportunities: [{ candidateId: "candidate-1", label: "Observed point", coordinates: [48.851, 2.351], distanceMeters: 80, distanceType: "straight_line", provenance: "observed", source: "survey" }],
      },
      {
        groupIndex: 2,
        volunteerCount: 4,
        travelDistanceKm: 2,
        travelMinutes: 14,
        targetCount: 1,
        stops: [],
        plannedSector: null,
        plannedWaypoints: [],
        guidedRouting: {
          availability: "fallback",
          loopVerified: false,
          originVerified: false,
          waypointOrderVerified: false,
          waypointIds: [],
          sectorDeviationKm: null,
          sectorWithinBounds: null,
          sectorStatus: "unknown",
          warning: null,
          budget: { totalMinutes: 70, organizationMarginMinutes: 10, minimumCollectionMinutes: 30, travelMaxMinutes: 30, travelMinutes: 14, collectionMinutesAvailable: 46, withinBudget: false },
        },
        operationalBudget: { actionMinutes: null, withinBudget: false },
        meetingPoint: null,
        meetingOpportunities: [],
      },
    ],
    weatherContext: { status: "unavailable" },
    ...overrides,
  };
  const groups = data.groupRoutes as unknown[];
  return (
    <RouteResults
      data={data as never}
      fr={overrides.locale !== "en"}
      hasData
      hasRoute
      originMode="browser"
      mapOrigin={null}
      setMapOrigin={() => undefined}
      clearMapOrigin={() => undefined}
      selectedStopId={null}
      setSelectedStopId={() => undefined}
      selectedGroupIndex={null}
      setSelectedGroupIndex={() => undefined}
      multiRouteDisplayMode="patterns"
      setMultiRouteDisplayMode={() => undefined}
      riskHeatmapCategory="mixed"
      setRiskHeatmapCategory={() => undefined}
      groupRoutes={groups as never}
      visibleStops={[]}
      visibleGeometry={{ coordinates: [] } as never}
      totalKm={4}
      totalMinutes={26}
      serviceMinutes={null}
      operationalTotalMinutes={null}
      actionDurationLabel="Not reliable"
      operationalTotalLabel="Unavailable"
      eventBudgetMinutes={null}
      actionBudgetMinutes={null}
      organizationMarginMinutes={null}
      onCreateAction={() => undefined}
      isAlternativeLoading
      alternativeError={new Error("Alternative unavailable")}
      onAcceptAlternative={() => undefined}
      onKeepCurrentRoute={() => undefined}
    />
  );
}

function renderRouteResults(overrides: Record<string, unknown> = {}) {
  return renderToStaticMarkup(buildRouteResults(overrides));
}

describe("RouteSection explainability wiring", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.useUser.mockReturnValue({ isLoaded: true, isSignedIn: false });
    Object.assign(mocks.routeData, {
      status: "ok",
      dataStatus: "complete",
      routeGeometry: { mode: "fallback", coordinates: [] },
      origin: { source: "browser" },
      groupRoutes: [],
    });
    mocks.routeError = null;
  });

  it("keeps the event selector and trigger in the route domain without hypothesis explanation clutter", () => {
    Object.assign(mocks.routeData, {
      sourceHealth: { warnings: ["SUPABASE_SOURCE_DEGRADED"] },
      proactiveAssistant: {
        hotspots: [{ label: "Hotspots détectés - signal 9/10", reason: "Signaux opérationnels · Pression événement · Actions récentes | Spots" }],
      },
    });
    const markup = renderToStaticMarkup(
      <EffectiveAuthStateProvider localDevAuth={{ active: true, role: "benevole" }}>
        <RouteSection />
      </EffectiveAuthStateProvider>,
    );
    expect(markup).toContain("data-route-event-selector");
    expect(markup).not.toContain("data-route-explanation");
    expect(markup).toContain("Calculer la recommandation");
    expect(markup).not.toContain("Hotspots détectés");
    expect(markup).not.toContain("Signaux opérationnels");
    expect(markup).not.toContain("Pression événement");
    expect(markup).not.toContain("SUPABASE_SOURCE_DEGRADED");
  });

  it("keeps a clear accessible alert when route calculation fails", () => {
    mocks.routeError = new Error("network unavailable");
    const markup = renderToStaticMarkup(
      <EffectiveAuthStateProvider localDevAuth={{ active: true, role: "benevole" }}>
        <RouteSection />
      </EffectiveAuthStateProvider>,
    );

    expect(markup).toContain('role="alert"');
    expect(markup).toContain("Le calcul de l’itinéraire a échoué. Réessayez.");
  });

  it("attaches a valid current result directly without planner navigation", async () => {
    const geometry = { coordinates: [[2.35, 48.85], [2.36, 48.86]], distanceKm: 1, durationMinutes: 12 };
    Object.assign(mocks.routeData, {
      generatedAt: "2026-12-13T10:00:00.000Z",
      origin: { latitude: 48.85, longitude: 2.35, source: "browser" },
      volunteers: 1,
      groupCount: 1,
      routeGeometry: geometry,
      scoreBreakdown: { priority: 50 },
      multiRoute: { totalDistanceKm: 1, totalDurationMinutes: 12, coverageGain: 0, sharedTargetRatio: 0, sharedDistanceRatio: null },
      constraintsApplied: { pickupPreference: "balanced" },
      tradeoffs: [],
      stops: [],
      groupRoutes: [{ groupIndex: 1, routeGeometry: geometry, stops: [] }],
      calibrationContext: null,
      plannerProof: null,
    });
    const attach = vi.fn(() => true);
    await act(async () => {
      create(<RouteSection actionId="action-current" onAttachRecommendation={attach} />);
    });

    expect(attach).toHaveBeenCalledTimes(1);
    expect(attach).toHaveBeenCalledWith(expect.objectContaining({ actionId: "action-current", operationalRoute: expect.objectContaining({ routes: expect.any(Array) }) }));
    expect(mocks.routerPush).not.toHaveBeenCalled();
  });

  it("returns unauthenticated route users to the canonical itinerary panel", () => {
    expect(buildSignInRedirectHref(buildActionCreationPanelHref("itineraire"))).toBe(
      "/sign-in?redirect_url=%2Factions%2Fnew%3Fpanel%3Ditineraire",
    );
  });

  it("keeps an existing action id in the planner handoff navigation", () => {
    expect(buildPlannerActionHref("action-42", { type: "free" })).toBe(
      "/actions/new?from=planner&panel=itineraire&actionId=action-42",
    );
    expect(buildPlannerActionHref(undefined, { type: "free" })).toBe(
      "/actions/new?from=planner&panel=itineraire",
    );
    expect(buildPlannerActionHref(undefined, { type: "event-centered", eventId: "event-7" })).toBe(
      "/actions/new?from=planner&panel=itineraire&fromEventId=event-7",
    );
  });

  it("renders a simplified open multi-group result without technical provenance clutter", () => {
    const markup = renderRouteResults();

    expect(markup).toContain("Passages (ordre)");
    expect(markup).toContain("Trait : continu");
    expect(markup).toContain("data-route-alternative-comparison");
    expect(markup).toContain("data-route-weather-summary");
    expect(markup).toContain("Use patterns");
    expect(markup).not.toContain("Keep groups separate");
    expect(markup).not.toContain("Méthode de sélection");
    expect(markup).not.toContain("data-route-explanation");
    expect(markup).not.toContain("data-route-risk-summary");
    expect(markup).not.toContain("data-meeting-opportunities");
    expect(markup).not.toContain("projection-v1");
    expect(markup).not.toContain("inconnu (géométrie non vérifiable)");
    expect(markup).not.toContain("La durée d’action complète n’est pas encore fiable");
  });

  it("places the summary, map, group selection, steps and PDF in volunteer reading order", () => {
    const markup = renderRouteResults();
    const positions = [
      markup.indexOf("4.00 km"),
      markup.indexOf("data-route-map"),
      markup.indexOf("Tous les groupes"),
      markup.indexOf("data-route-list"),
      markup.indexOf("data-route-pdf"),
    ];

    expect(positions.every((position) => position >= 0)).toBe(true);
    expect(positions).toEqual([...positions].sort((left, right) => left - right));
  });

  it("renders a simplified English loop with meeting point coordinates only", () => {
    const markup = renderRouteResults({
      routeTopology: "loop",
      isLoop: true,
      constraintsApplied: { pickupPreference: "waste" },
      meetingPoint: {
        coordinates: [48.86, 2.36],
        cumulativeDistanceKm: null,
        progress: 0.5,
        estimatedDurationMinutes: null,
        provenance: "manual_midpoint",
      },
      meetingOpportunities: [],
      tradeoffs: [],
      locale: "en",
      multiRoute: { totalDistanceKm: 4, coverageGain: 0.8, sharedTargetRatio: 0.25, sharedDistanceRatio: 0.2 },
      groupRoutes: [
        {
          groupIndex: 3,
          volunteerCount: 8,
          travelDistanceKm: 4,
          travelMinutes: 26,
          targetCount: 0,
          stops: [],
          operationalBudget: { actionMinutes: 20, withinBudget: null },
          meetingPoint: null,
          meetingOpportunities: [],
        },
      ],
    });

    expect(markup).toContain("4.00 km loop");
    expect(markup).toContain("48.86000, 2.36000");
    expect(markup).not.toContain("manual point preserved");
    expect(markup).not.toContain("No admissible local opportunity.");
    expect(markup).not.toContain("relative distance unavailable");
  });

  it("operates the group selectors, representation radios and PDF pattern handoff", async () => {
    let tree: ReturnType<typeof create> | null = null;
    act(() => { tree = create(buildRouteResults()); });
    const click = async (label: string) => {
      const button = tree!.root.findAllByType("button").find((candidate) =>
        candidate.children.join("") === label || candidate.props["aria-label"] === label,
      );
      expect(button, `button ${label}`).toBeDefined();
      await act(() => button!.props.onClick?.());
    };

    await click("Tous les groupes");
    await click("North");
    await click("North — 4 bénévoles");
    await act(() => tree!.root.findAllByType("input").find((input) => input.props.value === "colors")!.props.onChange());
    await act(() => tree!.root.findAllByType("input").find((input) => input.props.value === "patterns")!.props.onChange());
    await click("Use patterns");

    expect(tree!.root.findAllByType("input").map((input) => input.props.value)).toEqual(["colors", "patterns"]);
  });

  it("keeps a guided route visible when its groups contain only planned passages", () => {
    Object.assign(mocks.routeData, {
      isLoop: true,
      volunteers: 10,
      groupCount: 2,
      scoreBreakdown: { priority: 0 },
      multiRoute: {
        totalDistanceKm: 3,
        totalDurationMinutes: 30,
        coverageGain: 0,
        sharedTargetRatio: 0,
        sharedDistanceRatio: null,
        networkDistanceMeasured: true,
      },
      groupRoutes: [1, 2].map((groupIndex) => ({
        groupIndex,
        label: `Secteur ${groupIndex}`,
        volunteerCount: 5,
        travelDistanceKm: 1.5,
        travelMinutes: 15,
        targetCount: 0,
        stops: [],
        plannedSector: { center: { latitude: 48.8566, longitude: 2.3522 }, radiusKm: 1 },
        plannedWaypoints: [{ id: `passage-${groupIndex}`, label: `Passage ${groupIndex}`, latitude: 48.8566, longitude: 2.3522, order: 0 }],
        guidedRouting: {
          availability: "network",
          loopVerified: true,
          originVerified: true,
          waypointOrderVerified: true,
          waypointIds: [String(groupIndex)],
          sectorDeviationKm: null,
          sectorWithinBounds: false,
          sectorStatus: "unknown",
          warning: "Le respect du secteur guidé ne peut pas être vérifié à partir de la géométrie finale.",
          budget: {
            totalMinutes: 90,
            organizationMarginMinutes: 15,
            minimumCollectionMinutes: 45,
            travelMaxMinutes: 30,
            travelMinutes: 18,
            collectionMinutesAvailable: 57,
            withinBudget: true,
          },
        },
      })),
      tradeoffs: [],
    });

    const markup = renderToStaticMarkup(
      <EffectiveAuthStateProvider localDevAuth={{ active: true, role: "benevole" }}>
        <RouteSection />
      </EffectiveAuthStateProvider>,
    );

    expect(markup).toContain("Créer une action avec cet itinéraire");
    expect(markup).toContain("Secteur 1");
    expect(markup).toContain("Passages (ordre)");
    expect(markup).toContain("1.50 km");
    expect(markup).not.toContain("inconnu (géométrie non vérifiable)");
    expect(markup).not.toContain("Aucune boucle exploitable");
  });

  it("exposes the multi-loop legend and the all-or-one group selection", () => {
    Object.assign(mocks.routeData, {
      isLoop: true,
      volunteers: 12,
      groupCount: 3,
      scoreBreakdown: { priority: 80 },
      multiRoute: {
        totalDistanceKm: 8.2,
        coverageGain: 0.8,
        sharedTargetRatio: 0,
        sharedDistanceRatio: null,
      },
      groupRoutes: [
         { groupIndex: 1, volunteerCount: 4, travelDistanceKm: 2.4, travelMinutes: 20, targetCount: 3, meetingPoint: { coordinates: [48.85, 2.35], cumulativeDistanceKm: 1.2, progress: 0.5, estimatedDurationMinutes: 10, provenance: "final_geometry_midpoint" }, meetingOpportunities: [{ candidateId: "spot-1", label: "Candidat spot-1", coordinates: [48.8505, 2.3505], distanceMeters: 75, distanceType: "straight_line", provenance: "predicted", source: "urban-pressure-model", modelVersion: "test-v1" }] },
        { groupIndex: 2, volunteerCount: 4, travelDistanceKm: 2.7, travelMinutes: 22, targetCount: 3, meetingPoint: { coordinates: [48.86, 2.36], cumulativeDistanceKm: 1.35, progress: 0.5, estimatedDurationMinutes: 11, provenance: "final_geometry_midpoint" } },
        { groupIndex: 3, volunteerCount: 4, travelDistanceKm: 3.1, travelMinutes: 25, targetCount: 2, meetingPoint: { coordinates: [48.87, 2.37], cumulativeDistanceKm: 1.55, progress: 0.5, estimatedDurationMinutes: 12, provenance: "final_geometry_midpoint" } },
      ],
      pollutionRelevance: {
        schemaVersion: "route-pollution-relevance-v1",
        policyVersion: "route-pollution-relevance-v1",
        score: 72,
        status: "evaluated",
        warning: "none",
        reason: null,
        selectedCategory: "mixed",
        confidence: { level: "high", score: 0.9, source: "segment_projection" },
        reference: { id: "paris-reference", label: "Référence parisienne théorique", kind: "theoretical_network", historicalScore: null, comparison: { pickupPreference: "balanced", routeTopology: "loop", travelBudgetMinutes: 60, usefulCollectionLengthM: 400 }, provenance: ["test"] },
        groups: [
          { groupIndex: 1, score: 72, status: "available", warning: "none", confidence: { level: "high", score: 0.9, source: "segment_projection" }, reason: null },
          { groupIndex: 2, score: 39, status: "available", warning: "red", confidence: { level: "high", score: 0.9, source: "segment_projection" }, reason: null },
          { groupIndex: 3, score: 64.99, status: "available", warning: "orange", confidence: { level: "high", score: 0.9, source: "segment_projection" }, reason: null },
        ],
        alternativeSearch: { relevant: true, reason: "group_warning" },
        policy: { version: "route-pollution-relevance-v1", warningRedBelow: 40, warningOrangeBelow: 65, minimumConfidenceScore: 0.5 },
        limitations: [],
      },
      tradeoffs: [],
    });

    const markup = renderToStaticMarkup(
      <EffectiveAuthStateProvider localDevAuth={{ active: true, role: "benevole" }}>
        <RouteSection />
      </EffectiveAuthStateProvider>,
    );

    expect(markup).toContain("Différencier les itinéraires par");
    expect(markup).toContain("Créer une action avec cet itinéraire");
    expect(markup).toContain("Couleurs différentes");
    expect(markup).toContain("Formes différentes");
    expect(markup).toContain("Tous les groupes");
    expect(markup).toContain("Groupe 1 — 4 bénévoles");
    expect(markup).toContain("Groupe 2 — 4 bénévoles");
    expect(markup).toContain("Groupe 3 — 4 bénévoles");
    expect(markup).toContain("Rendez-vous intermédiaire");
    expect(markup.match(/data-meeting-point-state="available"/g)).toHaveLength(3);
    expect(markup).toContain('aria-label="Légende des boucles"');
    expect(markup).not.toContain("Opportunités locales à proximité");
    expect(markup).not.toContain("La durée d’action complète n’est pas encore fiable");
    expect(markup).not.toContain("Pertinence théorique");
    expect(markup).not.toContain("Référence parisienne");
  });

  it("labels multi-group open guided routes without treating loop verification as a failure", () => {
    Object.assign(mocks.routeData, {
      isLoop: false,
      routeTopology: "open",
      volunteers: 10,
      groupCount: 2,
      scoreBreakdown: { priority: 0 },
      multiRoute: { totalDistanceKm: 5, totalDurationMinutes: 40, coverageGain: 0, sharedTargetRatio: 0, sharedDistanceRatio: null },
      groupRoutes: [1, 2].map((groupIndex) => ({
        groupIndex,
        volunteerCount: 5,
        travelDistanceKm: 2.5,
        travelMinutes: 20,
        targetCount: 0,
        stops: [],
        guidedRouting: {
          availability: "network",
          loopVerified: false,
          originVerified: true,
          waypointOrderVerified: true,
          waypointIds: [],
          sectorDeviationKm: null,
          sectorWithinBounds: false,
          sectorStatus: "unknown",
          warning: null,
          budget: { totalMinutes: 90, organizationMarginMinutes: 15, minimumCollectionMinutes: 45, travelMaxMinutes: 30, travelMinutes: 20, collectionMinutesAvailable: 55, withinBudget: true },
        },
      })),
      pollutionRelevance: {
        schemaVersion: "route-pollution-relevance-v1",
        policyVersion: "route-pollution-relevance-v1",
        score: 70,
        status: "evaluated",
        warning: "none",
        reason: null,
        selectedCategory: "mixed",
        confidence: { level: "high", score: 0.9, source: "segment_projection" },
        reference: null,
        groups: [1, 2].map((groupIndex) => ({ groupIndex, score: 70, status: "available", warning: "none", confidence: { level: "high", score: 0.9, source: "segment_projection" }, reason: null })),
        alternativeSearch: { relevant: false, reason: "not_relevant" },
        policy: { version: "route-pollution-relevance-v1", warningRedBelow: 40, warningOrangeBelow: 65, minimumConfidenceScore: 0.5 },
        limitations: [],
      },
      tradeoffs: [],
    });

    const markup = renderToStaticMarkup(
      <EffectiveAuthStateProvider localDevAuth={{ active: true, role: "benevole" }}>
        <RouteSection />
      </EffectiveAuthStateProvider>,
    );

    expect(markup).toContain("Trajets ouverts coordonnés");
    expect(markup).not.toContain("Boucle à vérifier");
    expect(markup).not.toContain("Légende des boucles");
    expect(markup).not.toContain("Trouver l’itinéraire pertinent le plus proche");
  });
});
