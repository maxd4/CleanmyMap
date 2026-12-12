import { describe, expect, it } from "vitest";
import { TERRITORIAL_WASTE_REFERENCES as refs, TERRITORIAL_WASTE_METRICS } from "./collection-territorial-references";
const byId = (id: string) => refs.find(row => row.id === id)!;
describe("territorial waste reference boundaries", () => {
  it("distinguishes overall recycling, capture, sorting output and recycling routing", () => {
    expect(byId("paris-total-2024").metric).toBe("TOTAL_RECYCLING");
    expect(byId("paris-capture-mixed-2024").percent).toBe(29);
    expect(byId("fr-capture-mixed-2024").percent).toBe(42);
    expect(byId("paris-capture-glass-2024").percent).toBe(59);
    expect(byId("fr-capture-glass-2024").percent).toBe(73);
    expect(byId("paris-sort-output-2024").percent).toBeCloseTo(100 * 77695 / 106364);
    expect(byId("paris-mixed-recycling-route-2024").percent).toBeCloseTo(100 * 77695 / 363172);
    expect(byId("fr-packaging-recycling-2024").metric).toBe("PACKAGING_RECYCLING");
  });
  it("preserves geography, year, scope, provenance and distinct denominators", () => {
    expect(new Set(refs.map(row => row.id)).size).toBe(refs.length);
    for (const row of refs) {
      expect(row.percent >= 0 && row.percent <= 100).toBe(true);
      expect(Boolean(row.scope.fr && row.scope.en && row.source && row.sourceLocation && TERRITORIAL_WASTE_METRICS[row.metric])).toBe(true);
      if (row.calculation) expect(row.percent).toBeCloseTo(100 * row.calculation.numeratorTonnes / row.calculation.denominatorTonnes);
    }
    expect(byId("fr-total-2023").year).toBe(2023);
    expect(byId("fr-capture-mixed-2024").territory).toBe("FR_METROPOLITAN");
    expect(byId("paris-residual-incineration-2024").percent + byId("paris-residual-landfill-2024").percent).toBeCloseTo(100);
  });
});
