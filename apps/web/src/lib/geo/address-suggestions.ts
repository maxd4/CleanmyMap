export type GeoAddressSuggestion = {
  label: string;
  subtitle: string;
  latitude: number;
  longitude: number;
  importance: number | null;
  matchName?: string;
  kind?: "place" | "square" | "park" | "street" | "locality" | "poi" | "commune" | "arrondissement";
  /** Set only when an administrative source identifies a French municipality. */
  administrativeLevel?: "commune" | "arrondissement";
  /** Provenance required before a suggestion can become a persisted territory selection. */
  administrativeSource?: "geo.api.gouv.fr/communes";
  administrativeCode?: string;
  departmentCode?: string;
  departmentName?: string;
  postalCodes?: string[];
  arrondissementCity?: "Paris" | "Lyon" | "Marseille";
};

const GEO_ADDRESS_SUGGESTION_KINDS = new Set<NonNullable<GeoAddressSuggestion["kind"]>>([
  "place",
  "square",
  "park",
  "street",
  "locality",
  "poi",
  "commune",
  "arrondissement",
]);

export function isGeoAddressSuggestion(value: unknown): value is GeoAddressSuggestion {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const candidate = value as Partial<GeoAddressSuggestion>;
  if (!hasSuggestionText(candidate)) return false;
  if (typeof candidate.latitude !== "number" || !Number.isFinite(candidate.latitude)
    || candidate.latitude < -90 || candidate.latitude > 90) return false;
  if (typeof candidate.longitude !== "number" || !Number.isFinite(candidate.longitude)
    || candidate.longitude < -180 || candidate.longitude > 180) return false;
  return hasValidSuggestionMetadata(candidate);
}

function hasSuggestionText(candidate: Partial<GeoAddressSuggestion>): boolean {
  if (typeof candidate.label !== "string") return false;
  if (typeof candidate.subtitle !== "string") return false;
  return true;
}

function hasValidSuggestionMetadata(candidate: Partial<GeoAddressSuggestion>): boolean {
  if (candidate.importance !== null
    && (typeof candidate.importance !== "number" || !Number.isFinite(candidate.importance))) return false;
  if (!hasValidAdministrativeTypeMetadata(candidate) || !hasValidOptionalAddressMetadata(candidate)) return false;
  return candidate.arrondissementCity === undefined
    || candidate.arrondissementCity === "Paris"
    || candidate.arrondissementCity === "Lyon"
    || candidate.arrondissementCity === "Marseille";
}

function hasValidOptionalAddressMetadata(candidate: Partial<GeoAddressSuggestion>): boolean {
  if (candidate.matchName !== undefined && typeof candidate.matchName !== "string") return false;
  if (candidate.kind !== undefined && !GEO_ADDRESS_SUGGESTION_KINDS.has(candidate.kind)) return false;
  if (candidate.administrativeCode !== undefined && typeof candidate.administrativeCode !== "string") return false;
  if (candidate.departmentCode !== undefined && typeof candidate.departmentCode !== "string") return false;
  if (candidate.departmentName !== undefined && typeof candidate.departmentName !== "string") return false;
  if (candidate.postalCodes !== undefined
    && (!Array.isArray(candidate.postalCodes) || candidate.postalCodes.some((code) => typeof code !== "string"))) return false;
  return true;
}

function hasValidAdministrativeTypeMetadata(candidate: Partial<GeoAddressSuggestion>): boolean {
  const validLevel = candidate.administrativeLevel === undefined
    || candidate.administrativeLevel === "commune"
    || candidate.administrativeLevel === "arrondissement";
  const validSource = candidate.administrativeSource === undefined
    || candidate.administrativeSource === "geo.api.gouv.fr/communes";
  return validLevel && validSource;
}

