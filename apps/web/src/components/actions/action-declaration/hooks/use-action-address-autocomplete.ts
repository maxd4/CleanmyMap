import { useEffect, useId, useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";
import type { ActionLocationCoordinates } from "@/lib/actions/types";
import type { GeoAddressSuggestion } from "@/lib/geo/address-suggestions";
import { DEFAULT_COUNTRY_CODE, type CountryCode } from "@/lib/user-location-preference";
import { parseActionCoordinateInput } from "../action-coordinate-input";
import { getAddressSuggestionHighlightIndex } from "../action-address-autocomplete.model";
import { useActionAddressLocationBias } from "./use-action-address-location-bias";
import { useActionAddressRemoteSearch } from "./use-action-address-remote-search";

type UseActionAddressAutocompleteProps = {
  value: string;
  onChange: (value: string, coordinates?: ActionLocationCoordinates | null) => void;
  countryCode?: CountryCode;
  qaPreview?: boolean;
};

export function useActionAddressAutocomplete({ value, onChange, countryCode = DEFAULT_COUNTRY_CODE, qaPreview = false }: UseActionAddressAutocompleteProps) {
  const listboxId = useId();
  const [isOpen, setIsOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [referencedKey, setReferencedKey] = useState<string | null>(null);
  const blurTimerRef = useRef<number | null>(null);
  const { locationBias, locationError, requestLocationBias } = useActionAddressLocationBias(qaPreview);
  const trimmedValue = value.trim();
  const parsedCoordinates = parseActionCoordinateInput(trimmedValue);
  const biasKey = locationBias ? `${locationBias.latitude},${locationBias.longitude}` : "";
  const currentQueryKey = `${countryCode}:${biasKey}:${trimmedValue}`;
  const isReferenced = referencedKey === currentQueryKey;
  const hasVisibleSuggestions = isOpen && trimmedValue.length > 0 && !isReferenced;
  const shouldFetchRemote =
    !qaPreview && hasVisibleSuggestions &&
    trimmedValue.length >= 3 &&
    !isReferenced &&
    parsedCoordinates === null;
  const remoteSearch = useActionAddressRemoteSearch({
    countryCode,
    currentQueryKey,
    locationBias,
    shouldFetchRemote,
    trimmedValue,
  });
  const isLoading = shouldFetchRemote && remoteSearch.loadingKey === currentQueryKey;
  const searchState: "idle" | "loading" | "results" | "empty" | "unavailable" = shouldFetchRemote
    ? remoteSearch.remoteState?.key === currentQueryKey
      ? remoteSearch.remoteState.state
      : "loading"
    : "idle";
  const suggestions =
    hasVisibleSuggestions &&
    trimmedValue.length >= 3 &&
    parsedCoordinates === null &&
    remoteSearch.suggestionsState.key === currentQueryKey
      ? remoteSearch.suggestionsState.items
      : [];

  useEffect(() => () => {
    if (blurTimerRef.current !== null) window.clearTimeout(blurTimerRef.current);
  }, []);

  const closeSuggestions = () => {
    remoteSearch.clear();
    setIsOpen(false);
    setHighlightedIndex(0);
  };
  const selectSuggestion = (suggestion: GeoAddressSuggestion) => {
    setReferencedKey(`${countryCode}:${biasKey}:${suggestion.label.trim()}`);
    onChange(suggestion.label, { latitude: suggestion.latitude, longitude: suggestion.longitude });
    closeSuggestions();
  };
  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    setReferencedKey(null);
    remoteSearch.clear();
    const nextValue = event.target.value;
    const nextTrimmed = nextValue.trim();
    const parsedCoords = parseActionCoordinateInput(nextValue);
    onChange(nextValue, parsedCoords);
    setIsOpen(true);
    setHighlightedIndex(0);
    if (nextTrimmed.length < 3 || parsedCoords !== null) {
      return;
    }
    const nextKey = `${countryCode}:${biasKey}:${nextTrimmed}`;
    remoteSearch.restoreCached(nextKey);
  };
  const handleFocus = () => {
    setIsOpen(true);
    if (trimmedValue.length < 3 || parsedCoordinates !== null || isReferenced) {
      remoteSearch.clear();
      setHighlightedIndex(0);
      return;
    }
    if (remoteSearch.restoreCached(currentQueryKey)) {
      setHighlightedIndex(0);
    }
  };
  const handleBlur = () => {
    if (blurTimerRef.current !== null) window.clearTimeout(blurTimerRef.current);
    blurTimerRef.current = window.setTimeout(closeSuggestions, 120);
  };
  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (!hasVisibleSuggestions) {
      if (event.key === "Escape") closeSuggestions();
      return;
    }
    const optionCount = suggestions.length + 1;
    const nextIndex = getAddressSuggestionHighlightIndex({ key: event.key, currentIndex: highlightedIndex, suggestionCount: optionCount });
    if (nextIndex !== null) {
      event.preventDefault();
      setHighlightedIndex(nextIndex);
      return;
    }
    if (event.key === "Enter") {
      if (highlightedIndex >= suggestions.length) {
        event.preventDefault();
        const address = trimmedValue;
        if (address) {
          setReferencedKey(null);
          onChange(address, null);
          closeSuggestions();
        }
        return;
      }
      const suggestion = suggestions[highlightedIndex];
      if (suggestion) {
        event.preventDefault();
        selectSuggestion(suggestion);
      }
    } else if (event.key === "Escape") {
      event.preventDefault();
      closeSuggestions();
    }
  };

  return {
    listboxId,
    suggestions,
    isLoading,
    searchState,
    highlightedIndex,
    trimmedValue,
    hasVisibleSuggestions,
    handleChange,
    handleFocus,
    handleBlur,
    handleKeyDown,
    selectSuggestion,
    selectFreeAddress: () => {
      const address = trimmedValue;
      if (!address) return;
      setReferencedKey(null);
      onChange(address, null);
      closeSuggestions();
    },
    isReferenced,
    setHighlightedIndex,
    requestLocationBias,
    hasLocationBias: Boolean(locationBias),
    locationError,
  };
}
