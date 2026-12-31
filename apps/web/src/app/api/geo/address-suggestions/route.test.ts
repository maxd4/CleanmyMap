import { afterEach, describe, expect, it, vi } from "vitest";
import { createRateLimitModule } from "@/app/api/test-helpers";

vi.mock("@/lib/rate-limit/server", () => createRateLimitModule());

import { GET } from "./route";

type AdministrativeResponse = {
  items: Array<{
    label?: string;
    subtitle?: string;
    administrativeCode: string;
    administrativeLevel: string;
    postalCodes: string[];
    arrondissementCity?: string;
    administrativeSource?: string;
  }>;
};

describe("/api/geo/address-suggestions", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("returns distinct source-qualified communes for postal code 77144", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      features: [
        { geometry: { coordinates: [2.78, 48.89] }, properties: { nom: "Chalifert", code: "77075", codeDepartement: "77", departement: { code: "77", nom: "Seine-et-Marne" }, codesPostaux: ["77144"] } },
        { geometry: { coordinates: [2.76, 48.87] }, properties: { nom: "Montévrain", code: "77307", codeDepartement: "77", departement: { code: "77", nom: "Seine-et-Marne" }, codesPostaux: ["77144"] } },
      ],
    })));
    vi.stubGlobal("fetch", fetchMock);

    const response = await GET(new Request("http://localhost/api/geo/address-suggestions?q=77144&scope=administrative"));
    const body = await response.json() as AdministrativeResponse;
    const query = new URL(String(fetchMock.mock.calls[0]?.[0]));

    expect(query.searchParams.get("codePostal")).toBe("77144");
    expect(body.items.map(({ label, administrativeCode }) => [label, administrativeCode])).toEqual([
      ["Chalifert", "77075"],
      ["Montévrain", "77307"],
    ]);
    expect(body.items.every((item) => item.administrativeLevel === "commune"
      && item.administrativeSource === "geo.api.gouv.fr/communes"
      && item.postalCodes.includes("77144"))).toBe(true);
    expect(body.items[0]?.subtitle).toContain("Code INSEE 77075");
    expect(body.items[0]?.subtitle).toContain("Département Seine-et-Marne (77)");
  });

  it("qualifies municipal arrondissements from administrative codes and rejects other source rows", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({
      features: [
        { geometry: { coordinates: [2.35, 48.86] }, properties: { nom: "Paris 1er arrondissement", code: "75101", codeDepartement: "75", departement: { nom: "Paris" }, codesPostaux: ["75001"] } },
        { geometry: { coordinates: [2.35, 48.86] }, properties: { nom: "Lyon 10e arrondissement", code: "693810", codeDepartement: "69", departement: { nom: "Rhône" }, codesPostaux: ["69010"] } },
        { geometry: { coordinates: [2.35, 48.86] }, properties: { nom: "Église Saint-Jean", code: "00000", codeDepartement: "75", departement: { nom: "Paris" }, codesPostaux: ["75004"] } },
      ],
    })));
    vi.stubGlobal("fetch", fetchMock);

    const response = await GET(new Request("http://localhost/api/geo/address-suggestions?q=Paris%201er%20arrondissement&scope=administrative"));
    const body = await response.json() as AdministrativeResponse;
    expect(body.items).toEqual([expect.objectContaining({ administrativeLevel: "arrondissement", administrativeSource: "geo.api.gouv.fr/communes", administrativeCode: "75101", arrondissementCity: "Paris" })]);
  });

  it("returns an empty result for a malformed administrative payload and reports provider failure", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(JSON.stringify({ features: [{ properties: { nom: "Paris", code: "75056" } }] })))
      .mockResolvedValueOnce(new Response("", { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);

    const malformed = await GET(new Request("http://localhost/api/geo/address-suggestions?q=Paris&scope=administrative"));
    const malformedBody = await malformed.json() as { items?: unknown[] };
    expect(malformedBody.items).toEqual([]);
    const unavailable = await GET(new Request("http://localhost/api/geo/address-suggestions?q=Paris&scope=administrative"));
    expect(await unavailable.json()).toMatchObject({ status: "unavailable", items: [] });
  });

  it("merges a geolocated postal result and separates it from language-specific cache entries", async () => {
    const geoplateformeResponse = {
      results: [{
        x: 2.3562,
        y: 48.8557,
        fulltext: "12 Rue de Rivoli, 75004 Paris",
        names: ["Rue de Rivoli"],
        city: "Paris",
        zipcode: "75004",
        classification: 1,
      }],
    };
    const photonResponse = {
      features: [{
        geometry: { coordinates: [2.3562, 48.8557] },
        properties: {
          name: "Rue de Rivoli",
          street: "Rue de Rivoli",
          housenumber: "12",
          postcode: "75004",
          city: "Paris",
          country: "France",
          countrycode: "fr",
        },
      }],
    };
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(JSON.stringify(geoplateformeResponse)))
      .mockResolvedValueOnce(new Response(JSON.stringify(photonResponse)));
    vi.stubGlobal("fetch", fetchMock);

    const response = await GET(new Request("http://localhost/api/geo/address-suggestions?q=Rue%20de%20Rivoli&limit=4", { headers: { "Accept-Language": "fr-FR,fr;q=0.9" } }));
    const body = (await response.json()) as {
      status: string;
      query: string;
      items: Array<{
        label: string;
        subtitle: string;
        latitude: number;
        longitude: number;
        importance: number | null;
      }>;
    };

    expect(body.status).toBe("ok");
    expect(body.query).toBe("Rue de Rivoli");
    expect(response.headers.get("cache-control")).toContain("private");
    expect(response.headers.get("vary")).toContain("Accept-Language");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toMatchObject({
      label: "12 Rue de Rivoli, 75004 Paris",
      subtitle: "Paris · France",
      latitude: 48.8557,
      longitude: 2.3562,
      importance: null,
    });
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toMatchObject({ "Accept-Language": "fr-FR,fr;q=0.9" });
    expect(fetchMock.mock.calls[1]?.[0]).toContain("lang=fr");
    expect(fetchMock.mock.calls[1]?.[0]).toContain("countrycode=fr");
  });

  it("biases both providers with a coarse browser position and puts named places before their address", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ results: [{ x: 2.3376, y: 48.8606, fulltext: "Place Charles de Gaulle, 75008 Paris", names: ["Arc de Triomphe"], city: "Paris", kind: "monument", poiType: ["monument"] }] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ features: [{ geometry: { coordinates: [2.295, 48.8738] }, properties: { name: "Tour Eiffel", street: "Avenue Anatole France", housenumber: "5", postcode: "75007", city: "Paris", country: "France", countrycode: "fr", osm_value: "attraction" } }] }) });
    vi.stubGlobal("fetch", fetchMock as typeof fetch);

    const response = await GET(new Request("http://localhost/api/geo/address-suggestions?q=Tour%20Eiffel&country=FR&lat=48.856634&lon=2.352221"));
    const body = await response.json() as { items: Array<{ label: string; subtitle: string }> };
    const ignUrl = new URL(String(fetchMock.mock.calls[0]?.[0]));
    const photonUrl = new URL(String(fetchMock.mock.calls[1]?.[0]));

    expect(ignUrl.searchParams.get("lonlat")).toBe("2.352,48.857");
    expect(photonUrl.searchParams.get("lat")).toBe("48.857");
    expect(photonUrl.searchParams.get("lon")).toBe("2.352");
    expect(body.items[0].label).toMatch(/^Tour Eiffel,/);
    expect(body.items[0].subtitle).toContain("attraction");
    expect(response.headers.get("cache-control")).toContain("private");
  });

  it("ignores malformed browser position parameters", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ results: [] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ features: [] }) });
    vi.stubGlobal("fetch", fetchMock as typeof fetch);

    await GET(new Request("http://localhost/api/geo/address-suggestions?q=Parc&lat=91&lon=2"));

    expect(String(fetchMock.mock.calls[0]?.[0])).not.toContain("lonlat=");
    expect(String(fetchMock.mock.calls[1]?.[0])).not.toContain("lat=");
  });

  it.each([
    ["Tour Eiffel", "attraction"],
    ["Parc des Buttes-Chaumont", "park"],
    ["Sorbonne", "university"],
    ["Gare de Lyon", "station"],
  ])("retains the point-of-interest name for %s", async (name, type) => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ results: [] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ features: [{
        geometry: { coordinates: [2.35, 48.85] },
        properties: { name, street: "Boulevard de l’adresse", housenumber: "1", city: "Paris", country: "France", countrycode: "fr", osm_value: type },
      }] }) });
    vi.stubGlobal("fetch", fetchMock as typeof fetch);

    const response = await GET(new Request(`http://localhost/api/geo/address-suggestions?q=${encodeURIComponent(name)}&country=FR`));
    const body = await response.json();

    expect(body.items[0].label).toMatch(new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")},`));
    expect(body.items[0].subtitle).toContain(type);
  });

  it("returns the exact unnumbered Place Jacques Rueff ahead of similarly named streets", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ results: [
        { x: -2.790918, y: 47.667793, fulltext: "Rue Jacques Rueff, 56000 Vannes", kind: "street" },
      ] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ features: [{
        geometry: { coordinates: [2.298048, 48.8558413] },
        properties: { name: "Place Jacques Rueff", type: "other", osm_value: "place", city: "Paris", postcode: "75007", country: "France", countrycode: "fr" },
      }] }) });
    vi.stubGlobal("fetch", fetchMock as typeof fetch);

    const response = await GET(new Request("http://localhost/api/geo/address-suggestions?q=Place%20Jacques%20Rueff%2C%2075007%20Paris&country=FR"));
    const body = await response.json();

    expect(body.items[0]).toMatchObject({
      label: "Place Jacques Rueff, 75007 Paris",
      latitude: 48.8558413,
      longitude: 2.298048,
      kind: "place",
    });
  });

  it("does not return unrelated provider results for a place name that was not found", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ results: [
        { x: 2.35, y: 48.85, fulltext: "Paris, 75000 Paris", city: "Paris" },
      ] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ features: [{
        geometry: { coordinates: [2.35, 48.85] },
        properties: { name: "Paris", country: "France", countrycode: "fr" },
      }] }) });
    vi.stubGlobal("fetch", fetchMock as typeof fetch);

    const response = await GET(new Request("http://localhost/api/geo/address-suggestions?q=Place%20Not%20A%20Real%20Name%2C%2075007%20Paris&country=FR"));

    expect((await response.json()).items).toEqual([]);
  });

  it("returns empty results for short queries", async () => {
    const response = await GET(
      new Request("http://localhost/api/geo/address-suggestions?q=ab"),
    );
    const body = (await response.json()) as { items: unknown[] };

    expect(body.items).toEqual([]);
  });

  it("falls back to geoplateforme completion outside the local cache", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        results: [
          {
            x: 4.8357,
            y: 45.764,
            fulltext: "Metz, 57000 Metz",
            city: "Metz",
            zipcode: "57000",
            kind: "municipality",
            classification: 2,
          },
        ],
      }),
    });
    vi.stubGlobal("fetch", fetchMock as typeof fetch);

    const response = await GET(
      new Request("http://localhost/api/geo/address-suggestions?q=Metz&limit=3"),
    );
    const body = (await response.json()) as {
      status: string;
      query: string;
      items: Array<{
        label: string;
        subtitle: string;
        latitude: number;
        longitude: number;
        importance: number | null;
      }>;
    };

    expect(body.status).toBe("ok");
    expect(body.query).toBe("Metz");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(body.items).toHaveLength(1);
    expect(body.items[0]).toMatchObject({
      label: "Metz, 57000 Metz",
      subtitle: "57000 Metz · municipality",
      latitude: 45.764,
      longitude: 4.8357,
    });
  });

  it("drops remote coordinates outside the territorial bounds", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        results: [{
          x: 151.2093,
          y: -33.8688,
          fulltext: "Sydney",
          city: "Sydney",
        }],
      }),
    });
    vi.stubGlobal("fetch", fetchMock as typeof fetch);

    const response = await GET(
      new Request("http://localhost/api/geo/address-suggestions?q=Sydney&limit=3"),
    );
    const body = (await response.json()) as { items: unknown[] };

    expect(body.items).toEqual([]);
  });

  it("uses bounded limits and queries providers instead of substituting static addresses", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ results: [] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ features: [] }) });
    vi.stubGlobal("fetch", fetchMock as typeof fetch);

    const response = await GET(
      new Request("http://localhost/api/geo/address-suggestions?q=Rivoli&limit=1"),
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.items).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("merges France providers in parallel when one has no results", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ results: [] }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          features: [{
            geometry: { coordinates: [2.34, 48.86] },
            properties: { name: "Rivoli complément", countrycode: "fr" },
          }],
        }),
      });
    vi.stubGlobal("fetch", fetchMock as typeof fetch);

    const response = await GET(
      new Request("http://localhost/api/geo/address-suggestions?q=Rivoli&limit=4&country=FR"),
    );
    const body = await response.json();

    expect(body.items).toEqual([expect.objectContaining({ label: "Rivoli complément" })]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]?.[0]).toContain("photon.komoot.io/api");
  });

  it("starts Photon before a pending Geoplateforme request completes", async () => {
    let resolveIgn!: (response: Response) => void;
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      if (String(input).includes("data.geopf.fr")) {
        return new Promise<Response>((resolve) => { resolveIgn = resolve; });
      }
      return Promise.resolve({ ok: true, json: async () => ({ features: [] }) } as Response);
    });
    vi.stubGlobal("fetch", fetchMock as typeof fetch);

    const responsePromise = GET(new Request("http://localhost/api/geo/address-suggestions?q=Luxembourg&country=FR"));
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2), { timeout: 500 });
    resolveIgn({ ok: true, json: async () => ({ results: [] }) } as Response);

    await expect(responsePromise.then((response) => response.json())).resolves.toMatchObject({ status: "ok", items: [] });
  });

  it("keeps Photon reachable after Geoplateforme times out", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
      const signal = init?.signal as AbortSignal;
      if (fetchMock.mock.calls.length === 1) {
        return new Promise<Response>((_resolve, reject) => {
          signal.addEventListener("abort", () => reject(new Error("aborted")), { once: true });
        });
      }
      return Promise.resolve({
        ok: true,
        json: async () => ({
          features: [{
            geometry: { coordinates: [2.3522, 48.8566] },
            properties: { name: "Paris Photon", countrycode: "fr" },
          }],
        }),
      } as Response);
    });
    vi.stubGlobal("fetch", fetchMock as typeof fetch);

    const responsePromise = GET(
      new Request("http://localhost/api/geo/address-suggestions?q=Timeout&limit=3&country=FR"),
    );
    await vi.advanceTimersByTimeAsync(4_000);
    const response = await responsePromise;

    expect((await response.json()).items).toEqual([
      expect.objectContaining({ label: "Paris Photon" }),
    ]);
    expect(fetchMock.mock.calls[0]?.[1]?.signal).toBeDefined();
    expect((fetchMock.mock.calls[0]?.[1]?.signal as AbortSignal).aborted).toBe(true);
    expect(fetchMock.mock.calls[1]?.[0]).toContain("photon.komoot.io/api");
  });

  it("deduplicates valid remote labels and preserves safe fallbacks", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        results: [
          { x: 2.35, y: 48.85, names: ["  Point utile  "], city: "Paris", oldcity: "Ancien Paris", kind: "poi", poiType: ["service", ""], classification: 0 },
          { x: 2.35, y: 48.85, fulltext: "point utile", country: "France" },
          { x: 2.36, y: 48.86, city: "Paris", kind: "Paris", country: "France" },
          { x: 2.37, y: 48.87, country: "France" },
          { x: Number.NaN, y: 48.87, fulltext: "invalid" },
        ],
      }),
    });
    vi.stubGlobal("fetch", fetchMock as typeof fetch);

    const response = await GET(new Request("http://localhost/api/geo/address-suggestions?q=Remote&limit=8"));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.items).toEqual(expect.arrayContaining([
      expect.objectContaining({ label: "Point utile", subtitle: "Paris · poi · service", importance: 1 }),
      expect.objectContaining({ label: "Paris", subtitle: "Paris", importance: null }),
      expect.objectContaining({ label: "Lieu sans libellé", subtitle: "France", importance: null }),
    ]));
    expect(body.items.filter((item: { label: string }) => item.label.toLowerCase() === "point utile")).toHaveLength(1);
  });

  it("distinguishes provider outage from a successful empty search and never caches failures", async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error("remote provider detail"));
    vi.stubGlobal("fetch", fetchMock as typeof fetch);
    const failed = await GET(new Request("http://localhost/api/geo/address-suggestions?q=Unknown&limit=3"));
    expect(failed.status).toBe(200);
    expect(await failed.json()).toMatchObject({ status: "unavailable", query: "Unknown", items: [] });
    expect(failed.headers.get("cache-control")).toBe("no-store");

    fetchMock.mockReset()
      .mockResolvedValueOnce({ ok: false, json: async () => ({ results: [] }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ features: [] }) });
    const nonSuccess = await GET(new Request("http://localhost/api/geo/address-suggestions?q=Remote&limit=3"));
    expect(nonSuccess.status).toBe(200);
    expect(await nonSuccess.json()).toMatchObject({ status: "ok", query: "Remote", items: [] });
    expect(nonSuccess.headers.get("cache-control")).toContain("private");
  });

  it("falls back to Photon when Geoplateforme throws", async () => {
    const fetchMock = vi.fn()
      .mockRejectedValueOnce(new Error("Geoplateforme unavailable"))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          features: [{
            geometry: { coordinates: [2.3522, 48.8566] },
            properties: { name: "Paris", countrycode: "fr" },
          }],
        }),
      });
    vi.stubGlobal("fetch", fetchMock as typeof fetch);

    const response = await GET(
      new Request("http://localhost/api/geo/address-suggestions?q=Unknown%20Paris&limit=3&country=FR"),
    );

    expect((await response.json()).items).toEqual([
      expect.objectContaining({ label: "Paris", latitude: 48.8566, longitude: 2.3522 }),
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]?.[0]).toContain("photon.komoot.io/api");
  });

  it("rejects Photon results whose exposed country contradicts the requested country", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        features: [
          { geometry: { coordinates: [2.35, 48.85] }, properties: { name: "Paris", countrycode: "fr" } },
          { geometry: { coordinates: [4.3528, 50.8466] }, properties: { name: "Bruxelles", countrycode: "be" } },
        ],
      }),
    });
    vi.stubGlobal("fetch", fetchMock as typeof fetch);

    const response = await GET(
      new Request("http://localhost/api/geo/address-suggestions?q=Bruxelles&limit=3&country=BE"),
    );

    expect((await response.json()).items).toEqual([
      expect.objectContaining({ label: "Bruxelles", latitude: 50.8466, longitude: 4.3528 }),
    ]);
  });

  it.each([
    [null, ""],
    ["", ""],
    ["not-a-number", "2.35"],
    ["91", "2.35"],
  ])("does not turn malformed provider coordinates (%s, %s) into a point", async (latitude, longitude) => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        features: [{ geometry: { coordinates: [longitude, latitude] }, properties: { name: "Invalide", countrycode: "ca" } }],
      }),
    });
    vi.stubGlobal("fetch", fetchMock as typeof fetch);

    const response = await GET(
      new Request("http://localhost/api/geo/address-suggestions?q=Invalide&limit=3&country=CA"),
    );

    expect((await response.json()).items).toEqual([]);
  });

  it("keeps a valid zero coordinate instead of treating it as missing", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        features: [{ geometry: { coordinates: [0, 0] }, properties: { name: "Équateur", countrycode: "GH" } }],
      }),
    });
    vi.stubGlobal("fetch", fetchMock as typeof fetch);

    const response = await GET(
      new Request("http://localhost/api/geo/address-suggestions?q=Équateur&limit=3&country=GH"),
    );

    expect((await response.json()).items[0]).toMatchObject({ latitude: 0, longitude: 0 });
  });

  it("uses the requested country for an international suggestion", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        features: [{
          geometry: { coordinates: [-71.208, 46.8139] },
          properties: {
            name: "Québec",
            state: "Québec",
            country: "Canada",
            countrycode: "ca",
          },
        }],
      }),
    });
    vi.stubGlobal("fetch", fetchMock as typeof fetch);

    const response = await GET(
      new Request("http://localhost/api/geo/address-suggestions?q=Québec&limit=3&country=CA"),
    );
    const body = await response.json();

    expect(body.items).toEqual([
      expect.objectContaining({
        label: "Québec",
        subtitle: "Québec · Canada",
        latitude: 46.8139,
        longitude: -71.208,
      }),
    ]);
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining("photon.komoot.io/api"),
      expect.objectContaining({ headers: { Accept: "application/json" }, signal: expect.any(AbortSignal) }),
    );
  });

  it("rejects an international Photon result without country evidence", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        features: [{
          geometry: { coordinates: [-73.5674, 45.5019] },
          properties: { name: "Montréal sans pays" },
        }],
      }),
    });
    vi.stubGlobal("fetch", fetchMock as typeof fetch);

    const response = await GET(
      new Request("http://localhost/api/geo/address-suggestions?q=Montréal&limit=3&country=CA"),
    );

    expect((await response.json()).items).toEqual([]);
  });

  it("keeps Paris on the Geoplateforme France path", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        results: [{
          x: 2.3522,
          y: 48.8566,
          fulltext: "Paris",
          city: "Paris",
          country: "France",
        }],
      }),
    });
    vi.stubGlobal("fetch", fetchMock as typeof fetch);

    const response = await GET(
      new Request("http://localhost/api/geo/address-suggestions?q=Paris%2015e&limit=3&country=FR"),
    );
    const body = await response.json();

    expect(body.items[0]).toMatchObject({ label: "Paris", latitude: 48.8566, longitude: 2.3522 });
    expect(fetchMock.mock.calls[0]?.[0]).toContain("data.geopf.fr");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["Bruxelles", "BE", 50.8466, 4.3528, "be"],
    ["Lausanne", "CH", 46.5197, 6.6323, "ch"],
    ["Montréal", "CA", 45.5019, -73.5674, "ca"],
    ["Dakar", "SN", 14.7167, -17.4677, "sn"],
    ["Papeete", "PF", -17.5516, -149.5585, "pf"],
  ])("resolves %s through the international provider", async (label, country, latitude, longitude, countrycode) => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        features: [{
          geometry: { coordinates: [longitude, latitude] },
          properties: { name: label, countrycode },
        }],
      }),
    });
    vi.stubGlobal("fetch", fetchMock as typeof fetch);

    const response = await GET(
      new Request(`http://localhost/api/geo/address-suggestions?q=${encodeURIComponent(label)}&limit=3&country=${country}`),
    );
    const body = await response.json();

    expect(body.items[0]).toMatchObject({ label, latitude, longitude });
    expect(fetchMock.mock.calls[0]?.[0]).toContain("photon.komoot.io/api");
  });

  it("keeps Geoplateforme as the France provider and falls back to overseas France", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ results: [] }) })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          features: [{
            geometry: { coordinates: [55.4504, -20.8789] },
            properties: { name: "Saint-Denis", countrycode: "fr", country: "France" },
          }],
        }),
      });
    vi.stubGlobal("fetch", fetchMock as typeof fetch);

    const response = await GET(
      new Request("http://localhost/api/geo/address-suggestions?q=Saint-Denis%20La%20Réunion&limit=3&country=FR"),
    );
    const body = await response.json();

    expect(body.items[0]).toMatchObject({
      label: "Saint-Denis",
      latitude: -20.8789,
      longitude: 55.4504,
    });
    expect(fetchMock.mock.calls[0]?.[0]).toContain("data.geopf.fr");
    expect(fetchMock.mock.calls[1]?.[0]).toContain("photon.komoot.io/api");
  });
});
