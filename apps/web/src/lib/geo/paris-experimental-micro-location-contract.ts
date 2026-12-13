export const PARIS_EXPERIMENTAL_MICRO_LOCATION_SCHEMA_VERSION = "paris-experimental-micro-locations-v1" as const;
export const PARIS_EXPERIMENTAL_MICRO_LOCATION_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1_000;

export type ParisExperimentalMicroLocation = {
  source: "velib" | "markets" | "events" | "greenSpaces";
  id: string;
  label: string | null;
  category: string | null;
  /** Original WGS84 GeoJSON geometry, retained for future spatial validation only. */
  geometry: unknown;
  temporal: Record<string, unknown> | null;
  attributes: Record<string, unknown>;
  rankingContribution: "inactive";
};

export type ParisExperimentalMicroLocationSnapshot = {
  schemaVersion: typeof PARIS_EXPERIMENTAL_MICRO_LOCATION_SCHEMA_VERSION;
  generatedAt: string;
  refreshedAt: string;
  rankingContribution: "inactive";
  territorialCoverage: { country: "FR"; department: "75"; commune: "75056"; sourceGeometryPreserved: true };
  sources: Array<{
    family: ParisExperimentalMicroLocation["source"];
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

export function isParisExperimentalMicroLocationSnapshot(
  value: unknown,
  now = Date.now(),
): value is ParisExperimentalMicroLocationSnapshot {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<ParisExperimentalMicroLocationSnapshot>;
  const refreshedAt = Date.parse(candidate.refreshedAt ?? "");
  return candidate.schemaVersion === PARIS_EXPERIMENTAL_MICRO_LOCATION_SCHEMA_VERSION &&
    candidate.rankingContribution === "inactive" &&
    candidate.territorialCoverage?.department === "75" &&
    candidate.territorialCoverage?.commune === "75056" &&
    Array.isArray(candidate.sources) &&
    Array.isArray(candidate.records) &&
    Number.isFinite(refreshedAt) && refreshedAt <= now && now - refreshedAt <= PARIS_EXPERIMENTAL_MICRO_LOCATION_MAX_AGE_MS &&
    candidate.records.every((record) => record.rankingContribution === "inactive");
}
