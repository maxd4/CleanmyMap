export const PARIS_EXPERIMENTAL_MICRO_LOCATION_SCHEMA_VERSION = "paris-experimental-micro-locations-v2" as const;
export const PARIS_EXPERIMENTAL_MICRO_LOCATION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1_000;

const SOURCE_FAMILIES = ["velib", "markets", "events", "greenSpaces"] as const;
type SourceFamily = (typeof SOURCE_FAMILIES)[number];
type GeoPosition = number[];
type GeoGeometry =
  | { type: "Point"; coordinates: GeoPosition }
  | { type: "LineString"; coordinates: GeoPosition[] }
  | { type: "MultiLineString"; coordinates: GeoPosition[][] }
  | { type: "Polygon"; coordinates: GeoPosition[][] }
  | { type: "MultiPolygon"; coordinates: GeoPosition[][][] };

type ParisExperimentalMicroLocation = {
  source: SourceFamily;
  id: string;
  label: string | null;
  category: string | null;
  /** Original WGS84 GeoJSON geometry, retained for future spatial validation only. */
  geometry: GeoGeometry;
  temporal: Record<string, unknown> | null;
  attributes: Record<string, unknown>;
  rankingContribution: "inactive";
};

export type ParisExperimentalMicroLocationSnapshot = {
  schemaVersion: typeof PARIS_EXPERIMENTAL_MICRO_LOCATION_SCHEMA_VERSION;
  generatedAt: string;
  refreshedAt: string;
  rankingContribution: "inactive";
  territorialCoverage: { country: "FR"; sourceScope: "catalogue-defined"; spatialFilter: "broad_bbox_guard_only"; exactCommuneAttribution: false; sourceGeometryPreserved: true };
  sources: Array<{
    family: SourceFamily;
    publisher: string;
    dataset: string;
    url: string;
    license: string;
    datasetVersion: string;
    observedAt: string | null;
    refreshedAt: string;
    geographicLevel: "feature";
    status: "available" | "unavailable";
    notes: string[];
  }>;
  records: ParisExperimentalMicroLocation[];
};

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function timestamp(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function isPosition(value: unknown): value is GeoPosition {
  return Array.isArray(value) && value.length >= 2 &&
    value.every((coordinate) => typeof coordinate === "number" && Number.isFinite(coordinate)) &&
    value[0] >= -180 && value[0] <= 180 && value[1] >= -90 && value[1] <= 90;
}

function isLine(value: unknown): value is GeoPosition[] {
  return Array.isArray(value) && value.length >= 2 && value.every(isPosition);
}

function isRing(value: unknown): value is GeoPosition[] {
  if (!Array.isArray(value) || value.length < 4 || !value.every(isPosition)) return false;
  const first = value[0] as GeoPosition;
  const last = value[value.length - 1] as GeoPosition;
  return first.length === last.length && first.every((coordinate, index) => coordinate === last[index]);
}

function isPolygonCoordinates(value: unknown): value is GeoPosition[][] {
  return Array.isArray(value) && value.length > 0 && value.every(isRing);
}

function isGeometry(value: unknown): value is GeoGeometry {
  if (!isObject(value) || !Array.isArray(value.coordinates)) return false;
  switch (value.type) {
    case "Point": return isPosition(value.coordinates);
    case "LineString": return isLine(value.coordinates);
    case "MultiLineString": return value.coordinates.length > 0 && value.coordinates.every(isLine);
    case "Polygon": return isPolygonCoordinates(value.coordinates);
    case "MultiPolygon": return value.coordinates.length > 0 && value.coordinates.every(isPolygonCoordinates);
    default: return false;
  }
}

function isCalendarTime(value: unknown): value is string | null {
  return value === undefined || value === null || (typeof value === "string" && /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(value));
}

function hasOrderedEventBounds(startsAt: number | null, endsAt: number | null): boolean {
  return startsAt === null || endsAt === null || endsAt >= startsAt;
}

function hasValidTemporalContract(source: SourceFamily, temporal: unknown): boolean {
  if (source === "velib" || source === "greenSpaces") return temporal === null;
  if (!isObject(temporal)) return false;
  if (source === "events") {
    if (!["past", "future", "current", "recurrence_unknown", "date_unknown"].includes(String(temporal.state))) return false;
    const startsAt = temporal.startsAt === null ? null : timestamp(temporal.startsAt);
    const endsAt = temporal.endsAt === null ? null : timestamp(temporal.endsAt);
    return hasOrderedEventBounds(startsAt, endsAt) &&
      (temporal.startsAt === null || startsAt !== null) &&
      (temporal.endsAt === null || endsAt !== null) &&
      (temporal.occurrences === null || typeof temporal.occurrences === "string");
  }

  const weekdays = temporal.weekdays;
  const hours = temporal.hours;
  if (!["active", "inactive", "unknown"].includes(String(temporal.state)) || !isObject(weekdays) || !isObject(hours)) return false;
  const dayKeys = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];
  const hourKeys = ["weekdayStart", "weekdayEnd", "saturdayStart", "saturdayEnd", "sundayStart", "sundayEnd"];
  return dayKeys.every((key) => weekdays[key] === null || typeof weekdays[key] === "boolean") &&
    hourKeys.every((key) => isCalendarTime(hours[key])) && temporal.exceptions === "unknown";
}

