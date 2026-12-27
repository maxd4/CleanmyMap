import { buildTrashSpotterActionableCandidates } from "@/lib/actions/trash-spotter-actionable-candidates";
import { loadParisPressureSnapshot } from "@/lib/geo/paris-pressure-loader";
import { loadMunicipalCleaningServiceabilitySnapshot } from "@/lib/geo/municipal-cleaning-serviceability-loader";
import { applyParisPressureToCandidates } from "@/lib/route/paris-pressure-route-adapter";
import {
  evidenceWithContribution,
  observedCandidateContribution,
  routePlannerContributionFields,
} from "@/lib/route/route-additionality";
import {
  defaultRouteRecommendationFloorDate,
  loadCachedEventPressureByArrondissement,
} from "@/lib/route/recommendation-assistant";
import { resolveRouteDataStatus } from "@/lib/route/route-data-status";
import { loadRouteRecommendationSource } from "@/lib/route/route-recommendation-loader";
import { buildTrashSpotterRouteCandidates } from "@/lib/route/trash-spotter-recommendation";
import { loadCachedRouteEventSignalContext } from "@/lib/route/route-event-pressure-loader";
import { loadRouteRecentCleaningCooldownHistory } from "@/lib/route/route-recent-cleaning-cooldown-loader";
import type { RouteEventSignalContext } from "@/lib/route/route-event-pressure";
import type { SupabaseClient } from "@supabase/supabase-js";

const EMPTY_EVENT_PRESSURE_CONTEXT = {
  pressureByArrondissement: new Map<number, number>(),
  eventSignals: [],
};

const EMPTY_ROUTE_EVENT_SIGNAL_CONTEXT: RouteEventSignalContext = {
  candidatePressureById: new Map(),
  completedEventsConsidered: 0,
  geolocatedCompletedEvents: 0,
  eventsWithoutCoordinates: 0,
  futureEventSignals: [],
  sourceAvailable: false,
  warnings: ["Le signal événementiel est indisponible pour ce calcul."],
};

export type RouteEventPressureContext = Awaited<
  ReturnType<typeof loadCachedEventPressureByArrondissement>
>;

export type RouteCandidateData = Awaited<
  ReturnType<typeof loadRouteCandidateData>
>;

export async function loadRouteEventPressure(
  supabase: SupabaseClient,
): Promise<RouteEventPressureContext> {
  try {
    return await loadCachedEventPressureByArrondissement(() => supabase);
  } catch (eventPressureError: unknown) {
    console.warn(
      "Route recommendation event pressure unavailable; continuing without it",
      {
        message:
          eventPressureError instanceof Error
            ? eventPressureError.message
            : String(eventPressureError),
      },
    );
    return EMPTY_EVENT_PRESSURE_CONTEXT;
  }
}

export async function loadRouteCandidateData(
  supabase: SupabaseClient,
  excludedEventIds: readonly string[] = [],
): Promise<{
  contracts: Awaited<ReturnType<typeof loadRouteRecommendationSource>>["items"];
  isTruncated: boolean;
  sourceHealth: Awaited<
    ReturnType<typeof loadRouteRecommendationSource>
  >["sourceHealth"];
  candidates: ReturnType<typeof buildTrashSpotterRouteCandidates>;
  spatialCandidates: ReturnType<typeof buildTrashSpotterRouteCandidates>;
  actionableCandidates: ReturnType<typeof buildTrashSpotterActionableCandidates>;
  parisPressureSnapshot: ReturnType<typeof loadParisPressureSnapshot>;
  municipalCleaningSnapshot?: ReturnType<typeof loadMunicipalCleaningServiceabilitySnapshot>;
  dataStatus: ReturnType<typeof resolveRouteDataStatus>;
  routeEventSignalContext: RouteEventSignalContext;
  recentCleaningCooldownHistory: Awaited<ReturnType<typeof loadRouteRecentCleaningCooldownHistory>>;
  recentCleaningAsOf: string;
}> {
  const recentCleaningAsOf = new Date().toISOString();
  const [routeSource, recentCleaningCooldownHistory] = await Promise.all([
    loadRouteRecommendationSource(supabase, {
      limit: 600,
      floorDate: defaultRouteRecommendationFloorDate(),
    }),
    loadRouteRecentCleaningCooldownHistory(supabase, recentCleaningAsOf),
  ]);
  const { items: contracts, isTruncated, sourceHealth } = routeSource;

  const actionableCandidates = buildTrashSpotterActionableCandidates(contracts);
  const routeEventSignalContext = await loadCachedRouteEventSignalContext(
    () => supabase,
    actionableCandidates,
    new Date(),
    excludedEventIds,
  ).catch((eventSignalError: unknown) => {
    console.warn(
      "Route recommendation event signal unavailable; continuing without it",
      {
        message: eventSignalError instanceof Error ? eventSignalError.message : String(eventSignalError),
      },
    );
    return EMPTY_ROUTE_EVENT_SIGNAL_CONTEXT;
  });
  const candidates = buildTrashSpotterRouteCandidates(
    actionableCandidates,
    new Date(),
    routeEventSignalContext.candidatePressureById,
  );
  const parisPressureSnapshot = loadParisPressureSnapshot();
  const municipalCleaningSnapshot = loadMunicipalCleaningServiceabilitySnapshot();
  const pressureCandidates = parisPressureSnapshot
    ? applyParisPressureToCandidates(candidates, parisPressureSnapshot)
    : candidates;
  const spatialCandidates = pressureCandidates.map((candidate) => {
    if (!candidate.evidence && !candidate.safety) return candidate;
    const contribution = observedCandidateContribution({
      candidate,
      pressureSnapshot: parisPressureSnapshot,
      municipalCleaningSnapshot,
    });
    return {
      ...candidate,
      ...routePlannerContributionFields(contribution),
      score: contribution.finalPlannerContribution,
      volunteerSafety: contribution.volunteerSafety,
      ...(candidate.evidence
        ? { evidence: evidenceWithContribution(candidate.evidence, contribution) }
        : {}),
    };
  });
  const dataStatus = resolveRouteDataStatus({
    candidateCount: candidates.length,
    isTruncated,
    sourceHealth,
  });

  return {
    contracts,
    isTruncated,
    sourceHealth,
    candidates,
    spatialCandidates,
    actionableCandidates,
    parisPressureSnapshot,
    municipalCleaningSnapshot,
    dataStatus,
    routeEventSignalContext,
    recentCleaningCooldownHistory,
    recentCleaningAsOf,
  };
}
