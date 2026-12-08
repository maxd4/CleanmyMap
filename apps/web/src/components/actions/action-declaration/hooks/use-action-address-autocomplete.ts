import { useEffect, useId, useRef, useState, type ChangeEvent, type KeyboardEvent } from "react";
import type { ActionLocationCoordinates } from "@/lib/actions/types";
import type { GeoAddressSuggestion } from "@/lib/geo/address-suggestions";
import type { GeoAddressBias } from "@/lib/geo/address-suggestions";
import { DEFAULT_COUNTRY_CODE, type CountryCode } from "@/lib/user-location-preference";
import { parseActionCoordinateInput } from "../action-coordinate-input";
import {
  getAddressSuggestionHighlightIndex,
  getLocalGeoAddressSuggestions,
  loadRemoteAddressSuggestionsWithStatus,
} from "../action-address-autocomplete.model";

const MAX_REMOTE_CACHE_ENTRIES = 20;

type UseActionAddressAutocompleteProps = {
  value: string;
  onChange: (value: string, coordinates?: ActionLocationCoordinates | null) => void;
  countryCode?: CountryCode;
  qaPreview?: boolean;
};

export function useActionAddressAutocomplete({ value, onChange, countryCode = DEFAULT_COUNTRY_CODE, qaPreview = false }: UseActionAddressAutocompleteProps) {
  const listboxId = useId();
  const [suggestionsState, setSuggestionsState] = useState<{ key: string; items: GeoAddressSuggestion[] }>({
    key: "",
    items: [],
  });
  const [isOpen, setIsOpen] = useState(false);
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [remoteState, setRemoteState] = useState<{ key: string; state: "loading" | "results" | "empty" | "unavailable" } | null>(null);
  const [highlightedIndex, setHighlightedIndex] = useState(0);
  const [referencedKey, setReferencedKey] = useState<string | null>(null);
  const [locationBias, setLocationBias] = useState<GeoAddressBias | undefined>();
  const [locationError, setLocationError] = useState<string | null>(null);
  const blurTimerRef = useRef<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);
  const remoteCacheRef = useRef<Map<string, GeoAddressSuggestion[]>>(new Map());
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
  const isLoading = shouldFetchRemote && loadingKey === currentQueryKey;
  const searchState: "idle" | "loading" | "results" | "empty" | "unavailable" = shouldFetchRemote
    ? remoteState?.key === currentQueryKey
      ? remoteState.state
      : "loading"
    : "idle";
  const suggestions =
    hasVisibleSuggestions &&
    trimmedValue.length >= 3 &&
    parsedCoordinates === null &&
    suggestionsState.key === currentQueryKey
      ? suggestionsState.items
      : [];

  useEffect(() => {
    if (!shouldFetchRemote) {
      abortRef.current?.abort();
      return;
    }
    const cached = remoteCacheRef.current.get(currentQueryKey);
    if (cached !== undefined) {
      abortRef.current?.abort();
      setLoadingKey((current) => (current === currentQueryKey ? null : current));
      setRemoteState({ key: currentQueryKey, state: cached.length ? "results" : "empty" });
      setSuggestionsState((current) =>
        current.key === currentQueryKey && current.items === cached
          ? current
          : { key: currentQueryKey, items: cached },
      );
      setHighlightedIndex(0);
      return;
    }
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const requestId = ++requestIdRef.current;
    const loadSuggestions = async () => {
      if (controller.signal.aborted || requestId !== requestIdRef.current) return;
      setLoadingKey(currentQueryKey);
      setRemoteState({ key: currentQueryKey, state: "loading" });
      const localSuggestions = countryCode === DEFAULT_COUNTRY_CODE
        ? getLocalGeoAddressSuggestions(trimmedValue, 6)
        : [];
      setSuggestionsState({ key: currentQueryKey, items: localSuggestions });
      setHighlightedIndex(0);
      try {
        const result = await loadRemoteAddressSuggestionsWithStatus({
          query: trimmedValue,
          localSuggestions,
          countryCode,
          locationBias,
          signal: controller.signal,
        });
        if (controller.signal.aborted || requestId !== requestIdRef.current || result.status === "aborted") {
          return;
        }
        if (result.status === "ok") {
          if (remoteCacheRef.current.size >= MAX_REMOTE_CACHE_ENTRIES) {
            const oldestKey = remoteCacheRef.current.keys().next().value;
            if (oldestKey !== undefined) remoteCacheRef.current.delete(oldestKey);
          }
          remoteCacheRef.current.set(currentQueryKey, result.items);
          setRemoteState({ key: currentQueryKey, state: result.items.length ? "results" : "empty" });
        } else {
          setRemoteState({ key: currentQueryKey, state: "unavailable" });
        }
        setSuggestionsState({ key: currentQueryKey, items: result.items });
      } finally {
        if (!controller.signal.aborted && requestId === requestIdRef.current) {
          setLoadingKey((current) => (current === currentQueryKey ? null : current));
        }
      }
    };
    const timer = window.setTimeout(() => {
      void /* fire-and-forget -- the debounce callback owns its loading state and abort handling. */ loadSuggestions().catch(() => undefined);
    }, 220);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [countryCode, currentQueryKey, locationBias, shouldFetchRemote, trimmedValue]);

  useEffect(() => () => {
    if (blurTimerRef.current !== null) window.clearTimeout(blurTimerRef.current);
    abortRef.current?.abort();
  }, []);

  const closeSuggestions = () => {
    abortRef.current?.abort();
    setIsOpen(false);
    setLoadingKey(null);
    setRemoteState(null);
    setSuggestionsState({ key: "", items: [] });
    setHighlightedIndex(0);
  };
  const selectSuggestion = (suggestion: GeoAddressSuggestion) => {
    setReferencedKey(`${countryCode}:${biasKey}:${suggestion.label.trim()}`);
    onChange(suggestion.label, { latitude: suggestion.latitude, longitude: suggestion.longitude });
    closeSuggestions();
  };
  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    setReferencedKey(null);
    setRemoteState(null);
    const nextValue = event.target.value;
    const nextTrimmed = nextValue.trim();
    const parsedCoords = parseActionCoordinateInput(nextValue);
    onChange(nextValue, parsedCoords);
    setIsOpen(true);
    setHighlightedIndex(0);
    if (nextTrimmed.length < 3 || parsedCoords !== null) {
      abortRef.current?.abort();
      setLoadingKey(null);
      setRemoteState(null);
      setSuggestionsState({ key: "", items: [] });
      return;
    }
    const nextKey = `${countryCode}:${biasKey}:${nextTrimmed}`;
    const cached = remoteCacheRef.current.get(nextKey);
    if (cached !== undefined) {
      setLoadingKey(null);
      setRemoteState({ key: nextKey, state: cached.length ? "results" : "empty" });
      setSuggestionsState({ key: nextKey, items: cached });
    }
  };
  const handleFocus = () => {
    setIsOpen(true);
    if (trimmedValue.length < 3 || parsedCoordinates !== null || isReferenced) {
      setLoadingKey(null);
      setRemoteState(null);
      setSuggestionsState({ key: "", items: [] });
      setHighlightedIndex(0);
      return;
    }
    const cachedSuggestions = remoteCacheRef.current.get(currentQueryKey);
    if (cachedSuggestions !== undefined) {
      setLoadingKey(null);
      setRemoteState({ key: currentQueryKey, state: cachedSuggestions.length ? "results" : "empty" });
      setSuggestionsState({ key: currentQueryKey, items: cachedSuggestions });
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

  const requestLocationBias = () => {
    if (qaPreview) {
      setLocationError("La géolocalisation est désactivée dans l’aperçu QA.");
      return;
    }
    setLocationError(null);
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      setLocationError("La géolocalisation n’est pas disponible sur cet appareil.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (position) => {
        // A 3-decimal coordinate is enough to prioritize nearby suggestions;
        // it reduces precision and is held only in this component's memory.
        setLocationBias({
          latitude: Math.round(position.coords.latitude * 1000) / 1000,
          longitude: Math.round(position.coords.longitude * 1000) / 1000,
        });
        setLocationError(null);
      },
      () => setLocationError("Position indisponible ou accès refusé. La recherche reste disponible."),
      { enableHighAccuracy: false, maximumAge: 60_000, timeout: 8_000 },
    );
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
