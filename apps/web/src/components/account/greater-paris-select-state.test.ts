import { describe, expect, it, vi } from "vitest";
import type { GeoAddressSuggestion } from "@/lib/geo/address-suggestions";
import type { TerritorySelectionState } from "./greater-paris-select-state";
import { selectTerritorySuggestion } from "./greater-paris-select-state";

const montévrain: GeoAddressSuggestion = {
  label: "Montévrain",
  subtitle: "Commune · Code INSEE 77307 · Code postal 77144 · Département Seine-et-Marne (77)",
  latitude: 48.87,
  longitude: 2.76,
  importance: null,
  kind: "commune",
  administrativeLevel: "commune",
  administrativeSource: "geo.api.gouv.fr/communes",
  administrativeCode: "77307",
  departmentCode: "77",
  departmentName: "Seine-et-Marne",
  postalCodes: ["77144"],
};

const unqualifiedPoi: GeoAddressSuggestion = {
  ...montévrain,
  label: "Église Saint-Jean, Montévrain",
  kind: "poi",
  administrativeLevel: undefined,
  administrativeCode: undefined,
};

function selectionState(compact: boolean): TerritorySelectionState {
  return {
    compact,
    selectedLevel: "commune",
    selectedCountry: "FR",
    setSelectedLevel: vi.fn(),
    setSelectedCountry: vi.fn(),
    setCountryDraft: vi.fn(),
    setSearchQuery: vi.fn(),
    setArrondissementValue: vi.fn(),
    setIsSearchOpen: vi.fn(),
    setArrondissementCity: vi.fn(),
    onChange: vi.fn(),
    commitSelection: vi.fn(),
  };
}

describe("selectTerritorySuggestion", () => {
  it("does not mutate or close the compact selector for a POI", () => {
    const state = selectionState(true);

    selectTerritorySuggestion(state, unqualifiedPoi, "", "Paris");

    expect(state.commitSelection).not.toHaveBeenCalled();
    expect(state.onChange).not.toHaveBeenCalled();
    expect(state.setIsSearchOpen).not.toHaveBeenCalled();
  });

  it("commits a qualified compact commune with its reliable territory code", () => {
    const state = selectionState(true);

    selectTerritorySuggestion(state, montévrain, "", "Paris");

    expect(state.commitSelection).toHaveBeenCalledWith(expect.objectContaining({
      country: "FR",
      level: "commune",
      label: "Montévrain",
      administrativeCode: "77307",
    }));
    expect(state.setIsSearchOpen).toHaveBeenCalledWith(false);
  });

  it("accepts a source-qualified commune at the explicit commune level", () => {
    const state = { ...selectionState(false), selectedLevel: "commune" as const };

    selectTerritorySuggestion(state, montévrain, "", "Paris");

    expect(state.commitSelection).toHaveBeenCalledWith(expect.objectContaining({
      level: "commune",
      administrativeCode: "77307",
    }));
  });
});
