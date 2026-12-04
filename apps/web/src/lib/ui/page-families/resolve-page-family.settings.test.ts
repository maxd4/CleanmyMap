import { describe, expect, it } from "vitest";
import { resolveBasePageFamilyId } from "./resolve-page-family";

describe("Réglages runtime page family", () => {
  it("keeps /reglages in the systeme runtime family", () => {
    expect(resolveBasePageFamilyId("/reglages")).toBe("systeme");
  });
});
