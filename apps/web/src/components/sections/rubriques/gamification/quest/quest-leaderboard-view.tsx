import { useId } from "react";
import { CmmCard } from "@/components/ui/cmm-card";
import type {
  QuestAggregatedLeaderboardItem,
} from "@/lib/gamification/quest/quest-collab";
import type { QuestDisplayMode, QuestLocale } from "@/lib/gamification/quest/quest-types";

type QuestLeaderboardViewProps = Readonly<{
  items: readonly QuestAggregatedLeaderboardItem[];
  locale: QuestLocale;
  displayMode: QuestDisplayMode;
}>;

function formatQuestLeaderboardScore(item: Pick<QuestAggregatedLeaderboardItem, "discoveredCount" | "baseTotal">): string {
  return `${item.discoveredCount} / ${item.baseTotal}`;
}

function modeSurface(displayMode: QuestDisplayMode) {
  if (displayMode === "minimaliste") return { tone: "slate" as const, variant: "outlined" as const };
  if (displayMode === "sobre") return { tone: "slate" as const, variant: "muted" as const };
  return { tone: "family" as const, variant: "default" as const };
}

export function QuestLeaderboardView({ items, locale, displayMode }: QuestLeaderboardViewProps) {
  const titleId = useId();
  const isFrench = locale === "fr";
  const surface = modeSurface(displayMode);
  const title = isFrench ? "Classement collaboratif" : "Collaborative leaderboard";
  const playerHeading = isFrench ? "Joueur" : "Player";
  const scoreHeading = isFrench ? "Trouvés / base" : "Found / base";
  const emptyLabel = isFrench ? "Aucun résultat disponible." : "No results are available.";

  return (
    <section aria-labelledby={titleId} data-quest-mode={displayMode}>
      <CmmCard as="article" {...surface} size={displayMode === "sobre" ? "sm" : "md"}>
        <h2 id={titleId} className="mb-3 text-lg font-semibold cmm-text-primary">
          {title}
        </h2>
        {items.length === 0 ? (
          <p className="text-sm cmm-text-secondary">{emptyLabel}</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b cmm-border-subtle">
                  <th scope="col" className="py-2 pr-4 font-semibold cmm-text-secondary">{playerHeading}</th>
                  <th scope="col" className="py-2 text-right font-semibold cmm-text-secondary">{scoreHeading}</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.displayHandle} className="border-b last:border-b-0 cmm-border-subtle">
                    <th scope="row" className="py-2 pr-4 font-medium cmm-text-primary">
                      {item.displayHandle}
                    </th>
                    <td className="py-2 text-right tabular-nums cmm-text-primary">
                      {formatQuestLeaderboardScore(item)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </CmmCard>
    </section>
  );
}
