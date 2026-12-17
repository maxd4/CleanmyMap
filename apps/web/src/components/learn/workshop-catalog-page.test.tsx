import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SitePreferencesProvider } from "@/components/ui/site-preferences-provider";
import { WorkshopCatalogPage } from "./workshop-catalog-page";

describe("public workshop catalogue", () => {
  it.each(["fr", "en"] as const)("renders all concepts and only real navigation in %s", (initialLocale) => {
    const markup = renderToStaticMarkup(
      <SitePreferencesProvider initialLocale={initialLocale}><WorkshopCatalogPage /></SitePreferencesProvider>,
    );
    expect(markup.match(/data-workshop-id=/g)).toHaveLength(20);
    expect(markup).toContain('href="/learn/ecole"');
    expect(markup).toContain('href="/learn/bonnes-pratiques"');
    expect(markup).not.toContain('href="/learn/ateliers/');
    expect(markup.match(/<h3/g)).toHaveLength(20);
    expect(markup).toContain('lang="fr"');
    expect(markup).toContain(initialLocale === "fr" ? "durée cible non testée" : "untested target duration");
    expect(markup).toContain(initialLocale === "fr" ? "Mode Ateliers" : "Workshop mode");
  });
});
