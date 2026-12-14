import { describe, expect, it } from "vitest";
import { recommendEnvironmentalActions, type ProfessionalProfile, type RecommendationConstraints } from "./environmental-recommendation-engine";
import { ENVIRONMENTAL_CONTRIBUTIONS, type EnvironmentalContribution } from "./environmental-contribution-catalog";
import type { Input } from "./ai-cleanwalk-goal-solver-v2";

const collection: Input = {
  targets: { carbon: { mode: "ACTIVE", value: 1 }, water: { mode: "UNKNOWN" }, butts: { mode: "DISABLED" } },
  materials: [{ id: "unknown", material: "UNKNOWN", share: 1, destination: "UNKNOWN", collectionAllowed: true, incorporationYield: null, carbonPerKgMpr: null, waterPerKgMpr: null }],
  buttFlows: [{ id: "unknown", share: 1, destination: "UNKNOWN", treatedFraction: null, acceptsComparability: false, carbonPerTreatedButt: null, waterPerTreatedButt: null }], wasteRate: 1, buttRate: 1, rateVersion: "test", preferredPercent: 0,
  maxPersonHours: 2, riskLitersPerButt: { id: "risk", version: "test", value: 0.1, solidity: 1, source: "fixture", unit: "L_risk/butt", scope: "test" },
};
const constraints = (actor: "individual" | "company" | "association" | "school", professionalProfile: ProfessionalProfile | null, budgetEUR: number | null = 0) => ({ actor, professionalProfile, periodDays: 7, actionHorizonDays: 30, budgetEUR, individualHours: 2, collectiveHours: 2, mobilizationCapacity: 2, administrativeEligible: {}, safetyEligible: {} });
const noCollection = { ...collection, targets: { carbon: { mode: "DISABLED" as const }, water: { mode: "DISABLED" as const }, butts: { mode: "DISABLED" as const } }, maxPersonHours: null };
const fullyQualifiedConstraints = (overrides: Partial<RecommendationConstraints> = {}) => {
  const confirmed = Object.fromEntries(ENVIRONMENTAL_CONTRIBUTIONS.map(({ id }) => [id, true]));
  return { ...constraints("individual", null, 100), individualHours: 4, collectiveHours: 4, mobilizationCapacity: 4,
    administrativeEligible: confirmed, safetyEligible: confirmed, applicationConditionsConfirmed: confirmed, ...overrides };
};
function withEffortOverrides<T>(overrides: Readonly<Record<string, Partial<Pick<EnvironmentalContribution, "cost" | "duration" | "humanResources">>>>, run: () => T): T {
  const entries = Object.entries(overrides).map(([id, values]) => {
    const action = ENVIRONMENTAL_CONTRIBUTIONS.find((item) => item.id === id);
    if (!action) throw new Error(`Missing catalog action: ${id}`);
    const previous = { cost: action.cost, duration: action.duration, humanResources: action.humanResources };
    Object.assign(action, values);
    return { action, previous };
  });
  try { return run(); }
  finally { for (const { action, previous } of entries) Object.assign(action, previous); }
}

