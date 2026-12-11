import { describe, expect, it } from "vitest";
import { allocateTrainingEnergy, amortizationTasks, comparableEnergyRatio, TRAINING_IMPACT_EVIDENCE } from "./training-impact";

describe("training impact teaching scenarios", () => {
  it("keeps exact boundaries and unknown or peak estimates out of energy ratios", () => {
    const training = { modelId: "fictional/model", modelVersion: "v1", kwh: 1200, boundary: "it_total" as const };
    expect(comparableEnergyRatio(training, { ...training, kwh: 0.3 })).toBe(4000);
    expect(comparableEnergyRatio(training, { ...training, modelVersion: "v2", kwh: 0.3 })).toBeNull();
    expect(comparableEnergyRatio(training, { ...training, modelId: "another/model", kwh: 0.3 })).toBeNull();
    expect(comparableEnergyRatio(training, { ...training, boundary: "facility_total", kwh: 0.3 })).toBeNull();
    expect(comparableEnergyRatio(training, { ...training, kwh: 0 })).toBeNull();
    const peak = { ...training, boundary: "peak_capacity_estimate" as const };
    expect(comparableEnergyRatio(peak, { ...peak, kwh: 1 })).toBeNull();
    expect(comparableEnergyRatio({ ...peak, methodologyCompatible: true }, { ...peak, methodologyCompatible: true, kwh: 1 })).toBe(1200);
  });
  it("allocates hypothetically while preserving the historical total and NA inputs", () => {
    expect(allocateTrainingEnergy(1200, 1000, 100, 0.03)).toEqual({ perPersonKwh: 1.2, perPersonDayKwh: 0.012, fleetPaybackDays: 40, personalPaybackDays: 40000 });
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
