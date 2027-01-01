import { describe, expect, it, vi } from "vitest";
import type { TerritoryLocationPreference } from "@/lib/user-location-preference";
import {
  buildViewportFromPoints,
  MAP_VIEWPORT_FALLBACK_GEOCODING_TIMEOUT_MS,
  resolveMapFallbackReference,
  resolveMapViewportFallback,
} from "./map-viewport-fallback";
import { getArrondissementCityCenter } from "./paris-arrondissements";

describe("map viewport fallback", () => {
  it("builds a viewport that contains all source points", () => {
    const viewport = buildViewportFromPoints([
      { latitude: 48.8566, longitude: 2.3522 },
      { latitude: 48.92, longitude: 2.52 },
    ]);

    expect(viewport).not.toBeNull();
    expect(viewport?.bounds.south).toBeLessThanOrEqual(48.8566);
    expect(viewport?.bounds.north).toBeGreaterThanOrEqual(48.92);
    expect(viewport?.bounds.west).toBeLessThanOrEqual(2.3522);
    expect(viewport?.bounds.east).toBeGreaterThanOrEqual(2.52);
    expect(viewport?.zoom).toBeLessThanOrEqual(13.5);
    expect(viewport?.zoom).toBeGreaterThanOrEqual(9);
  });

  it("fits nearby points across the antimeridian in a narrow wrapped viewport", () => {
    const viewport = buildViewportFromPoints([
      { latitude: 0.1, longitude: 179.8 },
      { latitude: -0.1, longitude: -179.8 },
    ]);

    expect(viewport).not.toBeNull();
    expect(viewport?.bounds.west).toBeGreaterThan(179);
    expect(viewport?.bounds.east).toBeLessThan(-179);
    expect(viewport?.center[1]).toBeCloseTo(-180, 5);
    expect(viewport ? (viewport.bounds.east + 360 - viewport.bounds.west) : Infinity).toBeLessThan(1);
  });

  it("ignores out-of-range coordinates and returns no viewport when every point is invalid", () => {
    expect(buildViewportFromPoints([
      { latitude: 91, longitude: 2 },
      { latitude: 48, longitude: 181 },
      { latitude: 48, longitude: 2 },
    ])?.center).toEqual([48, 2]);
    expect(buildViewportFromPoints([{ latitude: Number.NaN, longitude: 2 }])).toBeNull();
  });

  it("resolves a strict local fallback viewport from a geocoded territory label", async () => {
    let requestedUrl = "";
    let requestSignal: AbortSignal | null = null;
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      requestedUrl = String(input);
      requestSignal = init?.signal ?? null;
      return {
      ok: true,
      json: async () => ({
        features: [{
          geometry: { coordinates: [4.8357, 45.764] },
          properties: { countrycode: "fr" },
        }],
      }),
      };
    });
    vi.stubGlobal("fetch", fetchMock);

    const preference: TerritoryLocationPreference = {
      country: "FR",
      level: "commune",
      label: "Lyon",
      subtitle: "Rhône",
      arrondissement: null,
      arrondissementCity: null,
      locationType: "work",
    };

    try {
      const viewport = await resolveMapViewportFallback(preference);
      expect(requestedUrl).toContain("limit=4");

      expect(fetchMock).toHaveBeenCalled();
      expect(requestSignal).toBeInstanceOf(AbortSignal);
      expect(requestSignal).toHaveProperty("aborted", false);
      expect(viewport).not.toBeNull();
      expect(viewport?.bounds.south).toBeLessThanOrEqual(45.764);
      expect(viewport?.bounds.north).toBeGreaterThanOrEqual(45.764);
      expect(viewport?.bounds.west).toBeLessThanOrEqual(4.8357);
      expect(viewport?.bounds.east).toBeGreaterThanOrEqual(4.8357);
      expect(viewport?.center).toEqual([45.764, 4.8357]);
      expect(viewport?.zoom).toBe(13);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("returns the local arrondissement center when Photon times out and aborts its fetch", async () => {
    let requestSignal: AbortSignal | null = null;
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      requestSignal = init?.signal ?? null;
      return new Promise<Response>((_resolve, reject) => {
        requestSignal?.addEventListener("abort", () => reject(requestSignal?.reason), { once: true });
      });
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.useFakeTimers();

    const preference: TerritoryLocationPreference = {
      country: "FR",
      level: "arrondissement",
      label: "Lyon 1er arrondissement",
      subtitle: "Rhône",
      arrondissement: 1,
      arrondissementCity: "Lyon",
      locationType: "work",
    };

    try {
      const pendingViewport = resolveMapViewportFallback(preference);
      expect(fetchMock).toHaveBeenCalledOnce();
      expect(requestSignal).toBeInstanceOf(AbortSignal);
      await vi.advanceTimersByTimeAsync(MAP_VIEWPORT_FALLBACK_GEOCODING_TIMEOUT_MS);

      const center = getArrondissementCityCenter("Lyon");
      await expect(pendingViewport).resolves.toMatchObject({ center: [center.lat, center.lng] });
      expect(requestSignal).toHaveProperty("aborted", true);
    } finally {
      vi.useRealTimers();
      vi.unstubAllGlobals();
    }
  });

  it("returns the local arrondissement center when Photon fails on the network", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("network unavailable"); }));

    const preference: TerritoryLocationPreference = {
      country: "FR",
      level: "arrondissement",
      label: "Lyon 1er arrondissement",
      subtitle: "Rhône",
      arrondissement: 1,
      arrondissementCity: "Lyon",
      locationType: "work",
    };

    try {
      const center = getArrondissementCityCenter("Lyon");
      await expect(resolveMapFallbackReference(preference)).resolves.toEqual({ latitude: center.lat, longitude: center.lng });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("uses the local arrondissement center when Photon returns an invalid payload", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ features: "invalid" }) })));

    const preference: TerritoryLocationPreference = {
      country: "FR",
      level: "arrondissement",
      label: "Lyon 1er arrondissement",
      subtitle: "Rhône",
      arrondissement: 1,
      arrondissementCity: "Lyon",
      locationType: "work",
    };

    try {
      const center = getArrondissementCityCenter("Lyon");
      await expect(resolveMapFallbackReference(preference)).resolves.toEqual({ latitude: center.lat, longitude: center.lng });
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("skips a contradictory Photon result before accepting the selected country", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        features: [
          { geometry: { coordinates: [2.3522, 48.8566] }, properties: { countrycode: "fr" } },
          { geometry: { coordinates: [-73.5674, 45.5019] }, properties: { countrycode: "ca" } },
        ],
      }),
    }));
    const originalFetch = global.fetch;
    global.fetch = fetchMock as unknown as typeof fetch;

    const preference: TerritoryLocationPreference = {
      country: "CA",
      level: "locality",
      label: "Montréal",
      subtitle: "Québec",
      arrondissement: null,
      arrondissementCity: null,
      locationType: "residence",
    };

    try {
      const viewport = await resolveMapViewportFallback(preference);
      expect(viewport?.center).toEqual([45.5019, -73.5674]);
    } finally {
      global.fetch = originalFetch;
    }
  });

  it("does not invent a French city center for an unresolved foreign preference", async () => {
    const originalFetch = global.fetch;
    global.fetch = vi.fn(async () => ({
      ok: true,
      json: async () => ({ features: [] }),
    })) as unknown as typeof fetch;

    const preference: TerritoryLocationPreference = {
      country: "CA",
      level: "administrative_area",
      label: "Québec introuvable",
      subtitle: null,
      arrondissement: null,
      arrondissementCity: "Paris",
      locationType: "work",
    };

    try {
      await expect(resolveMapViewportFallback(preference)).resolves.toBeNull();
    } finally {
      global.fetch = originalFetch;
    }
  });
});
