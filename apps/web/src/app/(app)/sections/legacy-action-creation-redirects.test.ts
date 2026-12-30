import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildSeoRedirectTarget } from "@/lib/seo/indexability";

const dynamicPage = readFileSync(
  new URL("./[sectionId]/page.tsx", import.meta.url),
  "utf8",
);

describe("legacy action creation surfaces", () => {
  it("keeps the legacy route target and useful query parameters", () => {
    const target = new URL(
      buildSeoRedirectTarget("/sections/route", { source: "legacy" }),
      "http://localhost",
    );

    expect(target.pathname).toBe("/actions/new");
    expect(target.searchParams.get("panel")).toBe("itineraire");
    expect(target.searchParams.get("source")).toBe("legacy");
  });

  it("redirects weather and guide aliases to the weather panel", () => {
    expect(dynamicPage).toContain("async function redirectLegacySection");
    expect(dynamicPage).toContain("await redirectLegacySection(normalizedSectionId, searchParams)");
    expect(dynamicPage).toContain(
      'sectionId === "guide" || sectionId === "weather"',
    );
    expect(dynamicPage).toContain("buildSeoRedirectTarget");
    expect(dynamicPage).toContain('"/sections/guide"');
    expect(dynamicPage).toContain('"/sections/weather"');
    expect(dynamicPage).not.toContain('redirect("/sections/weather")');
  });

  it("uses the SEO redirect catalog for direct-message and join aliases", () => {
    expect(dynamicPage).toContain('"/sections/dm"');
    expect(dynamicPage).toContain('"/sections/rejoindre-un-formulaire"');
    expect(dynamicPage).not.toContain("buildLegacyJoinActionRedirect");
  });
});
