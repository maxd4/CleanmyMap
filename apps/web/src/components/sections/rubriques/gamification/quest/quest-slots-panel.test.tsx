import * as React from "react";
import { describe, expect, it, vi } from "vitest";
import { QuestSlotsPanel } from "./quest-slots-panel";
import {
  makeQuestSlotFixture,
  makeQuestSummaryFixture,
  renderQuestTree,
} from "./quest-test-fixtures";

vi.mock("@/components/ui/cmm-dialog", () => ({
  CmmDialog: (props: React.PropsWithChildren<{ open: boolean }>) =>
    props.open ? React.createElement("section", { role: "dialog" }, props.children) : null,
}));

describe("QuestSlotsPanel", () => {
  it("renders progress, key balance, tags, and permanent Phase II button when unlocked", () => {
    const summary = makeQuestSummaryFixture([
      makeQuestSlotFixture(),
      makeQuestSlotFixture({
        itemCode: "slot-beta",
        symbolKey: "sym-b",
        discovered: false,
        discoveredAt: null,
        aiScope: "ai_direct",
        sourceKind: "repo",
        hasLocationHints: false,
        maxFinalItemHintLevel: 0,
        grantedNoHintKey: false,
        displayLabel: null,
        locationRecall: null,
      }),
    ]);

    const renderer = renderQuestTree(
      React.createElement(QuestSlotsPanel, {
        summary,
        locale: "fr",
        onUnlockHint: vi.fn(),
        onOpenPhaseTwo: vi.fn(),
      }),
    );
    const text = JSON.stringify(renderer.toJSON());
    expect(text).toContain("1 / 2 découvert(s)");
    expect(text).toContain("2 clé(s) disponible(s)");
    expect(text).toContain("1 sans indice");
    expect(text).toContain("Symbole Alpha");
    expect(text).toContain("sym-b");
    expect(text).toContain("Dépôt public");
    expect(text).toContain("Aide IA directe possible");
    expect(text).toContain("Ouvrir l’espace dédié");
  });
});
