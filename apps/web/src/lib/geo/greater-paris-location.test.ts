import { describe, expect, it } from "vitest";
import {
  buildCompactSelectionFromSuggestion,
  buildCountrySelection,
  buildSelectionFromSuggestion,
  filterSuggestionsForLevel,
  normalizeTerritorySearchText,
  parseSelectedArrondissementCity,
} from "./greater-paris-location";

const suggestion = {
  label: "Paris 11e, 75011 Paris",
  subtitle: "Paris 11e · Paris",
  latitude: 48.86,
  longitude: 2.38,
  importance: null,
};

const parisArrondissement = {
  ...suggestion,
  label: "Paris 11e arrondissement",
  subtitle: "Arrondissement municipal · Code INSEE 75111 · Département Paris (75)",
  kind: "arrondissement" as const,
  administrativeLevel: "arrondissement" as const,
  administrativeSource: "geo.api.gouv.fr/communes" as const,
  administrativeCode: "75111",
  departmentCode: "75",
  departmentName: "Paris",
  postalCodes: ["75011"],
  arrondissementCity: "Paris" as const,
};

function commune(label: string, administrativeCode: string, postalCode: string, departmentCode = "77", departmentName = "Seine-et-Marne") {
  return {
    ...suggestion,
    label,
    subtitle: `Commune · Code INSEE ${administrativeCode} · Code postal ${postalCode} · Département ${departmentName} (${departmentCode})`,
    kind: "commune" as const,
    administrativeLevel: "commune" as const,
    administrativeSource: "geo.api.gouv.fr/communes" as const,
    administrativeCode,
    departmentCode,
    departmentName,
    postalCodes: [postalCode],
  };
}

describe("greater-paris-location", () => {
  it("normalizes search text and validates arrondissement cities", () => {
    expect(normalizeTerritorySearchText(" Évry-Courcouronnes ")).toBe(
      "evry-courcouronnes",
    );
    expect(parseSelectedArrondissementCity("Lyon")).toBe("Lyon");
    expect(parseSelectedArrondissementCity("Bordeaux")).toBeNull();
  });

  it("builds the canonical country selection", () => {
    expect(buildCountrySelection()).toEqual({
      country: "FR",
      level: "country",
      label: "France",
      subtitle: "Territoire national",
      arrondissement: null,
      arrondissementCity: null,
    });
  });

  it("requires source-qualified administrative metadata at selection", () => {
    expect(buildSelectionFromSuggestion("commune", suggestion, "", null)).toBeNull();
    expect(buildCompactSelectionFromSuggestion(suggestion)).toBeNull();
    expect(buildCompactSelectionFromSuggestion({ ...commune("Montévrain", "77307", "77144"), administrativeSource: undefined })).toBeNull();
    expect(buildCompactSelectionFromSuggestion(parisArrondissement)).toMatchObject({
      level: "arrondissement",
      label: "Paris 11e arrondissement",
      arrondissement: 11,
      arrondissementCity: "Paris",
      administrativeCode: "75111",
    });
  });

  it("keeps Montévrain and Chalifert distinct when they share postal code 77144", () => {
    const montévrain = commune("Montévrain", "77307", "77144");
    const chalifert = commune("Chalifert", "77075", "77144");
    const selected = filterSuggestionsForLevel([montévrain, chalifert], "commune");
    expect(selected.map((item) => item.administrativeCode)).toEqual(["77307", "77075"]);
    expect(selected.map((item) => item.postalCodes?.[0])).toEqual(["77144", "77144"]);
    expect(selected.map((item) => buildCompactSelectionFromSuggestion(item)?.label)).toEqual(["Montévrain", "Chalifert"]);
  });

  it("deduplicates by administrative identity, never just by postal code or display name", () => {
    const first = commune("Saint-Denis", "93066", "93200", "93", "Seine-Saint-Denis");
    const sameCodeAlternateLabel = { ...first, label: "Saint Denis, Seine-Saint-Denis" };
    const homonym = commune("Saint-Denis", "97411", "97400", "974", "La Réunion");
    expect(filterSuggestionsForLevel([first, sameCodeAlternateLabel, homonym], "commune")).toEqual([first, homonym]);
  });

  it("rejects POIs, streets, incomplete metadata, and mismatched administrative levels", () => {
    const poi = { ...commune("Montévrain", "77307", "77144"), kind: "poi" as const };
    const placeWithCopiedTerritoryMetadata = { ...commune("Église Saint-Jean, Montévrain", "77307", "77144"), kind: "poi" as const };
    const noDepartment = { ...commune("Montévrain", "77307", "77144"), departmentName: "" };
    const wrongLevel = { ...parisArrondissement, administrativeLevel: "commune" as const };
    const street = { ...suggestion, kind: "street" as const, label: "Rue de Montévrain" };
    expect(filterSuggestionsForLevel([poi, placeWithCopiedTerritoryMetadata, noDepartment, wrongLevel, street], "commune")).toEqual([]);
    expect(buildCompactSelectionFromSuggestion(poi)).toBeNull();
    expect(buildCompactSelectionFromSuggestion(placeWithCopiedTerritoryMetadata)).toBeNull();
  });

  it("keeps the selected foreign country on a generic territory suggestion", () => {
    expect(
      buildSelectionFromSuggestion("province", {
        ...suggestion,
        label: "Québec, Canada",
        subtitle: "Québec · Canada",
      }, "", null, "CA"),
    ).toMatchObject({
      country: "CA",
      level: "province",
      label: "Québec, Canada",
      arrondissement: null,
      arrondissementCity: null,
    });
    expect(buildCountrySelection("BE")).toMatchObject({ country: "BE", level: "country" });
  });

  it("prioritizes arrondissement suggestions without changing other levels", () => {
    const regular = commune("Paris", "75056", "75000", "75", "Paris");
    const filtered = filterSuggestionsForLevel([regular, parisArrondissement], "arrondissement");
    expect(filtered).toEqual([parisArrondissement]);
    expect(filterSuggestionsForLevel([regular, parisArrondissement], "commune", true)).toEqual([regular, parisArrondissement]);
  });
});
