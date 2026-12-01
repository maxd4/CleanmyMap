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
        <section id="plogging" className="scroll-mt-24 rounded-3xl border border-emerald-200 bg-emerald-50 p-5 text-emerald-950" aria-labelledby="plogging-title">
          <h2 id="plogging-title" className="text-xl font-black">{locale === "fr" ? "Plogging : courir et ramasser" : "Plogging: run and collect"}</h2>
          <p className="mt-2 max-w-3xl text-sm leading-6">
            {locale === "fr"
              ? "Le plogging associe une sortie de course ou de marche à une collecte volontaire de déchets. L’organisateur choisit un parcours adapté, annonce le matériel et prévoit à l’avance où déposer les sacs. La collecte reste facultative : ralentir ou s’arrêter est préférable à ramasser en courant, et un déchet dangereux ne doit jamais être manipulé. Les quantités ne sont déclarées que si elles ont réellement été mesurées."
              : "Plogging combines a run or walk with voluntary litter collection. The organizer chooses a suitable route, explains the equipment and plans where collected bags will go. Collection remains optional: slow down or stop rather than picking up while running, and never handle hazardous waste. Quantities are reported only when actually measured."}
          </p>
        </section>
      </div>
    </LearnRubricShell>
  );
}
