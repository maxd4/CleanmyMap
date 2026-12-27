export const ROUTE_EVACUATION_REFERENCE_RADIUS_METERS = 1_500;

export type RouteEvacuationReferenceCandidate = {
  id: string;
  label: string;
  latitude: number;
  longitude: number;
  provenance: {
    label: string;
    url: string;
    updatedAt: string;
  };
};

export type RouteEvacuationReference = RouteEvacuationReferenceCandidate & {
  distanceMeters: number;
};

export type RouteEvacuationResolution = {
  status: "available" | "unavailable";
  reason: "available" | "source-unavailable" | "no-nearby-references" | "invalid-arrival";
  radiusMeters: number;
  references: RouteEvacuationReference[];
};

type Coordinate = { latitude: number; longitude: number } | null | undefined;

function validCoordinate(coordinate: Coordinate): coordinate is { latitude: number; longitude: number } {
  return Boolean(coordinate
    && Number.isFinite(coordinate.latitude)
    && Number.isFinite(coordinate.longitude)
    && coordinate.latitude >= -90 && coordinate.latitude <= 90
    && coordinate.longitude >= -180 && coordinate.longitude <= 180);
}

function isValidHttpsUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname.length > 0;
  } catch {
    return false;
  }
}

function distanceMeters(from: Coordinate, to: Coordinate): number {
  if (!validCoordinate(from) || !validCoordinate(to)) return Number.POSITIVE_INFINITY;
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const latitudeDelta = radians(to.latitude - from.latitude);
  const longitudeDelta = radians(to.longitude - from.longitude);
  const fromLatitude = radians(from.latitude);
  const toLatitude = radians(to.latitude);
  const a = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(fromLatitude) * Math.cos(toLatitude) * Math.sin(longitudeDelta / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)));
}

/**
 * Resolve only references already verified for public evacuation of collected bags.
 * Infrastructure that accepts a specific household waste stream is not sufficient.
 */
export function resolveRouteEvacuationReferences(
  arrival: Coordinate,
  candidates: readonly RouteEvacuationReferenceCandidate[],
  radiusMeters = ROUTE_EVACUATION_REFERENCE_RADIUS_METERS,
): RouteEvacuationResolution {
  const radius = Number.isFinite(radiusMeters) && radiusMeters > 0
    ? Math.min(radiusMeters, ROUTE_EVACUATION_REFERENCE_RADIUS_METERS)
    : ROUTE_EVACUATION_REFERENCE_RADIUS_METERS;

  if (candidates.length === 0) {
    return { status: "unavailable", reason: "source-unavailable", radiusMeters: radius, references: [] };
  }
  if (!validCoordinate(arrival)) {
    return { status: "unavailable", reason: "invalid-arrival", radiusMeters: radius, references: [] };
  }

  const references = candidates
    .filter((candidate) => validCoordinate(candidate) && isValidHttpsUrl(candidate.provenance.url))
    .map((candidate) => ({ ...candidate, distanceMeters: distanceMeters(arrival, candidate) }))
    .filter((candidate) => candidate.distanceMeters <= radius)
    .sort((left, right) => left.distanceMeters - right.distanceMeters || left.id.localeCompare(right.id));

  return references.length > 0
    ? { status: "available", reason: "available", radiusMeters: radius, references }
    : { status: "unavailable", reason: "no-nearby-references", radiusMeters: radius, references: [] };
}
