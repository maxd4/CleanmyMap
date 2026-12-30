import { NextResponse } from "next/server";
import { mergeGeoAddressSuggestions, type GeoAddressBias, type GeoAddressSuggestion } from "@/lib/geo/address-suggestions";
import {
  buildPhotonSearchUrl,
  isWithinFranceTerritoryBounds,
  matchesPhotonCountry,
  parsePhotonCoordinates,
} from "@/lib/geo/territory";
import { DEFAULT_COUNTRY_CODE, parseCountryCode, type CountryCode } from "@/lib/user-location-preference";
import { withServerRateLimit } from "@/lib/rate-limit/server";

export const runtime = "nodejs";
const ADDRESS_SUGGESTIONS_CACHE_HEADERS = {
  "Cache-Control": "private, max-age=30, stale-while-revalidate=120",
  Vary: "Accept-Language",
};
const ADDRESS_SUGGESTIONS_TIMEOUT_MS = 4_000;
const PROVIDER_RESULT_LIMIT = 8;

type ProviderResult = { available: true; items: GeoAddressSuggestion[] } | { available: false; items: [] };

type GeoplateformeCompletionResult = {
  x?: number;
  y?: number;
  country?: string;
  names?: string[];
  metropole?: boolean;
  poiType?: string[];
  kind?: string;
  fulltext?: string;
  classification?: number;
  zipcode?: string;
  city?: string;
  oldcity?: string;
};

type PhotonFeature = {
  geometry?: { coordinates?: unknown };
  properties?: {
    name?: unknown;
    street?: unknown;
    housenumber?: unknown;
    postcode?: unknown;
    city?: unknown;
    town?: unknown;
    village?: unknown;
    district?: unknown;
    state?: unknown;
    country?: unknown;
    countrycode?: unknown;
    osm_value?: unknown;
    type?: unknown;
  };
};

