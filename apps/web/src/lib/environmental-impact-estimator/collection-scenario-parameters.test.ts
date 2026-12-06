import { describe, expect, it } from "vitest";
import {
  COLLECTION_ASSUMPTIONS,
  COLLECTION_ASSUMPTIONS_VERSION,
  COLLECTION_ILLUSTRATIVE_MIX,
  collectionScenario,
} from "./collection-scenario-parameters";

describe("V2 collection scenario scientific references", () => {
  it("keeps V2 rate units and historical high proxies traceable without treating them as measurements or maxima", () => {
    const rates = collectionScenario("central");
    const historicalDoc = "documentation/specs/empreinte-ia/SPECIFICATIONS_PLAN/19_SCENARIOS_OPENAI_15_MILLIARDS_ET_FIN_DE_VIE.md";

    expect(COLLECTION_ASSUMPTIONS_VERSION).toBe("collection-assumptions-v2.0");
    expect(COLLECTION_ASSUMPTIONS.wasteRate.unit).toBe("kg/person-hour");
    expect(COLLECTION_ASSUMPTIONS.buttRate.unit).toBe("butts/person-hour");
    expect(COLLECTION_ASSUMPTIONS.wasteRate.sources).toContain(historicalDoc);
    expect(COLLECTION_ASSUMPTIONS.buttRate.sources).toContain(historicalDoc);
    expect(COLLECTION_ASSUMPTIONS.wasteRate.provenance).toContain("HYPOTHESIS/PROXY");
    expect(COLLECTION_ASSUMPTIONS.buttRate.provenance).toContain("HYPOTHESIS/PROXY");
    expect(rates.wasteRate).toBe(5);
    expect(rates.buttRate).toBe(180);
    expect(COLLECTION_ASSUMPTIONS.wasteRate.high).toBe(9.9);
    expect(COLLECTION_ASSUMPTIONS.buttRate.high).toBe(380);
    expect(COLLECTION_ASSUMPTIONS.wasteRate.scope).toContain("pas un maximum");
    expect(COLLECTION_ASSUMPTIONS.buttRate.scope).toContain("non calibré");
  });

  it("keeps mixture shares normalized and composition provenance explicitly synthetic", () => {
    expect(COLLECTION_ILLUSTRATIVE_MIX.provenance).toContain("HYPOTHESIS/PROXY");
    for (const mix of [
      COLLECTION_ILLUSTRATIVE_MIX.plasticHeavy,
      COLLECTION_ILLUSTRATIVE_MIX.central,
      COLLECTION_ILLUSTRATIVE_MIX.metalRich,
    ]) {
      expect(Object.values(mix).reduce((sum, share) => sum + share, 0)).toBeCloseTo(1);
    }
  });
});
