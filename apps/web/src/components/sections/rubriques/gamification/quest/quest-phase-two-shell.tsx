"use client";

import { CmmBadge } from "@/components/ui/cmm-badge";
import { CmmCard } from "@/components/ui/cmm-card";
import type {
  QuestLocale,
  QuestPhaseTwoGateResultDTO,
} from "@/lib/gamification/quest/quest-types";
import { getQuestCopy } from "./quest-copy";
import { QuestQuoteBlock, QuestSectionFrame } from "./quest-shared";

interface QuestPhaseTwoShellProps {
  gate: Exclude<QuestPhaseTwoGateResultDTO, { status: "not_found" }>;
  locale: QuestLocale;
}

export function QuestPhaseTwoShell({ gate, locale }: QuestPhaseTwoShellProps) {
  const copy = getQuestCopy(locale);

  if (gate.status === "too_early") {
    return (
      <CmmCard as="section" tone="slate" className="mx-auto max-w-xl p-6 text-center">
        <QuestQuoteBlock
          text={gate.gateText}
          attribution={gate.gateAttribution}
          locale={locale}
        />
      </CmmCard>
    );
  }

  const { summary, finalGlobalHintsUnlocked } = gate;
  return (
    <QuestSectionFrame
      title={copy.phaseTwoUnlockedTitle}
      subtitle={copy.phaseTwoUnlockedHint}
      headingLevel="h1"
      headerActions={
        <>
          <CmmBadge tone={summary.finalSolved ? "emerald" : "amber"} shape="pill">
            {summary.finalSolved ? copy.phaseTwoSolvedBadge : copy.phaseTwoPendingBadge}
          </CmmBadge>
          <CmmBadge tone="sky" shape="pill">
            {copy.progressLabel(summary.discoveredCount, summary.totalItems)}
          </CmmBadge>
          <CmmBadge tone="amber" shape="pill">
            {copy.keysLabel(summary.keysBalance)}
          </CmmBadge>
        </>
      }
    >

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        {summary.slots.map((slot) => (
          <CmmCard key={slot.itemCode} as="article" size="sm" tone="slate" variant="outlined">
            <div className="space-y-1">
              <p className="text-sm font-semibold">
                {slot.displayLabel ? slot.displayLabel[locale] : slot.symbolKey}
              </p>
              {slot.locationRecall ? (
                <p className="text-xs text-muted-foreground">{slot.locationRecall[locale]}</p>
              ) : null}
              {slot.quoteText ? (
                <p className="text-xs italic text-muted-foreground">{slot.quoteText[locale]}</p>
              ) : null}
            </div>
          </CmmCard>
        ))}
      </div>

      {finalGlobalHintsUnlocked.length > 0 ? (
        <div className="space-y-2">
          {finalGlobalHintsUnlocked.map((hint) => (
            <p key={hint.level} className="rounded-md bg-muted/40 p-2 text-sm">
              {hint.text[locale]}
            </p>
          ))}
        </div>
      ) : null}
    </QuestSectionFrame>
  );
}
