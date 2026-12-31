"use client";

import { CmmButton } from "@/components/ui/cmm-button";
import { CmmCard } from "@/components/ui/cmm-card";
import type { QuestDisplayMode, QuestLocale } from "@/lib/gamification/quest/quest-types";
import { getQuestCopy } from "./quest-copy";
import { QuestDiscoveryDialog } from "./quest-discovery-dialog";
import { QuestSlotsPanel } from "./quest-slots-panel";
import { QuestSectionFrame } from "./quest-shared";
import { useQuestCollection } from "./use-quest-collection";
import type { QuestFetch } from "@/lib/gamification/quest/quest-client";

export function QuestWorkspace(props: {
  authenticated: boolean;
  locale: QuestLocale;
  mode: QuestDisplayMode;
  fetchImpl?: QuestFetch;
  onOpenPhaseTwo?: () => void;
}) {
  const copy = getQuestCopy(props.locale);
  const collection = useQuestCollection(props.authenticated, props.fetchImpl);

  if (!props.authenticated) {
    return (
      <QuestSectionFrame title={copy.title} subtitle={copy.signInRequired}>
        <p className="text-sm text-muted-foreground">{copy.signInRequired}</p>
      </QuestSectionFrame>
    );
  }

  if (collection.isLoading && !collection.summary) {
    return (
      <QuestSectionFrame title={copy.title} subtitle={copy.loadingLabel}>
        <p role="status" className="text-sm text-muted-foreground">{copy.loadingLabel}</p>
      </QuestSectionFrame>
    );
  }

  if (!collection.summary) {
    return (
      <QuestSectionFrame title={copy.title} subtitle={copy.requestError}>
        <p role="alert" className="text-sm text-destructive">{copy.requestError}</p>
        <CmmButton size="sm" tone="secondary" onClick={() => void collection.refresh()}>
          {copy.retryAction}
        </CmmButton>
      </QuestSectionFrame>
    );
  }

  return (
    <div data-quest-mode={props.mode} className={props.mode === "sobre" ? "space-y-2" : "space-y-4"}>
      {collection.error ? (
        <p role="alert" className="text-sm text-destructive">{copy.requestError}</p>
      ) : null}
      {collection.summary.introPending ? (
        <CmmCard as="section" tone="slate" size="sm" className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm">{copy.introBody(collection.summary.totalItems)}</p>
          <CmmButton size="sm" tone="secondary" onClick={() => void collection.markIntroSeen()}>
            {copy.introSeenAction}
          </CmmButton>
        </CmmCard>
      ) : null}
      <QuestSlotsPanel
        summary={collection.summary}
        locale={props.locale}
        displayMode={props.mode}
        onOpenPhaseTwo={props.onOpenPhaseTwo}
        onUnlockHint={async (input) => {
          const result = await collection.unlockHint(input);
          return result.ok
            ? result.value
            : { text: null, noHintAvailable: false, keysBalance: collection.summary?.keysBalance ?? 0 };
        }}
      />
      <QuestDiscoveryDialog
        discovery={collection.discovery}
        locale={props.locale}
        onClose={collection.dismissDiscovery}
      />
    </div>
  );
}
