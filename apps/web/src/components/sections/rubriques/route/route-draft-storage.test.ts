import { describe, expect, it } from "vitest";
import {
  DEFAULT_ROUTE_OPTIONS,
  ROUTE_DRAFT_SCHEMA_VERSION,
  ROUTE_DRAFT_STORAGE_KEY,
  readRouteDraftOptions,
  writeRouteDraftOptions,
} from "./route-draft-storage";
import type { RouteOptions } from "./route-types";
import { buildBoundedRouteStartZone } from "@/lib/route/route-start-location";

class MemoryStorage {
  private readonly values = new Map<string, string>();

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

const nonDefaultOptions: RouteOptions = {
  routeTopology: "loop",
  priorityVsTravel: 42,
  travelBudgetMinutes: 90,
  maxStops: 9,
  volunteers: 11,
  groupCount: 3,
  pickupPreference: "waste",
};

describe("route draft storage contract", () => {
  it("serializes only the versioned route options and restores them", () => {
    const storage = new MemoryStorage();

    writeRouteDraftOptions(storage, nonDefaultOptions);

    expect(JSON.parse(storage.getItem(ROUTE_DRAFT_STORAGE_KEY)!)).toEqual({
      version: ROUTE_DRAFT_SCHEMA_VERSION,
      options: nonDefaultOptions,
    });
    expect(readRouteDraftOptions(storage)).toEqual(nonDefaultOptions);
  });

  it("restores confirmed zones and map-selected precise origins", () => {
    const storage = new MemoryStorage();
    const zoneOptions: RouteOptions = {
      ...nonDefaultOptions,
      startLocation: {
        mode: "zone",
        label: "Quartier test",
        zone: {
          ...buildBoundedRouteStartZone("Quartier test", { latitude: 48.857, longitude: 2.351 }, 2),
          confirmed: true,
        },
      },
    };

    writeRouteDraftOptions(storage, zoneOptions);
    expect(readRouteDraftOptions(storage)).toEqual(zoneOptions);

    const mapOptions: RouteOptions = {
      ...nonDefaultOptions,
      startLocation: {
        mode: "precise",
        label: "Point choisi sur la carte",
        origin: { latitude: 48.857, longitude: 2.351, source: "map" },
      },
    };
    writeRouteDraftOptions(storage, mapOptions);
    expect(readRouteDraftOptions(storage)).toEqual(mapOptions);
  });

  it.each(["address", "gps"] as const)("restores an open-route arrival selected by %s", (source) => {
    const storage = new MemoryStorage();
    const options: RouteOptions = {
      ...nonDefaultOptions,
      routeTopology: "open",
      arrival: { latitude: 48.86, longitude: 2.35, source },
    };
    writeRouteDraftOptions(storage, options);
    expect(readRouteDraftOptions(storage)).toEqual(options);
  });

  it("uses canonical defaults for corrupt or incompatible drafts", () => {
    const storage = new MemoryStorage();

    storage.setItem(ROUTE_DRAFT_STORAGE_KEY, "not-json");
    expect(readRouteDraftOptions(storage)).toEqual(DEFAULT_ROUTE_OPTIONS);

    storage.setItem(
      ROUTE_DRAFT_STORAGE_KEY,
      JSON.stringify({ version: 0, options: nonDefaultOptions }),
    );
    expect(readRouteDraftOptions(storage)).toEqual(DEFAULT_ROUTE_OPTIONS);
  });

  it("drops an invalid persisted start selection while preserving historical options", () => {
    const storage = new MemoryStorage();
    storage.setItem(
      ROUTE_DRAFT_STORAGE_KEY,
      JSON.stringify({
        version: ROUTE_DRAFT_SCHEMA_VERSION,
        options: {
          ...nonDefaultOptions,
          startLocation: {
            mode: "precise",
            label: "GPS historique",
            origin: { latitude: 48.8566, longitude: Number.NaN, source: "gps" },
          },
        },
      }),
    );

    const restored = readRouteDraftOptions(storage);
    expect(restored).toEqual(nonDefaultOptions);
    expect(restored).not.toHaveProperty("startLocation");
  });

  it("migrates priorityVsDistance from an old draft and preserves valid fields", () => {
    const storage = new MemoryStorage();
    storage.setItem(
      ROUTE_DRAFT_STORAGE_KEY,
      JSON.stringify({
        version: 1,
        options: {
          priorityVsDistance: 42,
          maxStops: 9,
        },
      }),
    );

    expect(readRouteDraftOptions(storage)).toEqual({
      routeTopology: "loop",
      priorityVsTravel: 42,
      travelBudgetMinutes: 60,
      maxStops: 9,
      volunteers: 1,
      groupCount: 1,
      pickupPreference: "balanced",
    });
  });

  it("keeps older version 2 drafts readable and writes only the new contract", () => {
    const storage = new MemoryStorage();
    storage.setItem(
      ROUTE_DRAFT_STORAGE_KEY,
      JSON.stringify({
        version: 2,
        options: { priorityVsDistance: 30, maxStops: 1 },
      }),
    );

    expect(readRouteDraftOptions(storage)).toEqual({
      routeTopology: "loop",
      priorityVsTravel: 30,
      travelBudgetMinutes: 60,
      maxStops: 1,
      volunteers: 1,
      groupCount: 1,
      pickupPreference: "balanced",
    });

    writeRouteDraftOptions(storage, nonDefaultOptions);
    const persisted = JSON.parse(storage.getItem(ROUTE_DRAFT_STORAGE_KEY)!);
    expect(persisted).toEqual({
      version: ROUTE_DRAFT_SCHEMA_VERSION,
      options: nonDefaultOptions,
    });
    expect(JSON.stringify(persisted)).not.toContain("priorityVsDistance");
    expect(JSON.stringify(persisted)).not.toContain("latitude");
    expect(JSON.stringify(persisted)).not.toContain("longitude");
  });

  it("bounds budget and maxStops while retaining safe defaults", () => {
    const storage = new MemoryStorage();
    storage.setItem(
      ROUTE_DRAFT_STORAGE_KEY,
      JSON.stringify({
        version: ROUTE_DRAFT_SCHEMA_VERSION,
        options: {
          priorityVsTravel: 120,
          travelBudgetMinutes: 601,
          maxStops: 0,
        },
      }),
    );

    expect(readRouteDraftOptions(storage)).toEqual(DEFAULT_ROUTE_OPTIONS);
  });

  it("migrates an older draft without pickup preference to balanced", () => {
    const storage = new MemoryStorage();
    storage.setItem(
      ROUTE_DRAFT_STORAGE_KEY,
      JSON.stringify({
        version: 4,
        options: {
          priorityVsTravel: 55,
          travelBudgetMinutes: 45,
          maxStops: 4,
          volunteers: 4,
          groupCount: 2,
        },
      }),
    );

    expect(readRouteDraftOptions(storage)).toMatchObject({
      priorityVsTravel: 55,
      travelBudgetMinutes: 45,
      maxStops: 4,
      volunteers: 4,
      groupCount: 2,
      pickupPreference: "balanced",
    });
  });

  it("falls back to balanced for an invalid persisted preference", () => {
    const storage = new MemoryStorage();
    storage.setItem(
      ROUTE_DRAFT_STORAGE_KEY,
      JSON.stringify({
        version: ROUTE_DRAFT_SCHEMA_VERSION,
        options: { pickupPreference: "profile-derived" },
      }),
    );

    expect(readRouteDraftOptions(storage).pickupPreference).toBe("balanced");
  });

  it("does not throw when browser storage is unavailable", () => {
    const storage = {
      getItem: () => {
        throw new Error("storage unavailable");
      },
      setItem: () => {
        throw new Error("storage unavailable");
      },
    };

    expect(readRouteDraftOptions(storage)).toEqual(DEFAULT_ROUTE_OPTIONS);
    expect(() => writeRouteDraftOptions(storage, nonDefaultOptions)).not.toThrow();
  });
});
