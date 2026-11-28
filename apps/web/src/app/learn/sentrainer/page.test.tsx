import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/components/ui/site-preferences-provider", async () =>
  (await import("@/app/learn/test-helpers")).createLearnSitePreferencesModule(),
);
vi.mock("@/components/learn/learn-rubric-shell", async () =>
  (await import("@/app/learn/test-helpers")).createLearnRubricShellModule(),
);
vi.mock("@/components/learn/learn-block-journey-section", () => ({
  LearnBlockJourneySection: () => <div data-testid="journey" />,
}));
vi.mock("@/components/learn/learn-sentrainer-quiz-entry", () => ({
  LearnSentrainerQuizEntry: () => <div data-testid="quiz" />,
}));
vi.mock("@/components/learn/learn-page-visit-tracker", () => ({
  LearnPageVisitTracker: () => null,
}));

import Page from "./page";

describe("sentrainer page", () => {
  it("renders the quiz first at full width, without fictitious progress", () => {
    const markup = renderToStaticMarkup(Page());
    expect(markup).toContain("S&#x27;entraîner");
    expect(markup.match(/<h1\b/g)).toHaveLength(1);
    expect(markup).toContain('id="quiz-architecture"');
    expect(markup.indexOf('data-testid="quiz"')).toBeLessThan(markup.indexOf('data-testid="journey"'));
    expect(markup).not.toContain("lg:grid-cols-2");
    expect(markup).not.toContain("Architecture du Quiz");
  });
});
