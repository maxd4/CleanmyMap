import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ locale: "fr" as "fr" | "en", suspend: false }));
const pending = new Promise<never>(() => undefined);

vi.mock("@/components/ui/site-preferences-provider", () => ({
  useSitePreferences: () => ({ locale: state.locale }),
}));
vi.mock("@/components/learn/learn-rubric-shell", () => ({
  LearnRubricShell: ({ title, description, children }: {
    title: { fr: string; en: string };
    description: { fr: string; en: string };
    children: React.ReactNode;
  }) => React.createElement("main", null,
    React.createElement("h1", null, title[state.locale]),
    React.createElement("p", null, description[state.locale]),
    children,
  ),
}));
vi.mock("@/components/learn/learn-practice-theme-selection", () => ({
  LearnPracticeThemeSelection: () => {
    if (state.suspend) throw pending;
    return React.createElement("div", null, "Theme selection");
  },
}));
vi.mock("@/components/learn/learn-page-visit-tracker", () => ({ LearnPageVisitTracker: () => null }));
vi.mock("@/components/learn/learn-block-journey-section", () => ({ LearnBlockJourneySection: () => null }));

import LearnBonnesPratiquesPage from "./client";

describe("LearnBonnesPratiquesPage localization", () => {
  beforeEach(() => {
    state.locale = "fr";
    state.suspend = false;
  });

  it("renders the English page copy", () => {
    state.locale = "en";
    const markup = renderToStaticMarkup(React.createElement(LearnBonnesPratiquesPage));

    expect(markup).toContain("Good practices");
    expect(markup).toContain("Choose a situation and find a practical solution.");
    expect(markup).toContain("Theme selection");
  });

  it("localizes the suspended guide fallback in French and English", () => {
    state.suspend = true;

    const french = renderToStaticMarkup(React.createElement(LearnBonnesPratiquesPage));
    expect(french).toContain("Chargement des guides…");

    state.locale = "en";
    const english = renderToStaticMarkup(React.createElement(LearnBonnesPratiquesPage));
    expect(english).toContain("Loading guides…");
  });
});
