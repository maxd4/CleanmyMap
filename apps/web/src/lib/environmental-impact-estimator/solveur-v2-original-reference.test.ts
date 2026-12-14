import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

type ScenarioLevel = "low" | "central" | "high";
type Reference = {
  input: { preferredPercent: number };
  scenarios: Record<ScenarioLevel, { wasteKg: number }>;
  optimal: { percent: number };
  sensitivity: { hours: { weightedSolidity: { value: number } } };
};

const historyPath = resolve(process.cwd(), "../../documentation/product/solveur-collecte-v2-history");
const ORIGINAL_SHA256 = {
  reference: "6fb250b5086e487d100907c31db07312" + "d9fc181d09f8dc3b7a2fd9f3965014f2",
  hypotheses: "529d1e6a9825802aa84723cb1f96110d" + "f438054f383c1d5238ba7bdfc7b5cf8c",
} as const;
const referenceBytes = readFileSync(resolve(historyPath, "REFERENCE_NUMERIQUE.json"));
const hypothesisBytes = readFileSync(resolve(historyPath, "HYPOTHESES_ET_SOURCES.md"));
const reference = JSON.parse(referenceBytes.toString("utf8")) as Reference;
describe("restauration de la référence numérique historique du solveur V2", () => {
  it("preserves both recovered originals byte for byte", () => {
    expect(createHash("sha256").update(referenceBytes).digest("hex")).toBe(ORIGINAL_SHA256.reference);
    expect(createHash("sha256").update(hypothesisBytes).digest("hex")).toBe(ORIGINAL_SHA256.hypotheses);
  });

  it("retains the archived V2 outputs without reinterpreting them through the current V2.2 profiles", () => {
    expect(reference.input.preferredPercent).toBe(50);
    expect(reference.scenarios.low.wasteKg).toBeCloseTo(24.059571499031602, 12);
    expect(reference.scenarios.central.wasteKg).toBeCloseTo(8.019857166343868, 12);
    expect(reference.scenarios.high.wasteKg).toBeCloseTo(4.455476203524371, 12);
    expect(reference.optimal.percent).toBe(26);
    expect(reference.sensitivity.hours.weightedSolidity.value).toBeCloseTo(1.4731981456214465, 12);
  });
});
