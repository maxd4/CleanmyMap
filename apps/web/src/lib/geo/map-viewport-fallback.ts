import {
  buildPhotonSearchUrl,
  matchesPhotonCountry,
  parsePhotonCoordinates,
} from "./territory";
import type { TerritoryLocationPreference } from "@/lib/user-location-preference";
import type { MapViewportState } from "@/lib/geo/map-viewport";
import {
  longitudeBoundsSpan,
  normalizeLongitude,
  smallestWrappedLongitudeBounds,
} from "@/lib/geo/longitude-bounds";
import {
  getArrondissementCityCenter,
  type ArrondissementCity,
  getTerritoryArrondissementCenter,
} from "./paris-arrondissements";

export type GeoPoint = {
  latitude: number;
  longitude: number;
};

const MAP_VIEWPORT_FALLBACK_CANDIDATE_LIMIT = 4;
export const MAP_VIEWPORT_FALLBACK_GEOCODING_TIMEOUT_MS = 2_500;

function toRadians(value: number): number {
  return (value * Math.PI) / 180;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function normalize(value: number): number {
  return Number(value.toFixed(6));
}

export function buildViewportFromPoints(points: GeoPoint[]): MapViewportState | null {
  const validPoints = points.filter(({ latitude, longitude }) =>
    Number.isFinite(latitude) && Number.isFinite(longitude) &&
    latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180,
  );
  if (validPoints.length === 0) {
    return null;
  }

  const latitudes = validPoints.map((point) => point.latitude);
  const longitudes = validPoints.map((point) => point.longitude);
  const minLat = Math.min(...latitudes);
  const maxLat = Math.max(...latitudes);
  const latSpan = Math.max(maxLat - minLat, 0.06);
  const rawLongitudeBounds = smallestWrappedLongitudeBounds(longitudes);
  const lngSpan = Math.max(
    longitudeBoundsSpan(rawLongitudeBounds),
    0.08,
  );
  const latPadding = Math.max(latSpan * 0.18, 0.02);
  const lngPadding = Math.max(lngSpan * 0.18, 0.02);
  const longitudeBounds = smallestWrappedLongitudeBounds(longitudes, lngPadding);

  const bounds = {
    south: normalize(clamp(minLat - latPadding, -90, 90)),
    west: longitudeBounds.west,
    north: normalize(clamp(maxLat + latPadding, -90, 90)),
    east: longitudeBounds.east,
  };

  const centerLat = (bounds.south + bounds.north) / 2;
  const centerLng = normalizeLongitude(bounds.west + longitudeBoundsSpan(bounds) / 2);
  const adjustedLngSpan =
    longitudeBoundsSpan(bounds) * Math.max(0.6, Math.cos(toRadians(centerLat)));
  const effectiveSpan = Math.max(bounds.north - bounds.south, adjustedLngSpan);

  const zoom =
    effectiveSpan <= 0.03
      ? 13.5
      : effectiveSpan <= 0.06
        ? 13
        : effectiveSpan <= 0.12
          ? 12
          : effectiveSpan <= 0.24
            ? 11
            : effectiveSpan <= 0.5
              ? 10
              : 9;

  return {
    center: [normalize(centerLat), normalize(centerLng)],
    zoom,
    bounds,
  };
}

async function geocodeTerritoryLabel(label: string, countryCode: string): Promise<GeoPoint | null> {
  let countryName = countryCode;
  try {
    countryName = new Intl.DisplayNames(["en"], { type: "region" }).of(countryCode) ?? countryCode;
  } catch {
    // Keep the ISO code as a provider query hint when Intl is unavailable.
  }
  const url = buildPhotonSearchUrl(label, MAP_VIEWPORT_FALLBACK_CANDIDATE_LIMIT, countryName);
  if (!url) {
    return null;
  }

  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    MAP_VIEWPORT_FALLBACK_GEOCODING_TIMEOUT_MS,
  );

  try {
    const response = await fetch(url, {
      headers: {
        Accept: "application/json",
      },
      signal: controller.signal,
    });

    if (!response.ok) {
      return null;
    }

    const payload = (await response.json()) as unknown;
    if (!payload || typeof payload !== "object" || !Array.isArray((payload as { features?: unknown }).features)) {
      return null;
    }

    for (const feature of (payload as { features: unknown[] }).features) {
      if (!matchesPhotonCountry(feature, countryCode)) continue;
      const coordinates = parsePhotonCoordinates(feature);
      if (coordinates) {
        return {
          latitude: coordinates.latitude,
          longitude: coordinates.longitude,
        };
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeout);
  }
}

async function resolvePreferencePoint(
  preference: TerritoryLocationPreference,
): Promise<GeoPoint | null> {
  if (preference.country === "FR" && preference.level === "arrondissement" && preference.arrondissement !== null) {
    if (preference.arrondissementCity === "Paris") {
      const center = getTerritoryArrondissementCenter(preference.arrondissement);
      return {
        latitude: center.lat,
        longitude: center.lng,
      };
    }

    if (preference.arrondissementCity === "Lyon" || preference.arrondissementCity === "Marseille") {
      const cityCenter = getArrondissementCityCenter(
        preference.arrondissementCity as ArrondissementCity,
      );
      const geocoded = await geocodeTerritoryLabel(preference.label, preference.country);
      return geocoded ?? {
        latitude: cityCenter.lat,
        longitude: cityCenter.lng,
      };
    }
  }

  const geocoded = await geocodeTerritoryLabel(preference.label, preference.country);
  if (geocoded) {
    return geocoded;
  }

  return preference.country === "FR" && preference.arrondissement !== null && preference.arrondissementCity
    ? (() => {
        const cityCenter = getArrondissementCityCenter(
          preference.arrondissementCity as ArrondissementCity,
        );
        return {
          latitude: cityCenter.lat,
          longitude: cityCenter.lng,
        };
      })()
    : null;
}

export async function resolveMapFallbackReference(
  preference: TerritoryLocationPreference | null,
): Promise<GeoPoint | null> {
  if (!preference) {
    return null;
  }

  const point = await resolvePreferencePoint(preference);
  if (!point) {
    return null;
  }

  return point;
}

export async function resolveMapViewportFallback(
  preference: TerritoryLocationPreference | null,
): Promise<MapViewportState | null> {
  const point = await resolveMapFallbackReference(preference);
  return point ? buildViewportFromPoints([point]) : null;
}
