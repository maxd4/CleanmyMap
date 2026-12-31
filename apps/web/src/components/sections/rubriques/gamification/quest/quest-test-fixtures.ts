import * as React from "react";
import { act, create, type ReactTestRenderer } from "react-test-renderer";
import type {
  QuestSlotSummaryDTO,
  QuestSummaryDTO,
} from "@/lib/gamification/quest/quest-types";

export function makeQuestSlotFixture(
  overrides: Partial<QuestSlotSummaryDTO> = {},
): QuestSlotSummaryDTO {
  return {
    itemCode: "slot-alpha",
    symbolKey: "sym-a",
    discovered: true,
    discoveredAt: "2026-12-30T10:00:00Z",
    aiScope: "ai_resistant",
    sourceKind: "web",
    hasLocationHints: true,
    maxLocationHintLevel: 0,
    maxFinalItemHintLevel: 1,
    grantedNoHintKey: true,
    displayLabel: { fr: "Symbole Alpha", en: "Alpha Symbol" },
    locationRecall: { fr: "Rappel Alpha", en: "Alpha Recall" },
    quoteText: null,
    quoteAttribution: null,
    ...overrides,
  };
}

export function makeQuestSummaryFixture(
  slots: readonly QuestSlotSummaryDTO[],
  overrides: Partial<QuestSummaryDTO> = {},
): QuestSummaryDTO {
  const discoveredCount = slots.filter((slot) => slot.discovered).length;
  const totalItems = slots.length || 1;
  return {
    totalItems,
    discoveredCount,
    keysBalance: 2,
    keysEarnedTotal: 2,
    keysSpentTotal: 0,
    itemsSolvedWithoutHints: slots.filter((slot) => slot.discovered && slot.maxLocationHintLevel === 0).length,
    introPending: false,
    phaseTwoUnlocked: true,
    phaseTwoPathAvailable: true,
    finalSolved: false,
    maxFinalGlobalHintLevel: 0,
    badgeProgress: {
      discoveredCount,
      totalItems,
      tierRank: discoveredCount > 0 ? 1 : 0,
      currentThreshold: discoveredCount > 0 ? 1 : 0,
      nextThreshold: null,
      progressPercent: Math.round((discoveredCount / totalItems) * 100),
    },
    slots,
    ...overrides,
  };
}

export function renderQuestTree(element: React.ReactElement): ReactTestRenderer {
  let renderer!: ReactTestRenderer;
  act(() => {
    renderer = create(element);
  });
  return renderer;
}
