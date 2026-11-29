"use client";

import { Suspense } from "react";
import { LearnRubricShell } from "@/components/learn/learn-rubric-shell";
import { LearnBlockJourneySection } from "@/components/learn/learn-block-journey-section";
import { LearnPageVisitTracker } from "@/components/learn/learn-page-visit-tracker";
import { LearnPracticeThemeSelection } from "@/components/learn/learn-practice-theme-selection";
import { useSitePreferences } from "@/components/ui/site-preferences-provider";

export default function LearnBonnesPratiquesPage() {
  const { locale } = useSitePreferences();

  return (
    <LearnRubricShell
      title={{ fr: "Bonnes pratiques", en: "Good practices" }}
      subtitle={{
        fr: "Les bons gestes, au quotidien et sur le terrain",
        en: "Good habits at home and in the field",
      }}
      description={{
        fr: "Choisis une situation et trouve une solution concrète.",
        en: "Choose a situation and find a practical solution.",
      }}
      backHref="/explorer"
      backLabel={{ fr: "Retour au sommaire", en: "Back to summary" }}
      accent="yellow"
      showVisualPanel={false}
    >
      <LearnPageVisitTracker pageId="bonnes-pratiques" />
      <div className="space-y-6">
        <Suspense
          fallback={<p role="status" className="p-4 cmm-text-secondary">{locale === "fr" ? "Chargement des guides…" : "Loading guides…"}</p>}
        >
          <LearnPracticeThemeSelection locale={locale} />
        </Suspense>

        <LearnBlockJourneySection
          locale={locale}
          currentPageId="bonnes-pratiques"
          compact
        />
      </div>
    </LearnRubricShell>
  );
}
