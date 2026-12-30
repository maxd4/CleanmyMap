type TerritoryBounds = {
  west: number;
  south: number;
  east: number;
  north: number;
};

// Retained for the France-specific Geoplateforme response filter. Generic map
// selection is world-wide and no longer uses this bbox as an interaction limit.
const FRANCE_TERRITORY_BOUNDS: TerritoryBounds = {
  west: -5.5,
  south: 41.0,
  east: 10.0,
  north: 51.5,
};

export const TERRITORY_CENTER: [number, number] = [46.603354, 1.888334];

function buildTerritoryViewbox(): string {
  return [
    FRANCE_TERRITORY_BOUNDS.west,
    FRANCE_TERRITORY_BOUNDS.north,
    FRANCE_TERRITORY_BOUNDS.east,
    FRANCE_TERRITORY_BOUNDS.south,
  ]
    .map(String)
    .join(",");
}

export function buildTerritoryLeafletBounds(): [[number, number], [number, number]] {
  return [
    [-90, -180],
    [90, 180],
  ];
}

export function buildPhotonSearchUrl(
  query: string,
  limit: number,
  country?: string | { countryCode?: string; language?: string; latitude?: number; longitude?: number },
): string | null {
  const normalizedQuery = query.trim();
  if (!normalizedQuery) return null;

  const countryName = typeof country === "string" ? country : undefined;
  const countryCode = typeof country === "object" ? country.countryCode : undefined;
  const language = typeof country === "object" ? country.language : "en";

  const params = new URLSearchParams();
  params.set("q", countryName ? `${normalizedQuery}, ${countryName}` : normalizedQuery);
  params.set("limit", String(Math.max(1, Math.min(10, Math.trunc(limit) || 1))));
  if (language) params.set("lang", language.toLowerCase());
  if (countryCode) params.set("countrycode", countryCode.toLowerCase());
  if (typeof country === "object" && Number.isFinite(country.latitude) && Number.isFinite(country.longitude)) {
    params.set("lat", String(country.latitude));
    params.set("lon", String(country.longitude));
  }
  return `https://photon.komoot.io/api/?${params.toString()}`;
}

export function buildPhotonReverseUrl(latitude: number, longitude: number): string {
  const params = new URLSearchParams({
    lat: String(latitude),
    lon: String(longitude),
  });
  return `https://photon.komoot.io/reverse?${params.toString()}`;
}

export function parsePhotonCoordinates(
  result: unknown,
): { latitude: number; longitude: number } | null {
  if (!result || typeof result !== "object" || Array.isArray(result)) return null;
  const geometry = (result as { geometry?: { coordinates?: unknown } }).geometry;
  const coordinates = geometry?.coordinates;
  if (!Array.isArray(coordinates) || coordinates.length < 2) return null;
  const longitude = parseCoordinateComponent(coordinates[0]);
  const latitude = parseCoordinateComponent(coordinates[1]);
  if (latitude === null || longitude === null) return null;
  return isWithinTerritoryBounds(latitude, longitude)
    ? { latitude, longitude }
    : null;
}

function parseCoordinateComponent(value: unknown): number | null {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value !== "string" || value.trim() === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function matchesPhotonCountry(result: unknown, countryCode: string): boolean {
  if (!result || typeof result !== "object" || Array.isArray(result)) return false;
  const properties = (result as { properties?: { countrycode?: unknown } }).properties;
  const resultCountry = properties?.countrycode;
  const expectedCountry = countryCode.trim().toLowerCase();
  if (typeof resultCountry === "string" && resultCountry.trim()) {
    return resultCountry.trim().toLowerCase() === expectedCountry;
  }

  // Coordinates alone cannot prove the country: the metropolitan bbox also
  // contains neighbouring countries. Fail closed when Photon omits metadata.
  return false;
}

export function buildTerritoryNominatimSearchUrl(query: string): string | null {
  return buildTerritoryNominatimSearchUrlWithLimit(query, 1);
}

export function buildTerritoryNominatimSearchUrlWithLimit(
  query: string,
  limit: number,
  viewbox: string | null = buildTerritoryViewbox(),
  countryCode = "fr",
): string | null {
  const normalizedQuery = query.trim();
  if (!normalizedQuery) {
    return null;
  }

  const params = new URLSearchParams({
    format: "jsonv2",
    q: normalizedQuery,
    limit: String(Math.max(1, Math.min(10, Math.trunc(limit) || 1))),
    addressdetails: "1",
    countrycodes: countryCode.toLowerCase(),
  });
  if (viewbox) {
    params.set("bounded", "1");
    params.set("viewbox", viewbox);
  }

  return `https://nominatim.openstreetmap.org/search?${params.toString()}`;
}

export function parseTerritoryCoordinates(
  result: unknown,
): { latitude: number; longitude: number } | null {
  if (!result || typeof result !== "object") {
    return null;
  }

  const candidate = result as { lat?: unknown; lon?: unknown };
  const latitude = parseCoordinateComponent(candidate.lat);
  const longitude = parseCoordinateComponent(candidate.lon);

  if (latitude === null || longitude === null) {
    return null;
  }
  return isWithinTerritoryBounds(latitude, longitude)
    ? { latitude, longitude }
    : null;
}

export function isWithinTerritoryBounds(
  latitude: number,
  longitude: number,
): boolean {
  return (
    latitude >= -90 &&
    latitude <= 90 &&
    longitude >= -180 &&
    longitude <= 180
  );
}

export function isWithinFranceTerritoryBounds(
  latitude: number,
  longitude: number,
): boolean {
  return (
    latitude >= FRANCE_TERRITORY_BOUNDS.south &&
    latitude <= FRANCE_TERRITORY_BOUNDS.north &&
    longitude >= FRANCE_TERRITORY_BOUNDS.west &&
    longitude <= FRANCE_TERRITORY_BOUNDS.east
  );
}
