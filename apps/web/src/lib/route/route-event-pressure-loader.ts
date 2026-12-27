import "server-only";

import { unstable_cache } from "next/cache";
import type { SupabaseClient } from "@supabase/supabase-js";
import { parseCommunityEventDescription } from "@/lib/community/event-ops";
import {
  buildRouteEventPressureByCandidate,
  isValidRouteEventCoordinatePair,
  ROUTE_EVENT_SIGNAL_HORIZON_DAYS,
  type RouteEventAttendance,
  type RouteEventCandidateLocation,
  type RouteEventRecord,
  type RouteEventSignalContext,
} from "./route-event-pressure";
import { routeEventAgeDays, routeEventTemporalStatus } from "./route-planning-mode";
import {
  ROUTE_EVENT_PRESSURE_CACHE_REVALIDATE_SECONDS,
  ROUTE_EVENT_PRESSURE_CACHE_TAG,
} from "@/lib/community/event-cache-invalidation";

type RouteEventDatabaseRow = {
  id: string;
  title: string;
  event_date: string | null;
  location_label: string;
  latitude: number | null;
  longitude: number | null;
  description: string | null;
};

type RouteEventSnapshot = {
  events: RouteEventRecord[];
  attendanceByEventId: Map<string, RouteEventAttendance>;
};

export const ROUTE_EVENT_FUTURE_CONTEXT_DAYS = 21;

function isoDateDaysFromNow(now: Date, days: number): string {
  const value = new Date(now);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}
function toEventRecord(row: RouteEventDatabaseRow): RouteEventRecord {
  return {
    id: row.id,
    title: row.title,
    eventDate: row.event_date,
    locationLabel: row.location_label,
    latitude: row.latitude,
    longitude: row.longitude,
  };
}

async function loadRouteEventSnapshot(
  supabase: SupabaseClient,
): Promise<RouteEventSnapshot> {
  const now = new Date();
  const result = await supabase
    .from("community_events")
    .select("id, title, event_date, location_label, latitude, longitude, description")
    .gte("event_date", isoDateDaysFromNow(now, -ROUTE_EVENT_SIGNAL_HORIZON_DAYS))
    .lte("event_date", isoDateDaysFromNow(now, ROUTE_EVENT_FUTURE_CONTEXT_DAYS))
    .order("event_date", { ascending: true })
    .order("id", { ascending: true })
    .limit(560);
  if (result.error) throw new Error(result.error.message);
  const events = (result.data ?? []) as RouteEventDatabaseRow[];
  const attendanceByEventId = new Map<string, RouteEventAttendance>();
  if (events.length === 0) return { events: [], attendanceByEventId };

  const rsvpsResult = await supabase
    .from("event_rsvps")
    .select("event_id, status")
    .in("event_id", events.map((event) => event.id))
    .limit(4000);
  if (rsvpsResult.error) throw new Error(rsvpsResult.error.message);
  for (const event of events) {
    attendanceByEventId.set(event.id, {
      yes: 0,
      maybe: 0,
      no: 0,
      capacityTarget: parseCommunityEventDescription(event.description).ops.capacityTarget,
    });
  }
  for (const row of (rsvpsResult.data ?? []) as Array<{
    event_id: string;
    status: "yes" | "maybe" | "no";
  }>) {
    const attendance = attendanceByEventId.get(row.event_id);
    if (!attendance) continue;
    if (row.status === "yes") attendance.yes += 1;
    if (row.status === "maybe") attendance.maybe += 1;
    if (row.status === "no") attendance.no += 1;
  }
  return { events: events.map(toEventRecord), attendanceByEventId };
}

function buildRouteEventSignalContext(
  snapshot: RouteEventSnapshot,
  candidates: RouteEventCandidateLocation[],
  now: Date,
  excludedEventIds: readonly string[] = [],
): RouteEventSignalContext {
  const suppressedIds = [...new Set(excludedEventIds)].sort();
  const suppressed = new Set(suppressedIds);
  const events = snapshot.events.filter((event) => !suppressed.has(event.id));
  const pastEvents = events.filter((event) => routeEventTemporalStatus(event.eventDate, now) === "past");
  const currentEvents = events.filter((event) => routeEventTemporalStatus(event.eventDate, now) === "today");
  const futureEvents = events.filter((event) => routeEventTemporalStatus(event.eventDate, now) === "future");
  const unknownEvents = events.filter((event) => routeEventTemporalStatus(event.eventDate, now) === "date_unknown");
  const pressureEvents = [...pastEvents, ...currentEvents].filter((event) => {
    const ageDays = routeEventAgeDays(event.eventDate, now);
    return ageDays !== null && ageDays < ROUTE_EVENT_SIGNAL_HORIZON_DAYS;
  });
  const geolocatedPressureEvents = pressureEvents.filter((event) =>
    isValidRouteEventCoordinatePair(event.latitude, event.longitude),
  );
  return {
    candidatePressureById: buildRouteEventPressureByCandidate(
      geolocatedPressureEvents,
      snapshot.attendanceByEventId,
      candidates,
      now,
    ),
    completedEventsConsidered: pastEvents.length,
    geolocatedCompletedEvents: pastEvents.filter((event) =>
      isValidRouteEventCoordinatePair(event.latitude, event.longitude),
    ).length,
    eventsWithoutCoordinates: pastEvents.filter((event) =>
      !isValidRouteEventCoordinatePair(event.latitude, event.longitude),
    ).length,
    futureEventSignals: futureEvents.slice(0, 3).map(
      (event) =>
        `Événement à venir : ${event.title} (${event.eventDate}) à ${event.locationLabel}, signal d’anticipation distinct.`,
    ),
    sourceAvailable: true,
    warnings: [],
    temporalAudit: {
      policyVersion: "route-event-time-v1",
      provenance: "community_events.event_date",
      precision: "date_only",
      unavailableFields: ["starts_at", "ends_at", "recurrence"],
      counts: {
        current: currentEvents.length,
        recentPast: pastEvents.filter((event) => {
          const ageDays = routeEventAgeDays(event.eventDate, now);
          return ageDays !== null && ageDays < 16;
        }).length,
        future: futureEvents.length,
        dateUnknown: unknownEvents.length,
      },
      windows: { recentDays: 16, signalHorizonDays: ROUTE_EVENT_SIGNAL_HORIZON_DAYS, futureContextDays: ROUTE_EVENT_FUTURE_CONTEXT_DAYS },
      spatialRadiusKm: 2,
      maxScoreBoost: 20,
      suppressedAnchorIds: suppressedIds,
    },
  };
}

export async function loadCachedRouteEventSignalContext(
  getSupabaseClient: () => SupabaseClient,
  candidates: RouteEventCandidateLocation[],
  now = new Date(),
  excludedEventIds: readonly string[] = [],
): Promise<RouteEventSignalContext> {
  const cached = unstable_cache(
    async () => loadRouteEventSnapshot(getSupabaseClient()),
    ["route-recommendation-event-snapshot"],
   {
    revalidate: ROUTE_EVENT_PRESSURE_CACHE_REVALIDATE_SECONDS,
    tags: [ROUTE_EVENT_PRESSURE_CACHE_TAG],
   },
 );
 return buildRouteEventSignalContext(await cached(), candidates, now, excludedEventIds);
}
