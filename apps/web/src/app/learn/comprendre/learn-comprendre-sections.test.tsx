import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  LearnClimateSection, LearnDeepDiveSection, LearnGoalsSection, LearnReadingFlowSection, LearnScaleSection,
} from "./learn-comprendre-sections";

vi.mock("@/components/learn/learn-deferred-panels", () => Object.fromEntries([
  "DeferredGIECContent", "DeferredImpactOrderOfMagnitudeSection", "DeferredLearnArtworkAccordion",
  "DeferredLearnVulgarisationMagnitudeComparator", "DeferredPlanetaryBoundariesInteractive", "DeferredSustainableGoalsInteractive",
].map((key) => [key, () => null])));
vi.mock("@/components/learn/learn-comprendre-ssr-content", () => ({ LearnComprendreSsrContent: () => null }));
vi.mock("@/components/learn/learn-comprendre-visual-intro", () => ({ LearnComprendreVisualIntro: () => null }));
vi.mock("@/components/learn/learn-vulgarisation-path-section", () => ({ LearnVulgarisationPathSection: () => null }));

describe("learn comprendre sections", () => {
  it("renders all five sections in both locales and exposes no retired AI URL", () => {
    const sections = [LearnReadingFlowSection, LearnScaleSection, LearnClimateSection, LearnGoalsSection, LearnDeepDiveSection];
    for (const locale of ["fr", "en"] as const) for (const Section of sections) {
      const html = renderToStaticMarkup(<Section locale={locale} />);
      expect(html).not.toContain("/learn/empreinte-ia");
    }
  });

  it("links the Ordres de grandeur tab to the dedicated Climat et planète surface", () => {
    const french = renderToStaticMarkup(<LearnScaleSection locale="fr" />);
    const english = renderToStaticMarkup(<LearnScaleSection locale="en" />);
    expect(french).toContain('href="/sections/climate"');
    expect(french).toContain("Explorer Climat et planète");
    expect(english).toContain('href="/sections/climate"');
    expect(english).toContain("Explore Climate and planet");
  });

  it("links the AI energy and carbon content to the existing public calculator", () => {
    const french = renderToStaticMarkup(<LearnScaleSection locale="fr" />);
    const english = renderToStaticMarkup(<LearnScaleSection locale="en" />);
    expect(french).toContain('href="/reports?tab=empreinte-ia"');
    expect(french).toContain("Ouvrir le calculateur d&#x27;empreinte IA");
    expect(french).toContain('href="/learn/s-entrainer?mode=donnees-scientifiques"');
    expect(french).toContain("Réviser les repères scientifiques");
    expect(english).toContain('href="/learn/s-entrainer?mode=donnees-scientifiques"');
    expect(english).toContain("Review scientific concepts");
  });

  it("links water and recycling concepts to the existing sorting quiz mode", () => {
    const french = renderToStaticMarkup(<LearnScaleSection locale="fr" />);
    const english = renderToStaticMarkup(<LearnScaleSection locale="en" />);
    expect(french).toContain('href="/learn/s-entrainer?mode=tri-securite"');
    expect(french).toContain("Réviser le tri et l’eau");
    expect(english).toContain('href="/learn/s-entrainer?mode=tri-securite"');
    expect(english).toContain("Review sorting and water");
  });

  it("keeps the water explanation concise in French and English", () => {
    const french = renderToStaticMarkup(<LearnScaleSection locale="fr" />);
    const english = renderToStaticMarkup(<LearnScaleSection locale="en" />);
    expect(french).toContain("Cette estimation illustre un risque de pollution, pas une économie d’eau.");
    expect(french).not.toContain("proxy");
    expect(french).not.toContain("ne constitue pas un volume");
    expect(english).toContain("This estimate illustrates a pollution risk, not water savings.");
    expect(english).not.toContain("proxy");
    expect(english).not.toContain("not a measured volume");
  });
});
