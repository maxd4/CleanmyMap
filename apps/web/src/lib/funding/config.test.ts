import { describe, expect, it } from "vitest";
import { FUNDING_CATEGORIES, isFundingCategory } from "./config";

describe("historical funding categories", () => {
  it("keeps the categories used to read existing aggregates", () => {
    expect(FUNDING_CATEGORIES).toEqual(["equipment", "development"]);
    expect(isFundingCategory("equipment")).toBe(true);
    expect(isFundingCategory("development")).toBe(true);
    expect(isFundingCategory("other")).toBe(false);
  });
});
