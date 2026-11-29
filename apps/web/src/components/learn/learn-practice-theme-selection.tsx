"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { LearnPracticeThemeTabs } from "@/components/learn/learn-practice-theme-tabs";
import type { LearnLocale } from "@/lib/learning/learn-rubric-data";
import { LEARN_PRACTICE_THEME_ORDER, type LearnPracticeThemeId } from "@/lib/learning/practice/themes";
import { LearnBehaviorAwarenessSection } from "@/components/learn/learn-behavior-awareness-section";
import { LearnGestesPropresInsightsSection } from "@/components/learn/learn-gestes-propres-insights-section";
import { CmmDisclosure } from "@/components/ui/cmm-disclosure";

function normalizeTheme(theme: string | null): LearnPracticeThemeId {
  return LEARN_PRACTICE_THEME_ORDER.includes(theme as LearnPracticeThemeId)
    ? (theme as LearnPracticeThemeId)
    : "tri";
}

export function LearnPracticeThemeSelection({ locale }: { locale: LearnLocale }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const activeTheme = normalizeTheme(searchParams.get("theme"));

  const handleThemeChange = (theme: LearnPracticeThemeId) => {
    const nextParams = new URLSearchParams(searchParams.toString());
    nextParams.set("theme", theme);
    router.replace(`${pathname}?${nextParams.toString()}`, { scroll: false });
  };

  return (
    <>
      <LearnPracticeThemeTabs locale={locale} activeTheme={activeTheme} onThemeChange={handleThemeChange} />
      <CmmDisclosure id="ressources-utiles" summary={locale === "fr" ? "Ressources et sensibilisation" : "Resources and awareness"} tone="slate" className="scroll-mt-24">
        <div className="space-y-4">
          <LearnBehaviorAwarenessSection locale={locale} />
          <LearnGestesPropresInsightsSection locale={locale} scope="overview" theme={activeTheme === "compost" ? undefined : activeTheme} />
        </div>
      </CmmDisclosure>
    </>
  );
}
