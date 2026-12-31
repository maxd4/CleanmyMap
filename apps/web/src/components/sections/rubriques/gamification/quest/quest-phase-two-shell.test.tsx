import * as React from "react";
import { describe, expect, it } from "vitest";
import { QuestPhaseTwoShell } from "./quest-phase-two-shell";
import {
  makeQuestSlotFixture,
  makeQuestSummaryFixture,
  renderQuestTree,
} from "./quest-test-fixtures";

describe("QuestPhaseTwoShell", () => {
  it("renders only the server-provided gate quote when status is too_early", () => {
    const renderer = renderQuestTree(
      React.createElement(QuestPhaseTwoShell, {
        locale: "fr",
        gate: {
          status: "too_early",
          gateText: { fr: "Message fictif trop tôt", en: "Fictional too early" },
          gateAttribution: "Attribution fictive",
        },
      }),
    );
    const text = JSON.stringify(renderer.toJSON());
    expect(text).toContain("Message fictif trop tôt");
    expect(text).toContain("Attribution fictive");
    expect(text).not.toContain("Tableau de bord détaillé");
  });

  it("renders detailed dashboard summary when unlocked", () => {
    const summary = makeQuestSummaryFixture(
      [makeQuestSlotFixture({ locationRecall: { fr: "Lieu Alpha", en: "Alpha Place" } })],
      { keysBalance: 3, keysEarnedTotal: 3, maxFinalGlobalHintLevel: 1 },
    );
    const renderer = renderQuestTree(
      React.createElement(QuestPhaseTwoShell, {
        locale: "fr",
        gate: {
          status: "unlocked",
          finalGlobalHintsUnlocked: [
            { level: 1, text: { fr: "Indice global fictif", en: "Global hint" } },
          ],
          summary,
        },
      }),
    );
    const text = JSON.stringify(renderer.toJSON());
    expect(text).toContain("Tableau de bord détaillé");
    expect(text).toContain("Symbole Alpha");
    expect(text).toContain("Indice global fictif");
    expect(text).toContain("3 clé(s) disponible(s)");
  });
});
