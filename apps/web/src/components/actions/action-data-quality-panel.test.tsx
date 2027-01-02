import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ActionDataQualityPanel } from "./action-data-quality-panel";
import { SitePreferencesProvider } from "@/components/ui/site-preferences-provider";
import { auditActionData } from "@/lib/actions/quality/data-quality";

function renderPanel(locale: "fr" | "en", observedAt: string, estimated = true) {
  const summary = auditActionData({
    observedAt,
    locationLabel: "Quai de test",
    latitude: 48.85,
    longitude: 2.35,
    wasteKg: 4,
    wasteMeasurementMethod: estimated ? "estimation_visuelle" : null,
  });
  return renderToStaticMarkup(
    <SitePreferencesProvider initialLocale={locale}>
      <ActionDataQualityPanel summary={summary} fields={[]} />
    </SitePreferencesProvider>,
  );
}

describe("ActionDataQualityPanel learning links", () => {
  it("renders the precise French resource as a keyboard-accessible link for estimated measures", () => {
    const markup = renderPanel("fr", "2026-08-04");

    expect(markup).toContain('href="/learn/comprendre#learn-comprendre-visual-intro"');
    expect(markup).toContain('aria-label="Comprendre la différence entre une mesure et une estimation"');
    expect(markup).toContain(">Comprendre</a>");
    expect(markup).toContain("min-h-11");
    expect(markup).toContain("focus-visible:ring-2");
  });

  it("localizes the accessible link name in English", () => {
    const markup = renderPanel("en", "2026-08-04");

    expect(markup).toContain('href="/learn/comprendre#learn-comprendre-visual-intro"');
    expect(markup).toContain('aria-label="Learn the difference between a measurement and an estimate"');
    expect(markup).toContain(">Learn</a>");
  });

  it("does not show a generic learning link for an unmapped diagnostic", () => {
    const markup = renderPanel("fr", "invalid-date", false);

    expect(markup).toContain("La date d&#x27;action est absente ou invalide.");
    expect(markup).not.toContain('href="/learn/');
    expect(markup).not.toContain("Comprendre</a>");
  });
});