function hasSourceIdentityMetadata(value: Record<string, unknown>): boolean {
  return SOURCE_FAMILIES.includes(value.family as SourceFamily) &&
    typeof value.publisher === "string" && value.publisher.trim().length > 0 &&
    typeof value.dataset === "string" && value.dataset.trim().length > 0 &&
    isValidHttpsUrl(value.url) &&
    typeof value.license === "string" && value.license.trim().length > 0;
}

function isValidHttpsUrl(value: unknown): boolean {
  if (typeof value !== "string") return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === "https:" && parsed.hostname.trim().length > 0;
  } catch {
    return false;
  }
}

function hasValidDatasetVersion(value: unknown): boolean {
  if (typeof value !== "string") return false;
  return value === "catalogue-modified-unknown" ||
    (value.startsWith("catalogue-modified:") && timestamp(value.slice("catalogue-modified:".length)) !== null);
}

function isSourceFresh(value: Record<string, unknown>, now: number): boolean {
  const refreshedAt = timestamp(value.refreshedAt);
  const observedAt = value.observedAt === null ? null : timestamp(value.observedAt);
  if (refreshedAt === null || refreshedAt > now || now - refreshedAt > PARIS_EXPERIMENTAL_MICRO_LOCATION_MAX_AGE_MS) return false;
  return value.observedAt === null || (observedAt !== null && observedAt <= now);
}

function isSource(value: unknown, now: number): value is ParisExperimentalMicroLocationSnapshot["sources"][number] {
  if (!isObject(value) || !hasSourceIdentityMetadata(value) || !isSourceFresh(value, now)) return false;
  return hasValidDatasetVersion(value.datasetVersion) && value.geographicLevel === "feature" &&
    (value.status === "available" || value.status === "unavailable") &&
    Array.isArray(value.notes) && value.notes.every((note) => typeof note === "string");
}

function isRecord(value: unknown, source: SourceFamily): value is ParisExperimentalMicroLocation {
  return isObject(value) && value.source === source &&
    typeof value.id === "string" && value.id.trim().length > 0 &&
    (value.label === null || typeof value.label === "string") &&
    (value.category === null || typeof value.category === "string") &&
    isGeometry(value.geometry) && hasValidTemporalContract(source, value.temporal) &&
    isObject(value.attributes) && value.rankingContribution === "inactive";
}

export function isParisExperimentalMicroLocationSnapshot(
  value: unknown,
  now = Date.now(),
): value is ParisExperimentalMicroLocationSnapshot {
  if (!isObject(value) || !Number.isFinite(now)) return false;
  const candidate = value as Partial<ParisExperimentalMicroLocationSnapshot>;
  const generatedAt = timestamp(candidate.generatedAt);
  const refreshedAt = timestamp(candidate.refreshedAt);
  if (candidate.schemaVersion !== PARIS_EXPERIMENTAL_MICRO_LOCATION_SCHEMA_VERSION ||
    candidate.rankingContribution !== "inactive" || !hasValidCoverage(candidate.territorialCoverage) ||
    !hasValidSnapshotFreshness(generatedAt, refreshedAt, now) || !hasCompleteSourceSet(candidate.sources, now) ||
    !Array.isArray(candidate.records)) return false;

  const sourceByFamily = new Map((candidate.sources as ParisExperimentalMicroLocationSnapshot["sources"]).map((source) => [source.family, source]));
  return areRecordsValid(candidate.records, sourceByFamily);
}

function hasValidCoverage(value: unknown): boolean {
  return isObject(value) && value.country === "FR" && value.sourceScope === "catalogue-defined" &&
    value.spatialFilter === "broad_bbox_guard_only" && value.exactCommuneAttribution === false &&
    value.sourceGeometryPreserved === true;
}

function hasValidSnapshotFreshness(generatedAt: number | null, refreshedAt: number | null, now: number): boolean {
  return generatedAt !== null && refreshedAt !== null && generatedAt <= now && refreshedAt <= now &&
    refreshedAt >= generatedAt && now - refreshedAt <= PARIS_EXPERIMENTAL_MICRO_LOCATION_MAX_AGE_MS;
}

function hasCompleteSourceSet(value: unknown, now: number): value is ParisExperimentalMicroLocationSnapshot["sources"] {
  if (!Array.isArray(value) || value.length !== SOURCE_FAMILIES.length || !value.every((source) => isSource(source, now))) return false;
  const families = new Set(value.map((source) => source.family));
  return SOURCE_FAMILIES.every((family) => families.has(family));
}

function areRecordsValid(
  records: unknown[],
  sourceByFamily: Map<SourceFamily, ParisExperimentalMicroLocationSnapshot["sources"][number]>,
): boolean {
  const identities = new Set<string>();
  for (const record of records) {
    if (!isObject(record) || !SOURCE_FAMILIES.includes(record.source as SourceFamily)) return false;
    const source = sourceByFamily.get(record.source as SourceFamily);
    if (!source || source.status !== "available" || !isRecord(record, source.family)) return false;
    const identity = `${source.family}:${record.id}`;
    if (identities.has(identity)) return false;
    identities.add(identity);
  }
  return true;
}
