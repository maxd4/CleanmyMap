import { describe, expect, it } from "vitest";
import { UNKNOWN_COLLECTION_ROUTING, type CollectionDeclaration } from "@/lib/waste/collection-declaration";
import { buildActionCollectionBalance } from "./action-collection-balance";

const route = { ...UNKNOWN_COLLECTION_ROUTING, status: "declared" as const, treatment: "material" as const,
  destination: "provider" as const, destinationName: "Filière" };
const declaration: CollectionDeclaration = {
  version: 1, mode: "simple", simpleKg: { recyclablesKg: 2, glassKg: 3, householdWasteKg: 5 },
  detailedKg: {}, remainderKg: null, specialKg: null, wasteRouting: route, buttsRouting: route,
};

describe("action collection balance", () => {
  it("keeps historical and malformed data distinct, and never exposes private prices", () => {
    expect(buildActionCollectionBalance({ wasteBreakdown: { verreKg: 2 }, wasteKg: 2 })).toBeNull();
    const invalid = buildActionCollectionBalance({ wasteBreakdown: { collectionDeclaration: { version: 9 } }, wasteKg: 2 });
    expect(invalid?.inputStatus).toBe("incomplete");
    expect(invalid?.climate.totalKgCo2e).toBeNull();
    const result = buildActionCollectionBalance({ wasteBreakdown: { collectionDeclaration: declaration,
      privatePrice: { amountCents: 12345 } }, wasteKg: 10, cigaretteButts: 4 });
    expect(JSON.stringify(result)).not.toContain("12345");
    expect(result?.waterRisk.liters).toBe(2000);
    expect(result?.shares.assignedWasteCount).toBeNull();
  });

  it("keeps both recycling declarations independent in all four configurations", () => {
    for (const waste of [false, true]) for (const butts of [false, true]) {
      const result = buildActionCollectionBalance({ wasteBreakdown: { collectionDeclaration: { ...declaration,
        wasteRouting: waste ? route : UNKNOWN_COLLECTION_ROUTING,
        buttsRouting: butts ? route : UNKNOWN_COLLECTION_ROUTING } }, wasteKg: 10, cigaretteButts: 0,
        collectorsCount: 2, collectorsCountProvenance: "user_confirmed", durationMinutes: 30,
        attributions: [
          { wasteKind: "quote_part", wasteKg: 4, cigaretteButtsKind: "individual", wasteInconsistent: false, cigaretteButtsInconsistent: false },
          { wasteKind: "individual", cigaretteButtsKind: "quote_part", cigaretteButts: 0, wasteInconsistent: true, cigaretteButtsInconsistent: false },
        ] });
      expect(result?.routing?.waste.status).toBe(waste ? "declared" : "unknown");
      expect(result?.routing?.butts.status).toBe(butts ? "declared" : "unknown");
      expect(result?.physical.rows[1].carbonKgCo2e !== null).toBe(waste);
      expect(result?.shares).toMatchObject({ indicativeDenominator: 2, assignedWasteCount: 1, assignedButtsCount: 1,
        individualWasteCount: 0, individualButtsCount: 1, assignedWasteRange: { min: 4, max: 4 }, assignedButtsRange: { min: 0, max: 0 } });
      expect(result?.collectionEfficiency.kgPerCollectorHour).toBe(10);
      expect(result?.waterRisk.liters).toBe(0);
    }
  });

  it("does not turn a proposed or historical collector count into observed productivity", () => {
    const result = buildActionCollectionBalance({ wasteBreakdown: { collectionDeclaration: declaration },
      wasteKg: 10, collectorsCount: 2, collectorsCountProvenance: "participant_total_default", durationMinutes: 30 });
    expect(result?.shares.indicativeDenominator).toBeNull();
    expect(result?.collectionEfficiency.kgPerCollectorHour).toBeNull();
  });
});
