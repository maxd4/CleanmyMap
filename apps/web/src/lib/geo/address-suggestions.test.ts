import { describe, expect, it } from "vitest";
import { getLocalGeoAddressSuggestions, isGeoAddressSuggestion, mergeGeoAddressSuggestions } from "./address-suggestions";

const suggestion = (label: string, matchName: string, latitude: number, importance: number | null = null, longitude = 2.35) => ({
  label,
  matchName,
  subtitle: "Paris · parc",
  latitude,
  longitude,
  importance,
});

describe("geographic address suggestions", () => {
  it("validates typed administrative suggestions without changing generic address validity", () => {
    expect(isGeoAddressSuggestion({
      ...suggestion("Montévrain", "Montévrain", 48.87),
      kind: "commune",
      administrativeLevel: "commune",
      administrativeSource: "geo.api.gouv.fr/communes",
      administrativeCode: "77307",
      departmentCode: "77",
      departmentName: "Seine-et-Marne",
      postalCodes: ["77144"],
    })).toBe(true);
    expect(isGeoAddressSuggestion({
      ...suggestion("Montévrain", "Montévrain", 48.87),
      kind: "commune",
      administrativeLevel: "commune",
      administrativeSource: "user-supplied",
      administrativeCode: "77307",
      departmentCode: "77",
      departmentName: "Seine-et-Marne",
    })).toBe(false);
    expect(isGeoAddressSuggestion(suggestion("Rue de Rivoli", "Rue de Rivoli", 48.85))).toBe(true);
  });

  it("does not return hard-coded address fixtures", () => {
    expect(getLocalGeoAddressSuggestions("Rivoli", 6)).toEqual([]);
  });

  it("ranks a named place above a higher-importance address and tolerates a minor typo", () => {
    const results = mergeGeoAddressSuggestions([], [
      suggestion("12 Rue du Champ de Mars, 75007 Paris", "12 Rue du Champ de Mars", 48.856, 1),
      suggestion("Champ de Mars, 75007 Paris", "Champ de Mars", 48.8561, null),
    ], 6, "champs de mars");

    expect(results[0]?.matchName).toBe("Champ de Mars");
  });

  it("tolerates a one-letter transposition in a place name", () => {
    const results = mergeGeoAddressSuggestions([], [
      suggestion("Champ de Mars, Paris", "Champ de Mars", 48.8561),
      suggestion("Parc du Champ", "Parc du Champ", 45.76),
    ], 6, "Champ de Mras");

    expect(results[0]?.matchName).toBe("Champ de Mars");
  });

  it("ranks an exact place name with postcode and city above similarly named streets", () => {
    const results = mergeGeoAddressSuggestions([], [
      suggestion("Rue Jacques Rueff, 56000 Vannes", "Rue Jacques Rueff", 47.667793),
      { ...suggestion("Place Jacques Rueff, 75007 Paris", "Place Jacques Rueff", 48.8558413, null, 2.298048), kind: "place" },
    ], 6, "Placé Jacques Rueff, 75007 Paris");

    expect(results[0]).toMatchObject({
      label: "Place Jacques Rueff, 75007 Paris",
      latitude: 48.8558413,
      longitude: 2.298048,
      kind: "place",
    });
  });

  it("drops provider candidates that do not meaningfully match the requested place", () => {
    const results = mergeGeoAddressSuggestions([], [
      suggestion("Paris, France", "Paris", 48.8566),
      suggestion("Rue Jacques Rueff, Vannes", "Rue Jacques Rueff", 47.667793),
    ], 6, "Place Jacques Rueff, 75007 Paris");

    expect(results).toEqual([]);
  });

  it("deduplicates nearby provider copies while keeping the same-named place elsewhere", () => {
    const results = mergeGeoAddressSuggestions([], [
      suggestion("Jardin du Luxembourg", "Jardin du Luxembourg", 48.8462),
      suggestion("Le Jardin du Luxembourg", "Jardin du Luxembourg", 48.84621),
      suggestion("Jardin du Luxembourg", "Jardin du Luxembourg", 49.8462),
    ], 6, "jardin du Luxembourg");

    expect(results).toHaveLength(2);
    expect(results.map((item) => item.latitude)).toEqual([48.8462, 49.8462]);
  });

  it("uses proximity as a secondary ranking signal without dropping distant text matches", () => {
    const results = mergeGeoAddressSuggestions([], [
      suggestion("Sorbonne, Paris", "Sorbonne", 48.8489),
      suggestion("Sorbonne, Lyon", "Sorbonne", 45.764),
    ], 6, "Sorbonne", { latitude: 48.849, longitude: 2.344 });

    expect(results).toHaveLength(2);
    expect(results[0]?.latitude).toBe(48.8489);
    expect(results[1]?.latitude).toBe(45.764);
  });
});
