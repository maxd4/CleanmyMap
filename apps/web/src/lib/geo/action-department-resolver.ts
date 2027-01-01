import type { ActionGeometryKind } from "../actions/types.ts";
import { logWarning } from "../logging/failure-log.ts";

export const ACTION_DEPARTMENT_GEO_API_BASE_URL = "https://geo.api.gouv.fr";
export const ACTION_DEPARTMENT_RESOLUTION_TIMEOUT_MS = 2_500;
const ACTION_DEPARTMENT_CACHE_TTL_MS = 24 * 60 * 60 * 1_000;
const ACTION_DEPARTMENT_CACHE_MAX_ENTRIES = 2_000;

export type Coordinate = readonly [number, number];

type ActionDepartmentGeometry = {
  kind?: ActionGeometryKind | null;
  coordinates?: readonly Coordinate[] | null;
  geojson?: string | null;
};

export type ActionDepartmentResolutionInput = {
  latitude?: number | null;
  longitude?: number | null;
  geometry?: ActionDepartmentGeometry | null;
  departmentCode?: string | null;
  departmentName?: string | null;
  regionCountryCode?: string | null;
  regionCode?: string | null;
  regionName?: string | null;
};

type DepartmentPersistenceInput = ActionDepartmentResolutionInput & {
  /**
   * Legacy/client fields are accepted for contract compatibility, but are not
   * authoritative on the ordinary persistence path.
   */
  departmentCode?: string | null;
  departmentName?: string | null;
  existingDepartmentCode?: string | null;
  existingDepartmentName?: string | null;
  existingRegionCountryCode?: string | null;
  existingRegionCode?: string | null;
  existingRegionName?: string | null;
  spatiallyChanged?: boolean;
};

export type ResolvedDepartment = {
  departmentCode: string | null;
  departmentName: string | null;
  regionCountryCode?: string | null;
  regionCode?: string | null;
  regionName?: string | null;
};

export type FetchLike = typeof fetch;

type CachedResolution = {
  expiresAt: number;
  value: ResolvedDepartment | null;
};

const departmentResolutionCache = new Map<string, CachedResolution>();

