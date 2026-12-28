import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const read = (relativePath: string) => readFileSync(`${root}/src/${relativePath}`, "utf8");

describe("waste UX registry wiring", () => {
  it("uses the shared selector in the targeted forms", () => {
    expect(read("components/actions/quick-signalement-form.tsx")).toContain("WasteCategorySelector");
    expect(read("components/actions/quick-signalement-form.tsx")).toContain("TrashSpotterObservationForm");
    expect(read("components/actions/action-declaration/before/planned-action-waste-section.tsx")).toContain("WasteCategorySelector");
    expect(read("components/actions/action-declaration/sections/harvest-waste-section.tsx")).toContain("WasteCharacterizationSelector");
  });

  it("does not retain the former local quick-report category catalog", () => {
    const quickForm = read("components/actions/quick-signalement-form.tsx");
    expect(quickForm).not.toContain("const WASTE_TYPES");
    expect(quickForm).not.toContain('id: "megots"');
    expect(quickForm).not.toContain('id: "plastique"');
    expect(quickForm).not.toContain('id: "mixte"');
  });

  it("keeps Quick Signalement state selection and clean-place category isolation explicit", () => {
    const quickForm = read("components/actions/quick-signalement-form.tsx");
    expect(quickForm).toContain("État observé du lieu");
    expect(quickForm).toContain('setRecordType("clean_place")');
    expect(quickForm).toContain("Les catégories déchets sont désactivées");
    expect(quickForm).toContain("buildQuickSignalementPayload");
  });

  it("keeps the storage boundary explicit", () => {
    expect(read("components/actions/action-declaration/payload-preparation.ts")).toContain("expectedWasteCategories");
    expect(read("components/sections/rubriques/use-trash-spotter.ts")).not.toContain("createSpot");
  });

  it("never persists precise geolocation in the anonymous signalement draft", () => {
    const quickForm = read("components/actions/quick-signalement-form.tsx");
    const anonymousBranch = quickForm.match(
      /if \(!params\.isAuthenticated\) \{[\s\S]*?params\.setAuthRequired\(true\);/,
    )?.[0];
    const pendingDraftWriter = quickForm.match(
      /function savePendingQuickSignalementDraft\(params:[\s\S]*?\n\}/,
    )?.[0];

    expect(anonymousBranch).toContain("savePendingQuickSignalementDraft(params)");
    expect(anonymousBranch).not.toContain("location");
    expect(pendingDraftWriter).toContain("recordType: params.recordType");
    expect(pendingDraftWriter).toContain("selectedCategories: params.selectedCategories");
    expect(pendingDraftWriter).not.toContain("params.location");
    expect(quickForm).not.toContain("draft.location");
  });

  it("keeps the selector usable on narrow and wide layouts", () => {
    const selector = read("components/waste/waste-category-selector.tsx");
    expect(selector).toContain("min-h-12");
    expect(selector).toContain("sm:grid-cols-2");
    expect(selector).toContain("focus-visible:ring-2");
  });
});
