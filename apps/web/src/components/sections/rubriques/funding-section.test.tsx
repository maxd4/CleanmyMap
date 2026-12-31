import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const localeState = vi.hoisted(() => ({ locale: "fr" as "fr" | "en" }));
vi.mock("@/components/ui/site-preferences-provider", () => ({
  useSitePreferences: () => ({ locale: localeState.locale }),
  useOptionalSiteLocale: () => localeState.locale,
}));

import { FundingSection } from "./funding-section";

afterEach(() => { localeState.locale = "fr"; });

describe("FundingSection", () => {
  it("keeps historical transparency and non-financial help while disabling online funding", () => {
    const markup = renderToStaticMarkup(<FundingSection onParticipeUrl="https://www.onparticipe.fr/c/test" />);

    expect(markup).toContain("Matériel pour les actions terrain");
    expect(markup).toContain("Développement et fonctionnement");
    expect(markup).toContain("Le financement en ligne par Stripe et la cagnotte OnParticipe sont désactivés");
    expect(markup).toContain("Totaux historiques Stripe");
    expect(markup).toContain("Cagnotte OnParticipe");
    expect(markup).toContain('href="/contact"');
    expect(markup).toContain("Aucun reçu fiscal n’a été délivré");
    expect(markup).not.toContain("href=\"https://www.onparticipe.fr");
    expect(markup).not.toContain("checkout.stripe.com");
    expect(markup).not.toContain("/api/funding/checkout");
    expect(markup).not.toContain("/api/funding/checkout-status");
  });

  it("shows the disabled state in English and retains the requested heading level", () => {
    localeState.locale = "en";
    const markup = renderToStaticMarkup(<FundingSection headingLevel="h2" onParticipeUrl="https://www.onparticipe.fr/c/test" />);

    expect(markup).toContain("Online funding through Stripe and the OnParticipe campaign are disabled");
    expect(markup).toContain("Historical Stripe totals");
    expect(markup).toContain("No tax receipt has been issued");
    expect(markup).not.toContain("<h1");
    expect(markup).not.toMatch(/href="[^"]*onparticipe/i);
  });
});
