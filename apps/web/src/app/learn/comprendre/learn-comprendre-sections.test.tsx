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
});
