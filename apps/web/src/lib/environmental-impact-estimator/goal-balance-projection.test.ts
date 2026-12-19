import { describe, expect, it } from "vitest";
import { projectGoalMetricBalance, toDisplayGoalMetricBalance } from "./goal-balance-projection";

describe("projectGoalMetricBalance", () => {
  it("keeps unknown-only sources indeterminate without converting null to zero", () => {
    const balance = projectGoalMetricBalance(
      [{ state: "active", metric: "butts", quantity: null }],
      [{ progress: { butts: 0 } }],
      "butts",
    );
    expect(balance).toEqual({
      assigned: null,
      mobilized: 0,
      available: null,
      known: 0,
      unknown: 1,
    });
  });

  it("computes known mobilizable quantities separately from unknown sources", () => {
    const balance = projectGoalMetricBalance(
      [
        { state: "active", metric: "wasteKg", quantity: 60_000_000 },
        { state: "active", metric: "wasteKg", quantity: null },
      ],
      [{ progress: { wasteKg: 25_000_000 } }],
      "wasteKg",
    );
    expect(balance).toEqual({
      assigned: 60_000_000,
      mobilized: 25_000_000,
      available: 35_000_000,
      known: 1,
      unknown: 1,
    });
    expect(toDisplayGoalMetricBalance(balance, "wasteKg")).toEqual({
      assigned: 60,
      mobilized: 25,
      available: 35,
      known: 1,
      unknown: 1,
    });
  });

  it("conserves quantities across allocations and revocations", () => {
    const sources = [
      { state: "active" as const, metric: "wasteKg" as const, quantity: 40_000_000 },
      { state: "active" as const, metric: "wasteKg" as const, quantity: 10_000_000 },
    ];
    const allocated = projectGoalMetricBalance(sources, [{ progress: { wasteKg: 30_000_000 } }], "wasteKg");
    expect(allocated.assigned).toBe(allocated.mobilized + (allocated.available ?? 0));

    const revoked = projectGoalMetricBalance(sources, [{ progress: { wasteKg: 10_000_000 } }], "wasteKg");
    expect(revoked.available).toBe(40_000_000);
    expect(revoked.assigned).toBe(revoked.mobilized + (revoked.available ?? 0));
  });

  it("excludes historical ineligible sources from known and unknown counts until restored", () => {
    const history = { state: "ineligible" as const, metric: "butts" as const, quantity: 0 };
    expect(projectGoalMetricBalance([history], [], "butts"))
      .toEqual({ assigned: null, mobilized: 0, available: null, known: 0, unknown: 0 });
    const unknown = { state: "active" as const, metric: "butts" as const, quantity: null };
    const zero = { ...unknown, quantity: 0 };
    expect(projectGoalMetricBalance([history, unknown, zero], [], "butts"))
      .toEqual({ assigned: 0, mobilized: 0, available: 0, known: 1, unknown: 1 });
    const restored = { ...history, state: "active" as const, quantity: 12 };
    expect(projectGoalMetricBalance([restored], [], "butts"))
      .toEqual({ assigned: 12, mobilized: 0, available: 12, known: 1, unknown: 0 });
  });
});
