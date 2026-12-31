import type { SupabaseClient } from "@supabase/supabase-js";

type ActionGeometryContributionSource = "gpx_import" | "gps_tracking";

export type RecordActionGeometryContributionResult = {
  accepted: boolean;
  contributionId?: string;
  validationState?: "accepted" | "refused";
  traceCount?: number;
  reason?: string;
};

type RecordActionGeometryContributionParams = {
  supabase: SupabaseClient;
  actionId: string;
  contributorClerkId: string;
  source: ActionGeometryContributionSource;
  geojson: string;
  observedDistanceKm: number;
  sourceFingerprint?: string | null;
  missionId?: string | null;
  observedAt?: string | null;
  technicalProvenance?: Record<string, unknown>;
};

const MAX_GEOJSON_BYTES = 5_000_000;
const MAX_GEOJSON_LINESTRING_POINTS = 50_000;
const MAX_GEOJSON_NESTING_DEPTH = 64;

function assertGeoJsonNestingBounded(source: string): void {
  let inString = false;
  let escaped = false;
  let depth = 0;
  for (const character of source) {
    if (inString) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === '"') inString = false;
      continue;
    }
    if (character === '"') inString = true;
    else if (character === "[" || character === "{") {
      depth += 1;
      if (depth > MAX_GEOJSON_NESTING_DEPTH) throw new Error("La géométrie GeoJSON dépasse la profondeur maximale autorisée.");
    } else if (character === "]" || character === "}") depth -= 1;
  }
}

function assertGeoJsonPointCountBounded(source: string): void {
  const coordinatesStart = /"coordinates"\s*:\s*\[/g.exec(source)?.index;
  if (coordinatesStart === undefined) return;
  const arrayStart = source.indexOf("[", coordinatesStart);
  let arrayDepth = 0;
  let coordinateCount = 0;
  let inString = false;
  let escaped = false;
  for (let index = arrayStart; index < source.length; index += 1) {
    const character = source[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === '"') inString = false;
      continue;
    }
    if (character === '"') inString = true;
    else if (character === "[") {
      if (arrayDepth === 1) coordinateCount += 1;
      arrayDepth += 1;
      if (coordinateCount > MAX_GEOJSON_LINESTRING_POINTS) throw new Error("La contribution cartographique contient trop de points.");
    } else if (character === "]") {
      arrayDepth -= 1;
      if (arrayDepth === 0) break;
    }
  }
}

function assertGeoJsonStructureBounded(source: string): void {
  assertGeoJsonNestingBounded(source);
  assertGeoJsonPointCountBounded(source);
}

function parseLineString(geojson: string): Record<string, unknown> {
  // Bound JSON.parse and coordinate validation before allocating parsed objects.
  if (new TextEncoder().encode(geojson).byteLength > MAX_GEOJSON_BYTES) throw new Error("La géométrie GeoJSON dépasse la taille maximale autorisée.");
  assertGeoJsonStructureBounded(geojson);
  let parsed: unknown;
  try {
    parsed = JSON.parse(geojson);
  } catch {
    throw new Error("La géométrie observée n'est pas un GeoJSON valide.");
  }

  if (
    !parsed ||
    typeof parsed !== "object" ||
    Array.isArray(parsed) ||
    (parsed as { type?: unknown }).type !== "LineString" ||
    !Array.isArray((parsed as { coordinates?: unknown }).coordinates) ||
    ((parsed as { coordinates: unknown[] }).coordinates).length < 2 ||
    ((parsed as { coordinates: unknown[] }).coordinates).length > MAX_GEOJSON_LINESTRING_POINTS ||
    ((parsed as { coordinates: unknown[] }).coordinates).some((coordinate) =>
      !Array.isArray(coordinate) ||
      coordinate.length !== 2 ||
      typeof coordinate[0] !== "number" ||
      typeof coordinate[1] !== "number" ||
      !Number.isFinite(coordinate[0]) ||
      !Number.isFinite(coordinate[1]) ||
      coordinate[0] < -180 ||
      coordinate[0] > 180 ||
      coordinate[1] < -90 ||
      coordinate[1] > 90,
    )
  ) {
    throw new Error("La contribution cartographique doit être une LineString de coordonnées valides.");
  }

  return parsed as Record<string, unknown>;
}

function mapContributionResult(payload: Record<string, unknown> | null): RecordActionGeometryContributionResult {
  const validationState = payload?.validationState;
  return {
    accepted: payload?.accepted === true,
    contributionId:
      typeof payload?.contributionId === "string" ? payload.contributionId : undefined,
    validationState:
      validationState === "accepted" || validationState === "refused"
        ? validationState
        : undefined,
    traceCount:
      typeof payload?.traceCount === "number" ? payload.traceCount : undefined,
    reason: typeof payload?.reason === "string" ? payload.reason : undefined,
  };
}

export async function recordActionGeometryContribution(
  params: RecordActionGeometryContributionParams,
): Promise<RecordActionGeometryContributionResult> {
  const observedGeometry = parseLineString(params.geojson);
  const result = await params.supabase.rpc("record_action_geometry_contribution", {
    p_action_id: params.actionId,
    p_contributor_clerk_id: params.contributorClerkId,
    p_source: params.source,
    p_observed_geometry: observedGeometry,
    p_observed_distance_km: params.observedDistanceKm,
    p_source_fingerprint: params.sourceFingerprint ?? null,
    p_mission_id: params.missionId ?? null,
    p_observed_at: params.observedAt ?? null,
    p_technical_provenance: params.technicalProvenance ?? {},
  });

  if (result.error) {
    throw new Error(`Impossible d'enregistrer la contribution GPS : ${result.error.message}`);
  }

  return mapContributionResult(result.data as Record<string, unknown> | null);
}
