import { describe, expect, it } from "vitest";
import { canonicalBadgeFamily, computeLevel, formatCompactNumber, nextThreshold } from "./utils";

describe("badge display utilities", () => {
  it("maps supported aliases to their canonical mission families", () => {
    expect(canonicalBadgeFamily("lieux")).toBe("explorer");
    expect(canonicalBadgeFamily("actions")).toBe("organisation");
    expect(canonicalBadgeFamily("dechets")).toBeUndefined();
    expect(canonicalBadgeFamily("cartography")).toBe("cartography");
  });

  it("bounds generic display counters and handles invalid steps", () => {
    expect(computeLevel(-2, 5)).toBe(0);
    expect(computeLevel(15, 5)).toBe(3);
    expect(computeLevel(15, 0)).toBe(0);
    expect(nextThreshold(3, 5)).toBe(20);
    expect(nextThreshold(-1, 5)).toBe(5);
    expect(nextThreshold(1, 0)).toBe(0);
    expect(formatCompactNumber(1200, "fr-FR")).toBeTruthy();
    expect(formatCompactNumber(Number.NaN, "fr-FR")).toBeTruthy();
  });
});
