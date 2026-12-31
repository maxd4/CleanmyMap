import { describe, expect, it } from "vitest";
import { buildOrganizationReportComparison } from "./report-comparison";
import { summarizeOrganizationReport } from "./report-summary";
import type { OrganizationReportScope } from "./contracts";

const currentScope: OrganizationReportScope = {
  organizationId: "00000000-0000-4000-8000-000000000001", siteId: null, campaignId: null,
  from: "2026-03-01", to: "2026-03-30",
};
const previousScope = { ...currentScope, from: "2026-01-30", to: "2026-02-28" };
const summarize = (massKg: number | null, butts: number | null, massSource: string | null = "declared") => summarizeOrganizationReport([
  { date: "2026-03-15", massKg, impactMassKg: massKg, massSource, butts, participations: null, durationMinutes: null },
]);

describe("organization environmental period comparisons", () => {
  it("returns values, coverage, provenance and limits for matching periods and scope", () => {
    const result = buildOrganizationReportComparison(currentScope, previousScope, summarize(3, 5), summarize(2, 4));
    expect(result.status).toBe("comparable");
    expect(result.metrics.massDeclaredKg).toMatchObject({ current: 3, previous: 2, coverage: { current: { known: 1, total: 1 } }, provenance: { current: ["declared"] } });
    expect(result.interpretationLimits).toHaveLength(2);
  });

  it("marks different period lengths and sites unavailable with exact reasons", () => {
    const result = buildOrganizationReportComparison(
      { ...currentScope, siteId: "00000000-0000-4000-8000-000000000002" },
      { ...previousScope, to: "2026-02-27" }, summarize(3, 5), summarize(2, 4),
    );
    expect(result.status).toBe("unavailable");
    expect(result.metrics.massDeclaredKg.assessment.reasons).toEqual(expect.arrayContaining(["scope_mismatch", "period_mismatch"]));
    expect(result.metrics.massDeclaredKg.current).toBeNull();
  });

  it("distinguishes partial sources, unknowns and explicit zeros", () => {
    const partial = summarize(0, null);
    const completeZero = summarize(0, 0);
    const result = buildOrganizationReportComparison(currentScope, previousScope, partial, completeZero);
    expect(result.metrics.massDeclaredKg.current).toBe(0);
    expect(result.metrics.butts.assessment.reasons).toContain("coverage_insufficient");
    expect(result.metrics.butts.current).toBeNull();
  });
});
