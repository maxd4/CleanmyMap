import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const visibility = vi.hoisted(() => ({
  inView: false,
  componentLoaders: [] as Array<() => Promise<unknown>>,
  loadingViews: [] as unknown[],
}));

vi.mock("@/components/ui/use-in-view-once", () => ({
  useInViewOnce: () => ({
    ref: React.createRef<HTMLDivElement>(),
    isInView: visibility.inView,
  }),
}));
vi.mock("next/dynamic", () => ({
  default: (loader: () => Promise<unknown>, options: { loading?: unknown }) => {
    visibility.componentLoaders.push(loader);
    if (options.loading) visibility.loadingViews.push(options.loading);
    return (props: Record<string, unknown>) => React.createElement("div", {
      "data-testid": "loaded-deferred-panel",
      "data-props": JSON.stringify(props),
    });
  },
}));

import {
  DeferredEnvironmentalQuiz,
  DeferredGIECContent,
  DeferredImpactOrderOfMagnitudeSection,
  DeferredLearnArtworkAccordion,
  DeferredLearnVulgarisationMagnitudeComparator,
  DeferredPlanetaryBoundariesInteractive,
  DeferredSustainableGoalsInteractive,
} from "./learn-deferred-panels";

describe("learn-deferred-panels", () => {
  it("keeps the comparator collapsed until it is near the viewport", () => {
    const markup = renderToStaticMarkup(
      React.createElement(DeferredLearnVulgarisationMagnitudeComparator, {
        locale: "en",
      }),
    );

    expect(markup).toContain("Loading the deep dive");
    expect(markup).not.toContain("min-h-[520px]");
    expect(markup).not.toContain("h-[520px]");
    expect(markup).toContain("role=\"status\"");
    expect(markup).toContain("aria-live=\"polite\"");
  });

  it("keeps the quiz shell lightweight before the in-view trigger fires", () => {
    visibility.inView = false;
    const markup = renderToStaticMarkup(
      React.createElement(DeferredEnvironmentalQuiz, {
        locale: "en",
        initialAccessType: null,
        initialCollectiveMode: false,
        initialDemoMode: false,
        initialSchoolLevel: null,
        initialSchoolFormat: null,
        initialSchoolTrack: null,
      }),
    );

    expect(markup).toContain("The quiz activates as you approach the section.");
    expect(markup).not.toContain("min-h-[760px]");
    expect(markup).not.toContain("h-[760px]");
    expect(markup).toContain("role=\"status\"");
    expect(markup).toContain("aria-busy=\"true\"");
    const frenchMarkup = renderToStaticMarkup(React.createElement(DeferredEnvironmentalQuiz, {
      locale: "fr", initialAccessType: null, initialCollectiveMode: false, initialDemoMode: false,
      initialSchoolLevel: null, initialSchoolFormat: null, initialSchoolTrack: null,
    }));
    expect(frenchMarkup).toContain("Le quiz s&#x27;active à l&#x27;approche de la section.");
  });

  it("loads each deferred panel only after its viewport trigger and forwards quiz state", async () => {
    visibility.inView = true;
    const panels = [
      React.createElement(DeferredLearnArtworkAccordion, { key: "art", locale: "fr" }),
      React.createElement(DeferredLearnVulgarisationMagnitudeComparator, { key: "vulgarisation", locale: "en", className: "wide" }),
      React.createElement(DeferredImpactOrderOfMagnitudeSection, { key: "impact", locale: "fr" }),
      React.createElement(DeferredGIECContent, { key: "giec", locale: "en" }),
      React.createElement(DeferredPlanetaryBoundariesInteractive, { key: "planet", locale: "fr" }),
      React.createElement(DeferredSustainableGoalsInteractive, { key: "goals", locale: "en" }),
      React.createElement(DeferredEnvironmentalQuiz, { key: "quiz", locale: "fr", initialAccessType: "mixte", initialCollectiveMode: false, initialDemoMode: true, initialSchoolLevel: null, initialSchoolFormat: null, initialSchoolTrack: null }),
    ];
    const markup = renderToStaticMarkup(React.createElement(React.Fragment, null, panels));
    expect(markup.match(/data-testid="loaded-deferred-panel"/g)).toHaveLength(7);
    expect(markup).toContain("&quot;initialDemoMode&quot;:true");
    expect(markup).toContain("&quot;className&quot;:&quot;wide&quot;");
    const loadingMarkup = visibility.loadingViews.map((component) =>
      renderToStaticMarkup(React.createElement(component as React.ComponentType)),
    );
    expect(loadingMarkup).toHaveLength(7);
    expect(loadingMarkup.every((view) => view.includes('role="status"'))).toBe(true);
    const loadedModules = await Promise.all(visibility.componentLoaders.map((load) => load()));
    expect(loadedModules).toHaveLength(7);
    visibility.inView = false;
  }, 60000);

  it("selects localized loading shells for amber and violet panels", () => {
    visibility.inView = false;
    const markup = renderToStaticMarkup(React.createElement(React.Fragment, null,
      React.createElement(DeferredLearnArtworkAccordion, { locale: "en" }),
      React.createElement(DeferredPlanetaryBoundariesInteractive, { locale: "fr" }),
      React.createElement(DeferredSustainableGoalsInteractive, { locale: "en" }),
    ));
    expect(markup).toContain("Loading the resources");
    expect(markup).toContain("Chargement de l&#x27;approfondissement");
    expect(markup).toContain("border-violet-500/20");
  });
});
