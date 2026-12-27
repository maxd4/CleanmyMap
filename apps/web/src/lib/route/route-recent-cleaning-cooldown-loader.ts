import "server-only";
import { fetchPublicCompletedActionRouteGeometries } from "@/lib/actions/store";
import type { RouteRecentCleaningRoute } from "./route-recent-cleaning-cooldown";
import type { SupabaseClient } from "@supabase/supabase-js";

const MAX_RECENT_COMPLETED_ACTION_ROUTES = 250;
const MAX_COORDINATES_PER_ACTION = 500;
const DAY_MS = 86_400_000;

export type RouteRecentCleaningCooldownHistory = {
  routes: RouteRecentCleaningRoute[];
  sourceStatus: "available" | "partial" | "unavailable";
  sourceRouteCount: number;
};

type GeoJsonLine = { type: "LineString"; coordinates: unknown[] } | {
  type: "MultiLineString";
  coordinates: unknown[][];
};

function parseCoordinate(value: unknown): [number, number] | null {
  if (!Array.isArray(value) || value.length < 2) return null;
  const longitude = value[0];
  const latitude = value[1];
  if (typeof longitude !== "number" || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) return null;
  if (typeof latitude !== "number" || !Number.isFinite(latitude) || latitude < -90 || latitude > 90) return null;
  return [latitude, longitude];
}

function parseLine(value: unknown): [number, number][] | null {
  if (!Array.isArray(value) || value.length < 2 || value.length > MAX_COORDINATES_PER_ACTION) return null;
  const coordinates = value.map(parseCoordinate);
  return coordinates.every((coordinate) => coordinate !== null)
    ? coordinates as [number, number][]
    : null;
}

function parseRouteSegments(value: string | null): [number, number][][] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (!parsed || typeof parsed !== "object") return [];
    const geoJson = parsed as Partial<GeoJsonLine>;
    if (geoJson.type === "LineString") {
      const line = parseLine(geoJson.coordinates);
      return line ? [line] : [];
    }
    if (geoJson.type === "MultiLineString" && Array.isArray(geoJson.coordinates)) {
      const lines = geoJson.coordinates.map(parseLine);
      const coordinateCount = lines.reduce((total, line) => total + (line?.length ?? 0), 0);
      return lines.length > 0 && coordinateCount <= MAX_COORDINATES_PER_ACTION && lines.every((line) => line !== null)
        ? lines as [number, number][][]
        : [];
    }
    return [];
  } catch {
    return [];
  }
}

function dateOnly(timestamp: number): string {
  return new Date(timestamp).toISOString().slice(0, 10);
}

function isValidActionDate(value: string | null): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const timestamp = Date.parse(`${value}T00:00:00.000Z`);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
}

export async function loadRouteRecentCleaningCooldownHistory(
  supabase: SupabaseClient,
  asOf: string,
): Promise<RouteRecentCleaningCooldownHistory> {
  const asOfMs = Date.parse(asOf);
  if (!Number.isFinite(asOfMs)) {
    return { routes: [], sourceStatus: "unavailable", sourceRouteCount: 0 };
  }
  const start = dateOnly(asOfMs - 30 * DAY_MS);
  const ceiling = dateOnly(asOfMs + DAY_MS);
  try {
    const result = await fetchPublicCompletedActionRouteGeometries(supabase, {
      floorDate: start,
      ceilingDate: ceiling,
      limit: MAX_RECENT_COMPLETED_ACTION_ROUTES,
    });
    let incompleteRows = 0;
    const routes = result.rows.flatMap((row) => {
      const segments = parseRouteSegments(row.derived_geometry_geojson);
      if (!isValidActionDate(row.action_date) || segments.length === 0) {
        incompleteRows += 1;
        return [];
      }
      return segments.length > 0
        ? [{ actionDate: row.action_date, segments }]
        : [];
    });
    return {
      routes,
      sourceStatus: result.isTruncated || incompleteRows > 0 ? "partial" : "available",
      sourceRouteCount: routes.length,
    };
  } catch {
    return { routes: [], sourceStatus: "unavailable", sourceRouteCount: 0 };
  }
}
