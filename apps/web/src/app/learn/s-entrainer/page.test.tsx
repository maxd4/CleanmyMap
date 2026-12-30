import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

const preferences = vi.hoisted(() => ({ locale: "fr" as "fr" | "en", suspendQuiz: false }));

vi.mock("@/components/ui/site-preferences-provider", async () =>
  ({ ...(await import("@/app/learn/test-helpers")).createLearnSitePreferencesModule(), useSitePreferences: () => ({ locale: preferences.locale }) }),
);
vi.mock("@/components/learn/learn-rubric-shell", async () =>
  (await import("@/app/learn/test-helpers")).createLearnRubricShellModule(),
);
vi.mock("@/components/learn/learn-block-journey-section", () => ({
  LearnBlockJourneySection: () => <div data-testid="journey" />,
}));
vi.mock("@/components/learn/learn-sentrainer-quiz-entry", () => ({
  LearnSentrainerQuizEntry: () => {
    if (preferences.suspendQuiz) throw new Promise(() => undefined);
    return <div data-testid="quiz" />;
  },
}));
vi.mock("@/components/learn/learn-page-visit-tracker", () => ({
  LearnPageVisitTracker: () => null,
}));

import Page from "./page";

describe("sentrainer page", () => {
  it("renders the quiz first at full width, without fictitious progress", () => {
    preferences.locale = "fr";
    preferences.suspendQuiz = false;
    const markup = renderToStaticMarkup(Page());
    expect(markup).toContain("S&#x27;entraîner");
    expect(markup.match(/<h1\b/g)).toHaveLength(1);
    expect(markup).toContain('id="quiz-architecture"');
    expect(markup.indexOf('data-testid="quiz"')).toBeLessThan(markup.indexOf('data-testid="journey"'));
    expect(markup).not.toContain("lg:grid-cols-2");
    expect(markup).not.toContain("Architecture du Quiz");
  });

  it("uses the English label and localized suspense fallback", () => {
    preferences.locale = "en";
    preferences.suspendQuiz = true;
    const markup = renderToStaticMarkup(Page());
    expect(markup).toContain('aria-label="Environmental quiz"');
    expect(markup).toContain("Loading quiz…");
    preferences.locale = "fr";
    preferences.suspendQuiz = false;
  });
});
