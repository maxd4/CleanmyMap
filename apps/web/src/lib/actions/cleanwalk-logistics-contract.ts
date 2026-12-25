export const CLEANWALK_LOGISTICS_SNAPSHOT_SCHEMA_VERSION = 1 as const;
export const CLEANWALK_LOGISTICS_STALE_AFTER_DAYS = 45;

export type CleanwalkLogisticsFacility = {
  id: string;
  source: "ademe-qfdmo" | "sinoe-dma";
  name: string;
  kind: string;
  latitude: number;
  longitude: number;
  address: string | null;
  postalCode: string | null;
  sourceUrl: string;
  acceptedWasteCodes: string[];
  acceptedWasteOrigin: string | null;
  services: string[];
  attribution: string;
  sourceYear: number | null;
  sourceUpdatedAt: string | null;
  geolocationQuality: string | null;
};

export type CleanwalkLogisticsSnapshot = {
  schemaVersion: typeof CLEANWALK_LOGISTICS_SNAPSHOT_SCHEMA_VERSION;
  retrievedAt: string;
  coverage: { department: "75"; exhaustive: false; note: string };
  sources: {
    ademeQfdmo: { updatedAt: string; rowCount: number; license: string };
    sinoeDma: { updatedAt: string; rowCount: number; license: string };
  };
  facilities: CleanwalkLogisticsFacility[];
};

export type CleanwalkParisDataRecord = {
  source: "dmrWaste" | "composters" | "textile" | "trilib" | "foodShelters" | "glassColumns";
  recordKind: "report" | "infrastructure";
  id: string;
  label: string;
  category: string | null;
  geometry: { type: "Point"; coordinates: [number, number] };
  observedAt: string | null;
  attributes: Record<string, unknown>;
};

export type CleanwalkParisDataSnapshot = {
  schemaVersion: "paris-experimental-micro-locations-v3";
  generatedAt: string;
  rankingContribution: "inactive";
  sources: Array<{
    family: CleanwalkParisDataRecord["source"];
    recordKind: CleanwalkParisDataRecord["recordKind"];
    publisher: string;
    dataset: string;
    url: string;
    license: string;
    datasetVersion: string;
    catalogueModifiedAt: string | null;
    importedRecordsCount: number;
    observationWindow: { startDate: string; endDate: string; days: number } | null;
    publicationLag: string | null;
    status: "available" | "unavailable";
  }>;
  records: CleanwalkParisDataRecord[];
};

export function isCleanwalkParisDataSnapshot(value: unknown): value is CleanwalkParisDataSnapshot {
  if (!value || typeof value !== "object") return false;
  const snapshot = value as Partial<CleanwalkParisDataSnapshot>;
  const validSources = new Set(["dmrWaste", "composters", "textile", "trilib", "foodShelters", "glassColumns"]);
  return snapshot.schemaVersion === "paris-experimental-micro-locations-v3"
    && typeof snapshot.generatedAt === "string"
    && snapshot.rankingContribution === "inactive"
    && Array.isArray(snapshot.sources)
    && Array.isArray(snapshot.records)
    && snapshot.records.every((record) => Boolean(record) && validSources.has(record.source)
      && (record.source === "dmrWaste" ? record.recordKind === "report" && typeof record.observedAt === "string" : record.recordKind === "infrastructure" && record.observedAt === null)
      && typeof record.id === "string"
      && record.geometry?.type === "Point"
      && Array.isArray(record.geometry.coordinates)
      && record.geometry.coordinates.length === 2
      && record.geometry.coordinates.every(Number.isFinite)
      && record.geometry.coordinates[0] >= -180 && record.geometry.coordinates[0] <= 180
      && record.geometry.coordinates[1] >= -90 && record.geometry.coordinates[1] <= 90);
}

export function isCleanwalkLogisticsSnapshot(value: unknown): value is CleanwalkLogisticsSnapshot {
  if (!value || typeof value !== "object") return false;
  const snapshot = value as Partial<CleanwalkLogisticsSnapshot>;
  return snapshot.schemaVersion === CLEANWALK_LOGISTICS_SNAPSHOT_SCHEMA_VERSION
    && typeof snapshot.retrievedAt === "string"
    && snapshot.coverage?.department === "75"
    && snapshot.coverage.exhaustive === false
    && Array.isArray(snapshot.facilities)
    && snapshot.facilities.every((facility) => Number.isFinite(facility.latitude)
      && Number.isFinite(facility.longitude)
      && facility.latitude >= -90 && facility.latitude <= 90
      && facility.longitude >= -180 && facility.longitude <= 180
      && (facility.source === "ademe-qfdmo" || facility.source === "sinoe-dma"));
}

export function isCleanwalkLogisticsSnapshotStale(snapshot: CleanwalkLogisticsSnapshot, now = Date.now()): boolean {
  const retrievedAt = Date.parse(snapshot.retrievedAt);
  return !Number.isFinite(retrievedAt) || now - retrievedAt > CLEANWALK_LOGISTICS_STALE_AFTER_DAYS * 86_400_000;
}

export function isCleanwalkParisDataSnapshotStale(snapshot: CleanwalkParisDataSnapshot | null, now = Date.now()): boolean {
  if (!snapshot) return true;
  const generatedAt = Date.parse(snapshot.generatedAt);
  return !Number.isFinite(generatedAt) || generatedAt > now || now - generatedAt > CLEANWALK_LOGISTICS_STALE_AFTER_DAYS * 86_400_000;
}
