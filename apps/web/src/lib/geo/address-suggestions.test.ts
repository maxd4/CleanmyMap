import { describe, expect, it } from "vitest";
import { getLocalGeoAddressSuggestions, mergeGeoAddressSuggestions } from "./address-suggestions";

const suggestion = (label: string, matchName: string, latitude: number, importance: number | null = null) => ({
  label,
  matchName,
  subtitle: "Paris · parc",
  latitude,
  longitude: 2.35,
  importance,
});

describe("geographic address suggestions", () => {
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
