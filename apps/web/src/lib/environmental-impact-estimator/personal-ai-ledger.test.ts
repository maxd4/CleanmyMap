import { describe, expect, it } from "vitest";
import { aggregatePersonalAiMonths, evaluatePersonalAiBudget, resolvePersonalAiBudgetUsage, type PersonalAiLedgerRow } from "./personal-ai-ledger";

const row = (overrides: Partial<PersonalAiLedgerRow> = {}): PersonalAiLedgerRow => ({
  id: "one", status: "ACTIVE", period_start_utc: "2026-03-31T23:30:00Z", period_end_utc: "2026-04-01T00:01:00Z",
  declaration: { tokens: { logicalTotal: 100, cacheRead: 90, outputReasoning: 50 }, requestCount: 2,
    energy: { kwh: 0.4, boundary: "IT_FULL" } },
  snapshot: { physicalTotals: { operationalKgCo2e: 1 } }, methodology_version: "m1", factor_version: "f1",
  source_identity_hash: null, cost_amount: "0.25", cost_currency: "EUR", ...overrides,
});

describe("personal AI monthly ledger", () => {
  it("does not assign a cross-month interval to a fabricated month bucket", () => {
    const [month, nextMonth] = aggregatePersonalAiMonths([row()]);
    expect(month).toMatchObject({ monthUtc: "2026-03", declarations: 0, unattributedCrossMonthDeclarations: 1 });
    expect(nextMonth).toMatchObject({ monthUtc: "2026-04", declarations: 0, unattributedCrossMonthDeclarations: 1 });
    expect(month.logicalTokens).toBeNull();
  });

  it("deduplicates imported identities and keeps cost, activity, tokens and energy separate", () => {
    const marchRow = row({ period_start_utc: "2026-03-01T00:00:00Z", period_end_utc: "2026-04-01T00:00:00Z", source_identity_hash: "f".repeat(64) });
    const [month] = aggregatePersonalAiMonths([marchRow, { ...marchRow, id: "duplicate" }]);
    expect(month.declarations).toBe(1);
    expect(month.logicalTokens).toBe(100);
    expect(month.requests).toBe(2);
    expect(month.costs.EUR).toBe(0.25);
    expect(month.energyByBoundary.IT_FULL).toBe(0.4);
  });

  it("preserves unknown token totals and separates quick activity", () => {
    const [month] = aggregatePersonalAiMonths([row({
      period_start_utc: "2026-03-15T00:00:00Z", period_end_utc: "2026-03-16T00:00:00Z",
      declaration: { requestCount: null, tokens: { logicalTotal: null } }, quick_scenario: { sourceKind: "SELF_REPORTED_CHAT_USAGE" },
      cost_amount: null, cost_currency: null,
    })]);
    expect(month.logicalTokens).toBeNull();
    expect(month.activityOnlyDeclarations).toBe(1);
    expect(month.incompleteDeclarations).toBe(1);
    expect(month.unknownTokenDeclarations).toBe(1);
    expect(month.unknownCostDeclarations).toBe(1);
  });
});

describe("personal AI independent budgets", () => {
  it("distinguishes absent, unknown, zero and enabled threshold states", () => {
    expect(evaluatePersonalAiBudget({ target: null, used: 2, alertEnabled: true, alertPercent: 80 }).state).toBe("ABSENT");
    expect(evaluatePersonalAiBudget({ target: 10, used: null, alertEnabled: true, alertPercent: 80 }).state).toBe("UNKNOWN_USAGE");
    expect(evaluatePersonalAiBudget({ target: 0, used: 0, alertEnabled: true, alertPercent: 80 })).toMatchObject({ exceeded: false, thresholdReached: false });
    expect(evaluatePersonalAiBudget({ target: 0, used: 0.1, alertEnabled: true, alertPercent: 80 })).toMatchObject({ exceeded: true, thresholdReached: true });
    expect(evaluatePersonalAiBudget({ target: 10, used: 8, alertEnabled: true, alertPercent: 80 })).toMatchObject({ remaining: 2, thresholdReached: true });
    expect(evaluatePersonalAiBudget({ target: 10, used: 8, alertEnabled: false, alertPercent: 80 }).thresholdReached).toBe(false);
  });

  it("keeps balances unknown until history and monthly attribution are complete", () => {
    const [month] = aggregatePersonalAiMonths([row({
      period_start_utc: "2026-03-15T00:00:00Z", period_end_utc: "2026-03-16T00:00:00Z",
      declaration: { requestCount: 1, tokens: { logicalTotal: 0 } }, cost_amount: null, cost_currency: null,
    })]);
    expect(resolvePersonalAiBudgetUsage({ aggregate: month, complete: false, loading: false, error: false, metric: "TOKENS" })).toBeNull();
    expect(resolvePersonalAiBudgetUsage({ aggregate: month, complete: true, loading: true, error: false, metric: "TOKENS" })).toBeNull();
    expect(resolvePersonalAiBudgetUsage({ aggregate: month, complete: true, loading: false, error: true, metric: "TOKENS" })).toBeNull();
    expect(resolvePersonalAiBudgetUsage({ aggregate: month, complete: true, loading: false, error: false, metric: "TOKENS" })).toBe(0);
    expect(resolvePersonalAiBudgetUsage({ aggregate: month, complete: true, loading: false, error: false, metric: "COST", currency: "EUR" })).toBeNull();
    expect(resolvePersonalAiBudgetUsage({ aggregate: undefined, complete: true, loading: false, error: false, metric: "TOKENS" })).toBe(0);
  });
});
