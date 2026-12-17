import { describe, expect, it } from "vitest";
import { INITIAL_ANNUAIRE_ENTRIES } from "@/components/sections/rubriques/annuaire/seed-index";
import { PARIS_PUBLIC_CLEANLINESS_DATASET } from "@/lib/partners/public-cleanliness-organization";
import { getPublicCigaretteButtOffers } from "./cigarette-butt-offers";

const actors = [
  "asso-megots-alcome", "asso-megots-ecomegot", "asso-megots-cyclope",
  "asso-megots-tchaomegot", "operator-ckfd", "operator-mego",
];

describe("public cigarette butt offers", () => {
  it("uses only existing directory and institutional identities, including downstream operators", () => {
    const ids = new Set(INITIAL_ANNUAIRE_ENTRIES.map((entry) => entry.id));
    const nodes = new Set(PARIS_PUBLIC_CLEANLINESS_DATASET.nodes.map((node) => node.id));
    const offers = actors.flatMap(getPublicCigaretteButtOffers);
    expect(offers).toHaveLength(6);
    expect(new Set(offers.map((offer) => offer.id)).size).toBe(offers.length);
    for (const offer of offers) {
      expect(ids.has(offer.actorId)).toBe(true);
      expect(nodes.has(offer.actorId)).toBe(true);
      for (const destination of offer.destinations) {
        if (destination.actorId !== null) expect(ids.has(destination.actorId)).toBe(true);
      }
      expect(offer.groundButtsAcceptance).toBe("unknown");
      expect(offer.delivery.dropOff).toBeNull();
      expect(offer.sources.length).toBeGreaterThan(0);
      expect(offer.sources.every((source) => source.url.startsWith("https://") && /^\d{4}-\d{2}-\d{2}$/.test(source.reviewedAt))).toBe(true);
      expect(Object.keys(offer).sort()).toEqual([
        "acceptanceConditions", "actorId", "audiences", "commercialCapacity", "delivery",
        "destinations", "groundButtsAcceptance", "id", "minimumLotKg", "packaging",
        "price", "roles", "sources", "territory",
      ].sort());
    }
    expect(getPublicCigaretteButtOffers("MéGO!")).toEqual([]);
    expect(getPublicCigaretteButtOffers("__proto__")).toEqual([]);
  });

  it("separates REP, intermediaries, material recovery and energy recovery", () => {
    expect(getPublicCigaretteButtOffers(actors[0])[0].roles).not.toContain("collection");
    expect(getPublicCigaretteButtOffers(actors[1])[0].destinations.map((d) => d.process)).toEqual(["energy"]);
    expect(getPublicCigaretteButtOffers(actors[2])[0].roles).not.toContain("material_recovery");
    expect(getPublicCigaretteButtOffers(actors[4])[0].roles).toContain("consolidation");
    expect(getPublicCigaretteButtOffers(actors[4])[0].destinations[0].actorId).toBe("operator-mego");
  });

  it("never equates unknown or quotation prices with conditional free pickup", () => {
    const municipal = getPublicCigaretteButtOffers(actors[0])[0];
    expect(municipal.minimumLotKg).toBe(100);
    expect(municipal.price).toMatchObject({ kind: "conditional_free", amount: 0, unit: "pickup" });
    expect(municipal.price.commitment).toBeTruthy();
    for (const id of [actors[1], actors[2], actors[4], actors[5]]) {
      expect(getPublicCigaretteButtOffers(id)[0].price.amount).toBeNull();
    }
    const kit = getPublicCigaretteButtOffers(actors[3])[0];
    expect(kit.price).toMatchObject({ kind: "published", amount: 55, currency: "EUR", tax: null, unit: "kit" });
    expect(kit.price.fees).toBeTruthy();
    expect(kit.commercialCapacity).toEqual({ liters: 5, advertisedButts: 3500 });
    expect(kit.minimumLotKg).toBeNull();
  });
});
