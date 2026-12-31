import type { ActionMapItem, ActionMapResponse, ActionMapViewportQuery } from "@/lib/actions/types";
import {
  mapItemCoordinates,
  mapItemType,
} from "@/lib/actions/contracts/contract-mappers";
import { fetchInitialNearestPollution } from "@/lib/actions/pollution/initial-nearest-pollution-http";
import type {
  InitialPollutionCandidateFetcher,
  MapReferencePoint,
} from "@/lib/actions/pollution/initial-nearest-pollution";
import {
  INITIAL_MAP_SEARCH_RADII_KM,
  haversineDistanceKm,
  isWithinRadialSearch,
} from "@/lib/actions/pollution/initial-nearest-pollution";
import type { MapViewportState } from "@/lib/geo/map-viewport";
import { createActionsMapViewport } from "@/components/actions/actions-map-canvas.utils";
import { fetchMapActions } from "@/lib/actions/map/map-http";
import { buildViewportFromPoints } from "@/lib/geo/map-viewport-fallback";

export type { InitialPollutionCandidateFetcher, MapReferencePoint } from "@/lib/actions/pollution/initial-nearest-pollution";
export {
  INITIAL_MAP_SEARCH_RADII_KM,
  haversineDistanceKm,
  isActivePollutionItem,
  isWithinRadialSearch,
  selectNearestActivePollution,
} from "@/lib/actions/pollution/initial-nearest-pollution";

export function selectMapReferencePoint(
  gpsReference: MapReferencePoint | null | undefined,
  residenceReference: MapReferencePoint | null | undefined,
): MapReferencePoint | null {
  return gpsReference ?? residenceReference ?? null;
}

export type InitialMapViewportResolution = {
  reference: MapReferencePoint;
  viewport: MapViewportState | null;
  selectedItem: ActionMapItem | null;
  searchRadiiKm: number[];
};

const INITIAL_PUBLIC_ACTION_SEARCH_RADII_KM = [5, 20, 75, 150] as const;
const INITIAL_PUBLIC_CITY_SEARCH_RADIUS_KM = 30;
const INITIAL_PUBLIC_ACTION_LIMIT = 300;
const pendingInitialMapReads = new Map<string, Promise<ActionMapResponse>>();

export type InitialPublicActionFetcher = (params: {
  viewport?: MapViewportState;
  limit: number;
}) => Promise<{ items: ActionMapItem[] }>;

export type InitialPublicMapViewportResolution = {
  reference: MapReferencePoint | null;
  viewport: MapViewportState | null;
  selectedItem: ActionMapItem | null;
  cityLabel: string | null;
  cityItems: ActionMapItem[];
  searchRadiiKm: number[];
};

function extractPostalCity(value: string): string | null {
  for (let index = 0; index <= value.length - 5; index += 1) {
    const postalCode = value.slice(index, index + 5);
    if (!/^\d{5}$/.test(postalCode)) continue;
    if (index > 0 && /[\w]/u.test(value[index - 1] ?? "")) continue;
    if (!/\s/u.test(value[index + 5] ?? "")) continue;
    let cityStart = index + 5;
    while (/\s/u.test(value[cityStart] ?? "")) cityStart += 1;
    let cityEnd = cityStart;
    while (cityEnd < value.length && ![",", "→"].includes(value[cityEnd] ?? "")) cityEnd += 1;
    const city = value.slice(cityStart, cityEnd).trim();
    if (city) return city;
  }
  return null;
}

function isValidCoordinatePair(
  latitude: number | null,
  longitude: number | null,
): latitude is number {
  return (
    latitude !== null &&
    longitude !== null &&
    Number.isFinite(latitude) &&
    Number.isFinite(longitude) &&
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180
  );
}

function isPublicGeolocatedAction(item: ActionMapItem): boolean {
  const coordinates = mapItemCoordinates(item);
  return (
    item.status === "approved" &&
    mapItemType(item) === "action" &&
    isValidCoordinatePair(coordinates.latitude, coordinates.longitude)
  );
}

function normalizeCityKey(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .replace(/\s+/g, " ")
    .toLocaleLowerCase("fr-FR");
}

/**
 * Only a postal city is a reliable city identity in the current map contract.
 * communeZoneLabel is intentionally excluded: it can describe a district,
 * sector or neighborhood and is therefore suitable for display, not equality.
 */
export function mapItemCityLabel(item: ActionMapItem): string | null {
  const locationLabel = item.contract?.location.label ?? item.location_label;
  return typeof locationLabel === "string" ? extractPostalCity(locationLabel) : null;
}

