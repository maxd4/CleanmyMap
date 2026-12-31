import {
  extractArrondissementFromLabel,
  getArrondissementCityCount,
  getArrondissementMunicipalLabel,
  inferArrondissementCityFromLabel,
  parseTerritoryArrondissement,
  type ArrondissementCity,
  type ParisArrondissement,
} from "@/lib/geo/paris-arrondissements";
import type { GeoAddressSuggestion } from "@/lib/geo/address-suggestions";
import {
  DEFAULT_COUNTRY_CODE,
  type CountryCode,
  type TerritoryLocationLevel,
  type TerritoryLocationSelection,
} from "@/lib/user-location-preference";

export function normalizeTerritorySearchText(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export function buildCountrySelection(country: CountryCode = DEFAULT_COUNTRY_CODE): TerritoryLocationSelection {
  return {
    country,
    level: "country",
    label: country === DEFAULT_COUNTRY_CODE ? "France" : country,
    subtitle: country === DEFAULT_COUNTRY_CODE ? "Territoire national" : "National territory",
    arrondissement: null,
    arrondissementCity: null,
  };
}

export function parseSelectedArrondissementCity(
  value: unknown,
): ArrondissementCity | null {
  return value === "Paris" || value === "Lyon" || value === "Marseille"
    ? value
    : null;
}

export function buildSelectionFromSuggestion(
  level: TerritoryLocationLevel,
  suggestion: GeoAddressSuggestion,
  arrondissementValue: string,
  arrondissementCity: ArrondissementCity | null,
  country: CountryCode = DEFAULT_COUNTRY_CODE,
): TerritoryLocationSelection | null {
  if (level === "commune" || level === "arrondissement") {
    return buildAdministrativeSelection(suggestion, level, country);
  }
  const parsedFromLabel = extractArrondissementFromLabel(suggestion.label);
  const parsedFromDraft = extractArrondissementFromLabel(arrondissementValue);
  const arrondissement =
    parseTerritoryArrondissement(parsedFromLabel) ??
    parseTerritoryArrondissement(parsedFromDraft) ??
    null;
  const inferredCity =
    inferArrondissementCityFromLabel(suggestion.label) ??
    inferArrondissementCityFromLabel(suggestion.subtitle) ??
    arrondissementCity;

  return {
    country,
    level,
    label: suggestion.label,
    subtitle: suggestion.subtitle || null,
    arrondissement,
    arrondissementCity: inferredCity,
  };
}

function parseAdministrativeArrondissementNumber(value: string): ParisArrondissement | null {
  const match = value.match(/\b(?:Paris|Lyon|Marseille)\s+(1er|\d{1,2})(?:e|ème|eme)?\s+arrondissement\b/i);
  if (!match) return null;
  return parseTerritoryArrondissement(match[1].match(/\d+/)?.[0]) as ParisArrondissement | null;
}

function hasExpectedMunicipalArrondissementCode(
  city: ArrondissementCity,
  number: ParisArrondissement,
  code: string,
): boolean {
  const expectedCode = city === "Paris"
    ? `751${String(number).padStart(2, "0")}`
    : city === "Lyon"
      ? `6938${number}`
      : `132${String(number).padStart(2, "0")}`;
  return code === expectedCode;
}

function hasMatchingDepartmentPrefix(code: string, departmentCode: string): boolean {
  return code.startsWith(departmentCode);
}

function hasTrustedAdministrativeSource(suggestion: GeoAddressSuggestion): boolean {
  return Boolean(suggestion.administrativeLevel)
    && suggestion.administrativeSource === "geo.api.gouv.fr/communes"
    && suggestion.kind === suggestion.administrativeLevel
    && Boolean(suggestion.label.trim());
}

function hasValidAdministrativeCodes(suggestion: GeoAddressSuggestion): boolean {
  const code = suggestion.administrativeCode?.trim() ?? "";
  const departmentCode = suggestion.departmentCode?.trim() ?? "";
  return /^\d{5}$|^2[AB]\d{3}$/.test(code)
    && /^(?:\d{2,3}|2[AB])$/.test(departmentCode)
    && Boolean(suggestion.departmentName?.trim())
    && hasMatchingDepartmentPrefix(code, departmentCode)
}

function hasQualifiedAdministrativeIdentity(
  suggestion: GeoAddressSuggestion,
  requestedLevel: TerritoryLocationLevel | "any",
  country: CountryCode,
): boolean {
  return country === DEFAULT_COUNTRY_CODE
    && hasTrustedAdministrativeSource(suggestion)
    && hasValidAdministrativeCodes(suggestion)
    && (requestedLevel === "any" || requestedLevel === suggestion.administrativeLevel);
}

function buildAdministrativeSelection(
  suggestion: GeoAddressSuggestion,
  requestedLevel: TerritoryLocationLevel | "any",
  country: CountryCode,
): TerritoryLocationSelection | null {
  const level = suggestion.administrativeLevel;
  const code = suggestion.administrativeCode?.trim() ?? "";
  const departmentCode = suggestion.departmentCode?.trim() ?? "";
  const departmentName = suggestion.departmentName?.trim() ?? "";
  if (!hasQualifiedAdministrativeIdentity(suggestion, requestedLevel, country) || !level) return null;

  const postalCode = suggestion.postalCodes?.find((value) => /^\d{5}$/.test(value));
  if (level === "commune") {
    return {
      country,
      level,
      label: suggestion.label.trim(),
      subtitle: ["Commune", `Code INSEE ${code}`, postalCode ? `Code postal ${postalCode}` : "", `Département ${departmentName} (${departmentCode})`]
        .filter(Boolean).join(" · "),
      arrondissement: null,
      arrondissementCity: null,
      administrativeCode: code,
    };
  }

  const city = suggestion.arrondissementCity ?? null;
  const number = parseAdministrativeArrondissementNumber(suggestion.label);
  const expectedDepartment = city === "Paris" ? "75" : city === "Lyon" ? "69" : city === "Marseille" ? "13" : "";
  if (!city || !number || number > getArrondissementCityCount(city)
    || departmentCode !== expectedDepartment || !hasExpectedMunicipalArrondissementCode(city, number, code)) return null;
  return {
    country,
    level,
    label: getArrondissementMunicipalLabel(city, number),
    subtitle: ["Arrondissement municipal", `Code INSEE ${code}`, postalCode ? `Code postal ${postalCode}` : "", `Département ${departmentName} (${departmentCode})`]
      .filter(Boolean).join(" · "),
    arrondissement: number,
    arrondissementCity: city,
    administrativeCode: code,
  };
}

export function buildCompactSelectionFromSuggestion(
  suggestion: GeoAddressSuggestion,
  country: CountryCode = DEFAULT_COUNTRY_CODE,
): TerritoryLocationSelection | null {
  return buildAdministrativeSelection(suggestion, "any", country);
}

export function filterSuggestionsForLevel(
  items: GeoAddressSuggestion[],
  level: TerritoryLocationLevel,
  allowArrondissementsForCommune = false,
): GeoAddressSuggestion[] {
  const acceptedLevel = level === "commune" ? "commune" : level === "arrondissement" ? "arrondissement" : null;
  if (!acceptedLevel) return items;
  const seenCodes = new Set<string>();
  return items.filter((item) => {
    const selection = buildAdministrativeSelection(item, "any", DEFAULT_COUNTRY_CODE);
    if (!selection || (selection.level !== acceptedLevel
      && !(allowArrondissementsForCommune && acceptedLevel === "commune" && selection.level === "arrondissement"))) return false;
    const identity = `${selection.level}:${selection.administrativeCode}`;
    if (seenCodes.has(identity)) return false;
    seenCodes.add(identity);
    return true;
  });
}
