import { describe, expect, it, vi } from "vitest";
import {
  buildOsrmRouteUrl,
  createFallbackRouteGeometry,
  MAX_OSRM_ROUTE_POINTS,
  routePolylineThroughStreetNetwork,
} from "./osrm-routing";
import { routeDistanceKm } from "@/lib/route/route-planner";
import { PLANNER_WALKING_SPEED_KM_PER_HOUR } from "@/lib/actions/route-target-distance";

const stops: [number, number][] = [
  [48.8566, 2.3522],
  [48.8576, 2.3532],
  [48.8586, 2.3542],
];

describe("OSRM routing capability", () => {
  it("does not call the transport when the signal is already aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    const transport = vi.fn(async () => new Response("unexpected", { status: 200 }));

    const result = await routePolylineThroughStreetNetwork(stops, {
      transport,
      signal: controller.signal,
    });

    expect(transport).not.toHaveBeenCalled();
    expect(result.mode).toBe("fallback");
  });

  it("keeps the origin as the final provider waypoint for a closed route", async () => {
    const loop: [number, number][] = [stops[0]!, stops[1]!, stops[0]!];
    const transport = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toContain(
        "2.352200,48.856600;2.353200,48.857600;2.352200,48.856600",
      );
      return new Response(
        JSON.stringify({
          code: "Ok",
          routes: [{
            distance: 2400,
            duration: 1200,
            geometry: { coordinates: loop.map(([latitude, longitude]) => [longitude, latitude]) },
            legs: [
              { distance: 1200, duration: 600 },
              { distance: 1200, duration: 600 },
            ],
          }],
        }),
        { status: 200 },
      );
    });

    const result = await routePolylineThroughStreetNetwork(loop, { transport });

    expect(result.isLoop).toBe(true);
    expect(result.origin).toEqual(stops[0]);
    expect(result.coordinates[0]).toEqual(stops[0]);
    expect(result.coordinates.at(-1)).toEqual(stops[0]);
    expect(result.returnLeg).toMatchObject({
      fromStopIndex: 1,
      toStopIndex: 2,
      distanceKm: 1.2,
      estimatedMinutes: 10,
    });
  });

  it("returns validated network geometry and provider legs through an injected transport", async () => {
    const transport = vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toContain("/route/v1/foot/");
      return new Response(
        JSON.stringify({
          code: "Ok",
          routes: [
            {
              distance: 1800,
              duration: 900,
              geometry: {
                coordinates: [
                  [2.3522, 48.8566],
                  [2.353, 48.8574],
                  [2.3542, 48.8586],
                ],
              },
              legs: [
                { distance: 1200, duration: 600 },
                { distance: 600, duration: 300 },
              ],
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const result = await routePolylineThroughStreetNetwork(stops, {
      transport,
    });

    expect(result).toMatchObject({
      provider: "osrm",
      profile: "foot",
      mode: "network",
      estimated: false,
      distanceKm: 1.8,
      durationMinutes: 15,
    });
    expect(result.coordinates).toEqual([
      [48.8566, 2.3522],
      [48.8574, 2.353],
      [48.8586, 2.3542],
    ]);
    expect(result.legs).toEqual([
      {
        fromStopIndex: 0,
        toStopIndex: 1,
        distanceKm: 1.2,
        estimatedMinutes: 10,
      },
      {
        fromStopIndex: 1,
        toStopIndex: 2,
        distanceKm: 0.6,
        estimatedMinutes: 5,
      },
    ]);
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("rejects provider geometries above the supported point cardinality", async () => {
    const coordinates = Array.from({ length: MAX_OSRM_ROUTE_POINTS + 1 }, (_, index) => [
      2.3522 + index * 0.000001,
      48.8566,
    ]);
    const transport = vi.fn(async () => new Response(JSON.stringify({
      code: "Ok",
      routes: [{
        distance: 2400,
        duration: 1200,
        geometry: { coordinates },
        legs: [
          { distance: 1200, duration: 600 },
          { distance: 1200, duration: 600 },
        ],
      }],
    }), { status: 200 }));

    const result = await routePolylineThroughStreetNetwork(
      [[48.8566, 2.3522], [48.8576, 2.3532], [48.8566, 2.3522]],
      { transport },
    );

    expect(result.mode).toBe("fallback");
    expect(result.coordinates.length).toBeLessThanOrEqual(MAX_OSRM_ROUTE_POINTS);
  });

  it("supports per-call endpoint and semantic metadata without changing the default", async () => {
    const transport = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      void input;
      void init;
      return new Response(JSON.stringify({
          code: "Ok",
          routes: [{
            distance: 100,
            duration: 60,
            geometry: {
              coordinates: [
                [2.3522, 48.8566],
                [2.3532, 48.8576],
              ],
            },
          }],
        }), { status: 200 });
    });

    const result = await routePolylineThroughStreetNetwork(stops.slice(0, 2), {
      transport,
      baseUrl: "https://routing.example.test/custom/",
      profileSegment: "driving",
      provider: "fossgis-osrm",
      profile: "foot",
      headers: { Referer: "https://cleanmymap.fr/sections/route" },
    });

    expect(String(transport.mock.calls[0]?.[0])).toContain(
      "https://routing.example.test/custom/route/v1/driving/",
    );
    expect(new Headers(transport.mock.calls[0]?.[1]?.headers).get("Referer")).toBe(
      "https://cleanmymap.fr/sections/route",
    );
    expect(result).toMatchObject({
      provider: "fossgis-osrm",
      profile: "foot",
      mode: "network",
    });
    expect(buildOsrmRouteUrl(stops)).toContain(
      "https://router.project-osrm.org/route/v1/foot/",
    );
  });

  it("returns a deterministic estimated fallback on provider errors", async () => {
    const transport = vi.fn(async () => {
      throw new Error("offline test transport");
    });

    const result = await routePolylineThroughStreetNetwork(stops, {
      transport,
    });

    expect(result).toMatchObject({
      coordinates: stops,
      mode: "fallback",
      provider: "none",
      profile: null,
      estimated: true,
    });
    expect(result.durationMinutes).toBeGreaterThan(0);
    expect(result.legs).toHaveLength(stops.length - 1);
  });

  it("keeps the requested open topology and closes an explicitly requested loop fallback", async () => {
    const transport = vi.fn(async () => {
      throw new Error("offline test transport");
    });
    const open = await routePolylineThroughStreetNetwork(stops.slice(0, 2), {
      transport,
      topology: "open",
    });
    const loop = await routePolylineThroughStreetNetwork(stops.slice(0, 2), {
      transport,
      topology: "loop",
    });

    expect(open.isLoop).toBe(false);
    expect(open.coordinates.at(-1)).toEqual(stops[1]);
    expect(open.returnLeg).toBeNull();
    expect(loop.isLoop).toBe(true);
    expect(loop.coordinates.at(-1)).toEqual(stops[0]);
    expect(loop.returnLeg).not.toBeNull();
  });

  it("aborts a slow provider and falls back without leaking the request", async () => {
    const transport = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("aborted", "AbortError"));
          });
        }),
    );

    const result = await routePolylineThroughStreetNetwork(stops, {
      transport,
      timeoutMs: 1,
    });

    expect(result).toMatchObject({
      mode: "fallback",
      estimated: true,
    });
    expect(result.durationMinutes).toBeGreaterThan(0);
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("falls back for invalid provider payloads and makes no call for an empty route", async () => {
    const transport = vi.fn(async () =>
      new Response(JSON.stringify({ code: "NoRoute", routes: [] }), {
        status: 200,
      }),
    );
    const invalidProvider = await routePolylineThroughStreetNetwork(stops, {
      transport,
    });
    expect(invalidProvider.mode).toBe("fallback");

    transport.mockClear();
    const empty = await routePolylineThroughStreetNetwork([], { transport });
    expect(empty).toMatchObject({ mode: "fallback", coordinates: [] });
    expect(transport).not.toHaveBeenCalled();
  });

  it("does not bridge a malformed coordinate into a plausible fallback route", async () => {
    const transport = vi.fn(async () => new Response("unexpected", { status: 200 }));
    const malformed = await routePolylineThroughStreetNetwork([
      stops[0]!,
      [Number.NaN, stops[1]![1]],
      stops[0]!,
    ], { transport });

    expect(transport).not.toHaveBeenCalled();
    expect(malformed).toMatchObject({
      coordinates: [],
      origin: null,
      isLoop: false,
      mode: "fallback",
      estimated: true,
    });
    expect(malformed.distanceKm).toBe(0);
    expect(malformed.durationMinutes).toBe(0);
  });

  it("keeps zero-length legs and closure explicit for duplicate GPS waypoints", async () => {
    const duplicateLoop: [number, number][] = [stops[0]!, stops[0]!, stops[0]!];
    const result = await routePolylineThroughStreetNetwork(duplicateLoop, {
      transport: vi.fn(async () => new Response(JSON.stringify({
        code: "Ok",
        routes: [{
          distance: 0,
          duration: 0,
          geometry: { coordinates: duplicateLoop.map(([latitude, longitude]) => [longitude, latitude]) },
          legs: [
            { distance: 0, duration: 0 },
            { distance: 0, duration: 0 },
          ],
        }],
      }), { status: 200 })),
    });

    expect(result).toMatchObject({
      isLoop: true,
      distanceKm: 0,
      durationMinutes: 0,
      mode: "network",
      estimated: false,
    });
    expect(result.returnLeg).toMatchObject({ distanceKm: 0, estimatedMinutes: 0 });
  });

  it("falls back when a closed provider response omits the return leg", async () => {
    const result = await routePolylineThroughStreetNetwork(
      [stops[0]!, stops[1]!, stops[0]!],
      {
        transport: vi.fn(async () => new Response(JSON.stringify({
          code: "Ok",
          routes: [{
            distance: 100,
            duration: 60,
            geometry: { coordinates: [
              [stops[0]![1], stops[0]![0]],
              [stops[1]![1], stops[1]![0]],
              [stops[0]![1], stops[0]![0]],
            ] },
            legs: [{ distance: 100, duration: 60 }],
          }],
        }), { status: 200 })),
      },
    );

    expect(result.mode).toBe("fallback");
    expect(result.isLoop).toBe(true);
    expect(result.coordinates[0]).toEqual(result.coordinates.at(-1));
    expect(result.returnLeg).not.toBeNull();
  });

  it("rounds one total fallback duration upward by less than one minute", () => {
    const coordinates: [number, number][] = [stops[0]!, stops[1]!];
    const exactMinutes = routeDistanceKm(
      { latitude: stops[0]![0], longitude: stops[0]![1] },
      { latitude: stops[1]![0], longitude: stops[1]![1] },
    ) / PLANNER_WALKING_SPEED_KM_PER_HOUR * 60;
    const result = createFallbackRouteGeometry(coordinates, { topology: "open" });

    expect(result.durationMinutes).toBe(Math.ceil(exactMinutes));
    expect(result.durationMinutes - exactMinutes).toBeLessThan(1);
  });

  it("rounds a provider duration upward so sub-minute budget overruns are rejected", async () => {
    const result = await routePolylineThroughStreetNetwork(stops.slice(0, 2), {
      topology: "open",
      transport: vi.fn(async () => new Response(JSON.stringify({
        code: "Ok",
        routes: [{
          distance: 1000,
          duration: 3601,
          geometry: { coordinates: stops.slice(0, 2).map(([latitude, longitude]) => [longitude, latitude]) },
          legs: [{ distance: 1000, duration: 3601 }],
        }],
      }), { status: 200 })),
    });

    expect(result.durationMinutes).toBe(61);
    expect(result.legs[0]?.estimatedMinutes).toBe(61);
  });

});
