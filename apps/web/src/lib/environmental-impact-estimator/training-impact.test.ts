import { describe, expect, it } from "vitest";
import { allocateTrainingEnergy, amortizationTasks, comparableEnergyRatio, TRAINING_IMPACT_EVIDENCE } from "./training-impact";
import { AI_MODEL_CATALOG } from "./model-catalog";

const training = { modelId: "fictional/model", modelVersion: "v1", phase: "pretraining" as const, kwh: 1200, boundary: "it_total" as const, boundaryQualified: true, methodologyId: "same-it-method-v1" };
const inference = { ...training, phase: "inference" as const, kwh: 0.3 };

describe("training impact teaching scenarios", () => {
  it("compares energy only for known identities, compatible phases and qualified equal boundaries", () => {
    expect(comparableEnergyRatio(training, inference)).toBe(4000);
    expect(comparableEnergyRatio({ ...training, modelVersion: " " }, inference)).toBeNull();
    expect(comparableEnergyRatio({ ...training, modelId: "" }, inference)).toBeNull();
    expect(comparableEnergyRatio(training, { ...inference, modelId: "another/model" })).toBeNull();
    expect(comparableEnergyRatio(training, { ...inference, modelVersion: "v2" })).toBeNull();
    expect(comparableEnergyRatio({ ...training, phase: "inference" }, inference)).toBeNull();
    expect(comparableEnergyRatio(training, { ...inference, phase: "post_training" })).toBeNull();
    expect(comparableEnergyRatio(training, { ...inference, boundary: "facility_total" })).toBeNull();
    expect(comparableEnergyRatio({ ...training, boundary: "unknown" }, { ...inference, boundary: "unknown" })).toBeNull();
    expect(comparableEnergyRatio({ ...training, boundaryQualified: false }, inference)).toBeNull();
    expect(comparableEnergyRatio(training, { ...inference, methodologyId: "different-method" })).toBeNull();
    expect(comparableEnergyRatio(training, { ...inference, kwh: 0 })).toBeNull();
    expect(comparableEnergyRatio(training, { ...inference, kwh: Number.NaN })).toBeNull();
    expect(comparableEnergyRatio({ ...training, kwh: Number.POSITIVE_INFINITY }, inference)).toBeNull();
    expect(comparableEnergyRatio({ ...training, kwh: Number.MAX_VALUE }, { ...inference, kwh: Number.MIN_VALUE })).toBeNull();
    const peak = { ...training, boundary: "peak_capacity_estimate" as const, boundaryQualified: false };
    expect(comparableEnergyRatio(peak, { ...inference, boundary: peak.boundary })).toBeNull();
    expect(comparableEnergyRatio({ ...peak, methodologyId: "peak-method", boundaryQualified: true }, { ...inference, boundary: peak.boundary, methodologyId: "peak-method" })).toBeNull();
  });

  it("allocates hypothetically and rejects NA, invalid or non-finite scenarios", () => {
    expect(allocateTrainingEnergy(1200, 1000, 100, 0.03)).toEqual({ perPersonKwh: 1.2, perPersonDayKwh: 0.012, fleetPaybackDays: 40, personalPaybackDays: 40000 });
    expect(allocateTrainingEnergy(2400, 2000, 100, 0.03)?.perPersonDayKwh).toBe(0.012);
    expect(allocateTrainingEnergy(null, 1000, 100, 0.03)).toBeNull();
    expect(allocateTrainingEnergy(0, 1000, 100, 0.03)).toBeNull();
    expect(allocateTrainingEnergy(1200, 0, 100, 0.03)).toBeNull();
    expect(allocateTrainingEnergy(1200, Number.NaN, 100, 0.03)).toBeNull();
    expect(allocateTrainingEnergy(Number.MAX_VALUE, Number.MIN_VALUE, 100, 0.03)).toBeNull();
    expect(TRAINING_IMPACT_EVIDENCE.find((proof) => proof.modelVersion.includes("QLoRA"))?.energyKwh.value).toBe(1120);
    expect(TRAINING_IMPACT_EVIDENCE.find((proof) => proof.modelVersion.includes("QLoRA"))?.energyKwh.provenance).toBe("DERIVED");
    expect(TRAINING_IMPACT_EVIDENCE.find((proof) => proof.modelVersion === "Llama 3.2 3B")?.energyKwh.value).toBe(322000);
    const llama31 = TRAINING_IMPACT_EVIDENCE.find((proof) => proof.modelVersion === "Llama 3.1 8B Instruct");
    expect(llama31?.carbonMarketBasedKg.value).toBe(0);
    expect(llama31?.carbonMarketBasedKg.provenance).toBe("PUBLISHED");
    const gemini = TRAINING_IMPACT_EVIDENCE.find((proof) => proof.recordId.includes("gemini-apps-text"));
    expect(gemini?.energyKwh.value).toBe(0.00024);
    expect(gemini?.carbonUnclassifiedKg.value).toBe(0.00003);
    expect(gemini?.waterConsumedLitres.value).toBe(0.00026);
    const deepseek = TRAINING_IMPACT_EVIDENCE.find((proof) => proof.recordId.includes("deepseek-r1-distill"));
    expect(deepseek?.energyKwh.provenance).toBe("NA");
    const bloomServing = TRAINING_IMPACT_EVIDENCE.find((proof) => proof.recordId.includes("experimental-inference"));
    expect(bloomServing?.energyKwh.value).toBe(914);
    expect(bloomServing?.carbonUnclassifiedKg?.value).toBe(340);
    expect(bloomServing?.boundary).not.toBe(TRAINING_IMPACT_EVIDENCE[0].boundary);
  });

  it("attaches every evidence record to one stable canonical catalog identity", () => {
    const catalogIds = new Set(AI_MODEL_CATALOG.map((model) => model.id));
    expect(TRAINING_IMPACT_EVIDENCE.every((proof) => catalogIds.has(proof.modelId))).toBe(true);
    expect(new Set(TRAINING_IMPACT_EVIDENCE.map((proof) => proof.recordId)).size).toBe(TRAINING_IMPACT_EVIDENCE.length);
  });

  it("requires comparable tasks, positive savings, and acceptable quality for amortization", () => {
    expect(amortizationTasks(100, 0.5, 0.25, true, true)).toBe(400);
    expect(amortizationTasks(50, 0.5, 0.25, true, true)).toBe(200);
    expect(amortizationTasks(100, 0.25, 0.5, true, true)).toBeNull();
    expect(amortizationTasks(100, 0.5, 0.5, true, true)).toBeNull();
    expect(amortizationTasks(Number.POSITIVE_INFINITY, 0.5, 0.25, true, true)).toBeNull();
    expect(amortizationTasks(100, 0.5, Number.NaN, true, true)).toBeNull();
    expect(amortizationTasks(100, 0.5, 0.25, false, true)).toBeNull();
    expect(amortizationTasks(100, 0.5, 0.25, true, false)).toBeNull();
  });
});
