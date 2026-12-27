export const LOCAL_DATA_STORE_VERSION = 1 as const;

export type LocalRecordType = "action" | "clean_place" | "other";

const RECORD_STATUSES = [
  "test",
  "pending",
  "validated",
  "rejected",
] as const;
export type LocalRecordStatus = "test" | "pending" | "validated" | "rejected";

export type LocalRecordSource =
  | "test_seed"
  | "google_sheet"
  | "user_submission"
  | "admin_validation"
  | "manual_import"
  | "system_sync";

type LocalGeo = {
  label: string;
  city?: string | null;
  latitude?: number | null;
  longitude?: number | null;
};

type LocalMetrics = {
  wasteKg?: number | null;
  cigaretteButts?: number | null;
  volunteersCount?: number | null;
  durationMinutes?: number | null;
};

type LocalTrace = {
  externalId?: string | null;
  originTable?: string | null;
  validatedBy?: string | null;
  validatedAt?: string | null;
  importedAt?: string | null;
  notes?: string | null;
};

type LocalMapMeta = {
  displayable: boolean;
  lat?: number | null;
  lon?: number | null;
};

export type LocalDataRecord = {
  id: string;
  recordType: LocalRecordType;
  status: LocalRecordStatus;
  source: LocalRecordSource;
  title: string;
  description?: string | null;
  location: LocalGeo;
  eventDate?: string | null;
  geometryKind?: "point" | "polyline" | "polygon" | null;
  geometryGeoJson?: string | null;
  geometryConfidence?: number | null;
  geometrySource?: "manual" | "reference" | "routed" | "estimated_route" | "estimated_area" | "fallback_point" | null;
  metrics?: LocalMetrics;
  map: LocalMapMeta;
  trace?: LocalTrace;
};

export type LocalDataStore = {
  version: number;
  updatedAt: string;
  records: LocalDataRecord[];
};

export function isLocalRecordStatus(value: string): value is LocalRecordStatus {
  return RECORD_STATUSES.includes(value as LocalRecordStatus);
}

export function mapActionStatusToLocalStatus(value: string): LocalRecordStatus {
  if (value === "approved") {
    return "validated";
  }
  if (value === "rejected") {
    return "rejected";
  }
  return "pending";
}

export function mapLocalStatusToActionStatus(
  value: LocalRecordStatus,
): "pending" | "approved" | "rejected" {
  if (value === "validated") {
    return "approved";
  }
  if (value === "rejected") {
    return "rejected";
  }
  return "pending";
}
