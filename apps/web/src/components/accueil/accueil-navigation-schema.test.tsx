import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { HomeNavigationSchema } from "./accueil-navigation-schema";

const source = readFileSync(new URL("./accueil-navigation-schema.tsx", import.meta.url), "utf8");

describe("HomeNavigationSchema", () => {
  it("keeps the compact navigation section readable without numbered controls", () => {
    const html = renderToStaticMarkup(<HomeNavigationSchema />);

    expect(html).toContain('data-homepage-section="navigation"');
    expect(html).toContain("text-emerald-950");
    expect(html).toContain("École et ateliers");
    expect(html).toContain("whitespace-nowrap");
    expect(html).toContain("text-balance");
    expect(html).not.toContain("lg:whitespace-nowrap");
    expect(html).toContain("text-slate-900");
    expect(html).not.toContain("Cultivons l&#x27;entraide");
    expect(html).not.toContain("font-[cursive]");
    expect(html).not.toMatch(/>\s*[1-4]\s*<\/span>/);

    for (const href of [
      "/actions/map",
      "/learn/ecole",
      "/actions/new?panel=itineraire",
      "/methodologie",
      "/sections/open-data",
      "https://github.com/maxd4/CleanMyMap",
    ]) {
      expect(html).toContain(`href="${href}"`);
    }
  });

  it("does not prefetch homepage destinations that can invoke dynamic or protected routes", () => {
    expect(source).toContain("prefetch={false}");
  });
});
