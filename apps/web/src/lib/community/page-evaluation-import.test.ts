import { describe, expect, it } from "vitest";
import { importVueProjetEvaluations } from "./page-evaluation-import";

describe("Vue projet community evaluation import", () => {
  it("ignores separators, blank community columns, and formula outputs not supplied as raw values", () => {
    expect(importVueProjetEvaluations([
      { pageId: null, utilityScore: null, requestedPriority: null, declaredFrequency: null },
      { pageId: "page-actions-new", utilityScore: undefined, requestedPriority: undefined, declaredFrequency: undefined },
    ])).toEqual({ status: "ready", rows: [], rejected: [] });
  });

  it("accepts raw values by stable page id and rejects duplicate, orphan, unknown, and invalid rows", () => {
    const result = importVueProjetEvaluations([
      { pageId: "page-actions-new", utilityScore: 0, requestedPriority: "high", declaredFrequency: "never" },
      { pageId: "page-actions-new", utilityScore: 8, requestedPriority: null, declaredFrequency: null },
      { pageId: null, utilityScore: 5, requestedPriority: null, declaredFrequency: null },
      { pageId: "page-unknown", utilityScore: 4, requestedPriority: null, declaredFrequency: null },
      { pageId: "page-actions-map", utilityScore: 11, requestedPriority: null, declaredFrequency: null },
    ]);
    expect(result.status).toBe("rejected");
    expect(result.rows).toEqual([]);
    expect(result.rejected).toEqual([
      { index: 1, reason: "duplicate" },
      { index: 2, reason: "unknown_page" },
      { index: 3, reason: "unknown_page" },
      { index: 4, reason: "invalid_value" },
    ]);
  });

  it("keeps a clean candidate available without mutating a stored artifact", () => {
    expect(importVueProjetEvaluations([
      { pageId: "page-actions-map", utilityScore: 7, requestedPriority: null, declaredFrequency: "weekly" },
    ])).toEqual({
      status: "ready",
      rows: [{ pageId: "page-actions-map", utilityScore: 7, requestedPriority: null, declaredFrequency: "weekly" }],
      rejected: [],
    });
  });
});
