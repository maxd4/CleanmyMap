import { describe, expect, it } from "vitest";
import { buildPageEvaluationSummary, isValidPageEvaluationInput } from "./page-evaluation";

describe("page evaluation contract", () => {
  it("validates bounded optional values and rejects an empty or invalid evaluation", () => {
    expect(isValidPageEvaluationInput({ utilityScore: 0, requestedPriority: null, declaredFrequency: "never" })).toBe(true);
    expect(isValidPageEvaluationInput({ utilityScore: 11, requestedPriority: null, declaredFrequency: null })).toBe(false);
    expect(isValidPageEvaluationInput({ utilityScore: null, requestedPriority: "urgent", declaredFrequency: null })).toBe(false);
    expect(isValidPageEvaluationInput({ utilityScore: null, requestedPriority: null, declaredFrequency: null })).toBe(false);
  });

  it("separates zero responses from unknown values and masks small groups", () => {
    expect(buildPageEvaluationSummary([])).toMatchObject({ status: "no_responses", responseCount: 0 });
    expect(buildPageEvaluationSummary([
      { submittedByUserId: "u1", utilityScore: 2, requestedPriority: "high", declaredFrequency: "never" },
    ])).toEqual({ status: "insufficient", responseCount: null, utility: null, priority: null, frequency: null });
  });

  it("uses separate denominators and counts never as frequency rather than zero utility", () => {
    const records = [
      { submittedByUserId: "u1", utilityScore: 0, requestedPriority: "high" as const, declaredFrequency: "never" as const },
      { submittedByUserId: "u2", utilityScore: null, requestedPriority: null, declaredFrequency: "weekly" as const },
      { submittedByUserId: "u3", utilityScore: 4, requestedPriority: "low" as const, declaredFrequency: null },
      { submittedByUserId: "u4", utilityScore: null, requestedPriority: "medium" as const, declaredFrequency: null },
      { submittedByUserId: "u5", utilityScore: null, requestedPriority: null, declaredFrequency: null },
      { submittedByUserId: "u1", utilityScore: 10, requestedPriority: "low" as const, declaredFrequency: "daily" as const },
    ];
    expect(buildPageEvaluationSummary(records)).toEqual({
      status: "available",
      responseCount: 5,
      utility: { average: 2, responseCount: 2 },
      priority: { responseCount: 3, high: 1, medium: 1, low: 1 },
      frequency: { responseCount: 2, never: 1, occasionally: 0, monthly: 0, weekly: 1, daily: 0 },
    });
  });

  it("recalculates distinct metric denominators after an edit or withdrawal", () => {
    const records = Array.from({ length: 5 }, (_, index) => ({
      submittedByUserId: `u${index + 1}`,
      utilityScore: index === 0 ? 2 : null,
      requestedPriority: index === 0 ? "high" as const : null,
      declaredFrequency: index === 0 ? "never" as const : null,
    }));
    expect(buildPageEvaluationSummary(records)).toMatchObject({
      status: "available",
      responseCount: 5,
      utility: { average: 2, responseCount: 1 },
      frequency: { responseCount: 1, never: 1 },
    });

    const edited = records.map((record) => record.submittedByUserId === "u1"
      ? { ...record, utilityScore: 10 }
      : record);
    expect(buildPageEvaluationSummary(edited)).toMatchObject({
      status: "available",
      utility: { average: 10, responseCount: 1 },
    });
    expect(buildPageEvaluationSummary(edited.filter((record) => record.submittedByUserId !== "u2")))
      .toMatchObject({ status: "insufficient" });
  });
});
