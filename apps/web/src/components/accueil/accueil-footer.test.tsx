import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { HomeFooter } from "./accueil-footer";
import { SitePreferencesProvider } from "@/components/ui/site-preferences-provider";

function renderFooter(locale: "fr" | "en" = "fr") {
  return renderToStaticMarkup(
    <SitePreferencesProvider initialLocale={locale}>
      <HomeFooter />
    </SitePreferencesProvider>,
  );
}

function legalLinkTags(html: string) {
  return html.match(/<a\b[^>]*href="\/(?:mentions-legales|conditions-generales-utilisation|politique-confidentialite|politique-cookies|signaler-contenu-illicite)"[^>]*>/g) ?? [];
}

describe("HomeFooter", () => {
  it("renders the exhaustive composition on every route", () => {
    const html = renderFooter();

    expect(html).toContain("Politique cookies");
    expect(html).toContain("Gérer mes cookies");
    expect(html).toContain("Cultivons l&#x27;entraide");
    expect(html).toContain("@cleanmymap.fr");
    expect(html).toContain('type="button"');
    expect(html).toContain("logo-grand-sombre.png");
    expect(html).toContain("cmm-ribbon-frame");
    expect(html).toContain("cmm-ribbon-text");
    expect(html).toContain('aria-label="Pied de page"');
    expect(html).toContain("Informations");
    expect(html).toContain('aria-label="Contacter CleanMyMap"');
    expect(html).toContain('aria-label="Instagram CleanMyMap"');
    expect(html).toContain('aria-label="GitHub CleanMyMap"');
    expect(html).not.toMatch(/<footer[^>]*role="region"/);
    expect(html).not.toContain("cmm-footer-scroll");
    expect(html).not.toContain("tabindex=");
  });

  it("uses one desktop/tablet row with a container-driven compact contract", () => {
    const html = renderFooter();
    const getFooterClass = (html: string) =>
      html.match(/<footer[^>]*class="([^"]+)"/)?.[1];
    const layoutCss = readFileSync(
      new URL("../../styles/layout.css", import.meta.url),
      "utf8",
    );

    expect(getFooterClass(html)).toContain("cmm-ribbon-frame");
    expect(getFooterClass(html)).toContain("w-full");
    expect(getFooterClass(html)).toContain("min-w-0");
    expect(html).toContain("cmm-footer-row");
    expect(html).toContain("cmm-footer-contact-actions");
    expect(html).toContain("cmm-footer-legal-links");
    expect(html).toContain("cmm-footer-signature");
    expect(html.match(/class="[^"]*cmm-footer-contact-link /g)).toHaveLength(4);
    expect(html).toContain('href="https://github.com/maxd4/CleanMyMap"');
    expect(layoutCss).toContain(".cmm-footer-row");
    expect(layoutCss).toContain("flex-wrap: nowrap");
    expect(layoutCss).toContain("container-type: inline-size");
    expect(layoutCss).toContain("@container (max-width: 100rem)");
    expect(layoutCss).toContain("@container (max-width: 90rem)");
    expect(layoutCss).toContain("@container (max-width: 72rem)");
    expect(layoutCss).toContain(".cmm-footer-information");
    expect(layoutCss).toContain("list-style: none");
    expect(layoutCss).toContain("@media (max-width: 639px)");
    expect(layoutCss).toContain("grid-template-columns: repeat(4, minmax(0, 1fr))");
    expect(layoutCss).not.toContain("min-width: max-content");
    expect(layoutCss).not.toContain("overflow-x: auto");
    expect(layoutCss).not.toContain(".cmm-footer-scroll");
  });

  it("preserves the complete legal and contact navigation", () => {
    const html = renderFooter();

    expect(html).toContain('href="/a-propos"');
    expect(html).toContain("À propos");
    expect(html).toContain('href="/contact"');
    expect(html).toMatch(/href="mailto:[^"]+"/);
    expect(html).toContain('href="https://instagram.com/cleanmymap.fr"');
    expect(html).toContain('href="https://github.com/maxd4/CleanMyMap"');
    expect(html).toContain('href="/mentions-legales"');
    expect(html).toContain('href="/conditions-generales-utilisation"');
    expect(html).toContain('href="/politique-confidentialite"');
    expect(html).toContain('href="/politique-cookies"');
    expect(html).toContain('href="/signaler-contenu-illicite"');
    expect(html.match(/href="\/signaler-contenu-illicite"/g)).toHaveLength(2);
    expect(html).toContain("Gérer mes cookies");
    const legalLinks = legalLinkTags(html);
    expect(legalLinks).toHaveLength(10);
    expect(legalLinks.every((link) => link.includes('hrefLang="fr"') && link.includes('lang="fr"'))).toBe(true);
  });

  it("marks the French legal destinations while rendering the cookie control in English", () => {
    const html = renderFooter("en");
    expect(html).toContain("Manage cookies");
    expect(html).not.toContain("Gérer mes cookies");
    const legalLinks = legalLinkTags(html);
    expect(legalLinks).toHaveLength(10);
    expect(legalLinks.every((link) => link.includes('hrefLang="fr"') && link.includes('lang="fr"'))).toBe(true);
  });

  it("keeps contact as a text link without the contact bubble", () => {
    const html = renderFooter();

    expect(html).toContain('href="/contact"');
    expect(html).toContain(">Contact</span>");
    expect(html).not.toContain("Une question ? Un partenariat ? Échangeons !");
  });
});
