import { describe, expect, it } from "vitest";
import { planGlobalTeamDistribution, previewTeamComposition } from "./team-composition";

describe("previewTeamComposition", () => {
  it.each([
    [60, 4, [15, 15, 15, 15]],
    [61, 4, [16, 15, 15, 15]],
    [17, 3, [6, 6, 5]],
    [7, 2, [4, 3]],
    [1, 1, [1]],
  ])("balances %i participants across %i teams", (participants, teams, sizes) => {
    const preview = previewTeamComposition(participants, teams);
    expect(preview).toMatchObject({ sizes, assigned: participants, unassigned: 0, valid: true });
    expect(Math.max(...preview.sizes) - Math.min(...preview.sizes)).toBeLessThanOrEqual(1);
    expect(preview.sizes.reduce((sum, size) => sum + size, 0)).toBe(participants);
  });

  it("creates no teams for a zero-participant structure", () => {
    expect(previewTeamComposition(0, 0)).toEqual({ sizes: [], assigned: 0, unassigned: 0, valid: true });
  });

  it("allows an explicit zero-team plan while leaving all forecast participants unassigned", () => {
    expect(previewTeamComposition(3, 0)).toEqual({ sizes: [], assigned: 0, unassigned: 3, valid: true });
  });

  it.each([[0, 3], [3, 4], [-1, 2], [2, -1], [1.5, 1]])(
    "rejects invalid counts %i/%i without producing empty teams",
    (participants, teams) => {
      const preview = previewTeamComposition(participants, teams);
      expect(preview.valid).toBe(false);
      expect(preview.sizes).toEqual([]);
    },
  );
});

describe("planGlobalTeamDistribution", () => {
  it("balances 37 people across four teams and alternates origins deterministically", () => {
    const entries = [
      ...Array.from({ length: 20 }, (_, index) => ({ id: `a-${index + 1}`, structureKey: "a", slotOrdinal: index + 1, createdAt: `2026-01-${String(index + 1).padStart(2, "0")}` })),
      ...Array.from({ length: 12 }, (_, index) => ({ id: `b-${index + 1}`, structureKey: "b", slotOrdinal: index + 1, createdAt: `2026-02-${String(index + 1).padStart(2, "0")}` })),
      ...Array.from({ length: 5 }, (_, index) => ({ id: `ind-${index + 1}`, structureKey: null, slotOrdinal: index + 1, createdAt: `2026-03-${String(index + 1).padStart(2, "0")}` })),
    ];
    const plan = planGlobalTeamDistribution(entries, 4);
    expect(plan?.sizes).toEqual([10, 9, 9, 9]);
    expect(plan?.assignments).toHaveLength(37);
    expect(new Set(plan?.assignments.map(({ entryId }) => entryId)).size).toBe(37);
    expect(plan?.assignments.slice(0, 4).map(({ entryId }) => entryId)).toEqual(["a-1", "b-1", "ind-1", "a-2"]);
  });

  it("does not assign anyone when the chosen team count is zero", () => {
    expect(planGlobalTeamDistribution([{ id: "solo", structureKey: null, slotOrdinal: 1, createdAt: "2026-01-01" }], 0)).toEqual({ sizes: [], assignments: [] });
  });
});
