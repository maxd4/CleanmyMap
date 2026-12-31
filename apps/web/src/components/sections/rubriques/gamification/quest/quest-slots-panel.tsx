"use client";

import { useState } from "react";
import { CmmBadge } from "@/components/ui/cmm-badge";
import { CmmButton } from "@/components/ui/cmm-button";
import { CmmCard } from "@/components/ui/cmm-card";
import { CmmDialog } from "@/components/ui/cmm-dialog";
import { getHintKeyCost } from "@/lib/gamification/quest/quest-policy";
import type {
  LocalizedText,
  QuestHintLevel,
  QuestHintScope,
  QuestDisplayMode,
  QuestLocale,
  QuestSlotSummaryDTO,
  QuestSummaryDTO,
} from "@/lib/gamification/quest/quest-types";
import { getQuestCopy } from "./quest-copy";
import { QuestQuoteBlock, QuestSectionFrame } from "./quest-shared";

interface QuestSlotsPanelProps {
  summary: QuestSummaryDTO;
  locale: QuestLocale;
  onUnlockHint: (input: {
    scope: QuestHintScope;
    itemCode: string;
    level: QuestHintLevel;
  }) => Promise<{
    text: LocalizedText | null;
    noHintAvailable: boolean;
    keysBalance: number;
  }>;
  onOpenPhaseTwo?: () => void;
  displayMode?: QuestDisplayMode;
}

function nextLevelFor(currentMax: number): QuestHintLevel | null {
  if (currentMax < 1) return 1;
  if (currentMax < 2) return 2;
  if (currentMax < 3) return 3;
  return null;
}

export function QuestSlotsPanel({
  summary,
  locale,
  onUnlockHint,
  onOpenPhaseTwo,
  displayMode = "exhaustif",
}: QuestSlotsPanelProps) {
  const copy = getQuestCopy(locale);
  const [selectedCode, setSelectedCode] = useState<string | null>(null);
  const [loadedHints, setLoadedHints] = useState<Record<string, LocalizedText | null>>({});
  const [noHintCodes, setNoHintCodes] = useState<Record<string, boolean>>({});
  const [isLoadingHint, setIsLoadingHint] = useState(false);

  const selectedSlot: QuestSlotSummaryDTO | null =
    summary.slots.find((slot) => slot.itemCode === selectedCode) ?? null;

  async function handleUnlock(slot: QuestSlotSummaryDTO, scope: QuestHintScope, level: QuestHintLevel) {
    setIsLoadingHint(true);
    try {
      const result = await onUnlockHint({ scope, itemCode: slot.itemCode, level });
      const key = `${scope}:${slot.itemCode}:${level}`;
      if (result.noHintAvailable) {
        setNoHintCodes((prev) => ({ ...prev, [slot.itemCode]: true }));
      } else {
        setLoadedHints((prev) => ({ ...prev, [key]: result.text }));
      }
    } finally {
      setIsLoadingHint(false);
    }
  }

  return (
    <QuestSectionFrame
      title={copy.title}
      subtitle={copy.progressLabel(summary.discoveredCount, summary.totalItems)}
      headerActions={
        <>
          <CmmBadge tone="amber" shape="pill">
            {copy.keysLabel(summary.keysBalance)}
          </CmmBadge>
          {displayMode === "exhaustif" && summary.itemsSolvedWithoutHints > 0 ? (
            <CmmBadge tone="emerald" shape="pill">
              {copy.savedLabel(summary.itemsSolvedWithoutHints)}
            </CmmBadge>
          ) : null}
          {summary.phaseTwoUnlocked && onOpenPhaseTwo ? (
            <CmmButton size="sm" tone="primary" onClick={onOpenPhaseTwo}>
              {copy.phaseTwoButton}
            </CmmButton>
          ) : null}
        </>
      }
    >

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {summary.slots.map((slot) => (
          <CmmCard
            key={slot.itemCode}
            as="article"
            size="sm"
            tone={slot.discovered ? "emerald" : "slate"}
            variant={slot.discovered ? "elevated" : "outlined"}
            clickable
            onClick={() => setSelectedCode(slot.itemCode)}
            ariaLabel={slot.discovered && slot.displayLabel ? slot.displayLabel[locale] : copy.availableStatus}
          >
            <div className="space-y-1">
              <p className="text-xs font-medium text-muted-foreground">
                {slot.discovered ? copy.discoveredStatus : copy.availableStatus}
              </p>
              <p className="text-sm font-semibold">
                {slot.discovered && slot.displayLabel ? slot.displayLabel[locale] : slot.symbolKey}
              </p>
              <div className="flex flex-wrap gap-1 pt-1">
                {displayMode !== "minimaliste" ? (
                  <CmmBadge tone="sky" size="sm" shape="pill">
                    {copy.sourceKind[slot.sourceKind]}
                  </CmmBadge>
                ) : null}
                {displayMode === "exhaustif" ? (
                  <CmmBadge tone={slot.aiScope === "ai_resistant" ? "violet" : "amber"} size="sm" shape="pill">
                    {copy.aiScope[slot.aiScope]}
                  </CmmBadge>
                ) : null}
              </div>
            </div>
          </CmmCard>
        ))}
      </div>

      <CmmDialog
        open={Boolean(selectedSlot)}
        onClose={() => setSelectedCode(null)}
        ariaLabel={
          selectedSlot?.discovered && selectedSlot.displayLabel
            ? selectedSlot.displayLabel[locale]
            : copy.availableStatus
        }
        size="md"
      >
        {selectedSlot ? (
          <SlotDetailBody
            slot={selectedSlot}
            locale={locale}
            keysBalance={summary.keysBalance}
            loadedHints={loadedHints}
            noHint={Boolean(noHintCodes[selectedSlot.itemCode]) || !selectedSlot.hasLocationHints}
            isLoading={isLoadingHint}
            onUnlock={(scope, level) => void handleUnlock(selectedSlot, scope, level)}
            onClose={() => setSelectedCode(null)}
          />
        ) : null}
      </CmmDialog>
    </QuestSectionFrame>
  );
}

