import { useEffect, type SetStateAction } from "react";
import type { GeoAddressSuggestion } from "@/lib/geo/address-suggestions";
import {
  buildCompactSelectionFromSuggestion,
  buildCountrySelection,
  buildSelectionFromSuggestion,
  parseSelectedArrondissementCity,
} from "@/lib/geo/greater-paris-location";
import { inferArrondissementCityFromLabel, type ArrondissementCity } from "@/lib/geo/paris-arrondissements";
import { DEFAULT_COUNTRY_CODE, parseCountryCode, type CountryCode, type TerritoryLocationLevel, type TerritoryLocationSelection } from "@/lib/user-location-preference";

export type TerritorySelectionState = {
  compact: boolean;
  selectedLevel: TerritoryLocationLevel;
  selectedCountry: CountryCode;
  setSelectedLevel: (value: TerritoryLocationLevel) => void;
  setSelectedCountry: (value: CountryCode) => void;
  setCountryDraft: (value: string) => void;
  setSearchQuery: (value: string) => void;
  setArrondissementValue: (value: string) => void;
  setIsSearchOpen: (value: boolean) => void;
  setArrondissementCity: (value: SetStateAction<ArrondissementCity>) => void;
  onChange: (value: TerritoryLocationSelection | null) => void;
  commitSelection: (value: TerritoryLocationSelection | null) => void;
};

export function resolveTerritoryInitialValues(value: TerritoryLocationSelection | null, compact: boolean) {
  return {
    selectedLevel: compact ? "commune" as const : value?.level ?? "commune" as const,
    selectedCountry: parseCountryCode(value?.country) ?? DEFAULT_COUNTRY_CODE,
    searchQuery: value?.label ?? "",
    arrondissementCity: parseSelectedArrondissementCity(value?.arrondissementCity) ?? inferArrondissementCityFromLabel(value?.label ?? "") ?? "Paris" as const,
    arrondissementValue: value?.arrondissement ? String(value.arrondissement) : "",
  };
}

export function commitTerritorySelection(nextSelection: TerritoryLocationSelection | null, { compact, onChange, setSelectedLevel, setSearchQuery, setArrondissementCity, setArrondissementValue }: Pick<TerritorySelectionState, "compact" | "onChange" | "setSelectedLevel" | "setSearchQuery" | "setArrondissementCity" | "setArrondissementValue">) {
  onChange(nextSelection);
  if (nextSelection) {
    setSelectedLevel(compact ? "commune" : nextSelection.level);
    setSearchQuery(nextSelection.label);
    setArrondissementCity(parseSelectedArrondissementCity(nextSelection.arrondissementCity) ?? inferArrondissementCityFromLabel(nextSelection.label) ?? "Paris");
    setArrondissementValue(nextSelection.arrondissement ? String(nextSelection.arrondissement) : "");
  }
}

export function changeTerritoryLevel(state: TerritorySelectionState, nextLevel: TerritoryLocationLevel) {
  state.setSelectedLevel(nextLevel);
  state.setSearchQuery("");
  state.setArrondissementValue("");
  state.setIsSearchOpen(false);
  if (nextLevel === "country") {
    state.commitSelection(buildCountrySelection(state.selectedCountry));
    return;
  }
  if (nextLevel === "arrondissement") state.setArrondissementCity((current) => current ?? "Paris");
  state.onChange(null);
}

export function changeTerritoryCountry(state: TerritorySelectionState, draft: string) {
  state.setCountryDraft(draft);
  const parsedCountry = parseCountryCode(draft);
  if (!parsedCountry) return;
  state.setSelectedCountry(parsedCountry);
  state.setSearchQuery("");
  state.setIsSearchOpen(false);
  if (state.selectedLevel === "country") state.commitSelection(buildCountrySelection(parsedCountry));
  else state.onChange(null);
}

export function selectTerritorySuggestion(state: TerritorySelectionState, suggestion: GeoAddressSuggestion, arrondissementValue: string, arrondissementCity: ArrondissementCity) {
  const nextSelection = state.compact
    ? buildCompactSelectionFromSuggestion(suggestion, state.selectedCountry)
    : buildSelectionFromSuggestion(state.selectedLevel, suggestion, arrondissementValue, arrondissementCity, state.selectedCountry);
  if (!nextSelection) return;
  state.commitSelection(nextSelection);
  state.setIsSearchOpen(false);
}

export function useSynchronizeTerritorySelection({ value, compact, setSelectedLevel, setSelectedCountry, setCountryDraft, setSearchQuery, setArrondissementCity, setArrondissementValue }: Pick<TerritorySelectionState, "compact" | "setSelectedLevel" | "setSelectedCountry" | "setCountryDraft" | "setSearchQuery" | "setArrondissementCity" | "setArrondissementValue"> & { value: TerritoryLocationSelection | null }) {
  useEffect(() => {
    if (!value) return;
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      setSelectedLevel(compact ? "commune" : value.level);
      const nextCountry = parseCountryCode(value.country) ?? DEFAULT_COUNTRY_CODE;
      setSelectedCountry(nextCountry);
      setCountryDraft(nextCountry);
      setSearchQuery(value.label);
      setArrondissementCity(parseSelectedArrondissementCity(value.arrondissementCity) ?? inferArrondissementCityFromLabel(value.label) ?? "Paris");
      setArrondissementValue(value.arrondissement ? String(value.arrondissement) : "");
    });
    return () => { cancelled = true; };
  }, [compact, value, setSelectedLevel, setSelectedCountry, setCountryDraft, setSearchQuery, setArrondissementCity, setArrondissementValue]);
}
