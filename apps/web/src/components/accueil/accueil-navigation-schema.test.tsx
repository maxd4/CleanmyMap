import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { HomeNavigationSchema } from "./accueil-navigation-schema";

const source = readFileSync(new URL("./accueil-navigation-schema.tsx", import.meta.url), "utf8");

describe("HomeNavigationSchema", () => {
  it("presents the two complementary project pillars with their main actions", () => {
    const html = renderToStaticMarkup(<HomeNavigationSchema />);

    expect(html).toContain('data-homepage-section="navigation"');
    expect(html).toContain("L&#x27;union fait la force");
    expect(html).toContain("Sensibiliser, mobiliser et agir ensemble en faveur de l&#x27;environnement.");
    expect(html).toContain("Volet numérique");
    expect(html).toContain("Agir sur le terrain");
    expect(html).toContain("Volet pédagogique");
    expect(html).toContain("Comprendre pour agir");
    expect(html).toContain("Une vingtaine d&#x27;ateliers en cours de conception");
    expect(html).toContain("text-balance");
    expect(html).toContain("Engagement citoyen");
    expect(html).toContain("Sciences participatives");
    expect(html).toContain("Open source");

    expect(html.match(/<article\b/g)).toHaveLength(2);
    expect(html.match(/Découvrir la plateforme/g)).toHaveLength(1);
    expect(html.match(/Découvrir les ateliers/g)).toHaveLength(1);
    expect(html).toContain('href="/actions/map"');
    expect(html).toContain('href="/learn/ecole"');
    expect(html).not.toContain("Préparer, Mobiliser, Impacter");
    expect(html).not.toContain("Sciences Participatives</h3>");
    expect(html).not.toContain("aria-label=\"Parcours");
  });

  it("keeps the platform and school routes as direct, real destinations", () => {
    const destinations = [...source.matchAll(/href: "([^\"]+)"/g)].map(([, href]) => href);
    expect(destinations).toEqual(["/actions/map", "/learn/ecole"]);
  });
});
