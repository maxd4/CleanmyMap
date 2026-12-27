import { describe, expect, it } from "vitest";
import { resolveRouteEvacuationReferences } from "./route-evacuation-reference";
import type { RouteEvacuationReferenceCandidate } from "./route-evacuation-reference";

const provenance = { label: "Source autorisée", url: "https://example.test/evacuation", updatedAt: "2026-12-01" };
const candidate = (id: string, longitude: number): RouteEvacuationReferenceCandidate => ({
  id,
  label: `Point ${id}`,
  latitude: 48.8566,
  longitude,
  provenance,
});

describe("resolveRouteEvacuationReferences", () => {
  it("retourne les repères autorisés dans le rayon, triés par distance avec leur provenance", () => {
    const result = resolveRouteEvacuationReferences(
      { latitude: 48.8566, longitude: 2.3522 },
      [candidate("farther", 2.362), candidate("nearer", 2.354)],
    );

    expect(result.status).toBe("available");
    expect(result.references.map(({ id }) => id)).toEqual(["nearer", "farther"]);
    expect(result.references[0]).toMatchObject({ label: "Point nearer", provenance, distanceMeters: expect.any(Number) });
    expect(result.references[1]!.distanceMeters).toBeLessThanOrEqual(result.radiusMeters);
  });

  it("renvoie une indisponibilité explicite quand aucune source autorisée ou aucun point proche n’existe", () => {
    expect(resolveRouteEvacuationReferences(null, []).reason).toBe("source-unavailable");
    const outsideRadius = resolveRouteEvacuationReferences(
      { latitude: 48.8566, longitude: 2.3522 },
      [candidate("far", 2.38)],
    );
    expect(outsideRadius).toMatchObject({ status: "unavailable", reason: "no-nearby-references", references: [] });
  });

  it("rejette une arrivée invalide sans fabriquer de coordonnée", () => {
    const invalidArrival = resolveRouteEvacuationReferences(
      { latitude: 91, longitude: 2.3522 },
      [candidate("point", 2.3523)],
    );
    expect(invalidArrival).toMatchObject({ status: "unavailable", reason: "invalid-arrival", references: [] });
  });

  it("plafonne le rayon à 1 500 m et conserve un rayon valide inférieur", () => {
    const arrival = { latitude: 48.8566, longitude: 2.3522 };
    const references = [candidate("point", 2.3523)];

    expect(resolveRouteEvacuationReferences(arrival, references, 5_000).radiusMeters).toBe(1_500);
    expect(resolveRouteEvacuationReferences(arrival, references, 500).radiusMeters).toBe(500);
  });

  it.each([0, -1, Number.NaN])("remplace le rayon invalide %s par le plafond canonique", (radius) => {
    const result = resolveRouteEvacuationReferences(
      { latitude: 48.8566, longitude: 2.3522 },
      [candidate("point", 2.3523)],
      radius,
    );

    expect(result.radiusMeters).toBe(1_500);
  });

  it.each(["javascript:alert(1)", "http://example.test/source", "https://[malformed"])(
    "exclut une provenance URL invalide ou non HTTPS: %s",
    (url) => {
      const invalid = { ...candidate("invalid", 2.3523), provenance: { ...provenance, url } };
      const result = resolveRouteEvacuationReferences(
        { latitude: 48.8566, longitude: 2.3522 },
        [invalid],
      );

      expect(result).toMatchObject({ status: "unavailable", reason: "no-nearby-references", references: [] });
    },
  );

  it("garde les provenances HTTPS valides et exclut les autres candidats", () => {
    const valid = candidate("valid", 2.3523);
    const invalid = { ...candidate("invalid", 2.3524), provenance: { ...provenance, url: "http://example.test" } };
    const result = resolveRouteEvacuationReferences(
      { latitude: 48.8566, longitude: 2.3522 },
      [invalid, valid],
    );

    expect(result.references.map(({ id }) => id)).toEqual(["valid"]);
  });
});
