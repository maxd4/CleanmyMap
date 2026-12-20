import { describe, expect, it } from "vitest";
import { allocatedFundingContributions, contributionInput, contributionRow, contributionSnapshot, conventionalFundingKg } from "./environmental-contribution-contract";
import { projectCombinedAiGoal } from "./ai-environmental-goal-contract";

const funding = { kind: "funding" as const, status: "declared" as const, date: "2026-12-15",
  scope: "operational" as const, project: "goodplanet", offerId: "goodplanet", currency: "EUR" as const,
  committedMinor: 10000, paidMinor: 5000 };
const id = "00000000-0000-4000-8000-000000000001";
const goal = "00000000-0000-4000-8000-000000000002";
const row = (changes: object = {}) => contributionRow.parse({ id, version: 1, goalId: goal, goalVersion: 1,
  snapshot: { ...contributionSnapshot(funding), ...changes } });
const target = { contract: "ai-environmental-goal-v2" as const, scope: "operational" as const, carbonKg: 2000, waterLiters: null };
describe("ENG-16 contributions", () => {
  it("counts a partial payment once and retains the dated currency-compatible tariff", () => {
    const saved = row();
    expect(conventionalFundingKg(saved)).toBeCloseTo(50 / 28 * 1000);
    const progress = projectCombinedAiGoal(target, allocatedFundingContributions([saved, saved], goal, 1, "operational"));
    expect(progress.payments.EUR).toBe(50);
    expect(progress.carbon.funding).toBeCloseTo(50 / 28 * 1000);
    expect(progress.conventionalFundingKg).toBe(progress.carbon.funding);
    expect(progress.budgets.find(b => b.id === "goodplanet")?.amount).toBeCloseTo((2000 - 50 / 28 * 1000) / 1000 * 28);
  });
  it("keeps currencies separate and preserves payments without a compatible tariff", () => {
    const usd = row({ currency: "USD", project: "unknown", offerId: null, tariff: null });
    expect(conventionalFundingKg(usd)).toBeNull();
    const p = projectCombinedAiGoal(target, allocatedFundingContributions([usd], goal, 1, "operational"));
    expect(p.payments).toEqual({ EUR: 0, USD: 50 });
    expect(p.carbon.funding).toBe(0);
    expect(conventionalFundingKg(row({ currency: "USD" }))).toBeNull();
    expect(conventionalFundingKg(row({ date: "2026-12-01" }))).toBeNull();
    expect(conventionalFundingKg(row({ paidMinor: null }))).toBeNull();
    expect(conventionalFundingKg(row({ paidMinor: 0 }))).toBe(0);
    const jpy = row({ currency: "JPY", project: "other", offerId: null, tariff: null, paidMinor: 2500 });
    expect(projectCombinedAiGoal(target, allocatedFundingContributions([jpy], goal, 1, "operational")).payments.JPY).toBe(2500);
    expect(contributionInput.safeParse({ ...funding, currency: "ZZZ" }).success).toBe(false);
  });
  it("excludes cancelled, stale, unassigned, incompatible and non-financial claims", () => {
    for (const saved of [row({ status: "cancelled" }), row({ status: "planned" }), row({ kind: "action" })])
      expect(allocatedFundingContributions([saved], goal, 1, "operational")).toEqual([]);
    expect(allocatedFundingContributions([row()], goal, 2, "operational")).toEqual([]);
    expect(allocatedFundingContributions([row()], goal, 1, "partial_lca")).toEqual([]);
    expect(allocatedFundingContributions([{ ...row(), goalId: null }], goal, 1, "operational")).toEqual([]);
  });
  it("validates status, evidence, dates, currency, quantities and catalog membership", () => {
    expect(contributionInput.safeParse({ ...funding, status: "documented" }).success).toBe(false);
    expect(contributionInput.safeParse({ ...funding, status: "verified" }).success).toBe(false);
    expect(contributionInput.safeParse({ ...funding, status: "planned" }).success).toBe(false);
    expect(contributionInput.safeParse({ ...funding, paidMinor: 10001 }).success).toBe(false);
    expect(contributionInput.safeParse({ ...funding, date: "2026-02-31" }).success).toBe(false);
    expect(contributionInput.safeParse({ ...funding, currency: "gbp" }).success).toBe(false);
    const action = { kind: "action", status: "declared", date: funding.date, scope: funding.scope,
      catalogId: "administration.environmental-procedure", milestone: "Dossier envoyé" };
    expect(contributionInput.safeParse(action).success).toBe(true);
    expect(contributionInput.safeParse({ ...action, quantity: 0 }).success).toBe(false);
    expect(contributionInput.safeParse({ ...action, quantity: 0, unit: "dossier" }).success).toBe(true);
    expect(contributionInput.safeParse({ ...action, catalogId: "unknown" }).success).toBe(false);
    expect(conventionalFundingKg(row(action))).toBeNull();
  });
  it("requires compatible evidence for documented claims and preserves reference provenance", () => {
    expect(conventionalFundingKg(row({ status: "documented" }))).toBeNull();
    expect(conventionalFundingKg(row({ status: "documented", evidenceRecorded: true }))).toBeCloseTo(50 / 28 * 1000);
    expect(row().snapshot.tariff).toMatchObject({ id: "goodplanet", currency: "EUR", kind: "AVOIDANCE" });
    expect(contributionSnapshot({ ...funding, offerId: "label-bas-carbone", project: "label-bas-carbone" }).tariff).toBeNull();
  });
});