function isUnknownArray(value: unknown): value is unknown[] {
  return Array.isArray(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidLatitude(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= -90 && value <= 90;
}

function isValidLongitude(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= -180 && value <= 180;
}

function isCoordinate(value: unknown): value is Coordinate {
  return (
    isUnknownArray(value) &&
    value.length >= 2 &&
    isValidLatitude(value[0]) &&
    isValidLongitude(value[1])
  );
}

function normalizeCoordinates(value: unknown): Coordinate[] {
  if (!isUnknownArray(value)) {
    return [];
  }
  return value.filter(isCoordinate).map(([latitude, longitude]) => [latitude, longitude]);
}

function parseGeoJsonCoordinates(
  geojson: string | null | undefined,
  kind: ActionGeometryKind | null | undefined,
): Coordinate[] {
  if (!geojson) {
    return [];
  }

  try {
    const parsed = JSON.parse(geojson) as {
      type?: unknown;
      coordinates?: unknown;
    };
    const type = parsed.type;
    if (type === "LineString" || kind === "polyline") {
      return normalizeCoordinatesFromGeoJson(parsed.coordinates);
    }
    if (type === "Polygon" || kind === "polygon") {
      const rings = parsed.coordinates;
      return Array.isArray(rings) ? normalizeCoordinatesFromGeoJson(rings[0]) : [];
    }
  } catch {
    return [];
  }
  return [];
}

function normalizeCoordinatesFromGeoJson(value: unknown): Coordinate[] {
  if (!isUnknownArray(value)) {
    return [];
  }

  return value
    .filter((point): point is [number, number] =>
      Array.isArray(point) &&
      point.length >= 2 &&
      isValidLongitude(point[0]) &&
      isValidLatitude(point[1]),
    )
    .map(([longitude, latitude]) => [latitude, longitude]);
}

function withoutClosingPolygonPoint(coordinates: Coordinate[]): Coordinate[] {
  if (coordinates.length < 2) {
    return coordinates;
  }
  const first = coordinates[0];
  const last = coordinates[coordinates.length - 1];
  return first[0] === last[0] && first[1] === last[1]
    ? coordinates.slice(0, -1)
    : coordinates;
}

/**
 * Selects one statistical coordinate without claiming that the whole drawing
 * belongs to the resulting department. Drawing coordinates are [latitude,
 * longitude], matching the canonical action contract.
 */
export function resolveActionDepartmentAnchor(
  input: ActionDepartmentResolutionInput,
): Coordinate | null {
  const geometry = input.geometry ?? null;
  const geometryCoordinates = normalizeCoordinates(
    geometry?.coordinates ??
      parseGeoJsonCoordinates(geometry?.geojson, geometry?.kind),
  );

  if (geometryCoordinates.length > 0 && geometry?.kind === "polyline") {
    return geometryCoordinates[0];
  }

  if (geometryCoordinates.length > 0 && geometry?.kind === "polygon") {
    const polygonCoordinates = withoutClosingPolygonPoint(geometryCoordinates);
    if (polygonCoordinates.length > 0) {
      const total = polygonCoordinates.reduce(
        (accumulator, [latitude, longitude]) => ({
          latitude: accumulator.latitude + latitude,
          longitude: accumulator.longitude + longitude,
        }),
        { latitude: 0, longitude: 0 },
      );
      return [
        total.latitude / polygonCoordinates.length,
        total.longitude / polygonCoordinates.length,
      ];
    }
  }

  if (geometryCoordinates.length > 0 && geometry?.kind === "point") {
    return geometryCoordinates[0];
  }

  if (isValidLatitude(input.latitude) && isValidLongitude(input.longitude)) {
    return [input.latitude, input.longitude];
  }

  return null;
}

function cacheKey([latitude, longitude]: Coordinate): string {
  return `${latitude.toFixed(6)}:${longitude.toFixed(6)}`;
}

function readCachedResolution(key: string): ResolvedDepartment | null | undefined {
  const cached = departmentResolutionCache.get(key);
  if (!cached) {
    return undefined;
  }
  if (cached.expiresAt <= Date.now()) {
    departmentResolutionCache.delete(key);
    return undefined;
  }
  return cached.value;
}

function writeCachedResolution(key: string, value: ResolvedDepartment | null): void {
  if (departmentResolutionCache.size >= ACTION_DEPARTMENT_CACHE_MAX_ENTRIES) {
    const oldestKey = departmentResolutionCache.keys().next().value;
    if (oldestKey) {
      departmentResolutionCache.delete(oldestKey);
    }
  }
  departmentResolutionCache.set(key, {
    expiresAt: Date.now() + ACTION_DEPARTMENT_CACHE_TTL_MS,
    value,
  });
}

export async function fetchJsonWithTimeout(
  fetchImpl: FetchLike,
  url: string,
): Promise<unknown> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), ACTION_DEPARTMENT_RESOLUTION_TIMEOUT_MS);
  try {
    const response = await fetchImpl(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal: controller.signal,
      cache: "no-store",
    });
    if (!response.ok) {
      throw new Error(`Geo API HTTP ${response.status}`);
    }
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}

