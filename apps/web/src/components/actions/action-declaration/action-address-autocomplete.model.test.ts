import { describe, expect, it, vi } from "vitest";
import {
  getAddressSuggestionHighlightIndex,
  loadRemoteAddressSuggestions,
  loadRemoteAddressSuggestionsWithStatus,
} from "./action-address-autocomplete.model";

const localSuggestion = {
  label: "Rue locale, Paris",
  subtitle: "75001 Paris",
  latitude: 48.85,
  longitude: 2.35,
  importance: 0.8,
};

describe("action address autocomplete model", () => {
  it("wraps keyboard navigation across the visible suggestion list", () => {
    expect(getAddressSuggestionHighlightIndex({ key: "ArrowDown", currentIndex: 1, suggestionCount: 2 })).toBe(0);
    expect(getAddressSuggestionHighlightIndex({ key: "ArrowUp", currentIndex: 0, suggestionCount: 2 })).toBe(1);
    expect(getAddressSuggestionHighlightIndex({ key: "Enter", currentIndex: 0, suggestionCount: 2 })).toBeNull();
    expect(getAddressSuggestionHighlightIndex({ key: "ArrowDown", currentIndex: -1, suggestionCount: 0 })).toBeNull();
  });

  it("merges remote results after local results, removes duplicates, and caps the list", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({
        status: "ok",
        query: "rue",
        items: [
          localSuggestion,
          { ...localSuggestion, label: "Rue distante 1, Paris", longitude: 2.36 },
          { ...localSuggestion, label: "Rue distante 2, Paris", longitude: 2.37 },
          { ...localSuggestion, label: "Rue distante 3, Paris", longitude: 2.38 },
          { ...localSuggestion, label: "Rue distante 4, Paris", longitude: 2.39 },
          { ...localSuggestion, label: "Rue distante 5, Paris", longitude: 2.4 },
        ],
      }), { status: 200, headers: { "Content-Type": "application/json" } }),
    );
    const result = await loadRemoteAddressSuggestions({
      query: "rue de",
      localSuggestions: [localSuggestion],
      signal: new AbortController().signal,
      fetcher,
    });

    expect(fetcher).toHaveBeenCalledWith(
      "/api/geo/address-suggestions?q=rue%20de&limit=6&country=FR",
      expect.objectContaining({ method: "GET", headers: { Accept: "application/json" } }),
    );
    expect(result).toHaveLength(6);
    expect(result?.[0]).toEqual(localSuggestion);
    expect(result?.filter((suggestion) => suggestion.label === localSuggestion.label)).toHaveLength(1);
  });

  it("sends an international country and does not mix local French suggestions", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ status: "ok", query: "Bruxelles", items: [] }), { status: 200 }),
    );

    await expect(loadRemoteAddressSuggestions({
      query: "Bruxelles",
      localSuggestions: [localSuggestion],
      countryCode: "BE",
      signal: new AbortController().signal,
      fetcher,
    })).resolves.toEqual([]);

    expect(fetcher).toHaveBeenCalledWith(
      "/api/geo/address-suggestions?q=Bruxelles&limit=6&country=BE",
      expect.anything(),
    );
  });

  it("includes a coarse position in request and local ranking inputs", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ status: "ok", query: "Sorbonne", items: [] }), { status: 200 }),
    );
    const locationBias = { latitude: 48.849, longitude: 2.344 };

    await loadRemoteAddressSuggestionsWithStatus({
      query: "Sorbonne",
      localSuggestions: [],
      locationBias,
      signal: new AbortController().signal,
      fetcher,
    });

    expect(fetcher).toHaveBeenCalledWith(
      "/api/geo/address-suggestions?q=Sorbonne&limit=6&country=FR&lat=48.849&lon=2.344",
      expect.anything(),
    );
  });

  it("falls back locally on network failure and stops quietly when aborted", async () => {
    const controller = new AbortController();
    const fallback = [localSuggestion];
    const failingFetcher = vi.fn<typeof fetch>().mockRejectedValue(new Error("network down"));

    await expect(loadRemoteAddressSuggestions({
      query: "rue",
      localSuggestions: fallback,
      signal: new AbortController().signal,
      fetcher: failingFetcher,
    })).resolves.toEqual(fallback);

    controller.abort();
    const abortedFetcher = vi.fn<typeof fetch>().mockRejectedValue(new DOMException("aborted", "AbortError"));
    await expect(loadRemoteAddressSuggestions({
      query: "rue",
      localSuggestions: fallback,
      signal: controller.signal,
      fetcher: abortedFetcher,
    })).resolves.toBeNull();
  });

  it("keeps provider outages distinct from successful empty searches", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ status: "unavailable", query: "inconnu", items: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    await expect(loadRemoteAddressSuggestionsWithStatus({
      query: "inconnu",
      localSuggestions: [],
      signal: new AbortController().signal,
      fetcher,
    })).resolves.toEqual({ status: "error", items: [] });
  });

  it("does not retry or lose free-entry support when geocoding is quota-limited or empty", async () => {
    const quotaFetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response("quota", { status: 429 }),
    );
    await expect(loadRemoteAddressSuggestions({
      query: "entrée non répertoriée",
      localSuggestions: [],
      signal: new AbortController().signal,
      fetcher: quotaFetcher,
    })).resolves.toEqual([]);
    expect(quotaFetcher).toHaveBeenCalledTimes(1);

    await expect(loadRemoteAddressSuggestionsWithStatus({
      query: "entrée non répertoriée",
      localSuggestions: [localSuggestion],
      signal: new AbortController().signal,
      fetcher: quotaFetcher,
    })).resolves.toEqual({ status: "error", items: [localSuggestion] });

    const emptyFetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ status: "ok", query: "inconnu", items: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    await expect(loadRemoteAddressSuggestions({
      query: "inconnu",
      localSuggestions: [],
      signal: new AbortController().signal,
      fetcher: emptyFetcher,
    })).resolves.toEqual([]);
  });
});
