import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ReportsPageV2Layout } from "./reports-page-v2-layout";

vi.mock("@/components/pilotage/my-environmental-engagements", () => ({ MyEnvironmentalEngagements: () => null }));

describe("ReportsPageV2Layout", () => {
  it("renders only the active tab content", () => {
    const markup = renderToStaticMarkup(
      React.createElement(ReportsPageV2Layout, {
        activeTab: "analysis",
        generationContent: React.createElement("div", null, "Génération verrouillée"),
        analysisContent: React.createElement("div", null, "Analyse active"),
      }),
    );

    expect(markup).toContain("cmm-grid-shell");
    expect(markup).not.toContain("Génération verrouillée");
    expect(markup).toContain("Analyse active");
    expect(markup.indexOf("cmm-page-header")).toBeLessThan(
      markup.indexOf('data-testid="reports-page-tabs"'),
    );
    expect(markup.indexOf('data-testid="reports-page-tabs"')).toBeLessThan(
      markup.indexOf('data-testid="reports-tab-content"'),
    );
    expect(markup).toContain("Rapports d’impact");
    expect(markup).not.toContain("Mesurer les actions, comprendre les résultats");
    expect(markup.match(/<h1\b/g)).toHaveLength(1);
    expect(markup).toContain('id="reports-tabpanel-analysis"');
    expect(markup).toContain('href="/impressions/rapport"');
    expect(markup).toContain('href="/sections/climate"');
  });

  it("renders file sections only inside generation", () => {
    const markup = renderToStaticMarkup(
      React.createElement(ReportsPageV2Layout, {
        activeTab: "generation",
        generationContent: React.createElement("div", null, "Génération"),
        analysisContent: React.createElement("div", null, "Analyse"),
        filesSection: React.createElement("div", null, "Mes fichiers actifs"),
      }),
    );

    expect(markup).toContain("Mes fichiers actifs");
    expect(markup).toContain('id="reports-tabpanel-generation"');
  });

  it("keeps contextual report destinations available in English", () => {
    const markup = renderToStaticMarkup(React.createElement(ReportsPageV2Layout, {
      activeTab: "analysis",
      locale: "en",
    }));
    expect(markup).toContain('href="/impressions/rapport"');
    expect(markup).toContain("Printable report");
    expect(markup).toContain('href="/sections/climate"');
    expect(markup).toContain("Climate &amp; Biodiversity impact");
  });

  it("renders the public library section inside generation", () => {
    const markup = renderToStaticMarkup(
      React.createElement(ReportsPageV2Layout, {
        activeTab: "generation",
        librarySection: React.createElement("div", null, "Tous les fichiers publics"),
      }),
    );

    expect(markup).toContain("Tous les fichiers publics");
    expect(markup).toContain('id="reports-tabpanel-generation"');
  });

  it("keeps file sections absent outside generation", () => {
    const markup = renderToStaticMarkup(React.createElement(ReportsPageV2Layout, {
      activeTab: "quotas",
      filesSection: React.createElement("div", null, "Private history"),
      librarySection: React.createElement("div", null, "Public library"),
      quotasContent: React.createElement("div", null, "Quota view"),
    }));
    expect(markup).toContain("Quota view");
    expect(markup).not.toContain("Private history");
    expect(markup).not.toContain("Public library");
  });
});