describe("environmental recommendation engine", () => {
  it.each(["individual", "company", "association", "school"] as const)("returns three deterministic, explainable strategies for actor %s", (actor) => {
    const input = { impacts: { "operational-carbon": null, energy: null, water: null }, collection, constraints: constraints(actor, null) };
    const first = recommendEnvironmentalActions(input);
    expect(first).toHaveLength(3);
    expect(recommendEnvironmentalActions(input)).toEqual(first);
    expect(first.every((strategy) => strategy.collection === first[0]!.collection)).toBe(true);
    expect(first[0]!.residualIndicators).toContain("carbone opérationnel IA");
    expect(first[0]!.assumptions.join(" ")).toContain("exclusivement");
  });

  it.each(["Code", "Economy", "Art", "Bibliography"] as const)("does not let professional profile %s alter physical outputs", (professionalProfile) => {
    const common = { impacts: { "operational-carbon": 2, energy: 3, water: 4 }, collection };
    expect(recommendEnvironmentalActions({ ...common, constraints: constraints("individual", professionalProfile) }).map((strategy) => strategy.collection)).toEqual(recommendEnvironmentalActions({ ...common, constraints: constraints("individual", null) }).map((strategy) => strategy.collection));
  });

  it("keeps missing eligibility and costs as information requests and rejects incompatible or unsafe actions", () => {
    const [strategy] = recommendEnvironmentalActions({ impacts: {}, collection, constraints: { ...constraints("individual", null, 100), safetyEligible: { "ecology.restore-habitat": false }, administrativeEligible: { "climate.finance-labelled-project": null } } });
    expect(strategy!.actions.some((action) => action.id === "ecology.restore-habitat")).toBe(false);
    expect(strategy!.actions.find((action) => action.id === "climate.finance-labelled-project")?.feasibility).toBe("NEEDS_INFORMATION");
  });

  it("keeps EUR/tonne and USD/tonne offers at NA total cost without a qualified quantity or conversion", () => {
    const [strategy] = recommendEnvironmentalActions({ impacts: {}, collection: noCollection, constraints: fullyQualifiedConstraints() });
    const offers = strategy!.actions.filter((action) => action.id.startsWith("climate.offer-"));
    expect(offers.length).toBeGreaterThan(0);
    expect(offers.every((action) => action.costEUR === null && action.feasibility === "NEEDS_INFORMATION")).toBe(true);
  });

  it("reserves known action costs cumulatively against one shared budget", () => {
    const fixedCost = { amount: 60, unit: "EUR" as const, basis: "FIXED" as const, recurrence: "ONCE" as const, limit: null,
      scope: "test total", sourceId: "fixture", sourceUrl: "https://example.test/cost", reviewedOn: "2026-12-14", evidence: "QUALITATIVE" as const, referenceScenario: "test" };
    const knownHours = { amount: 0, unit: "person-hour" as const, basis: "FIXED" as const, recurrence: "ONCE" as const, limit: null,
      scope: "test total", sourceId: "fixture", sourceUrl: "https://example.test/hours", reviewedOn: "2026-12-14", evidence: "QUALITATIVE" as const, referenceScenario: "test" };
    const duration = { amount: 1, unit: "calendar-day" as const, basis: "FIXED" as const, recurrence: "ONCE" as const, limit: null,
      scope: "test total", sourceId: "fixture", sourceUrl: "https://example.test/duration", reviewedOn: "2026-12-14", evidence: "QUALITATIVE" as const, referenceScenario: "test" };
    withEffortOverrides({ "ai.reduce-unnecessary-inference": { cost: fixedCost, duration, humanResources: knownHours },
      "digital.reduce-device-renewal": { cost: fixedCost, duration, humanResources: knownHours } }, () => {
      const [strategy] = recommendEnvironmentalActions({ impacts: {}, collection: noCollection,
        constraints: fullyQualifiedConstraints({ budgetEUR: 100, excludedIds: ENVIRONMENTAL_CONTRIBUTIONS
          .filter((action) => !["ai.reduce-unnecessary-inference", "digital.reduce-device-renewal"].includes(action.id))
          .map(({ id }) => id) }) });
      expect(strategy!.actions.filter((action) => action.id === "ai.reduce-unnecessary-inference")).toHaveLength(1);
      expect(strategy!.actions).not.toContainEqual(expect.objectContaining({ id: "digital.reduce-device-renewal" }));
      expect(strategy!.actions.find((action) => action.id === "ai.reduce-unnecessary-inference")?.feasibility).toBe("REALIZABLE");
    });
  });

  it("shares known person-hours with retained collection before marking complementary actions realizable", () => {
    const fixedCost = { amount: 0, unit: "EUR" as const, basis: "FIXED" as const, recurrence: "ONCE" as const, limit: null,
      scope: "test total", sourceId: "fixture", sourceUrl: "https://example.test/cost", reviewedOn: "2026-12-14", evidence: "QUALITATIVE" as const, referenceScenario: "test" };
    const halfHour = { amount: .5, unit: "person-hour" as const, basis: "FIXED" as const, recurrence: "ONCE" as const, limit: null,
      scope: "test total", sourceId: "fixture", sourceUrl: "https://example.test/hours", reviewedOn: "2026-12-14", evidence: "QUALITATIVE" as const, referenceScenario: "test" };
    const duration = { amount: 1, unit: "calendar-day" as const, basis: "FIXED" as const, recurrence: "ONCE" as const, limit: null,
      scope: "test total", sourceId: "fixture", sourceUrl: "https://example.test/duration", reviewedOn: "2026-12-14", evidence: "QUALITATIVE" as const, referenceScenario: "test" };
    const buttTargetCollection: Input = { ...noCollection, targets: { carbon: { mode: "DISABLED" }, water: { mode: "DISABLED" }, butts: { mode: "ACTIVE", value: 500 } }, maxPersonHours: 2 };
    withEffortOverrides({ "ai.reduce-unnecessary-inference": { cost: fixedCost, duration, humanResources: halfHour } }, () => {
      const [strategy] = recommendEnvironmentalActions({ impacts: { "operational-carbon": 1, energy: 1, water: 1 }, collection: buttTargetCollection,
        constraints: fullyQualifiedConstraints({ individualHours: 1, collectiveHours: 1 }) });
      expect(strategy!.collection.percent).toBe(60);
      expect(strategy!.collectionHours).toBeCloseTo(500 / 300);
      expect(strategy!.actions.some((action) => action.id === "ai.reduce-unnecessary-inference")).toBe(false);
    });
  });

  it("keeps unknown availability and mobilization unknown instead of treating them as zero or one", () => {
    const fixedCost = { amount: 0, unit: "EUR" as const, basis: "FIXED" as const, recurrence: "ONCE" as const, limit: null,
      scope: "test total", sourceId: "fixture", sourceUrl: "https://example.test/cost", reviewedOn: "2026-12-14", evidence: "QUALITATIVE" as const, referenceScenario: "test" };
    const perParticipantHour = { amount: 1, unit: "person-hour" as const, basis: "PER_PARTICIPANT" as const, recurrence: "ONCE" as const, limit: null,
      scope: "per participant", sourceId: "fixture", sourceUrl: "https://example.test/hours", reviewedOn: "2026-12-14", evidence: "QUALITATIVE" as const, referenceScenario: "test" };
    const duration = { amount: 1, unit: "calendar-day" as const, basis: "FIXED" as const, recurrence: "ONCE" as const, limit: null,
      scope: "test total", sourceId: "fixture", sourceUrl: "https://example.test/duration", reviewedOn: "2026-12-14", evidence: "QUALITATIVE" as const, referenceScenario: "test" };
    withEffortOverrides({ "ai.reduce-unnecessary-inference": { cost: fixedCost, duration, humanResources: perParticipantHour } }, () => {
      const unknownHours = recommendEnvironmentalActions({ impacts: {}, collection: noCollection, constraints: fullyQualifiedConstraints({ collectiveHours: null }) })[0]!;
      expect(unknownHours.actions.find((action) => action.id === "ai.reduce-unnecessary-inference")).toMatchObject({ feasibility: "NEEDS_INFORMATION", personHours: 4 });
      const unknownMobilization = recommendEnvironmentalActions({ impacts: {}, collection: noCollection, constraints: fullyQualifiedConstraints({ mobilizationCapacity: null }) })[0]!;
      expect(unknownMobilization.actions.find((action) => action.id === "ai.reduce-unnecessary-inference")).toMatchObject({ feasibility: "NEEDS_INFORMATION", personHours: null });
    });
  });

  it("marks an action realizable only after its eligibility and catalogue conditions are confirmed", () => {
    const free = { amount: 0, unit: "EUR" as const, basis: "FIXED" as const, recurrence: "ONCE" as const, limit: null,
      scope: "test total", sourceId: "fixture", sourceUrl: "https://example.test/cost", reviewedOn: "2026-12-14", evidence: "QUALITATIVE" as const, referenceScenario: "test" };
    const noHours = { amount: 0, unit: "person-hour" as const, basis: "FIXED" as const, recurrence: "ONCE" as const, limit: null,
      scope: "test total", sourceId: "fixture", sourceUrl: "https://example.test/hours", reviewedOn: "2026-12-14", evidence: "QUALITATIVE" as const, referenceScenario: "test" };
    const duration = { amount: 1, unit: "calendar-day" as const, basis: "FIXED" as const, recurrence: "ONCE" as const, limit: null,
      scope: "test total", sourceId: "fixture", sourceUrl: "https://example.test/duration", reviewedOn: "2026-12-14", evidence: "QUALITATIVE" as const, referenceScenario: "test" };
    withEffortOverrides({ "ai.reduce-unnecessary-inference": { cost: free, duration, humanResources: noHours } }, () => {
      const candidate = (constraints: ReturnType<typeof fullyQualifiedConstraints>) => recommendEnvironmentalActions({ impacts: {}, collection: noCollection, constraints })[0]!.actions.find((action) => action.id === "ai.reduce-unnecessary-inference");
      expect(candidate(fullyQualifiedConstraints())?.feasibility).toBe("REALIZABLE");
      expect(candidate(fullyQualifiedConstraints({ applicationConditionsConfirmed: {} }))?.feasibility).toBe("NEEDS_INFORMATION");
      expect(candidate(fullyQualifiedConstraints({ administrativeEligible: {} }))?.feasibility).toBe("NEEDS_INFORMATION");
    });
  });

  it("derives residual indicators from the collection position actually retained and returns localized catalog content", () => {
    const collectionTarget: Input = { ...noCollection, targets: { carbon: { mode: "DISABLED" }, water: { mode: "DISABLED" }, butts: { mode: "ACTIVE", value: 500 } }, maxPersonHours: 2 };
    const source = ENVIRONMENTAL_CONTRIBUTIONS.find((action) => action.id === "ai.reduce-unnecessary-inference")!;
    const [strategy] = recommendEnvironmentalActions({ impacts: { "operational-carbon": null }, collection: collectionTarget,
      constraints: { ...fullyQualifiedConstraints(), language: "en" } });
    expect(strategy!.collection.percent).toBe(60);
    expect(strategy!.collection.deviations.butts).toBe(0);
    expect(strategy!.residualIndicators).not.toContain("butts");
    const localized = strategy!.actions.find((action) => action.id === source.id)!;
    expect(localized).toMatchObject({ title: source.localized.en.title, conditions: source.localized.en.conditions,
      steps: source.localized.en.steps, notes: source.localized.en.notes });
  });
});