function normalizeSearchText(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function editDistanceAtMostOne(left: string, right: string): boolean {
  if (Math.abs(left.length - right.length) > 1) return false;
  if (left.length === right.length) {
    let firstDifference = -1;
    for (let index = 0; index < left.length; index += 1) {
      if (left[index] !== right[index]) {
        if (firstDifference < 0) firstDifference = index;
        else if (index === firstDifference + 1
          && left[firstDifference] === right[index]
          && left[index] === right[firstDifference]
          && left.slice(index + 1) === right.slice(index + 1)) return true;
        else return false;
      }
    }
    return true;
  }
  let leftIndex = 0;
  let rightIndex = 0;
  let differences = 0;
  while (leftIndex < left.length && rightIndex < right.length) {
    if (left[leftIndex] === right[rightIndex]) {
      leftIndex += 1;
      rightIndex += 1;
      continue;
    }
    differences += 1;
    if (differences > 1) return false;
    if (left.length > right.length) leftIndex += 1;
    else if (right.length > left.length) rightIndex += 1;
    else { leftIndex += 1; rightIndex += 1; }
  }
  if (leftIndex < left.length || rightIndex < right.length) differences += 1;
  return differences <= 1;
}

function nameMatchScore(query: string, suggestion: GeoAddressSuggestion): number {
  const normalizedQuery = normalizeSearchText(query);
  const normalizedName = normalizeSearchText(suggestion.matchName ?? "");
  const normalizedLabel = normalizeSearchText(suggestion.label);
  if (!normalizedQuery) return 0;
  const exactScore = exactNameMatchScore(normalizedQuery, normalizedName, normalizedLabel);
  if (exactScore > 0) return exactScore;
  return tokenNameMatchScore(normalizedQuery, normalizedName, normalizedLabel);
}

function exactNameMatchScore(query: string, name: string, label: string): number {
  if (name === query) return 1000;
  if (name.startsWith(query)) return 900;
  if (name.includes(query)) return 800;
  if (label === query) return 980;
  if (label.startsWith(`${query} `)) return 940;
  if (name && query.startsWith(`${name} `)) return 920;
  if (label.includes(name) && name.length >= 5) {
    const remainingQuery = query.replace(name, " ").trim();
    if (!remainingQuery || label.includes(remainingQuery)) return 850;
  }
  return 0;
}

function tokenNameMatchScore(normalizedQuery: string, normalizedName: string, normalizedLabel: string): number {
  const queryTokens = normalizedQuery.split(" ").filter(Boolean);
  const nameTokens = normalizedName.split(" ").filter(Boolean);
  const matchedNameTokens = queryTokens.filter((queryToken) => nameTokens.some((nameToken) =>
    queryToken === nameToken || (queryToken.length >= 5 && editDistanceAtMostOne(queryToken, nameToken)),
  )).length;
  const labelTokens = new Set(normalizedLabel.split(" "));
  const matchedLabelTokens = queryTokens.filter((token) => labelTokens.has(token)).length;
  const tokenCoverage = queryTokens.length ? matchedNameTokens / queryTokens.length : 0;
  const labelCoverage = queryTokens.length ? matchedLabelTokens / queryTokens.length : 0;
  if (tokenCoverage < 0.5 && labelCoverage < 0.75) return 0;
  const addressNumberPenalty = /^\d+\s/.test(normalizedLabel) ? 250 : 0;
  return Math.round(tokenCoverage * 600 + labelCoverage * 200 - addressNumberPenalty);
}

function distanceMeters(left: GeoAddressSuggestion, right: GeoAddressSuggestion): number {
  const radians = (degrees: number) => degrees * Math.PI / 180;
  const latitudeDelta = radians(right.latitude - left.latitude);
  const longitudeDelta = radians(right.longitude - left.longitude);
  const a = Math.sin(latitudeDelta / 2) ** 2
    + Math.cos(radians(left.latitude)) * Math.cos(radians(right.latitude)) * Math.sin(longitudeDelta / 2) ** 2;
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export type GeoAddressBias = { latitude: number; longitude: number };

function proximityScore(suggestion: GeoAddressSuggestion, bias?: GeoAddressBias): number {
  if (!bias) return 0;
  const distance = distanceMeters(suggestion, { ...suggestion, ...bias });
  // Proximity is a tie-breaker that can improve locality without filtering out
  // a textually strong result at any distance.
  return 120 / (1 + distance / 4_000);
}

function isDuplicate(left: GeoAddressSuggestion, right: GeoAddressSuggestion): boolean {
  if (left.administrativeLevel || right.administrativeLevel) {
    return left.administrativeLevel === right.administrativeLevel
      && Boolean(left.administrativeCode)
      && left.administrativeCode === right.administrativeCode;
  }
  const sameLabel = normalizeSearchText(left.label) === normalizeSearchText(right.label);
  const sameName = Boolean(left.matchName && right.matchName)
    && normalizeSearchText(left.matchName ?? "") === normalizeSearchText(right.matchName ?? "");
  return (sameLabel || sameName) && distanceMeters(left, right) <= 120;
}

export function getLocalGeoAddressSuggestions(_query: string, _limit: number): GeoAddressSuggestion[] {
  void _query;
  void _limit;
  return [];
}

export function mergeGeoAddressSuggestions(
  localSuggestions: GeoAddressSuggestion[],
  remoteSuggestions: GeoAddressSuggestion[],
  limit: number,
  query?: string,
  bias?: GeoAddressBias,
): GeoAddressSuggestion[] {
  let candidates = [...localSuggestions, ...remoteSuggestions];
  if (query) {
    const isSpecificAddressQuery = normalizeSearchText(query).split(" ").filter(Boolean).length >= 4;
    if (isSpecificAddressQuery) {
      candidates = candidates.filter((candidate) => nameMatchScore(query, candidate) > 0);
    }
    candidates.sort((left, right) => {
      return nameMatchScore(query, right) + proximityScore(right, bias)
        - nameMatchScore(query, left) - proximityScore(left, bias);
    });
  }

  const merged: GeoAddressSuggestion[] = [];
  for (const suggestion of candidates) {
    if (merged.some((existing) => isDuplicate(existing, suggestion))) continue;
    merged.push(suggestion);
    if (merged.length >= Math.max(1, Math.min(8, Math.trunc(limit) || 1))) break;
  }
  return merged;
}
