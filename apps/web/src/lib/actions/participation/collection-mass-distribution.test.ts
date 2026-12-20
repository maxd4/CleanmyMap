import { describe, expect, it } from "vitest";
import { UNKNOWN_COLLECTION_ROUTING, type CollectionDeclaration } from "@/lib/waste/collection-declaration";
import { projectCollectionDistribution, type DistributionSource } from "./collection-distribution";
import { partitionMass, projectCollectionMassDistribution } from "./collection-mass-distribution";

const declaration: CollectionDeclaration = { version: 1, mode: "detailed", simpleKg: {
  recyclablesKg: null, glassKg: null, householdWasteKg: null }, detailedKg: { plastic: 6, glass: 3 },
  remainderKg: 1, specialKg: null, wasteRouting: UNKNOWN_COLLECTION_ROUTING, buttsRouting: UNKNOWN_COLLECTION_ROUTING };
function source(): DistributionSource {
  return { wasteKg: 10, butts: 7, collectorsCount: 2, attributionVersion: "collectors-v1",
    structures: [{ key: "a", entryId: "directory-a", organizationId: "A" }, { key: "b", entryId: "directory-b", organizationId: null }],
    participants: ["p", "q"].map(id => ({ id, user_id: id, participation_status: "confirmed", collection_status: "collected",
      measurement: {}, decision: id === "p" ? "personal" : "collective", organizationId: null, revision: 1 })) };
}
const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

describe("collection mass distribution", () => {
  it("partitions integer units deterministically and refuses excess", () => {
    expect(partitionMass(2, { c: 1, a: 1, b: 1 })).toEqual({ a: 1, b: 1, c: 0 });
    expect(partitionMass(0, { a: 0 })).toEqual({ a: 0 });
    expect(() => partitionMass(4, { a: 3 })).toThrow();
    expect(() => partitionMass(1, { a: -1 })).toThrow();
  });
  it("conserves every material and owner through transfers and corrections", () => {
    const input = source();
    for (const decision of ["personal", "organization", "collective"] as const) {
      input.participants[0].decision = decision;
      input.participants[0].organizationId = decision === "organization" ? "A" : null;
      const metric = projectCollectionDistribution(input).wasteKg;
      const result = projectCollectionMassDistribution(declaration, metric)!;
      expect(sum(Object.values(result).flatMap(Object.values))).toBe(10_000_000);
      expect(sum(Object.values(result).map(x => x["material:plastic"]))).toBe(6_000_000);
      expect(sum(Object.values(result).map(x => x["material:glass"]))).toBe(3_000_000);
      expect(sum(Object.values(result).map(x => x["category:remainder"]))).toBe(1_000_000);
      expect(sum(Object.values(result["entry:directory-b"]))).toBe(Math.round(metric.organizations.get("entry:directory-b")!.effective * 1_000_000));
    }
  });
  it("keeps missing, inconsistent and unsupported declarations unavailable", () => {
    const metric = projectCollectionDistribution(source()).wasteKg;
    expect(projectCollectionMassDistribution(null, metric)).toBeNull();
    expect(projectCollectionMassDistribution({ ...declaration, remainderKg: 2 }, metric)).toBeNull();
    expect(projectCollectionMassDistribution(declaration, { ...metric, unassigned: null })).toBeNull();
  });
});
