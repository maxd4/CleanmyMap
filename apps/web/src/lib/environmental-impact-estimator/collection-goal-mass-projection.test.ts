import { describe, expect, it } from "vitest";
import { projectGoalCollectionMasses, projectCollectionShareScience } from "./collection-goal-mass-projection";
import { UNKNOWN_COLLECTION_ROUTING, type CollectionDeclaration } from "@/lib/waste/collection-declaration";
import type { parseCollectionDistribution } from "@/lib/actions/participation/collection-distribution-snapshot";

const declaration: CollectionDeclaration = { version: 1, mode: "detailed", simpleKg: {
  recyclablesKg: null, glassKg: null, householdWasteKg: null }, detailedKg: { plastic: 6, glass: 4 },
  remainderKg: 0, specialKg: null, wasteRouting: UNKNOWN_COLLECTION_ROUTING, buttsRouting: UNKNOWN_COLLECTION_ROUTING };
type View = ReturnType<typeof parseCollectionDistribution>;
const view = { declaration, source: { participants: [{ user_id: "user", id: "p" }] },
  projection: { wasteKg: { physical: 10 } }, massDistribution: {
    "personal:p": { "material:plastic": 6_000_000, "material:glass": 4_000_000 },
    "org:A": { "material:plastic": 3_000_000, "material:glass": 2_000_000 },
  } } as unknown as View;
const alloc = (id: string, quantity: number, createdAt: string) => ({ id, actionId: "action", metric: "wasteKg" as const, quantity, createdAt });
const sum = (values: Record<string, number>) => Object.values(values).reduce((a, b) => a + b, 0);

describe("goal collection mass projection", () => {
  it("conserves each category across multiple goals and releases revoked quantities", () => {
    const views = new Map([["action", view]]);
    const a = alloc("a", 6_000_000, "2026-01-01");
    const b = alloc("b", 3_000_000, "2026-01-02");
    const result = projectGoalCollectionMasses(views, "personal:user", [b, a]);
    expect(result.allocations.a.masses).toEqual({ "material:plastic": 3_600_000, "material:glass": 2_400_000 });
    expect(sum(result.allocations.b.masses)).toBe(3_000_000);
    expect(sum(result.available.get("action")!)).toBe(1_000_000);
    const revoked = projectGoalCollectionMasses(views, "personal:user", [a]);
    expect(sum(revoked.available.get("action")!)).toBe(4_000_000);
    const organization = projectGoalCollectionMasses(views, "org:A", [b]);
    expect(sum(organization.available.get("action")!)).toBe(2_000_000);
  });
  it("invalidates an overdrawn or missing source and never exposes another owner", () => {
    const views = new Map([["action", view]]);
    expect(projectGoalCollectionMasses(views, "personal:other", [alloc("a", 1, "1")]).allocations).toEqual({});
    const result = projectGoalCollectionMasses(views, "org:A", [alloc("a", 6_000_000, "1"), alloc("b", 1, "2")]);
    expect(result.allocations).toEqual({});
    expect(result.available.has("action")).toBe(false);
  });
  it("uses the scientific projection without converting water risk into a climate credit", () => {
    const science = projectCollectionShareScience(view, { "material:plastic": 1_000_000 }, 2);
    expect(science.conditionalKgCo2e).toBeNull();
    expect(science.waterQualification).toBe("educational_proxy");
    expect(science.waterRiskLiters).toBeGreaterThan(0);
  });
});