function parseLimit(value: string | null): number {
  const parsed = Number.parseInt(value ?? "", 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return 6;
  return Math.min(8, parsed);
}

function cleanLabelPart(value: string | undefined): string {
  return value?.trim().replace(/\s+/g, " ") ?? "";
}

function formatGeoplateformeLabel(result: GeoplateformeCompletionResult): string {
  const name = cleanLabelPart(result.names?.[0]);
  const address = cleanLabelPart(result.fulltext);
  const remainder = name && address.toLocaleLowerCase().startsWith(name.toLocaleLowerCase())
    ? address.slice(name.length).replace(/^[\s,·–-]+/, "")
    : address;
  return [name, remainder].filter(Boolean).join(", ")
    || address
    || cleanLabelPart(result.city)
    || cleanLabelPart(result.kind)
    || "Lieu sans libellé";
}

function formatGeoplateformeSubtitle(result: GeoplateformeCompletionResult): string {
  const postcode = cleanLabelPart(result.zipcode);
  const city = cleanLabelPart(result.city || result.oldcity);
  const kind = cleanLabelPart(result.kind);
  const poiType = result.poiType?.filter(Boolean).join(" · ");
  const parts = [
    postcode || city ? [postcode, city].filter(Boolean).join(" ") : "",
    kind && kind !== city ? kind : "",
    poiType && poiType !== kind ? poiType : "",
  ].filter(Boolean);
  return parts.join(" · ") || result.country || "";
}

function formatGeoplateformeImportance(result: GeoplateformeCompletionResult): number | null {
  return typeof result.classification === "number" && Number.isFinite(result.classification)
    ? 1 / Math.max(1, result.classification)
    : null;
}

function classifyAddressSuggestion(values: Array<string | undefined>): GeoAddressSuggestion["kind"] {
  const normalized = values.filter(Boolean).join(" ").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (/\b(square|squares)\b/.test(normalized)) return "square";
  if (/\b(park|parc|jardin)\b/.test(normalized)) return "park";
  if (/\b(place|plaza|piazza)\b/.test(normalized)) return "place";
  if (/\b(locality|localite|lieu dit|hamlet|neighbourhood|suburb)\b/.test(normalized)) return "locality";
  if (/\b(street|road|avenue|boulevard|quai|rue|route|chemin|impasse)\b/.test(normalized)) return "street";
  if (normalized) return "poi";
  return undefined;
}

function buildGeoplateformeCompletionUrl(query: string, limit: number, bias?: GeoAddressBias): string {
  const params = new URLSearchParams({
    text: query,
    type: "StreetAddress,PositionOfInterest",
    maximumResponses: String(Math.max(1, Math.min(PROVIDER_RESULT_LIMIT, limit))),
    terr: "METROPOLE",
  });
  if (bias) params.set("lonlat", `${bias.longitude},${bias.latitude}`);
  return `https://data.geopf.fr/geocodage/completion/?${params.toString()}`;
}

function requestHeaders(languageHeader: string): HeadersInit {
  return { Accept: "application/json", ...(languageHeader ? { "Accept-Language": languageHeader } : {}) };
}

async function loadFranceAddressSuggestions(query: string, limit: number, languageHeader: string, bias?: GeoAddressBias): Promise<ProviderResult> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), ADDRESS_SUGGESTIONS_TIMEOUT_MS);
  try {
    const response = await fetch(buildGeoplateformeCompletionUrl(query, limit, bias), {
      headers: requestHeaders(languageHeader),
      signal: controller.signal,
    });
    if (!response.ok) return { available: false, items: [] };
    const payload = await response.json() as { results?: GeoplateformeCompletionResult[] };
    if (!Array.isArray(payload.results)) return { available: false, items: [] };

    const items = payload.results.flatMap((result) => {
      if (typeof result.x !== "number" || typeof result.y !== "number"
        || !Number.isFinite(result.x) || !Number.isFinite(result.y)
        || !isWithinFranceTerritoryBounds(result.y, result.x)) return [];
      const label = formatGeoplateformeLabel(result);
      return [{
        label,
        matchName: cleanLabelPart(result.names?.[0]) || label.split(",")[0],
        kind: classifyAddressSuggestion([result.kind, ...(result.poiType ?? []), result.names?.[0]]),
        subtitle: formatGeoplateformeSubtitle(result),
        latitude: result.y,
        longitude: result.x,
        importance: formatGeoplateformeImportance(result),
      } satisfies GeoAddressSuggestion];
    });
    return { available: true, items };
  } catch {
    return { available: false, items: [] };
  } finally {
    clearTimeout(timeout);
  }
}

