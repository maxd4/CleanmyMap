"use client";

import { Suspense } from "react";
import { LearnBlockJourneySection } from "@/components/learn/learn-block-journey-section";
import { LearnRubricShell } from "@/components/learn/learn-rubric-shell";
import { LearnSentrainerQuizEntry } from "@/components/learn/learn-sentrainer-quiz-entry";
import { LearnPageVisitTracker } from "@/components/learn/learn-page-visit-tracker";
import { useSitePreferences } from "@/components/ui/site-preferences-provider";

export default function LearnSentrainerPage() {
  const { locale } = useSitePreferences();

  return (
    <LearnRubricShell
      title={{ fr: "S'entraîner", en: "Practice" }}
      subtitle={{ fr: "Tester et consolider ses connaissances", en: "Test and consolidate your knowledge" }}
      description={{ fr: "Choisis une session, réponds aux questions et révise tes erreurs.", en: "Choose a session, answer questions and review your mistakes." }}
      backHref="/explorer"
      backLabel={{ fr: "Retour au sommaire", en: "Back to summary" }}
      accent="yellow"
      showVisualPanel={false}
    >
      <LearnPageVisitTracker pageId="sentrainer" />
      <section id="quiz-architecture" className="min-w-0 scroll-mt-24" aria-label={locale === "fr" ? "Quiz environnemental" : "Environmental quiz"}>
        <Suspense fallback={<p role="status" className="cmm-text-secondary p-4">{locale === "fr" ? "Chargement du quiz…" : "Loading quiz…"}</p>}>
          <LearnSentrainerQuizEntry locale={locale} />
        </Suspense>
      </section>
      <LearnBlockJourneySection locale={locale} currentPageId="sentrainer" compact />
    </LearnRubricShell>
  );
}
