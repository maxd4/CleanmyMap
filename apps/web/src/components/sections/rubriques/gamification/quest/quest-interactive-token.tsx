"use client";

import type { QuestDisplayMode, QuestLocale } from "@/lib/gamification/quest/quest-types";

type QuestInteractiveTokenProps = Readonly<{
  token: string;
  ariaLabel: string;
  locale: QuestLocale;
  displayMode: QuestDisplayMode;
  onActivate: () => void;
  triggered?: boolean;
}>;

function fallbackLabel(locale: QuestLocale): string {
  return locale === "fr" ? "Activer le mot" : "Activate token";
}

function tokenClasses(displayMode: QuestDisplayMode): string {
  if (displayMode === "exhaustif") {
    return "border-b border-dotted cmm-border-color cmm-text-primary";
  }
  if (displayMode === "minimaliste") {
    return "border-b border-dotted cmm-border-color cmm-text-primary";
  }
  return "border-b border-solid cmm-border-color cmm-text-primary";
}

export function QuestInteractiveToken({
  token,
  ariaLabel,
  locale,
  displayMode,
  onActivate,
  triggered,
}: QuestInteractiveTokenProps) {
  return (
    <button
      type="button"
      lang={locale}
      aria-label={ariaLabel.trim() || fallbackLabel(locale)}
      aria-pressed={triggered}
      data-display-mode={displayMode}
      onClick={onActivate}
      className={`inline align-baseline rounded-sm bg-transparent px-0.5 py-0 text-inherit underline-offset-2 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700 ${tokenClasses(displayMode)}`}
    >
      {token}
    </button>
  );
}
