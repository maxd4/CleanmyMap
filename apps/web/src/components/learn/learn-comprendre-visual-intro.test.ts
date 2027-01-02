import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { LearnComprendreVisualIntro } from "./learn-comprendre-visual-intro";
import { LEARN_OVERVIEW_CARDS } from "@/lib/learning/learn-rubric-data";

describe("LearnComprendreVisualIntro", () => {
  it("renders a visual first layer for the Vulgarisation rubric", () => {
    const card = LEARN_OVERVIEW_CARDS.fr[0];

    const markup = renderToStaticMarkup(
      React.createElement(LearnComprendreVisualIntro, {
        locale: "fr",
        card,
        question: "Vulgariser avant d'agir",
        clue: "Repères, ordres de grandeur et méthode se lisent ensemble avant de passer au geste.",
        action: {
          href: "/learn/s-entrainer",
          label: "Passer au quiz",
        },
      }),
    );

    expect(markup).toContain("Aperçu visuel");
    expect(markup).toContain('id="learn-comprendre-visual-intro"');
    expect(markup).toContain("Vulgariser avant d");
    expect(markup).toContain("Contexte");
    expect(markup).toContain("Ordres de grandeur");
    expect(markup).toContain("Méthode");
    expect(markup).toContain("Passer au quiz");
  });

  it("renders the same visual method in English", () => {
    const markup = renderToStaticMarkup(
      React.createElement(LearnComprendreVisualIntro, {
        locale: "en",
        card: LEARN_OVERVIEW_CARDS.en[0],
        question: "Explain before acting",
        clue: "Read the context and assumptions first.",
        action: { href: "/learn/s-entrainer", label: "Open quiz" },
      }),
    );

    expect(markup).toContain("Visual overview");
    expect(markup).toContain("From data to interpretation");
    expect(markup).toContain("An estimate never becomes an observation.");
    expect(markup).toContain("Open quiz");
  });
});
