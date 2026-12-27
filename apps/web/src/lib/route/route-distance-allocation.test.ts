import { describe, expect, it } from "vitest";
import type { RouteGeometry } from "./route-contract";
import { allocateRouteDistances } from "./route-distance-allocation";

function geometry(distances: number[]): RouteGeometry {
  return {
    isLoop: true,
    origin: [48.8566, 2.3522],
    returnLeg: null,
    coordinates: [],
    distanceKm: distances.reduce((total, distance) => total + distance, 0),
    durationMinutes: 0,
    legs: distances.map((distanceKm, index) => ({
      fromStopIndex: index,
      toStopIndex: index + 1,
      distanceKm,
      estimatedMinutes: 0,
    })),
    provider: "none",
    profile: null,
    mode: "fallback",
    estimated: true,
  };
}

describe("allocateRouteDistances", () => {
  it("sépare les liaisons d’origine et de retour de la collecte", () => {
    expect(allocateRouteDistances([geometry([1, 2, 1])], "loop", false)).toEqual({
      collectionDistanceKm: 2,
      originLinkDistanceKm: 2,
      collectionToOriginLinkRatio: 1,
    });
  });

  it("agrège les groupes et réserve la dernière liaison aux trajets ouverts avec arrivée", () => {
    expect(allocateRouteDistances([geometry([0.5, 1, 0.5]), geometry([1, 2, 1])], "open", true)).toEqual({
      collectionDistanceKm: 3,
      originLinkDistanceKm: 3,
      collectionToOriginLinkRatio: 1,
    });
  });

  it("ne calcule pas de ratio quand la liaison est nulle", () => {
    expect(allocateRouteDistances([geometry([0, 0])], "open", false)).toEqual({
      collectionDistanceKm: 0,
      originLinkDistanceKm: 0,
      collectionToOriginLinkRatio: null,
    });
  });

  it("signale une ventilation inconnue quand la géométrie positive ne fournit aucune jambe", () => {
    expect(allocateRouteDistances([{ ...geometry([]), distanceKm: 3 }], "loop", false)).toEqual({
      collectionDistanceKm: null,
      originLinkDistanceKm: null,
      collectionToOriginLinkRatio: null,
    });
  });

  it("signale une ventilation inconnue quand une jambe contient une distance invalide", () => {
    expect(allocateRouteDistances([geometry([Number.NaN, 1])], "loop", false)).toEqual({
      collectionDistanceKm: null,
      originLinkDistanceKm: null,
      collectionToOriginLinkRatio: null,
    });
  });
});
