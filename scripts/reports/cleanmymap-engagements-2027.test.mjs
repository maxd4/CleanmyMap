import test from "node:test";
import assert from "node:assert/strict";
import { calculateEngagements } from "./cleanmymap-engagements-2027.mjs";

test("the three illustrative targets use the central V2 profile and ADEME factors", () => {
  for (const [target, mass, hours, butts, walks20, walks50] of [
    [4140, 3320.220867, 664.044173, 132808, 17, 7],
    [6740, 5405.383730, 1081.076746, 216215, 28, 11],
    [10960, 8789.763454, 1757.952691, 351590, 44, 18],
  ]) {
    const result = calculateEngagements(target);
    assert.equal(result.status, "FEASIBLE_SCENARIO");
    assert.ok(Math.abs(result.wasteKg - mass) < 0.00001);
    assert.ok(Math.abs(result.personHours - hours) < 0.00001);
    assert.equal(result.butts, butts);
    assert.equal(result.cleanwalks20, walks20);
    assert.equal(result.cleanwalks50, walks50);
    assert.ok(Math.abs(result.carbonKgCo2e - target) < 1e-8);
    assert.ok(result.factorVersions.some(v => v.includes("ademe-bnr-plastic-incorporation-2021")));
  }
});
