import { describe, expect, it } from "vitest";
import {
  computeLlmImpacts,
  ModelNameFuzzyMatchWarning,
  models,
  type ValueOrRange,
} from "@ecologits/ecologits.js";
import { OFFICIAL_SCALAR_VECTORS } from "./ecologits-test-vectors";

function scalar(value: ValueOrRange | undefined, field: string): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
    throw new Error(`Invalid scalar ${field}: ${String(value)}`);
  }
  return value;
}

describe("EcoLogits.js spec 0.3.0 official vectors", () => {
  it("exposes the versioned fuzzy-match warning type without accepting approximate identities", () => {
    expect(new ModelNameFuzzyMatchWarning().code).toBe("model-name-fuzzy-match");
    expect(models.findModel("openai", "gpt-4o-mini-near-match")).toBeUndefined();
  });
  for (const vector of OFFICIAL_SCALAR_VECTORS) {
    it(`${vector.name}: installed package matches fixed references`, () => {
      const output = computeLlmImpacts(vector.inputs);
      const actual = {
        energy: output.energy.value,
        gwp: output.gwp.value,
        usageGwp: output.usage.gwp.value,
        embodiedGwp: output.embodied.gwp.value,
        wcf: output.wcf.value,
        adpe: output.adpe.value,
        pe: output.pe.value,
        embodiedAdpe: output.embodied.adpe.value,
        embodiedPe: output.embodied.pe.value,
      };
      for (const key of Object.keys(actual) as (keyof typeof actual)[]) {
        expect(scalar(actual[key], key), `${vector.name}:${key}`).toBe(vector.expected[key]);
      }
    });

  }

  it("honors the public custom coefficients for batch, quantization and GPU memory", () => {
    const base = {
      modelActiveParameterCount: 70,
      modelTotalParameterCount: 70,
      outputTokenCount: 500,
      datacenterPue: 1.15,
      datacenterWue: 0.5,
      ifElectricityMixAdpe: 9.855e-8,
      ifElectricityMixPe: 9.6884,
      ifElectricityMixGwp: 0.35,
      ifElectricityMixWue: 4.52,
    };
    const default16Bit = computeLlmImpacts({ ...base, requestLatency: 5 });
    const int8 = computeLlmImpacts({ ...base, requestLatency: 5, modelQuantizationBits: 8 });
    const batchOne = computeLlmImpacts({ ...base, requestLatency: 5, batchSize: 1 });
    const batchSixtyFour = computeLlmImpacts({ ...base, requestLatency: 5, batchSize: 64 });
    const lowGpuMemory = computeLlmImpacts({ ...base, requestLatency: 5, gpuMemory: 40 });
    expect(default16Bit.energy.value).not.toBe(int8.energy.value);
    expect(scalar(batchSixtyFour.energy.value, "batch64.energy")).toBeLessThan(
      scalar(batchOne.energy.value, "batch1.energy"),
    );
    expect(scalar(lowGpuMemory.energy.value, "gpuMemory40.energy")).toBeGreaterThan(
      scalar(default16Bit.energy.value, "default16Bit.energy"),
    );

  });

  it("rejects invalid custom parameters instead of producing non-finite results", () => {
    const base = {
      modelActiveParameterCount: 7.3,
      modelTotalParameterCount: 7.3,
      outputTokenCount: 200,
      requestLatency: 5,
      ifElectricityMixAdpe: 7.37708e-8,
      ifElectricityMixPe: 9.988,
      ifElectricityMixGwp: 0.590478,
      ifElectricityMixWue: 5.04,
      datacenterPue: 1.2,
      datacenterWue: 0.569,
    };
    expect(() => computeLlmImpacts({ ...base, tps: 0 })).toThrow();
    expect(() => computeLlmImpacts({ ...base, modelQuantizationBits: -8 })).toThrow();
    expect(() => computeLlmImpacts({ ...base, gpuMemory: 0 })).toThrow();
  });
});
