export const MY_OBSERVATION_TYPES = ["spot", "clean_place"] as const;
export const MY_OBSERVATION_STATUSES = ["new", "validated", "cleaned"] as const;

type MyObservationType = (typeof MY_OBSERVATION_TYPES)[number];
export type MyObservationStatus = (typeof MY_OBSERVATION_STATUSES)[number];

export type MyObservation = {
  id: string;
  createdAt: string;
  observedAt: string | null;
  type: MyObservationType;
  label: string;
  status: MyObservationStatus;
  latitude: number | null;
  longitude: number | null;
  geometryKind: "point" | "polygon" | null;
  geometryGeoJson: string | null;
  geometryConfidence: number | null;
  geometrySource: "manual" | "reference" | null;
  validatedAt: string | null;
  cleanedAt: string | null;
};

function nullableString(value: unknown): boolean { return value === null || typeof value === "string"; }
function nullableNumber(value: unknown): boolean { return value === null || typeof value === "number"; }
function validGeometry(candidate: Record<string, unknown>): boolean {
  return nullableString(candidate.geometryGeoJson) && nullableNumber(candidate.geometryConfidence) &&
    (candidate.geometryKind === null || candidate.geometryKind === "point" || candidate.geometryKind === "polygon") &&
    (candidate.geometrySource === null || candidate.geometrySource === "manual" || candidate.geometrySource === "reference");
}
export function isMyObservation(value: unknown): value is MyObservation {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  return typeof candidate.id === "string" && typeof candidate.createdAt === "string" &&
    nullableString(candidate.observedAt) && typeof candidate.type === "string" &&
    MY_OBSERVATION_TYPES.includes(candidate.type as MyObservationType) && typeof candidate.label === "string" &&
    typeof candidate.status === "string" && MY_OBSERVATION_STATUSES.includes(candidate.status as MyObservationStatus) &&
    nullableNumber(candidate.latitude) && nullableNumber(candidate.longitude) && validGeometry(candidate) &&
    nullableString(candidate.validatedAt) && nullableString(candidate.cleanedAt);
}
