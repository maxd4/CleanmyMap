import { describe, expect, it } from "vitest";
import { buildCreateActionPayload } from "./payload";
import { buildBaseForm } from "./payload.test-fixtures";

describe("cigarette butts measurement payload", () => {
  it("filters blank lots and maps entered lots into the canonical measurement payload", () => {
    const form = buildBaseForm();
    form.cigaretteButtsLots = [
      { id: "lot-1", source: "count", value: "12", condition: "propre" },
      { id: "lot-empty", source: "mass_kg", value: "", condition: "" },
    ];

    const payload = buildCreateActionPayload({
      form,
      declarationMode: "complete",
      effectiveManualDrawingEnabled: false,
      drawingIsValid: false,
      manualDrawing: null,
      isEntrepriseMode: false,
      linkedEventId: undefined,
    });

    expect(payload.cigaretteButtsLots).toEqual([
      { id: "lot-1", source: "count", value: 12, condition: "propre" },
    ]);
  });
});
