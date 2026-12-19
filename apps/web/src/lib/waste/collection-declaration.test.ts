import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createActionSchema } from "@/lib/validation/action";
import { actionMeasurementSchemaFields } from "@/lib/validation/action-measurements";
import {
  projectCollectionBreakdown, projectCollectionMasses, validateCollectionDeclaration,
  UNKNOWN_COLLECTION_ROUTING, type CollectionDeclaration, type CollectionRouting,
} from "./collection-declaration";

function declaration(): CollectionDeclaration {
  return { version: 1, mode: "simple", simpleKg: { recyclablesKg: 1.1, glassKg: 0, householdWasteKg: 2.2 },
    detailedKg: { plastic: 2, aluminium: 0.1, steel: 0.2, metal: 0.3 }, remainderKg: 0.4,
    specialKg: null, wasteRouting: { ...UNKNOWN_COLLECTION_ROUTING }, buttsRouting: { ...UNKNOWN_COLLECTION_ROUTING } };
}
const schema = z.object(actionMeasurementSchemaFields);
function validate(d: CollectionDeclaration, total: number | null) {
  return validateCollectionDeclaration(d, projectCollectionBreakdown(d), total);
}

describe("collection declaration v1", () => {
  it("uses only the active mode and sums in tenths", () => {
    const d = declaration();
    expect(projectCollectionMasses(d, d.simpleKg)).toBe(3.3);
    d.mode = "detailed";
    expect(projectCollectionMasses(d, d.simpleKg)).toBe(3);
    expect(projectCollectionBreakdown(d).characterizationKg?.metal).toBe(0.6);
    d.mode = "simple";
    expect(projectCollectionMasses(d, d.simpleKg)).toBe(3.3);
  });
  it("requires explicit simple masses and an explicit detailed remainder", () => {
    const d = declaration();
    d.simpleKg.glassKg = null;
    expect(validate(d, null)).toMatch(/masses requises/);
    d.simpleKg = { recyclablesKg: 0, glassKg: 0, householdWasteKg: 0 };
    expect(validate(d, 0)).toBeNull();
    d.mode = "detailed";
    d.remainderKg = null;
    expect(validate(d, 2.6)).toMatch(/masses requises/);
    d.remainderKg = 0;
    expect(validate(d, 2.6)).toBeNull();
    d.detailedKg.plastic = null;
    expect(validate(d, 2.6)).toMatch(/masses requises/);
  });
  it("includes separately declared special waste once and rejects inconsistent totals", () => {
    const d = declaration();
    d.specialKg = 0.7;
    expect(projectCollectionMasses(d, d.simpleKg)).toBe(4);
    expect(validate(d, 3.3)).toMatch(/total/);
    expect(validate(d, 4)).toBeNull();
    expect(validateCollectionDeclaration(d, { recyclablesKg: 9 }, 4)).toMatch(/ventilation/);
  });
  it.each(["unknown", "not_planned", "planned", "declared", "verified"] as const)(
    "supports independent routing states %s", status => {
      const d = declaration();
      const routing: CollectionRouting = { status, destination: "provider", destinationName: "Collecteur",
        treatment: "material", verificationReference: "Reçu 1" };
      d.buttsRouting = routing;
      expect(validate(d, 3.3)).toBeNull();
      expect(d.wasteRouting.status).toBe("unknown");
      if (status === "verified") {
        d.buttsRouting.verificationReference = null;
        expect(validate(d, 3.3)).toMatch(/référence/);
      }
    },
  );
  it("rejects projections that invent or alter material masses", () => {
    const d = declaration();
    const simple = projectCollectionBreakdown(d);
    expect(validateCollectionDeclaration(d, { ...simple, otherWasteKg: 8 }, 3.3)).toMatch(/projection/);
    expect(validateCollectionDeclaration(d, { ...simple, characterizationKg: { plastic: 1 } }, 3.3)).toMatch(/projection/);
    d.mode = "detailed";
    const detailed = projectCollectionBreakdown(d);
    expect(validateCollectionDeclaration(d, detailed, 3)).toBeNull();
    expect(validateCollectionDeclaration(d, { ...detailed, characterizationKg: { ...detailed.characterizationKg, plastic: 1 } }, 3)).toMatch(/projection/);
  });
  it.each([
    ["not_planned", "not_planned"], ["planned", "not_planned"],
    ["not_planned", "planned"], ["planned", "planned"],
  ] as const)("keeps waste %s and butts %s independent", (waste, butts) => {
    const d = declaration();
    d.wasteRouting.status = waste;
    d.buttsRouting.status = butts;
    expect(validate(d, 3.3)).toBeNull();
    expect([d.wasteRouting.status, d.buttsRouting.status]).toEqual([waste, butts]);
  });
  it("enforces the active total through the create API schema", () => {
    const d = declaration();
    const base = { actorName: "Test", associationName: "Action spontanée", actionDate: "2026-04-22",
      locationLabel: "Quai nord", volunteersCount: 2, durationMinutes: 45, cigaretteButts: null };
    const breakdown = { ...projectCollectionBreakdown(d), collectionDeclaration: d };
    expect(createActionSchema.safeParse({ ...base, wasteKg: 3.3, wasteBreakdown: breakdown }).success).toBe(true);
    expect(createActionSchema.safeParse({ ...base, wasteKg: 4, wasteBreakdown: breakdown }).success).toBe(false);
    d.simpleKg.glassKg = null;
    expect(createActionSchema.safeParse({ ...base, wasteKg: 3.3, wasteBreakdown: breakdown }).success).toBe(false);
  });
  it("rejects unknown materials, invalid resolution and unsupported versions on the server", () => {
    const d = declaration();
    const payload = { wasteKg: 3.3, wasteBreakdown: { ...projectCollectionBreakdown(d), collectionDeclaration: d } };
    expect(schema.safeParse(payload).success).toBe(true);
    expect(schema.safeParse({ ...payload, wasteBreakdown: { collectionDeclaration: { ...d, version: 2 } } }).success).toBe(false);
    expect(schema.safeParse({ ...payload, wasteBreakdown: { collectionDeclaration: { ...d, detailedKg: { uranium: 1 } } } }).success).toBe(false);
    expect(schema.safeParse({ ...payload, wasteBreakdown: { collectionDeclaration: { ...d, remainderKg: 0.01 } } }).success).toBe(false);
  });
});
