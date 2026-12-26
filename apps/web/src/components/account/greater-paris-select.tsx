"use client";

import { useEffect, useMemo, useState, type SetStateAction } from "react";
import type { GeoAddressSuggestion } from "@/lib/geo/address-suggestions";
import {
  buildCompactSelectionFromSuggestion,
  buildCountrySelection,
  buildSelectionFromSuggestion,
  parseSelectedArrondissementCity,
} from "@/lib/geo/greater-paris-location";
import {
  inferArrondissementCityFromLabel,
  type ArrondissementCity,
} from "@/lib/geo/paris-arrondissements";
import {
  DEFAULT_COUNTRY_CODE,
  parseCountryCode,
  type CountryCode,
  type TerritoryLocationLevel,
  type TerritoryLocationSelection,
} from "@/lib/user-location-preference";
import { getTerritoryLevelConfig } from "./greater-paris-select-controls";
import { TerritoryLocationShell } from "./greater-paris-select-shell";
import { useTerritorySuggestions } from "./use-greater-paris-suggestions";

export type { TerritoryLocationSelection };

type TerritorySelectionState = {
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

function resolveTerritoryInitialValues(value: TerritoryLocationSelection | null, compact: boolean) {
  return {
    selectedLevel: compact ? "commune" as const : value?.level ?? "commune" as const,
    selectedCountry: parseCountryCode(value?.country) ?? DEFAULT_COUNTRY_CODE,
    searchQuery: value?.label ?? "",
    arrondissementCity: parseSelectedArrondissementCity(value?.arrondissementCity) ?? inferArrondissementCityFromLabel(value?.label ?? "") ?? "Paris" as const,
    arrondissementValue: value?.arrondissement ? String(value.arrondissement) : "",
  };
}

function commitTerritorySelection(nextSelection: TerritoryLocationSelection | null, { compact, onChange, setSelectedLevel, setSearchQuery, setArrondissementCity, setArrondissementValue }: Pick<TerritorySelectionState, "compact" | "onChange" | "setSelectedLevel" | "setSearchQuery" | "setArrondissementCity" | "setArrondissementValue">) {
  onChange(nextSelection);
  if (nextSelection) {
    setSelectedLevel(compact ? "commune" : nextSelection.level);
    setSearchQuery(nextSelection.label);
    setArrondissementCity(parseSelectedArrondissementCity(nextSelection.arrondissementCity) ?? inferArrondissementCityFromLabel(nextSelection.label) ?? "Paris");
    setArrondissementValue(nextSelection.arrondissement ? String(nextSelection.arrondissement) : "");
  }
}

function changeTerritoryLevel(state: TerritorySelectionState, nextLevel: TerritoryLocationLevel) {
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

function changeTerritoryCountry(state: TerritorySelectionState, draft: string) {
  state.setCountryDraft(draft);
  const parsedCountry = parseCountryCode(draft);
  if (!parsedCountry) return;
  state.setSelectedCountry(parsedCountry);
  state.setSearchQuery("");
  state.setIsSearchOpen(false);
  if (state.selectedLevel === "country") state.commitSelection(buildCountrySelection(parsedCountry));
  else state.onChange(null);
}

function selectTerritorySuggestion(state: TerritorySelectionState, suggestion: GeoAddressSuggestion, arrondissementValue: string, arrondissementCity: ArrondissementCity) {
  const nextSelection = state.compact
    ? buildCompactSelectionFromSuggestion(suggestion, state.selectedCountry)
    : buildSelectionFromSuggestion(state.selectedLevel, suggestion, arrondissementValue, arrondissementCity, state.selectedCountry);
  state.commitSelection(nextSelection);
  state.setIsSearchOpen(false);
}

function useSynchronizeTerritorySelection({ value, compact, setSelectedLevel, setSelectedCountry, setCountryDraft, setSearchQuery, setArrondissementCity, setArrondissementValue }: Pick<TerritorySelectionState, "compact" | "setSelectedLevel" | "setSelectedCountry" | "setCountryDraft" | "setSearchQuery" | "setArrondissementCity" | "setArrondissementValue"> & { value: TerritoryLocationSelection | null }) {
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

function TerritoryLocationSelector({
  value,
  onChange,
  placeholder = "Rechercher un lieu...",
  appearance = "dark",
  compact = false,
}: {
  value: TerritoryLocationSelection | null;
  onChange: (value: TerritoryLocationSelection | null) => void;
  placeholder?: string;
  appearance?: "dark" | "light";
  compact?: boolean;
}) {
  const initialValues = resolveTerritoryInitialValues(value, compact);
  const [selectedLevel, setSelectedLevel] = useState<TerritoryLocationLevel>(initialValues.selectedLevel);
  const [selectedCountry, setSelectedCountry] = useState<CountryCode>(initialValues.selectedCountry);
  const [countryDraft, setCountryDraft] = useState(initialValues.selectedCountry);
  const [searchQuery, setSearchQuery] = useState(initialValues.searchQuery);
  const [arrondissementCity, setArrondissementCity] = useState<ArrondissementCity>(initialValues.arrondissementCity);
  const [arrondissementValue, setArrondissementValue] = useState(initialValues.arrondissementValue);
  const [isSearchOpen, setIsSearchOpen] = useState(false);

  const currentConfig = useMemo(() => getTerritoryLevelConfig(selectedLevel), [selectedLevel]);
  const { suggestions, isLoading, errorMessage, trimmedQuery } = useTerritorySuggestions(
    searchQuery,
    compact ? "commune" : selectedLevel,
    selectedCountry,
  );

  useSynchronizeTerritorySelection({ value, compact, setSelectedLevel, setSelectedCountry, setCountryDraft, setSearchQuery, setArrondissementCity, setArrondissementValue });

  const commitSelection = (nextSelection: TerritoryLocationSelection | null) => commitTerritorySelection(nextSelection, { compact, onChange, setSelectedLevel, setSearchQuery, setArrondissementCity, setArrondissementValue });

  const selectionState: TerritorySelectionState = {
    compact,
    selectedLevel,
    selectedCountry,
    setSelectedLevel,
    setSelectedCountry,
    setCountryDraft,
    setSearchQuery,
    setArrondissementValue,
    setIsSearchOpen,
    setArrondissementCity,
    onChange,
    commitSelection,
  };
  const handleLevelChange = (nextLevel: TerritoryLocationLevel) => changeTerritoryLevel(selectionState, nextLevel);
  const handleCountryChange = (draft: string) => changeTerritoryCountry(selectionState, draft);
  const handlePickSuggestion = (suggestion: GeoAddressSuggestion) => selectTerritorySuggestion(selectionState, suggestion, arrondissementValue, arrondissementCity);

  const isLight = appearance === "light";
  const controlClassName = isLight
    ? "w-full rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20"
    : "w-full rounded-xl border border-white/10 bg-white/[0.08] px-3 py-2.5 cmm-text-small text-white outline-none focus:border-emerald-300/30 focus:bg-white/[0.12] focus:ring-1 focus:ring-emerald-300/30";

  return (
    <TerritoryLocationShell
      value={value}
      onChange={onChange}
      placeholder={placeholder}
      compact={compact}
      isLight={isLight}
      selectedLevel={selectedLevel}
      onLevelChange={handleLevelChange}
      countryCode={countryDraft}
      onCountryCodeChange={handleCountryChange}
      currentConfig={currentConfig}
      controlClassName={controlClassName}
      arrondissementCity={arrondissementCity}
      arrondissementValue={arrondissementValue}
      setArrondissementCity={setArrondissementCity}
      setArrondissementValue={setArrondissementValue}
      commitSelection={commitSelection}
      isSearchOpen={isSearchOpen}
      setIsSearchOpen={setIsSearchOpen}
      searchQuery={searchQuery}
      setSearchQuery={setSearchQuery}
      suggestions={suggestions}
      isLoading={isLoading}
      errorMessage={errorMessage}
      trimmedQuery={trimmedQuery}
      onPickSuggestion={handlePickSuggestion}
    />
  );
}

export function GreaterParisSelect(props: {
  value: TerritoryLocationSelection | null;
  onChange: (value: TerritoryLocationSelection | null) => void;
  placeholder?: string;
  appearance?: "dark" | "light";
  compact?: boolean;
}) {
  return <TerritoryLocationSelector {...props} />;
}
