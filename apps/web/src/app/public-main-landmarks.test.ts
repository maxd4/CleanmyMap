import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const rootLayout = readFileSync(new URL("./layout.tsx", import.meta.url), "utf8");
const rootLayoutProviders = readFileSync(new URL("../components/layout/root-layout-providers.tsx", import.meta.url), "utf8");

const publicDescendantFiles = [
  "./page.tsx",
  "./contact/page.tsx",
  "./mentions-legales/page.tsx",
  "./conditions-generales-utilisation/page.tsx",
  "./politique-confidentialite/page.tsx",
  "./politique-cookies/page.tsx",
  "./signaler-contenu-illicite/page.tsx",
  "./(app)/actions/map/page.tsx",
  "./(app)/actions/map/page-client.tsx",
  "./(app)/actions/map/loading.tsx",
  "../components/layout/app-shell-surface.tsx",
] as const;

function countMainElements(source: string): number {
  return source.match(/<main\b/g)?.length ?? 0;
}

describe("public HTML landmarks", () => {
  it("provides a keyboard skip link targeting the stable root main", () => {
    const skipLinkPosition = rootLayoutProviders.indexOf('href="#main-content"');
    const rootLayoutChromePosition = rootLayoutProviders.indexOf("<RootLayoutChrome />");
    const pageContentPosition = rootLayoutProviders.indexOf("{pageContent}");

    expect(skipLinkPosition).toBeGreaterThanOrEqual(0);
    expect(rootLayoutChromePosition).toBeGreaterThan(skipLinkPosition);
    expect(pageContentPosition).toBeGreaterThan(rootLayoutChromePosition);
    expect(rootLayout).toContain("<RootLayoutProviders");
    expect(rootLayoutProviders).toContain('href="#main-content"');
    expect(rootLayoutProviders).toContain("Aller au contenu principal");
    expect(rootLayoutProviders).toContain('<main id="main-content"');
    expect(rootLayoutProviders).toContain("tabIndex={-1}");
    expect(rootLayoutProviders).toContain("focus-visible:translate-y-0");
    expect(rootLayoutProviders).toContain("focus-visible:outline-2");
  });

  it("keeps the root main as the only main landmark on public descendants", () => {
    expect(countMainElements(rootLayout)).toBe(0);
    expect(countMainElements(rootLayoutProviders)).toBe(1);

    for (const relativePath of publicDescendantFiles) {
      const source = readFileSync(new URL(relativePath, import.meta.url), "utf8");
      expect(countMainElements(source), relativePath).toBe(0);
    }
  });
});
