import { describe, expect, it } from "vitest";
import { AI_GOAL_CONTRACT_VERSION } from "@/lib/environmental-impact-estimator/ai-environmental-goal-contract";
import { buildOrganizationEngagementChapter } from "./organization-engagement-chapter";

const current = {
  title: "Plan", version: 2, effective: true,
  targets: { contract: AI_GOAL_CONTRACT_VERSION, scope: "operational" },
  methodology: { periodStart: "2026-01-01", periodEnd: "2026-12-31" },
  footprintProjectionStatus: "available",
  footprintProgress: {
    carbon: { target: 100, collection: 10, funding: 20, remaining: 70, surplus: 0 },
    water: null, conditional: { carbonKg: 4, waterLiters: 0 },
    budgets: [{ id: "project", currency: "EUR", amount: 7 }],
  },
  actor: "private-person", evidence: "private-document",
};

describe("organization engagement snapshot", () => {
  it("uses the canonical physical balance and keeps unknown quantities distinct from zero", () => {
    const chapter = buildOrganizationEngagementChapter({ goals: [{ ...current, progress: { wasteKg: 20_000_000 } }],
      sources: [{ metric: "wasteKg", quantity: 90_000_000, state: "active" },
        { metric: "wasteKg", quantity: null, state: "active" }] });
    expect(chapter.rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ metric: "Attribué", value: 90, unit: "kg", qualification: "Couverture : 1 connue(s), 1 inconnue(s)" }),
      expect.objectContaining({ metric: "Mobilisé", value: 20, unit: "kg" }),
      expect.objectContaining({ metric: "Mobilisable", value: 70, unit: "kg" }),
      expect.objectContaining({ metric: "Attribué", value: null, unit: "mégots" }),
    ]));
  });

  it.each([1000, 1002])("keeps active quantities with %i historical metric sources", count => {
    const sources = [
      ...Array.from({ length: count - 4 }, () => ({ metric: "wasteKg", quantity: 999_000_000, state: "ineligible", actor: "private-person" })),
      { metric: "wasteKg", quantity: 90_000_000, state: "active" },
      { metric: "wasteKg", quantity: null, state: "active" },
      { metric: "butts", quantity: 12, state: "active" },
      { metric: "butts", quantity: 0, state: "active" },
    ];
    const chapter = buildOrganizationEngagementChapter({ sources, goals: [{ ...current, progress: { wasteKg: 20_000_000, butts: 3 } }] });
    expect(chapter.rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ metric: "Attribué", unit: "kg", value: 90, qualification: "Couverture : 1 connue(s), 1 inconnue(s)" }),
      expect.objectContaining({ metric: "Mobilisable", unit: "kg", value: 70 }),
      expect.objectContaining({ metric: "Attribué", unit: "mégots", value: 12, qualification: "Couverture : 2 connue(s), 0 inconnue(s)" }),
      expect.objectContaining({ metric: "Mobilisable", unit: "mégots", value: 9 }),
    ]));
    expect(JSON.stringify(chapter)).not.toContain("private-person");
  });

  it("preserves zero and unknown physical quantities", () => {
    const chapter = buildOrganizationEngagementChapter({ goals: [], sources: [
      { metric: "wasteKg", quantity: 0, state: "active" },
      { metric: "butts", quantity: null, state: "active" },
    ] });
    expect(chapter.rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ metric: "Attribué", unit: "kg", value: 0, qualification: "Couverture : 1 connue(s), 0 inconnue(s)" }),
      expect.objectContaining({ metric: "Attribué", unit: "mégots", value: null, qualification: "Couverture : 0 connue(s), 1 inconnue(s)" }),
    ]));
  });

  it.each([
    { sources: null, goals: [current] },
    { sources: [{ metric: "wasteKg", quantity: -1, state: "active" }], goals: [current] },
    { sources: [{ metric: "wasteKg", quantity: 1.5, state: "active" }], goals: [current] },
    { sources: [{ metric: "wasteKg", quantity: 1, state: "unknown" }], goals: [current] },
    { sources: [], goals: [{ ...current, progress: { wasteKg: -1 } }] },
  ])("marks malformed physical projections unavailable while retaining other indicators", input => {
    const chapter = buildOrganizationEngagementChapter(input);
    expect(chapter.rows?.filter(row => row.qualification === "Projection physique indisponible")).toHaveLength(6);
    expect(chapter.rows?.filter(row => row.qualification === "Projection physique indisponible").every(row => row.value === null)).toBe(true);
    expect(chapter.rows).toEqual(expect.arrayContaining([expect.objectContaining({ metric: "Cible CO₂e", value: 100 })]));
  });
  it("exports qualified, separate metrics without individual data or invented water", () => {
    const chapter = buildOrganizationEngagementChapter({ goals: [current] });
    expect(chapter.rows).toEqual(expect.arrayContaining([
      expect.objectContaining({ metric: "Collectes", value: 10, qualification: "Équivalence documentée" }),
      expect.objectContaining({ metric: "Financements", value: 20, qualification: "Équivalence conventionnelle" }),
      expect.objectContaining({ metric: "Reste hydrique", value: null }),
      expect.objectContaining({ metric: "Budget indicatif · project", value: 7, unit: "EUR" }),
    ]));
    expect(JSON.stringify(chapter)).not.toMatch(/private-person|private-document/);
  });
  it("ignores superseded and legacy goals and fails closed on malformed current projections", () => {
    expect(buildOrganizationEngagementChapter({ sources: [], goals: [{ ...current, effective: false, progress: {} },
      { targets: {}, progress: {} }] }).rows?.filter(row => row.plan !== "Bilan organisationnel")).toEqual([]);
    const invalid = buildOrganizationEngagementChapter({ goals: [current, { ...current, footprintProgress: { carbon: {} } }] });
    expect(invalid.rows).toBeUndefined();
    expect(invalid.lines?.join(" ")).toContain("indisponible");
    const unavailable = buildOrganizationEngagementChapter({ sources: [], goals: [{ ...current, progress: {}, footprintProjectionStatus: "unavailable" }] });
    expect(unavailable.rows?.filter(row => row.plan !== "Bilan organisationnel"))
      .toEqual([expect.objectContaining({ metric: "Progression", value: null })]);
  });
});
