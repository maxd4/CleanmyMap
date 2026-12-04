import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const pageSource = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");
const pageDataSource = readFileSync(new URL("./profile-page-data.ts", import.meta.url), "utf8");

describe("detailed profile gamification contract", () => {
  it("composes the compact summary from the page's existing data", () => {
    expect(pageSource).toContain("ProfileGamificationSummary");
    expect(pageSource).toContain("summary={gamification.summary}");
    expect(pageSource).not.toContain('href="/gamification"');
    expect(pageSource).toContain("<InfiniteBadgesPanel totals={infiniteTotals} />");

    const summaryIndex = pageSource.indexOf("<ProfileGamificationSummary");
    const detailsIndex = pageSource.indexOf("<InfiniteBadgesPanel");
    expect(summaryIndex).toBeGreaterThan(-1);
    expect(summaryIndex).toBeLessThan(detailsIndex);
  });

  it("does not add another gamification/progression data source", () => {
    expect((pageDataSource.match(/getInfiniteBadgeTotals\(userId\)/g) ?? [])).toHaveLength(1);
    expect(pageDataSource).toContain("getUserProgression");
    expect(pageSource).not.toContain("identity.badges");
  });

  it("keeps the existing profile and advanced-profile flow", () => {
    expect(pageSource).toContain("isAppProfile(normalized)");
    expect(pageSource).not.toContain('normalized === "impact"');
    expect(pageSource).not.toContain("ImpactProfilePage");
    expect(pageSource).toContain("<RoleProfileSwitcher");
    expect(pageSource).toContain("grantedRole={identity.role}");
    expect(pageSource).toContain("redirect(buildProfileRoute(identity.activeRole))");
    expect(pageSource).toContain('id="parrainage"');
    expect(pageSource).toContain('href="/reglages"');
    expect(pageSource).toContain('isEn ? "Preferences and account" : "Préférences et compte"');
  });
});
