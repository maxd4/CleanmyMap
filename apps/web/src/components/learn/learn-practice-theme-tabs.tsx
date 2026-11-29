"use client";

import { useId } from "react";
import { ArrowRight, Laptop, Recycle, Sprout, Trash2 } from "lucide-react";

import { CmmButton } from "@/components/ui/cmm-button";
import { CmmCard } from "@/components/ui/cmm-card";
import { tabItemClassName, tabStripClassName } from "@/components/ui/cmm-tab-strip.styles";
import { LearnTriContextSection } from "./learn-tri-context-section";
import type { LearnLocale } from "@/lib/learning/learn-rubric-data";
import { LearnGestesPropresInsightsSection } from "@/components/learn/learn-gestes-propres-insights-section";
import { LearnNationalContextSection } from "@/components/learn/learn-national-context-section";
import { LearnNumeriqueThemePanel } from "@/components/learn/learn-numerique-theme-panel";
import {
  LEARN_PRACTICE_THEME_ORDER,
  type LearnPracticeThemeId,
} from "@/lib/learning/practice/themes";

import { GuideCard } from "./learn-practice-theme-tabs.content";
import { THEME_LABELS, THEME_PANELS } from "./learn-practice-theme-tabs.data";
import { ThemeVisualBlock } from "./learn-practice-theme-tabs.visuals";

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

      {LEARN_PRACTICE_THEME_ORDER.map((theme) => {
        const meta = THEME_LABELS[theme];
        const isActive = activeTheme === theme;
        const tabId = `${baseId}-tab-${theme}`;
        const panelId = `${baseId}-panel-${theme}`;

        if (!isActive) {
          return <section key={theme} id={panelId} role="tabpanel" aria-labelledby={tabId} hidden />;
        }

        if (theme === "numerique") {
          return (
            <LearnNumeriqueThemePanel
              key={theme}
              locale={locale}
              tabId={tabId}
              panelId={panelId}
            />
          );
        }

        const panel = THEME_PANELS[theme];

        return (
          <section
            key={theme}
            role="tabpanel"
            id={panelId}
            aria-labelledby={tabId}
            className="space-y-4"
            tabIndex={0}
          >
            <CmmCard tone="family" className="space-y-3 p-4 md:p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="max-w-3xl space-y-2">
                  <h2 className="text-2xl font-bold tracking-tight cmm-text-primary">{meta.label[locale]}</h2>
                  <p className="cmm-text-small leading-relaxed cmm-text-secondary">
                    {panel.summary[locale]}
                  </p>
                </div>
              </div>

              <ol className="grid gap-3 md:grid-cols-3">
                {panel.rules.map((rule, ruleIndex) => (
                  <li
                    key={rule.fr}
                    className="flex items-start gap-3 rounded-xl border border-[color:var(--border-default)] bg-[color:var(--bg-elevated)] p-3"
                  >
                    <p className="shrink-0 font-bold text-[color:var(--cmm-family-heading)]">
                      {ruleIndex + 1}
                    </p>
                    <p className="cmm-text-small font-semibold leading-relaxed cmm-text-primary">
                      {rule[locale]}
                    </p>
                  </li>
                ))}
              </ol>
            </CmmCard>

            <div className="space-y-3">
              <div className="flex items-end justify-between gap-3">
                <div>
                  <h3 className="text-lg font-bold cmm-text-primary">{locale === "fr" ? "Guides essentiels" : "Essential guides"}</h3>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {panel.guides.map((guide) => (
                  <GuideCard key={guide.href} locale={locale} guide={guide} />
                ))}
              </div>

              {panel.shortcuts.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2">
                  {panel.shortcuts.map((shortcut) => (
                    <CmmButton
                      key={shortcut.href}
                      href={shortcut.href}
                      tone="tertiary"
                      variant="pill"
                      size="sm"
                      className="px-3 py-2 cmm-text-caption font-black uppercase tracking-[0.16em]"
                    >
                      {shortcut.title[locale]}
                    </CmmButton>
                  ))}
                </div>
              ) : null}
            </div>

            {theme !== "reduire" ? <ThemeVisualBlock locale={locale} theme={theme} /> : null}
            {theme === "tri" ? <LearnTriContextSection locale={locale} /> : null}

            {theme === "reduire" ? (
              <LearnGestesPropresInsightsSection locale={locale} theme={theme} scope="theme" />
            ) : null}

            {theme === "reduire" ? <LearnNationalContextSection locale={locale} /> : null}

            {theme === "tri" ? (
              <LearnGestesPropresInsightsSection locale={locale} theme={theme} scope="theme" />
            ) : null}

            <details className="group rounded-xl border border-[color:var(--border-default)] bg-[color:var(--bg-elevated)] px-4 py-3">
              <summary className="flex cursor-pointer list-none items-start justify-between gap-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600">
                <div className="space-y-1 pr-4">
                  <p className="text-base font-black tracking-tight cmm-text-primary">
                    {panel.accordion.title[locale]}
                  </p>
                  <p className="cmm-text-small leading-relaxed cmm-text-secondary">
                    {panel.accordion.lead[locale]}
                  </p>
                </div>
                <span className="mt-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-2xl border border-amber-200 bg-amber-50 text-amber-700 transition group-open:rotate-180">
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </span>
              </summary>

              <ul className="mt-4 space-y-2 border-t border-amber-100 pt-4">
                {panel.accordion.bullets.map((bullet) => (
                  <li
                    key={bullet.fr}
                    className="rounded-2xl border border-amber-100 bg-amber-50/40 px-3 py-2 cmm-text-small leading-relaxed cmm-text-primary"
                  >
                    {bullet[locale]}
                  </li>
                ))}
              </ul>
            </details>
          </section>
        );
      })}
    </section>
  );
}