function mapItemRecency(item: ActionMapItem): {
  observedAt: string;
  createdAt: string;
} {
  return {
    observedAt: item.action_date,
    createdAt:
      item.contract?.dates.createdAt ??
      item.contract?.dates.importedAt ??
      item.contract?.dates.observedAt ??
      item.action_date,
  };
}

export function selectMostRecentPublicAction(items: ActionMapItem[]): ActionMapItem | null {
  return items
    .filter(isPublicGeolocatedAction)
    .slice()
    .sort((left, right) => {
      const leftRecency = mapItemRecency(left);
      const rightRecency = mapItemRecency(right);
      const observedComparison = rightRecency.observedAt.localeCompare(leftRecency.observedAt);
      if (observedComparison !== 0) {
        return observedComparison;
      }
      const createdComparison = rightRecency.createdAt.localeCompare(leftRecency.createdAt);
      if (createdComparison !== 0) {
        return createdComparison;
      }
      return left.id.localeCompare(right.id);
    })[0] ?? null;
}

function selectNearestPublicAction(
  items: ActionMapItem[],
  reference: MapReferencePoint,
  maxDistanceKm?: number,
): ActionMapItem | null {
  return items
    .filter(isPublicGeolocatedAction)
    .map((item) => ({
      item,
      distanceKm: haversineDistanceKm(reference, {
        latitude: mapItemCoordinates(item).latitude as number,
        longitude: mapItemCoordinates(item).longitude as number,
      }),
    }))
    .filter(({ distanceKm }) => maxDistanceKm === undefined || distanceKm <= maxDistanceKm)
    .sort((left, right) => {
      if (left.distanceKm !== right.distanceKm) {
        return left.distanceKm - right.distanceKm;
      }
      return left.item.id.localeCompare(right.item.id);
    })[0]?.item ?? null;
}

async function fetchInitialPublicActions({
  viewport,
  limit,
}: {
  viewport?: MapViewportState;
  limit: number;
}): Promise<ActionMapResponse> {
  const key = JSON.stringify({
    limit,
    viewport: viewport ? [
      viewport.bounds.south,
      viewport.bounds.west,
      viewport.bounds.north,
      viewport.bounds.east,
      viewport.zoom,
    ] : null,
  });
  const pending = pendingInitialMapReads.get(key);
  if (pending) return pending;

  const request = fetchMapActions({
    status: "approved",
    floorDate: null,
    limit,
    types: ["action"],
    viewport,
  });
  pendingInitialMapReads.set(key, request);
  try {
    return await request;
  } finally {
    if (pendingInitialMapReads.get(key) === request) pendingInitialMapReads.delete(key);
  }
}

function actionPoint(item: ActionMapItem | null | undefined): MapReferencePoint | null {
  if (!item) {
    return null;
  }
  const coordinates = mapItemCoordinates(item);
  if (!isValidCoordinatePair(coordinates.latitude, coordinates.longitude)) {
    return null;
  }
  return typeof coordinates.longitude === "number"
    ? { latitude: coordinates.latitude, longitude: coordinates.longitude }
    : null;
}

function buildPublicCityViewport(items: ActionMapItem[]): MapViewportState | null {
  const points = items.flatMap((item) => {
    const point = actionPoint(item);
    return point ? [point] : [];
  });
  return buildViewportFromPoints(points);
}

/**
 * Resolves a useful public-action viewport without ever exposing the neutral
 * world viewport. Every action read is a bounded public map request: a radial
 * search around the reference, followed by one bounded city-sized read.
 */
