"use client";

import { useMemo, useState } from "react";
import type { GeoAddressSuggestion } from "@/lib/geo/address-suggestions";
import type { ArrondissementCity } from "@/lib/geo/paris-arrondissements";
import {
  type CountryCode,
  type TerritoryLocationLevel,
  type TerritoryLocationSelection,
} from "@/lib/user-location-preference";
import { getTerritoryLevelConfig } from "./greater-paris-select-controls";
import { TerritoryLocationShell } from "./greater-paris-select-shell";
import { useTerritorySuggestions } from "./use-greater-paris-suggestions";
import {
  changeTerritoryCountry,
  changeTerritoryLevel,
  commitTerritorySelection,
  resolveTerritoryInitialValues,
  selectTerritorySuggestion,
  useSynchronizeTerritorySelection,
  type TerritorySelectionState,
} from "./greater-paris-select-state";

export type { TerritoryLocationSelection };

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
    compact,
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