export function readStringField(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function readCompleteDepartment(
  code: unknown,
  name: unknown,
): ResolvedDepartment | null {
  const departmentCode = readStringField(code);
  const departmentName = readStringField(name);
  return departmentCode && departmentName ? { departmentCode, departmentName } : null;
}

function emptyDepartment(): {
  departmentCode: string | null;
  departmentName: string | null;
} {
  return { departmentCode: null, departmentName: null };
}

function parseCommunePayload(value: unknown): { departmentCode: string; regionCode: string | null } | null {
  if (!isUnknownArray(value) || value.length === 0) {
    return null;
  }
  const first = value[0];
  if (!isRecord(first)) {
    return null;
  }
  const departmentCode = readStringField(first.codeDepartement);
  return departmentCode
    ? { departmentCode, regionCode: readStringField(first.codeRegion) }
    : null;
}

function parseDepartmentPayload(value: unknown): ResolvedDepartment | null {
  if (!isRecord(value)) {
    return null;
  }
  const departmentCode = readStringField(value.code);
  const departmentName = readStringField(value.nom);
  return departmentCode && departmentName ? { departmentCode, departmentName } : null;
}

async function resolveFromCoordinates(
  [latitude, longitude]: Coordinate,
  fetchImpl: FetchLike,
): Promise<ResolvedDepartment | null> {
  const communeUrl = new URL(`${ACTION_DEPARTMENT_GEO_API_BASE_URL}/communes`);
  communeUrl.searchParams.set("lat", String(latitude));
  communeUrl.searchParams.set("lon", String(longitude));
  communeUrl.searchParams.set("fields", "nom,code,codeDepartement,codeRegion");
  communeUrl.searchParams.set("format", "json");
  communeUrl.searchParams.set("limit", "1");

  const commune = parseCommunePayload(
    await fetchJsonWithTimeout(fetchImpl, communeUrl.toString()),
  );
  if (!commune) {
    return null;
  }

  const departmentUrl = new URL(
    `${ACTION_DEPARTMENT_GEO_API_BASE_URL}/departements/${encodeURIComponent(commune.departmentCode)}`,
  );
  departmentUrl.searchParams.set("fields", "nom,code");
  departmentUrl.searchParams.set("format", "json");

  const department = parseDepartmentPayload(
    await fetchJsonWithTimeout(fetchImpl, departmentUrl.toString()),
  );
  if (!department || !commune.regionCode) return department;
  const regionUrl = new URL(`${ACTION_DEPARTMENT_GEO_API_BASE_URL}/regions/${encodeURIComponent(commune.regionCode)}`);
  regionUrl.searchParams.set("fields", "nom,code");
  regionUrl.searchParams.set("format", "json");
  const region = parseDepartmentPayload(await fetchJsonWithTimeout(fetchImpl, regionUrl.toString()));
  return region
    ? {
        ...department,
        regionCountryCode: "FR",
        regionCode: region.departmentCode,
        regionName: region.departmentName,
      }
    : department;
}

async function resolveActionDepartmentFromCoordinates(
  coordinate: Coordinate,
  options: { fetchImpl?: FetchLike } = {},
): Promise<ResolvedDepartment | null> {
  const key = cacheKey(coordinate);
  const cached = readCachedResolution(key);
  if (cached !== undefined && !options.fetchImpl) {
    return cached;
  }

  try {
    const value = await resolveFromCoordinates(coordinate, options.fetchImpl ?? fetch);
    if (!options.fetchImpl) {
      writeCachedResolution(key, value);
    }
    return value;
  } catch (error) {
    logWarning("Geo/ActionDepartment", "Department resolution failed", {
      latitude: coordinate[0],
      longitude: coordinate[1],
      reason: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

export async function resolveActionDepartment(
  input: ActionDepartmentResolutionInput,
  options: { fetchImpl?: FetchLike } = {},
): Promise<ResolvedDepartment | null> {
  const anchor = resolveActionDepartmentAnchor(input);
  return anchor ? resolveActionDepartmentFromCoordinates(anchor, options) : null;
}

export async function resolveActionDepartmentForPersistence(
  input: DepartmentPersistenceInput,
  options: { fetchImpl?: FetchLike } = {},
): Promise<{ departmentCode: string | null; departmentName: string | null; regionCountryCode?: string | null; regionCode?: string | null; regionName?: string | null }> {
  const resolved = await resolveActionDepartment(input, options);
  if (resolved) {
    return resolved;
  }

  return resolveExistingDepartmentOrEmpty(input);
}

function resolveExistingDepartmentOrEmpty(
  input: DepartmentPersistenceInput,
): ResolvedDepartment {
  if (input.spatiallyChanged !== false) {
    return emptyDepartment();
  }
  const department = readCompleteDepartment(
    input.existingDepartmentCode,
    input.existingDepartmentName,
  ) ?? emptyDepartment();
  return input.existingRegionCountryCode !== undefined ||
    input.existingRegionCode !== undefined || input.existingRegionName !== undefined
    ? {
        ...department,
        regionCountryCode: input.existingRegionCountryCode ?? null,
        regionCode: input.existingRegionCode ?? null,
        regionName: input.existingRegionName ?? null,
      }
    : department;
}

/**
 * Privileged import/moderation path. Explicit attribution is accepted only
 * through this named function; a spatial change still forces a fresh
 * geographic resolution.
 */
export async function resolveTrustedActionDepartmentForPersistence(
  input: DepartmentPersistenceInput,
  options: { fetchImpl?: FetchLike } = {},
): Promise<{ departmentCode: string | null; departmentName: string | null; regionCountryCode?: string | null; regionCode?: string | null; regionName?: string | null }> {
  if (input.spatiallyChanged !== true) {
    const explicit = readCompleteDepartment(input.departmentCode, input.departmentName);
    if (explicit) {
      return input.regionCountryCode === undefined
        ? explicit
        : {
            ...explicit,
            regionCountryCode: input.regionCountryCode === "FR" ? "FR" : null,
            regionCode: input.regionCountryCode === "FR" ? input.regionCode ?? null : null,
            regionName: input.regionCountryCode === "FR" ? input.regionName ?? null : null,
          };
    }
  }

  const resolved = await resolveActionDepartment(input, options);
  if (resolved) {
    return resolved;
  }

  return resolveExistingDepartmentOrEmpty(input);
}
