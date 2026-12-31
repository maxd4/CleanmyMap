"use client";

import { CmmBadge } from "@/components/ui/cmm-badge";
import { CmmButton } from "@/components/ui/cmm-button";
import { CmmDialog } from "@/components/ui/cmm-dialog";
import type {
  QuestDiscoveryResultDTO,
  QuestLocale,
} from "@/lib/gamification/quest/quest-types";
import { getQuestCopy } from "./quest-copy";
import { QuestQuoteBlock } from "./quest-shared";

interface QuestDiscoveryDialogProps {
  discovery: QuestDiscoveryResultDTO | null;
  locale: QuestLocale;
  onClose: () => void;
}

export function QuestDiscoveryDialog({
  discovery,
  locale,
  onClose,
}: QuestDiscoveryDialogProps) {
  const copy = getQuestCopy(locale);

  return (
    <CmmDialog
      open={Boolean(discovery)}
      onClose={onClose}
      ariaLabel={
        discovery?.isFirstDiscovery ? copy.introTitle : copy.discoveryTitle
      }
      size="md"
    >
      {discovery ? (
        <div className="space-y-4">
          <div className="space-y-1">
            <h2 className="text-lg font-semibold">
              {discovery.isFirstDiscovery ? copy.introTitle : copy.discoveryTitle}
            </h2>
            <p className="text-sm text-muted-foreground">
              {copy.progressLabel(discovery.discoveredCount, discovery.totalItems)}
            </p>
          </div>

          {discovery.isFirstDiscovery ? (
            <p className="text-sm">{copy.introBody(discovery.totalItems)}</p>
          ) : null}

          <div className="space-y-1">
            <p className="text-base font-semibold">{discovery.displayLabel[locale]}</p>
            <p className="text-sm">{discovery.discoveryText[locale]}</p>
          </div>

          <div className="flex flex-wrap gap-2">
            {discovery.xpAwarded > 0 ? (
              <CmmBadge tone="emerald" shape="pill">
                {copy.xpLabel(discovery.xpAwarded)}
              </CmmBadge>
            ) : null}
            {discovery.noHintKeyGranted ? (
              <CmmBadge tone="amber" shape="pill">
                {copy.bonusKeyLabel}
              </CmmBadge>
            ) : null}
          </div>

          <div className="space-y-1">
            <p className="text-xs font-medium text-muted-foreground">
              {copy.locationRecallTitle}
            </p>
            <p className="text-sm">{discovery.locationRecall[locale]}</p>
          </div>

          {discovery.finalItemHintLevel1 ? (
            <div className="space-y-1">
              <p className="text-xs font-medium text-muted-foreground">
                {copy.firstHintLabel}
              </p>
              <p className="rounded-md bg-muted/40 p-2 text-sm">
                {discovery.finalItemHintLevel1[locale]}
              </p>
            </div>
          ) : null}

          <QuestQuoteBlock
            text={discovery.quoteText}
            attribution={discovery.quoteAttribution}
            locale={locale}
          />

          <div className="flex justify-end">
            <CmmButton size="sm" tone="primary" onClick={onClose}>
              {copy.closeAction}
            </CmmButton>
          </div>
        </div>
      ) : null}
    </CmmDialog>
  );
}
