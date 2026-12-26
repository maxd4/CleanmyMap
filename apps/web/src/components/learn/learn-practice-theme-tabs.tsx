"use client";

import { useId } from "react";
import { Laptop, Recycle, Sprout, Trash2 } from "lucide-react";

import { tabItemClassName, tabStripClassName } from "@/components/ui/cmm-tab-strip.styles";
import type { LearnLocale } from "@/lib/learning/learn-rubric-data";
import { LearnPracticeThemePanels } from "./learn-practice-theme-panels";
import {
  LEARN_PRACTICE_THEME_ORDER,
  type LearnPracticeThemeId,
} from "@/lib/learning/practice/themes";

import { THEME_LABELS } from "./learn-practice-theme-tabs.data";

export type { LearnPracticeThemeId } from "@/lib/learning/practice/themes";

const THEME_ICONS = { tri: Recycle, compost: Sprout, reduire: Trash2, numerique: Laptop };

export function LearnPracticeThemeTabs({
  locale,
  activeTheme,
  onThemeChange,
}: {
  locale: LearnLocale;
  activeTheme: LearnPracticeThemeId;
  onThemeChange: (theme: LearnPracticeThemeId) => void;
}) {
  const baseId = useId();

  return (
    <section id="guides-courts" className="space-y-4 scroll-mt-24">
      <div className="space-y-3">
        <div
          role="tablist"
          aria-label={locale === "fr" ? "Thèmes des bonnes pratiques" : "Good practices themes"}
          className={tabStripClassName("family", "grid-cols-2 lg:grid-cols-4")}
        >
          {LEARN_PRACTICE_THEME_ORDER.map((theme, index) => {
            const isActive = activeTheme === theme;
            const meta = THEME_LABELS[theme];
            const Icon = THEME_ICONS[theme];
            const tabId = `${baseId}-tab-${theme}`;
            const panelId = `${baseId}-panel-${theme}`;

            return (
              <button
                key={theme}
                type="button"
                role="tab"
                id={tabId}
                aria-controls={panelId}
                aria-selected={isActive}
                tabIndex={isActive ? 0 : -1}
                onClick={() => onThemeChange(theme)}
                onKeyDown={(event) => {
                  let nextTheme: LearnPracticeThemeId | null = null;

                  if (event.key === "ArrowRight" || event.key === "ArrowDown") {
                    nextTheme = LEARN_PRACTICE_THEME_ORDER[(index + 1) % LEARN_PRACTICE_THEME_ORDER.length];
                  } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
                    nextTheme =
                      LEARN_PRACTICE_THEME_ORDER[
                        (index - 1 + LEARN_PRACTICE_THEME_ORDER.length) % LEARN_PRACTICE_THEME_ORDER.length
                      ];
                  } else if (event.key === "Home") {
                    nextTheme = LEARN_PRACTICE_THEME_ORDER[0];
                  } else if (event.key === "End") {
                    nextTheme = LEARN_PRACTICE_THEME_ORDER[LEARN_PRACTICE_THEME_ORDER.length - 1];
                  }

                  if (!nextTheme) {
                    return;
                  }

                  event.preventDefault();
                  onThemeChange(nextTheme);
                  const nextButton = document.getElementById(`${baseId}-tab-${nextTheme}`);
                  if (nextButton instanceof HTMLButtonElement) {
                    nextButton.focus();
                  }
                }}
                className={tabItemClassName("family", isActive)}
              >
                <Icon size={18} className="mr-2 shrink-0" aria-hidden="true" />
                <span>{meta.label[locale]}</span>
              </button>
            );
          })}
        </div>
      </div>

      <LearnPracticeThemePanels locale={locale} activeTheme={activeTheme} baseId={baseId} />
    </section>
  );
}
