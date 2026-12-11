import { describe, expect, it } from "vitest";
import { allocateTrainingEnergy, amortizationTasks, comparableEnergyRatio, TRAINING_IMPACT_EVIDENCE } from "./training-impact";

describe("training impact teaching scenarios", () => {
  it("keeps exact boundaries and unknown or peak estimates out of energy ratios", () => {
    expect(comparableEnergyRatio({ kwh: 1200, boundary: "it_total" }, { kwh: 0.3, boundary: "it_total" })).toBe(4000);
    expect(comparableEnergyRatio({ kwh: 1200, boundary: "it_total" }, { kwh: 0.3, boundary: "facility_total" })).toBeNull();
    expect(comparableEnergyRatio({ kwh: 1200, boundary: "it_total" }, { kwh: 0, boundary: "it_total" })).toBeNull();
    expect(comparableEnergyRatio({ kwh: 1200, boundary: "peak_capacity_estimate" }, { kwh: 1, boundary: "peak_capacity_estimate" })).toBeNull();
    expect(comparableEnergyRatio({ kwh: 1200, boundary: "peak_capacity_estimate", methodologyCompatible: true }, { kwh: 1, boundary: "peak_capacity_estimate", methodologyCompatible: true })).toBe(1200);
  });
  it("allocates hypothetically while preserving the historical total and NA inputs", () => {
    expect(allocateTrainingEnergy(1200, 1000, 100, 0.03)).toEqual({ perPersonKwh: 1.2, perPersonDayKwh: 0.012, fleetPaybackDays: 40 });
    expect(allocateTrainingEnergy(null, 1000, 100, 0.03)).toBeNull();
    expect(allocateTrainingEnergy(1200, 0, 100, 0.03)).toBeNull();
    expect(TRAINING_IMPACT_EVIDENCE.find((proof) => proof.modelVersion.includes("QLoRA"))?.energyKwh).toBeNull();
  });
  it("requires comparable tasks, positive savings, and acceptable quality for amortization", () => {
    expect(amortizationTasks(100, 0.5, 0.25, true, true)).toBe(400);
    expect(amortizationTasks(100, 0.25, 0.5, true, true)).toBeNull();
    expect(amortizationTasks(100, 0.5, 0.25, false, true)).toBeNull();
    expect(amortizationTasks(100, 0.5, 0.25, true, false)).toBeNull();
  });
});
