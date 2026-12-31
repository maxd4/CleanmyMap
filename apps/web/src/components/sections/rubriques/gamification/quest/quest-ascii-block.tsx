import type { QuestDisplayMode, QuestLocale } from "@/lib/gamification/quest/quest-types";

type QuestAsciiBlockProps = Readonly<{
  content: string;
  ariaLabel: string;
  locale: QuestLocale;
  displayMode: QuestDisplayMode;
}>;

function fallbackLabel(locale: QuestLocale): string {
  return locale === "fr" ? "Bloc de texte monospace" : "Monospaced text block";
}

export function QuestAsciiBlock({ content, ariaLabel, locale, displayMode }: QuestAsciiBlockProps) {
  return (
    <div className="max-w-full overflow-x-auto rounded-md cmm-surface-muted" data-display-mode={displayMode}>
      <pre
        role="img"
        aria-label={ariaLabel.trim() || fallbackLabel(locale)}
        lang={locale}
        className="m-0 min-w-max whitespace-pre px-3 py-2 font-mono text-sm leading-relaxed cmm-text-primary"
      >
        {content}
      </pre>
    </div>
  );
}
