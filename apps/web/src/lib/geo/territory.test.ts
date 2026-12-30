import { describe, expect, it } from "vitest";
import {
  buildPhotonSearchUrl,
  buildTerritoryLeafletBounds,
  isWithinFranceTerritoryBounds,
  isWithinTerritoryBounds,
  matchesPhotonCountry,
  parsePhotonCoordinates,
  parseTerritoryCoordinates,
} from "./territory";

describe("territory geography", () => {
  it("keeps manual map selection global while retaining the France provider guard", () => {
    expect(buildTerritoryLeafletBounds()).toEqual([
      [-90, -180],
      [90, 180],
    ]);
    expect(isWithinTerritoryBounds(-17.5516, -149.5585)).toBe(true);
    expect(isWithinFranceTerritoryBounds(-17.5516, -149.5585)).toBe(false);
    expect(isWithinFranceTerritoryBounds(48.8566, 2.3522)).toBe(true);
  });

  it("builds a country-aware Photon query without a France bbox", () => {
    const url = buildPhotonSearchUrl("Bruxelles", 6, "Belgium");
    expect(url).toContain("https://photon.komoot.io/api/");
    expect(url).toContain("q=Bruxelles%2C+Belgium");
    expect(url).not.toContain("viewbox");
  });

  it("uses Photon country-code filtering and the user's language without appending a fake country phrase", () => {
    const url = new URL(buildPhotonSearchUrl("Jardin du Luxembourg", 6, { countryCode: "FR", language: "fr" })!);
    expect(url.searchParams.get("q")).toBe("Jardin du Luxembourg");
    expect(url.searchParams.get("countrycode")).toBe("fr");
    expect(url.searchParams.get("lang")).toBe("fr");
  });

  it("distinguishes absent provider coordinates from a valid zero", () => {
    expect(parsePhotonCoordinates({ geometry: { coordinates: [null, ""] } })).toBeNull();
    expect(parsePhotonCoordinates({ geometry: { coordinates: ["", "0"] } })).toBeNull();
    expect(parsePhotonCoordinates({ geometry: { coordinates: [0, 0] } })).toEqual({ latitude: 0, longitude: 0 });
  });

  it("rejects provider coordinates outside world latitude and longitude ranges", () => {
    expect(parseTerritoryCoordinates({ lat: "91", lon: "0" })).toBeNull();
    expect(parseTerritoryCoordinates({ lat: "0", lon: "181" })).toBeNull();
    expect(parseTerritoryCoordinates({ lat: "-17.5516", lon: "-149.5585" })).toEqual({
      latitude: -17.5516, longitude: -149.5585,
    });
  });

  it("requires explicit country evidence from Photon", () => {
    expect(matchesPhotonCountry({ properties: {} }, "CA")).toBe(false);
    expect(matchesPhotonCountry({ properties: { countrycode: "ca" } }, "CA")).toBe(true);
    expect(matchesPhotonCountry({ geometry: { coordinates: [2.35, 48.85] }, properties: {} }, "FR")).toBe(false);
    expect(matchesPhotonCountry({ geometry: { coordinates: [4.3528, 50.8466] }, properties: {} }, "FR")).toBe(false);
    expect(matchesPhotonCountry({ geometry: { coordinates: [6.6323, 46.5197] }, properties: {} }, "FR")).toBe(false);
    expect(matchesPhotonCountry({ geometry: { coordinates: [-73.56, 45.5] }, properties: {} }, "FR")).toBe(false);
    expect(matchesPhotonCountry({ properties: { countrycode: "be" } }, "FR")).toBe(false);
  });

  it.each([
    ["Paris", "fr", 48.8566, 2.3522],
    ["Bruxelles", "be", 50.8466, 4.3528],
    ["Lausanne", "ch", 46.5197, 6.6323],
    ["Montréal", "ca", 45.5019, -73.5674],
    ["Dakar", "sn", 14.7167, -17.4677],
    ["Réunion", "re", -21.1151, 55.5364],
    ["Papeete", "pf", -17.5516, -149.5585],
  ])("accepts world coordinates with explicit country identity for %s", (_label, countryCode, latitude, longitude) => {
    const photon = {
      geometry: { coordinates: [longitude, latitude] },
      properties: { countrycode: countryCode },
    };

    expect(matchesPhotonCountry(photon, countryCode)).toBe(true);
    expect(parsePhotonCoordinates(photon)).toEqual({ latitude, longitude });
    expect(parseTerritoryCoordinates({ lat: String(latitude), lon: String(longitude) }))
      .toEqual({ latitude, longitude });
  });
});
