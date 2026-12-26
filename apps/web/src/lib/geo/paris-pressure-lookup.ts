import type {
  ParisPressurePoint,
  ParisPressureSnapshot,
  ParisPressureZone,
} from "./paris-pressure-contract";
import {
  parisPressureDistanceKm,
  parisPressureGeometryAreaKm2,
  isValidParisPressureGeometry,
  pointInParisPressureGeometry,
} from "./paris-pressure-geometry";

const PARIS_PRESSURE_LOOKUP_RADIUS_KM = 1.5;

export type ParisPressureAtPoint = {
  zoneId: string;
  zoneLabel: string;
  geographicLevel: ParisPressureZone["geographicLevel"];
  matchMethod: "point-in-polygon" | "nearest-centroid-fallback";
  distanceToCentroidKm: number;
  approximationWarning: string | null;
  /** Kept for the existing route trace contract; this is centroid distance. */
  distanceToZoneKm: number;
  humanPressure: number | null;
  cleanlinessPrior: ParisPressureZone["signals"]["cleanlinessPrior"];
  signals: ParisPressureZone["signals"];
};

export function findNearestParisPressureZone(
  point: ParisPressurePoint,
  snapshot: ParisPressureSnapshot,
): ParisPressureAtPoint | null {
  if (
    !Number.isFinite(point.latitude) ||
    !Number.isFinite(point.longitude) ||
    snapshot.zones.length === 0
  ) return null;

  const usableGeometry = isUsablePressureGeometry;
  const geometryComplete = hasCompletePressureGeometry(snapshot, usableGeometry);
  const containingZone = findContainingPressureZone(point, snapshot.zones);
  if (containingZone) {
    const distanceToCentroidKm = parisPressureDistanceKm(point, containingZone.centroid);
    return mapPressureZone(containingZone, "point-in-polygon", distanceToCentroidKm, null);
  }

  if (geometryComplete) return null;

  const nearest = findNearestFallbackZone(point, snapshot.zones, usableGeometry);
  if (!nearest || nearest.distanceKm > PARIS_PRESSURE_LOOKUP_RADIUS_KM) return null;

  return mapPressureZone(
    nearest.zone,
    "nearest-centroid-fallback",
    nearest.distanceKm,
    "Approximation : aucune géométrie IRIS exploitable ne contient ce point ; rattachement au centroïde dans le rayon borné.",
  );
}

function isUsablePressureGeometry(zone: ParisPressureZone): boolean {
  return isValidParisPressureGeometry(zone.geometry) &&
    parisPressureGeometryAreaKm2(zone.geometry) !== null;
}

function hasCompletePressureGeometry(
  snapshot: ParisPressureSnapshot,
  usableGeometry: (zone: ParisPressureZone) => boolean,
): boolean {
  if (snapshot.coverage.geometryComplete === true) return true;
  if (snapshot.coverage.geometryComplete !== undefined) return false;

  return snapshot.coverage.complete &&
    snapshot.coverage.zoneCount === snapshot.zones.length &&
    snapshot.zones.filter(usableGeometry).length === snapshot.zones.length;
}

function findContainingPressureZone(
  point: ParisPressurePoint,
  zones: ParisPressureZone[],
): ParisPressureZone | undefined {
  return zones
    .filter((zone) => pointInParisPressureGeometry(point, zone.geometry))
    .sort((left, right) => left.id.localeCompare(right.id))[0];
}

function findNearestFallbackZone(
  point: ParisPressurePoint,
  zones: ParisPressureZone[],
  usableGeometry: (zone: ParisPressureZone) => boolean,
): { zone: ParisPressureZone; distanceKm: number } | null {
  let nearest: { zone: ParisPressureZone; distanceKm: number } | null = null;
  for (const zone of zones.filter((candidate) => !usableGeometry(candidate))) {
    const distanceKm = parisPressureDistanceKm(point, zone.centroid);
    if (
      nearest === null ||
      distanceKm < nearest.distanceKm ||
      (distanceKm === nearest.distanceKm && zone.id < nearest.zone.id)
    ) nearest = { zone, distanceKm };
  }
  return nearest;
}

function mapPressureZone(
  zone: ParisPressureZone,
  matchMethod: ParisPressureAtPoint["matchMethod"],
  distanceToCentroidKm: number,
  approximationWarning: string | null,
): ParisPressureAtPoint {
  return {
    zoneId: zone.id,
    zoneLabel: zone.label,
    geographicLevel: zone.geographicLevel,
    matchMethod,
    distanceToCentroidKm,
    approximationWarning,
    distanceToZoneKm: distanceToCentroidKm,
    humanPressure: zone.humanPressure,
    cleanlinessPrior: zone.signals.cleanlinessPrior,
    signals: zone.signals,
  };
}
