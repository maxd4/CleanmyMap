import { describe, expect, it } from "vitest";
import { resolveReportAiPresentation } from "./report-ai-presentation";

describe("resolveReportAiPresentation", () => {
  it.each([
    ["concis", "one_page"],
    ["default", "default"],
    ["exhaustif", "default"],
  ] as const)("maps the legacy detail level %s", (legacyDetailLevel, mode) => {
    expect(resolveReportAiPresentation({ legacyDetailLevel }).mode).toBe(mode);
  });

  it("maps historical themes and keeps French as the new default", () => {
    expect(resolveReportAiPresentation({ legacyTheme: "scientific" })).toEqual({
      mode: "default",
      style: "monochrome",
      locale: "fr",
    });
    expect(resolveReportAiPresentation({ legacyTheme: "impact" })).toEqual({
      mode: "default",
      style: "colorful",
      locale: "fr",
    });
  });

  it("lets explicit presentation choices override legacy values without mutating them", () => {
    const source = { legacyDetailLevel: "exhaustif" as const, legacyTheme: "scientific" as const };
    expect(resolveReportAiPresentation({
      ...source,
      requested: { mode: "one_page", style: "colorful", locale: "en" },
    })).toEqual({ mode: "one_page", style: "colorful", locale: "en" });
    expect(source).toEqual({ legacyDetailLevel: "exhaustif", legacyTheme: "scientific" });
  });
});
