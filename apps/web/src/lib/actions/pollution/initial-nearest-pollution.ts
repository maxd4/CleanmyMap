import type { ActionMapItem, ActionMapViewportQuery } from "../types";
import {
  mapItemCigaretteButts,
  mapItemCoordinates,
  mapItemType,
  mapItemWasteKg,
} from "../contracts/contract-mappers";
import type { PollutionScoreReferences } from "./pollution-score";

export const INITIAL_MAP_SEARCH_RADII_KM = [5, 20, 75, 150] as const;
const DISTANCE_TIE_EPSILON_KM = 0.001;

export type MapReferencePoint = {
  latitude: number;
  longitude: number;
};

export function deriveReferenceFromBounds(
  bounds: ActionMapViewportQuery,
): MapReferencePoint {
  const longitudeSpan = bounds.east >= bounds.west
    ? bounds.east - bounds.west
    : bounds.east + 360 - bounds.west;
  const longitude = ((bounds.west + longitudeSpan / 2 + 180) % 360 + 360) % 360 - 180;
  return {
    latitude: (bounds.south + bounds.north) / 2,
    longitude,
  };
}

function toRadians(value: number): number {
  return (value * Math.PI) / 180;
}

export function haversineDistanceKm(
  left: MapReferencePoint,
  right: MapReferencePoint,
): number {
  const earthRadiusKm = 6371;
  const dLat = toRadians(right.latitude - left.latitude);
  const dLon = toRadians(right.longitude - left.longitude);
  const latitudeFactor =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(left.latitude)) *
      Math.cos(toRadians(right.latitude)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);

  return 2 * earthRadiusKm * Math.atan2(Math.sqrt(latitudeFactor), Math.sqrt(1 - latitudeFactor));
}

export function isWithinRadialSearch(
  reference: MapReferencePoint,
  item: ActionMapItem,
  radiusKm: number,
): boolean {
  const coordinates = mapItemCoordinates(item);
  if (coordinates.latitude === null || coordinates.longitude === null) {
    return false;
  }

  return haversineDistanceKm(reference, {
    latitude: coordinates.latitude,
    longitude: coordinates.longitude,
  }) <= radiusKm + DISTANCE_TIE_EPSILON_KM;
}

export function isActivePollutionItem(
  item: ActionMapItem,
  pollutionScoreReferences: PollutionScoreReferences,
): boolean {
  if (mapItemType(item) !== "spot") {
    return false;
  }

  if ((item.source_status ?? "").toLowerCase() === "cleaned") {
    return false;
  }

  void pollutionScoreReferences;
  const wasteKg = mapItemWasteKg(item);
  const cigaretteButts = mapItemCigaretteButts(item);
  return (wasteKg !== null && wasteKg > 0) ||
    (cigaretteButts !== null && cigaretteButts > 0);
}

function resolveOperationalSeverity(item: ActionMapItem): number {
  const observedScore = (
    item.contract?.metadata as { observedPollutionScore?: unknown } | undefined
  )?.observedPollutionScore;
  if (typeof observedScore === "number" && Number.isFinite(observedScore)) {
    return observedScore;
  }

  return Math.max(mapItemWasteKg(item) ?? 0, mapItemCigaretteButts(item) ?? 0);
}

export function selectNearestActivePollution(
  items: ActionMapItem[],
  reference: MapReferencePoint,
  pollutionScoreReferences: PollutionScoreReferences,
  radiusKm?: number,
): ActionMapItem | null {
  let selected: ActionMapItem | null = null;
  let selectedDistance = Number.POSITIVE_INFINITY;
  let selectedSeverity = Number.NEGATIVE_INFINITY;

  for (const item of items) {
    if (
      !isActivePollutionItem(item, pollutionScoreReferences) ||
      (radiusKm !== undefined && !isWithinRadialSearch(reference, item, radiusKm))
    ) {
      continue;
    }

    const coordinates = mapItemCoordinates(item);
    if (coordinates.latitude === null || coordinates.longitude === null) {
      continue;
    }

    const candidateDistance = haversineDistanceKm(reference, {
      latitude: coordinates.latitude,
      longitude: coordinates.longitude,
    });
    const candidateSeverity = resolveOperationalSeverity(item);
    const isCloser = candidateDistance < selectedDistance - DISTANCE_TIE_EPSILON_KM;
    const isEquivalentAndMoreSevere =
      Math.abs(candidateDistance - selectedDistance) <= DISTANCE_TIE_EPSILON_KM &&
      candidateSeverity > selectedSeverity;

    if (isCloser || isEquivalentAndMoreSevere) {
      selected = item;
      selectedDistance = candidateDistance;
      selectedSeverity = candidateSeverity;
    }
  }

  return selected;
}

export type InitialPollutionCandidateFetcher = (params: {
  radiusKm: number;
  viewport: ActionMapViewportQuery;
}) => Promise<{ item: ActionMapItem | null }>;