function SlotDetailBody(props: {
  slot: QuestSlotSummaryDTO;
  locale: QuestLocale;
  keysBalance: number;
  loadedHints: Record<string, LocalizedText | null>;
  noHint: boolean;
  isLoading: boolean;
  onUnlock: (scope: QuestHintScope, level: QuestHintLevel) => void;
  onClose: () => void;
}) {
  const { slot, locale, keysBalance, loadedHints, noHint, isLoading, onUnlock, onClose } = props;
  const copy = getQuestCopy(locale);
  const scope: QuestHintScope = slot.discovered ? "final_item" : "location";
  const currentMax = slot.discovered ? slot.maxFinalItemHintLevel : slot.maxLocationHintLevel;
  const nextLevel = nextLevelFor(currentMax);
  const nextCost = nextLevel ? getHintKeyCost(scope, nextLevel, slot.hasLocationHints) : 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-lg font-semibold">
          {slot.discovered && slot.displayLabel ? slot.displayLabel[locale] : slot.symbolKey}
        </h3>
        <CmmBadge tone="sky" size="sm" shape="pill">
          {copy.sourceKind[slot.sourceKind]}
        </CmmBadge>
        <CmmBadge tone={slot.aiScope === "ai_resistant" ? "violet" : "amber"} size="sm" shape="pill">
          {copy.aiScope[slot.aiScope]}
        </CmmBadge>
      </div>

      {slot.discovered && slot.locationRecall ? (
        <div className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground">{copy.locationRecallTitle}</p>
          <p className="text-sm">{slot.locationRecall[locale]}</p>
        </div>
      ) : null}

      {slot.discovered ? (
        <QuestQuoteBlock
          text={slot.quoteText}
          attribution={slot.quoteAttribution}
          locale={locale}
        />
      ) : null}

      {!slot.discovered && noHint ? (
        <p className="text-sm text-muted-foreground">{copy.noHintAvailable}</p>
      ) : (
        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">{copy.finalHintTitle}</p>
          {([1, 2, 3] as const).map((level) => {
            const text = loadedHints[`${scope}:${slot.itemCode}:${level}`];
            return text ? (
              <p key={level} className="rounded-md bg-muted/40 p-2 text-sm">
                {text[locale]}
              </p>
            ) : null;
          })}
          {nextLevel ? (
            <CmmButton
              size="sm"
              tone="secondary"
              disabled={isLoading || keysBalance < nextCost}
              loading={isLoading}
              onClick={() => onUnlock(scope, nextLevel)}
            >
              {copy.unlockNextHintAction(nextCost)}
            </CmmButton>
          ) : null}
        </div>
      )}

      <div className="flex justify-end">
        <CmmButton size="sm" tone="tertiary" onClick={onClose}>
          {copy.closeAction}
        </CmmButton>
      </div>
    </div>
  );
}