export async function resolveInitialPublicMapViewport({
  reference,
  fetchActions = fetchInitialPublicActions,
}: {
  reference?: MapReferencePoint | null;
  fetchActions?: InitialPublicActionFetcher;
}): Promise<InitialPublicMapViewportResolution> {
  const searchRadiiKm: number[] = [];
  let selectedItem: ActionMapItem | null = null;
  let resolvedReference = reference ?? null;

  if (reference && isValidReferencePoint(reference)) {
    for (const radiusKm of INITIAL_PUBLIC_ACTION_SEARCH_RADII_KM) {
      searchRadiiKm.push(radiusKm);
      const response = await fetchActions({
        viewport: buildMapSearchViewport(reference, radiusKm),
        limit: INITIAL_PUBLIC_ACTION_LIMIT,
      });
      selectedItem = selectNearestPublicAction(response.items, reference, radiusKm);
      if (selectedItem) {
        break;
      }
    }

    if (!selectedItem) {
      const globalFallbackResponse = await fetchActions({ limit: 1 });
      selectedItem = selectMostRecentPublicAction(globalFallbackResponse.items);
      resolvedReference = actionPoint(selectedItem);
    }
  } else {
    const response = await fetchActions({ limit: 1 });
    selectedItem = selectMostRecentPublicAction(response.items);
    resolvedReference = actionPoint(selectedItem);
  }

  if (!selectedItem) {
    return {
      reference: resolvedReference,
      viewport: null,
      selectedItem: null,
      cityLabel: null,
      cityItems: [],
      searchRadiiKm,
    };
  }

  const selectedPoint = actionPoint(selectedItem);
  if (!selectedPoint) {
    return {
      reference: resolvedReference,
      viewport: null,
      selectedItem: null,
      cityLabel: null,
      cityItems: [],
      searchRadiiKm,
    };
  }
  resolvedReference ??= selectedPoint;

  const cityLabel = mapItemCityLabel(selectedItem);
  const cityResponse = await fetchActions({
    viewport: buildMapSearchViewport(selectedPoint, INITIAL_PUBLIC_CITY_SEARCH_RADIUS_KM),
    limit: INITIAL_PUBLIC_ACTION_LIMIT,
  });
  const localClusterItems = cityResponse.items.filter(isPublicGeolocatedAction);
  let cityItems = localClusterItems;
  if (cityLabel) {
    const cityKey = normalizeCityKey(cityLabel);
    cityItems = localClusterItems.filter(
      (item) =>
        mapItemCityLabel(item) !== null &&
        normalizeCityKey(mapItemCityLabel(item) as string) === cityKey,
    );
  }
  if (!cityItems.some((item) => item.id === selectedItem?.id)) {
    cityItems.unshift(selectedItem);
  }

  return {
    reference: resolvedReference,
    viewport:
      buildPublicCityViewport(cityItems) ??
      createActionsMapViewport([selectedPoint.latitude, selectedPoint.longitude], 13),
    selectedItem,
    cityLabel,
    cityItems,
    searchRadiiKm,
  };
}

function isValidReferencePoint(point: MapReferencePoint): boolean {
  return (
    Number.isFinite(point.latitude) &&
    Number.isFinite(point.longitude) &&
    point.latitude >= -90 &&
    point.latitude <= 90 &&
    point.longitude >= -180 &&
    point.longitude <= 180
  );
}

function buildMapSearchViewport(
  reference: MapReferencePoint,
  radiusKm: number,
): MapViewportState {
  const latitudeDelta = radiusKm / 111.32;
  const longitudeDelta = radiusKm /
    (111.32 * Math.max(0.2, Math.cos((reference.latitude * Math.PI) / 180)));
  const normalizeLongitude = (longitude: number) => ((longitude + 180) % 360 + 360) % 360 - 180;
  const west = longitudeDelta >= 180 ? -180 : normalizeLongitude(reference.longitude - longitudeDelta);
  const east = longitudeDelta >= 180 ? 180 : normalizeLongitude(reference.longitude + longitudeDelta);
  const bounds: ActionMapViewportQuery = {
    south: Math.max(-90, reference.latitude - latitudeDelta),
    west,
    north: Math.min(90, reference.latitude + latitudeDelta),
    east,
    zoom: 10,
  };

  return {
    center: [reference.latitude, reference.longitude],
    zoom: 10,
    bounds,
  };
}

export async function resolveInitialMapViewport({
  reference,
  fetchInitialPollution = fetchInitialNearestPollution,
}: {
  reference: MapReferencePoint;
  fetchInitialPollution?: InitialPollutionCandidateFetcher;
}): Promise<InitialMapViewportResolution> {
  const searchRadiiKm: number[] = [];

  if (!isValidReferencePoint(reference)) {
    return {
      reference,
      viewport: null,
      selectedItem: null,
      searchRadiiKm,
    };
  }

  for (const radiusKm of INITIAL_MAP_SEARCH_RADII_KM) {
    searchRadiiKm.push(radiusKm);
    const response = await fetchInitialPollution({
      radiusKm,
      viewport: {
        ...buildMapSearchViewport(reference, radiusKm).bounds,
        zoom: null,
      },
    });
    const selectedItem = response.item && isWithinRadialSearch(
      reference,
      response.item,
      radiusKm,
    )
      ? response.item
      : null;
    if (selectedItem) {
      const coordinates = mapItemCoordinates(selectedItem);
      if (coordinates.latitude !== null && coordinates.longitude !== null) {
        return {
          reference,
          viewport: createActionsMapViewport([coordinates.latitude, coordinates.longitude], 15),
          selectedItem,
          searchRadiiKm,
        };
      }
    }
  }

  return {
    reference,
    viewport: createActionsMapViewport([reference.latitude, reference.longitude], 12),
    selectedItem: null,
    searchRadiiKm,
  };
}
