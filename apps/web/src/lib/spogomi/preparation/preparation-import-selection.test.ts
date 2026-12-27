import { describe, expect, it } from "vitest";
import { assertSelectedImportRowsAllowed, importMappingMatches, selectImportRows } from "./preparation-import-selection";

const row = { rowNumber: 1, name: "Place 1", groupPreference: null, sourceRowId: "row-1", externalReference: null, orderReference: null, orderAlternativeReference: null, ticketStatus: null, ticketDeleted: null, sourceSystem: "manual_roster", sourceFingerprint: "hash-1" };
const preview = (overrides: Record<string, unknown> = {}) => ({ rows: [row, { ...row, rowNumber: 2 }], errors: [{ rowNumber: 2, code: "name_required", message: "Nom requis" }], mapping: { name: "Nom" }, sourceSystem: "manual_roster", conflictRowNumbers: [], ...overrides }) as never;

describe("SPOGOMI preparation import selection", () => {
  it("selects only eligible rows by default and rejects missing, erroneous or empty selections", () => {
    expect(selectImportRows(preview()).selectedRows).toEqual([row]);
    expect(selectImportRows(preview({ errors: [] }), [2]).selectedRows.map((item) => item.rowNumber)).toEqual([2]);
    expect(() => selectImportRows(preview({ rows: [row], errors: [] }), [])).toThrow(/sélectionnez explicitement/);
    expect(() => selectImportRows(preview(), [2])).toThrow(/invalide ou absente/);
    expect(() => selectImportRows(preview({ rows: [row], errors: [] }), [9])).toThrow(/invalide ou absente/);
    expect(() => selectImportRows(preview({ rows: [row], errors: [{ rowNumber: 1, code: "name_required", message: "Nom" }] }))).toThrow(/aucune ligne admissible/);
  });

  it("blocks unresolved ticket conflicts and compares the complete saved mapping context", () => {
    const ticketPreview = preview({ sourceSystem: "cachan_ticketing", conflictRowNumbers: [2, 4] });
    expect(() => assertSelectedImportRowsAllowed(ticketPreview, [{ ...row, rowNumber: 2 }] as never)).toThrow(/lignes 2 nécessitent/);
    expect(() => assertSelectedImportRowsAllowed(ticketPreview, [row] as never)).not.toThrow();
    expect(importMappingMatches({ name: "Nom" }, preview({ mapping: { name: "Nom" } }))).toBe(true);
    expect(importMappingMatches({ name: "Nom", __sheetName: "Inscrits" } as never, preview({ mapping: { name: "Nom" }, sheetName: "Inscrits", headerRow: 3 }))).toBe(false);
    expect(importMappingMatches({ name: "Autre" }, preview({ mapping: { name: "Nom" } }))).toBe(false);
  });
});
