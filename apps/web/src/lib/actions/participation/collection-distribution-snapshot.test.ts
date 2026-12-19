import { describe, expect, it } from "vitest";
import { parseCollectionDistribution } from "./collection-distribution-snapshot";

describe("collection distribution snapshot", () => {
  it("uses SQL identities and computes exact quantities only in TypeScript", () => {
    const ids = [
      "11111111-1111-4111-8111-111111111111",
      "22222222-2222-4222-8222-222222222222",
      "33333333-3333-4333-8333-333333333333",
    ];
    const organization = "44444444-4444-4444-8444-444444444444";
    const view = parseCollectionDistribution({
      revision: "a".repeat(32),
      action: { waste_kg: 1, cigarette_butts: 5, collectors_count: 0, notes: null },
      participants: [], decisions: [], options: [], organizationRole: null,
      structures: ids.map((key, index) => ({ key, entryId: "entry-" + index, organizationId: index === 0 ? organization : null })),
    }, "action");
    expect(view.source.structures[0]?.organizationId).toBe(organization);
    const waste = view.projection.wasteKg.organizations;
    const butts = view.projection.butts.organizations;
    expect(waste.get("org:" + organization)?.effective).toBe(0.333334);
    expect([...waste.values()].reduce((sum, item) => sum + Math.round(item.effective * 1_000_000), 0)).toBe(1_000_000);
    expect([...butts.values()].reduce((sum, item) => sum + item.effective, 0)).toBe(5);
    expect(view.projection.wasteKg.unassigned).toBe(0);
  });

  it("rejects a snapshot that drops the organization identity field", () => {
    expect(() => parseCollectionDistribution({
      revision: "a".repeat(32), action: { waste_kg: null, cigarette_butts: null, collectors_count: null, notes: null },
      participants: [], decisions: [], options: [], organizationRole: null,
      structures: [{ key: "11111111-1111-4111-8111-111111111111", entryId: "entry" }],
    }, "action")).toThrow();
  });
});
