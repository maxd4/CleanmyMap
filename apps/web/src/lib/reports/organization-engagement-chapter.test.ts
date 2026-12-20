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
    expect(buildOrganizationEngagementChapter({ goals: [{ ...current, effective: false },
      { targets: {} }] }).rows).toEqual([]);
    const invalid = buildOrganizationEngagementChapter({ goals: [current, { ...current, footprintProgress: { carbon: {} } }] });
    expect(invalid.rows).toBeUndefined();
    expect(invalid.lines?.join(" ")).toContain("indisponible");
    const unavailable = buildOrganizationEngagementChapter({ goals: [{ ...current, footprintProjectionStatus: "unavailable" }] });
    expect(unavailable.rows).toEqual([expect.objectContaining({ metric: "Progression", value: null })]);
  });
});
