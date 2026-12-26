import { describe, expect, it } from "vitest";
import {
  formatReportGenerationDate,
  isReportGenerationHistoryRow,
  toReportGenerationHistoryRow,
} from "./report-generation-history-contract";

describe("report generation history contract", () => {
  it("maps persisted identifiers to the visible history labels", () => {
    expect(
      toReportGenerationHistoryRow({
        id: "generation-1",
        title: "Rapport d'impact - Paris - Par défaut",
        periodId: "six_months",
        scopeLabel: "Paris",
        detailLevel: "default",
        generatedAt: "2026-08-27T10:30:00.000Z",
      }),
    ).toMatchObject({
      id: "generation-1",
      report: "Rapport d'impact - Paris - Par défaut",
      period: "Six mois",
      perimeter: "Paris",
      detail: "Par défaut",
      generatedAt: expect.any(String),
    });
  });

  it("keeps the versioned civil first-half label distinct from the legacy rolling period", () => {
    expect(
      toReportGenerationHistoryRow({
        id: "generation-first-half",
        title: "Rapport d'impact - Paris - Par défaut",
        periodId: "first_half_year_v2",
        scopeLabel: "Paris",
        detailLevel: "default",
        generatedAt: "2026-08-27T10:30:00.000Z",
      }),
    ).toMatchObject({ period: "Du 1er janvier au 30 juin" });
  });

  it("rejects invalid dates and malformed API rows", () => {
    expect(formatReportGenerationDate("not-a-date")).toBeNull();
    expect(isReportGenerationHistoryRow(null)).toBe(false);
    expect(isReportGenerationHistoryRow({ id: "only-id" })).toBe(false);
    expect(
      isReportGenerationHistoryRow({
        id: "generation-1",
        report: "Rapport",
        period: "Six mois",
        perimeter: "Global",
        detail: "Concis",
        generatedAt: "27/08/2026",
      }),
    ).toBe(true);
  });
});
