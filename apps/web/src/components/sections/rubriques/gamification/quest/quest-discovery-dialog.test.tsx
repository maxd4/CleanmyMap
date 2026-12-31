import * as React from "react";
import { describe, expect, it, vi } from "vitest";
import { QuestDiscoveryDialog } from "./quest-discovery-dialog";
import { renderQuestTree } from "./quest-test-fixtures";

vi.mock("@/components/ui/cmm-dialog", () => ({
  CmmDialog: ({ open, children }: React.PropsWithChildren<{ open: boolean }>) =>
    open ? React.createElement("div", { "data-testid": "dialog" }, children) : null,
}));

describe("QuestDiscoveryDialog", () => {
  it("renders nothing when closed", () => {
    const renderer = renderQuestTree(
      React.createElement(QuestDiscoveryDialog, {
        discovery: null,
        locale: "fr",
        onClose: vi.fn(),
      }),
    );
    expect(renderer.toJSON()).toBeNull();
  });

  it("renders intro copy, progress, XP, bonus key, recall and first hint on first discovery", () => {
    const renderer = renderQuestTree(
      React.createElement(QuestDiscoveryDialog, {
        locale: "fr",
        onClose: vi.fn(),
        discovery: {
          itemCode: "slot-alpha",
          alreadyDiscovered: false,
          isFirstDiscovery: true,
          discoveredCount: 1,
          totalItems: 10,
          xpAwarded: 0.5,
          noHintKeyGranted: true,
          keysBalance: 2,
          displayLabel: { fr: "Symbole Alpha", en: "Alpha Symbol" },
          discoveryText: { fr: "Texte fictif", en: "Fictional text" },
          locationRecall: { fr: "Lieu fictif", en: "Fictional place" },
          finalItemHintLevel1: { fr: "Indice fictif", en: "Fictional hint" },
          quoteText: { fr: "Citation fictive", en: "Fictional quote" },
          quoteAttribution: "Source fictive",
        },
      }),
    );
    const text = JSON.stringify(renderer.toJSON());
    expect(text).toContain("Nouvelle collection débloquée");
    expect(text).toContain("1 / 10 découvert(s)");
    expect(text).toContain("+0.5 XP");
    expect(text).toContain("+1 clé (sans indice)");
    expect(text).toContain("Lieu fictif");
    expect(text).toContain("Indice fictif");
    expect(text).toContain("Source fictive");
  });
});