function asText(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function formatPhotonLabel(feature: PhotonFeature): string {
  const properties = feature.properties ?? {};
  const number = asText(properties.housenumber);
  const street = asText(properties.street);
  const numberedStreet = [number, street].filter(Boolean).join(" ");
  const name = asText(properties.name);
  const city = asText(properties.city) || asText(properties.town) || asText(properties.village);
  const primary = name && name.toLocaleLowerCase() !== street.toLocaleLowerCase()
    ? name
    : numberedStreet || street || name || city;
  const locality = [asText(properties.postcode), city].filter(Boolean).join(" ");
  const address = numberedStreet && numberedStreet.toLocaleLowerCase() !== primary.toLocaleLowerCase() ? numberedStreet : "";
  return [primary, address, locality && locality.toLowerCase() !== primary.toLowerCase() ? locality : ""]
    .filter(Boolean)
    .join(", ") || "Lieu sans libellé";
}

function formatPhotonSubtitle(feature: PhotonFeature): string {
  const properties = feature.properties ?? {};
  return [
    asText(properties.district),
    asText(properties.city) || asText(properties.town) || asText(properties.village),
    asText(properties.state),
    asText(properties.osm_value),
    asText(properties.type),
    asText(properties.country),
  ].filter(Boolean).join(" · ");
}

function getPreferredLanguage(languageHeader: string): string | undefined {
  const firstLanguage = languageHeader.split(",", 1)[0]?.trim().split(";", 1)[0]?.trim();
  const language = firstLanguage?.split("-", 1)[0]?.toLowerCase();
  return language && /^[a-z]{2,3}$/.test(language) ? language : undefined;
}

async function loadPhotonAddressSuggestions(
  query: string,
  limit: number,
  countryCode: CountryCode,
  languageHeader: string,
  bias?: GeoAddressBias,
): Promise<ProviderResult> {
  const endpoint = buildPhotonSearchUrl(query, limit, {
    countryCode,
    language: getPreferredLanguage(languageHeader),
    ...bias,
  });
  if (!endpoint) return { available: true, items: [] };

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), ADDRESS_SUGGESTIONS_TIMEOUT_MS);
  try {
    const response = await fetch(endpoint, { headers: requestHeaders(languageHeader), signal: controller.signal });
    if (!response.ok) return { available: false, items: [] };
    const payload = await response.json() as { features?: PhotonFeature[] };
    if (!Array.isArray(payload.features)) return { available: false, items: [] };
    const items = payload.features.flatMap((feature) => {
      if (!matchesPhotonCountry(feature, countryCode)) return [];
      const coordinates = parsePhotonCoordinates(feature);
      if (!coordinates) return [];
      const properties = feature.properties ?? {};
      const matchName = asText(properties.name) || asText(properties.street) || asText(properties.housenumber);
      const kind = classifyAddressSuggestion([asText(properties.osm_value), asText(properties.type), matchName]);
      return [{
        label: formatPhotonLabel(feature),
        matchName,
        kind,
        subtitle: formatPhotonSubtitle(feature),
        latitude: coordinates.latitude,
        longitude: coordinates.longitude,
        importance: null,
      } satisfies GeoAddressSuggestion];
    });
    return { available: true, items };
  } catch {
    return { available: false, items: [] };
  } finally {
    clearTimeout(timeout);
  }
}

function jsonResponse(query: string, status: "ok" | "unavailable", items: GeoAddressSuggestion[]) {
  return NextResponse.json({ status, query, items }, {
    // Justification no-store: failed geocoding responses contain a user-entered address query and may be transient.
    headers: status === "ok" ? ADDRESS_SUGGESTIONS_CACHE_HEADERS : { "Cache-Control": "no-store" },
  });
}

export async function GET(request: Request) {
  return withServerRateLimit(request, { limit: 60, window: 60 }, async () => {
    const url = new URL(request.url);
    const query = url.searchParams.get("q")?.trim() ?? "";
    const limit = parseLimit(url.searchParams.get("limit"));
    const countryCode = parseCountryCode(url.searchParams.get("country")) ?? DEFAULT_COUNTRY_CODE;
    const latitudeValue = url.searchParams.get("lat");
    const longitudeValue = url.searchParams.get("lon");
    const rawLatitude = Number(latitudeValue);
    const rawLongitude = Number(longitudeValue);
    const bias = latitudeValue !== null && longitudeValue !== null
      && Number.isFinite(rawLatitude) && Number.isFinite(rawLongitude)
      && rawLatitude >= -90 && rawLatitude <= 90 && rawLongitude >= -180 && rawLongitude <= 180
      ? { latitude: Math.round(rawLatitude * 1000) / 1000, longitude: Math.round(rawLongitude * 1000) / 1000 }
      : undefined;
    if (query.length < 3) return jsonResponse(query, "ok", []);

    const languageHeader = request.headers.get("accept-language") ?? "";
    const [franceResult, photonResult] = await Promise.all([
      countryCode === DEFAULT_COUNTRY_CODE
        ? loadFranceAddressSuggestions(query, PROVIDER_RESULT_LIMIT, languageHeader, bias)
        : Promise.resolve(null),
      loadPhotonAddressSuggestions(query, PROVIDER_RESULT_LIMIT, countryCode, languageHeader, bias),
    ]);
    const items = mergeGeoAddressSuggestions([], [...photonResult.items, ...(franceResult?.items ?? [])], limit, query, bias);
    if (!franceResult?.available && !photonResult.available) return jsonResponse(query, "unavailable", []);
    return jsonResponse(query, "ok", items);
  });
}
