import { useEffect, useRef, useState } from "react";
import type { GeoAddressBias, GeoAddressSuggestion } from "@/lib/geo/address-suggestions";
import { DEFAULT_COUNTRY_CODE, type CountryCode } from "@/lib/user-location-preference";
import {
  getLocalGeoAddressSuggestions,
  loadRemoteAddressSuggestionsWithStatus,
} from "../action-address-autocomplete.model";

const MAX_REMOTE_CACHE_ENTRIES = 20;

type SuggestionsState = { key: string; items: GeoAddressSuggestion[] };
type RemoteState = { key: string; state: "loading" | "results" | "empty" | "unavailable" } | null;

type RemoteSearchProps = {
  countryCode: CountryCode;
  currentQueryKey: string;
  locationBias: GeoAddressBias | undefined;
  shouldFetchRemote: boolean;
  trimmedValue: string;
};

export function useActionAddressRemoteSearch({
  countryCode,
  currentQueryKey,
  locationBias,
  shouldFetchRemote,
  trimmedValue,
}: RemoteSearchProps) {
  const [suggestionsState, setSuggestionsState] = useState<SuggestionsState>({ key: "", items: [] });
  const [loadingKey, setLoadingKey] = useState<string | null>(null);
  const [remoteState, setRemoteState] = useState<RemoteState>(null);
  const abortRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);
  const remoteCacheRef = useRef<Map<string, GeoAddressSuggestion[]>>(new Map());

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
      setSuggestionsState((current) => current.key === currentQueryKey && current.items === cached
        ? current
        : { key: currentQueryKey, items: cached });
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
      try {
        const result = await loadRemoteAddressSuggestionsWithStatus({
          query: trimmedValue,
          localSuggestions,
          countryCode,
          locationBias,
          signal: controller.signal,
        });
        if (controller.signal.aborted || requestId !== requestIdRef.current || result.status === "aborted") return;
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
      void /* UI debounce owns its error and abort lifecycle. */ loadSuggestions().catch(() => undefined);
    }, 220);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [countryCode, currentQueryKey, locationBias, shouldFetchRemote, trimmedValue]);

  function clear() {
    abortRef.current?.abort();
    setLoadingKey(null);
    setRemoteState(null);
    setSuggestionsState({ key: "", items: [] });
  }

  function restoreCached(queryKey: string): boolean {
    const cached = remoteCacheRef.current.get(queryKey);
    if (cached === undefined) return false;
    setLoadingKey(null);
    setRemoteState({ key: queryKey, state: cached.length ? "results" : "empty" });
    setSuggestionsState({ key: queryKey, items: cached });
    return true;
  }

  return { suggestionsState, loadingKey, remoteState, clear, restoreCached };
}
