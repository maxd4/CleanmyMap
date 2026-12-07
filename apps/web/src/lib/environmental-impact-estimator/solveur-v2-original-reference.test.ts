import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { solveAiCleanwalkGoalsV2, type Position } from "./ai-cleanwalk-goal-solver-v2";
import { illustrativeInput, scenarioVariations, type IllustrativeOptions } from "./collection-illustrative-model";
import { analyzeCollectionSensitivity } from "./collection-sensitivity-analysis";

type ScenarioLevel = "low" | "central" | "high";
type Reference = {
  input: {
    targets: IllustrativeOptions["targets"];
    preferredPercent: number;
    maxPersonHours: number | null;
    useRecyclingScenario: boolean;
    useQualifiedButtScenario: boolean;
    residualDestination: IllustrativeOptions["residualDestination"];
    unqualifiedButtDestination: IllustrativeOptions["unqualifiedButtDestination"];
    factors: IllustrativeOptions["factors"];
  };
  scenarios: Record<ScenarioLevel, Record<string, unknown>>;
  selected: Record<string, unknown>;
  optimal: Record<string, unknown>;
  sensitivity: Record<string, unknown>;
};

const historyPath = resolve(process.cwd(), "../../documentation/product/solveur-collecte-v2-history");
const ORIGINAL_SHA256 = {
  reference: "6fb250b5086e487d100907c31db07312" + "d9fc181d09f8dc3b7a2fd9f3965014f2",
  hypotheses: "529d1e6a9825802aa84723cb1f96110d" + "f438054f383c1d5238ba7bdfc7b5cf8c",
} as const;
const referenceBytes = readFileSync(resolve(historyPath, "REFERENCE_NUMERIQUE.json"));
const hypothesisBytes = readFileSync(resolve(historyPath, "HYPOTHESES_ET_SOURCES.md"));
const reference = JSON.parse(referenceBytes.toString("utf8")) as Reference;
const options: IllustrativeOptions = {
  targets: reference.input.targets,
  preferredPercent: reference.input.preferredPercent,
  maxPersonHours: reference.input.maxPersonHours,
  useRecyclingScenario: reference.input.useRecyclingScenario,
  useQualifiedButtScenario: reference.input.useQualifiedButtScenario,
  residualDestination: reference.input.residualDestination,
  unqualifiedButtDestination: reference.input.unqualifiedButtDestination,
  factors: reference.input.factors,
};

function comparable(position: Position) {
  return {
    percent: position.percent,
    actualButtPercent: position.actualButtPercent,
    status: position.status,
    h: position.requiredPersonHours,
    wasteKg: position.wasteKg,
    butts: position.buttsCount,
    carbon: position.carbon?.total ?? null,
    water: position.water?.total ?? null,
    risk: position.waterRiskLiters,
    fossilEnergy: position.fossilEnergy?.total ?? null,
  };
}

function expectNumericTree(actual: unknown, expected: unknown, path = "reference"): void {
  if (typeof expected === "number") {
    expect(typeof actual, path).toBe("number");
    expect(Math.abs((actual as number) - expected), path).toBeLessThanOrEqual(Math.max(1e-12, Math.abs(expected) * 1e-12));
    return;
  }
  if (Array.isArray(expected)) {
    expect(Array.isArray(actual), path).toBe(true);
    expect((actual as unknown[]).length, `${path}.length`).toBe(expected.length);
    expected.forEach((value, index) => expectNumericTree((actual as unknown[])[index], value, `${path}[${index}]`));
    return;
  }
  if (expected !== null && typeof expected === "object") {
    expect(actual !== null && typeof actual === "object" && !Array.isArray(actual), path).toBe(true);
    const expectedRecord = expected as Record<string, unknown>;
    const actualRecord = actual as Record<string, unknown>;
    expect(Object.keys(actualRecord).sort(), `${path}.keys`).toEqual(Object.keys(expectedRecord).sort());
    for (const [key, value] of Object.entries(expectedRecord)) expectNumericTree(actualRecord[key], value, `${path}.${key}`);
    return;
  }
  expect(actual, path).toEqual(expected);
}

describe("restauration de la référence numérique historique du solveur V2", () => {
  it("preserves both recovered originals byte for byte", () => {
    expect(createHash("sha256").update(referenceBytes).digest("hex")).toBe(ORIGINAL_SHA256.reference);
    expect(createHash("sha256").update(hypothesisBytes).digest("hex")).toBe(ORIGINAL_SHA256.hypotheses);
  });

  it("reproduit les scénarios, positions sélectionnée/optimale et toutes les sensibilités", () => {
    const scenarioResults = Object.fromEntries(([
      ["low", "low"],
      ["central", "central"],
      ["high", "high"],
    ] as const).map(([level, key]) => {
      const input = illustrativeInput(options, level);
      const result = solveAiCleanwalkGoalsV2(input);
      expect(result.selected.status, `${key} feasibility`).toBe(reference.scenarios[key].status);
      return [key, comparable(result.selected)];
    }));
    expectNumericTree(scenarioResults, reference.scenarios, "scenarios");

    const centralInput = illustrativeInput(options, "central");
    const centralResult = solveAiCleanwalkGoalsV2(centralInput);
    expectNumericTree(comparable(centralResult.selected), reference.selected, "selected");
    expectNumericTree(comparable(centralResult.optimal!), reference.optimal, "optimal");

    const sensitivity = analyzeCollectionSensitivity(centralInput, scenarioVariations(options), "PREFERRED");
    expectNumericTree(sensitivity, reference.sensitivity, "sensitivity");
    expect(sensitivity.hours.weightedSolidity.value).toBeCloseTo(1.4731981456, 9);
  });
});
