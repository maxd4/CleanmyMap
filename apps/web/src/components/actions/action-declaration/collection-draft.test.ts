import { describe, expect, it } from "vitest";
import { collectionDraftToDeclaration, createCollectionDraft, getDraftCollectionTotal, hydrateCollectionDraft } from "./collection-draft";

const simple = { wasteKg: "99", wasteRecyclablesKg: "1.1", wasteGlassKg: "0", wasteHouseholdKg: "2.2" };
describe("collection draft", () => {
  it("round trips both modes without exposing private prices", () => {
    const draft = createCollectionDraft();
    draft.mode = "detailed";
    draft.detailedKg = { plastic: "1.2", steel: "0" };
    draft.remainderKg = "0.3";
    draft.specialKg = "0.5";
    draft.privatePrice = { status: "paid", euros: "12", changed: true };
    const declaration = collectionDraftToDeclaration(draft, simple);
    expect(JSON.stringify(declaration)).not.toContain("euros");
    const restored = hydrateCollectionDraft(declaration)!;
    expect(restored.privatePrice).toBeNull();
    expect(restored.detailedKg).toEqual({ plastic: "1.2", steel: "0" });
    expect(getDraftCollectionTotal(restored, simple)).toBe(2);
    restored.mode = "simple";
    expect(getDraftCollectionTotal(restored, simple)).toBe(3.8);
  });
  it("rejects invalid active values while preserving inactive drafts", () => {
    const draft = createCollectionDraft();
    draft.detailedKg = { plastic: "-1" };
    expect(getDraftCollectionTotal(draft, simple)).toBe(3.3);
    draft.mode = "detailed";
    draft.remainderKg = "0";
    expect(getDraftCollectionTotal(draft, simple)).toBeNull();
    draft.detailedKg = { plastic: "1" };
    draft.specialKg = "invalid";
    expect(getDraftCollectionTotal(draft, simple)).toBeNull();
    expect(hydrateCollectionDraft({ version: 2 })).toBeNull();
    expect(hydrateCollectionDraft(null)).toBeNull();
  });
});
