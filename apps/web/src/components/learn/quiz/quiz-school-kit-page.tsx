"use client";

import { useEffect, useState, type KeyboardEvent } from "react";
import { BookOpen, ClipboardList, GraduationCap, Library, ShieldCheck, Users } from "lucide-react";
import { CmmCard } from "@/components/ui/cmm-card";
import { CmmButton } from "@/components/ui/cmm-button";
import { tabItemClassName, tabStripClassName } from "@/components/ui/cmm-tab-strip.styles";
import { useSitePreferences } from "@/components/ui/site-preferences-provider";
import { LearnRubricShell } from "@/components/learn/learn-rubric-shell";
import { QuizSchoolBankSection } from "@/components/learn/quiz/school/quiz-school-bank-section";
import { QuizSchoolLevelLauncher } from "@/components/learn/quiz/school/quiz-school-level-launcher";
import { QuizSchoolSessionGuide } from "@/components/learn/quiz/school/quiz-school-session-guide";

const TABS = [
  { id: "launch", anchor: "choisir-niveau", fr: "Lancer une séance", en: "Launch a session", icon: GraduationCap },
  { id: "teacher", anchor: "fiche-enseignant", fr: "Préparer la séance", en: "Prepare the session", icon: BookOpen },
  { id: "student", anchor: "fiche-eleve", fr: "Fiche élève", en: "Student sheet", icon: ClipboardList },
  { id: "bank", anchor: "banque-questions", fr: "Banque de questions", en: "Question bank", icon: Library },
] as const;

type SchoolTab = (typeof TABS)[number]["id"];

function getTabFromHash(hash: string): SchoolTab {
  return TABS.find((tab) => "#" + tab.anchor === hash)?.id ?? "launch";
}

export function QuizSchoolKitPage() {
  const { locale } = useSitePreferences();
  const fr = locale === "fr";
  const [active, setActive] = useState<SchoolTab>("launch");

  useEffect(() => {
    function syncHash() { setActive(getTabFromHash(window.location.hash)); }
    syncHash();
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
  }, []);

  function activate(index: number) {
    const tab = TABS[index];
    setActive(tab.id);
    window.history.replaceState(window.history.state, "", "#" + tab.anchor);
  }

  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    let next: number;
    switch (event.key) {
      case "ArrowRight": case "ArrowDown": next = (index + 1) % TABS.length; break;
      case "ArrowLeft": case "ArrowUp": next = (index + TABS.length - 1) % TABS.length; break;
      case "Home": next = 0; break;
      case "End": next = TABS.length - 1; break;
      default: return;
    }
    event.preventDefault();
    activate(next);
    document.getElementById(TABS[next].anchor)?.focus();
  }

  return (
    <LearnRubricShell
      title={{ fr: "École et ateliers pédagogiques", en: "Schools and educational workshops" }}
      subtitle={{ fr: "Sensibiliser, apprendre et agir ensemble", en: "Learn about the environment and act together" }}
      description={{ fr: "Des ressources numériques complétées par des ateliers scolaires en conception, en lien avec les cleanwalks.", en: "Digital learning resources complemented by school workshops in development and connected to cleanwalks." }}
      backHref="/learn/bonnes-pratiques"
      backLabel={{ fr: "Retour aux bonnes pratiques", en: "Back to good practices" }}
      accent="yellow"
      showVisualPanel={false}
    >
      <div className="space-y-4">
        <section aria-labelledby="school-workshops-title" className="space-y-4">
          <div>
            <p className="cmm-text-caption font-black uppercase tracking-[0.18em] text-amber-700">{fr ? "Volet pédagogique" : "Educational strand"}</p>
            <h2 id="school-workshops-title" className="mt-1 text-2xl font-black tracking-tight cmm-text-primary">{fr ? "Ateliers pédagogiques CleanMyMap" : "CleanMyMap educational workshops"}</h2>
          </div>
          <CmmCard tone="yellow" className="grid gap-4 p-5 md:grid-cols-2 md:p-6">
            <div className="space-y-2">
              <p className="font-bold cmm-text-primary">{fr ? "Une vingtaine d’ateliers en cours de conception" : "Around twenty workshops in development"}</p>
              <p className="cmm-text-body">{fr ? "Pensés pour les établissements scolaires, les ateliers doivent permettre aux élèves de s’approprier les principes du développement durable." : "Being designed for schools, the workshops will help pupils explore the principles of sustainable development."}</p>
              <p className="cmm-text-small cmm-text-secondary">{fr ? "Publics concernés : établissements scolaires, enseignants et élèves." : "For schools, teachers and pupils."}</p>
            </div>
            <div className="space-y-2">
              <h3 className="font-bold cmm-text-primary">{fr ? "En complément des ressources numériques" : "Alongside digital resources"}</h3>
              <p className="cmm-text-body">{fr ? "La sensibilisation peut précéder une cleanwalk pour la préparer, ou la suivre pour revenir sur l’action et ses résultats." : "Awareness activities can come before a cleanwalk to prepare for it, or afterwards to reflect on the action and its results."}</p>
              <CmmButton href="/learn/ateliers" tone="secondary" variant="pill" className="mt-2 min-h-11 px-4 font-bold">
                {fr ? "Découvrir le Mode Ateliers" : "Explore workshop mode"}
              </CmmButton>
              <CmmButton href="/contact" tone="primary" variant="pill" className="mt-2 min-h-11 px-4 font-bold">
                {fr ? "Échanger sur le projet pédagogique" : "Discuss the educational project"}
              </CmmButton>
            </div>
          </CmmCard>
        </section>
        <section aria-labelledby="school-digital-kit-title" className="space-y-3">
          <h2 id="school-digital-kit-title" className="text-xl font-black tracking-tight cmm-text-primary">{fr ? "Ressources numériques : Mode École" : "Digital resources: School mode"}</h2>
          <p className="cmm-text-small cmm-text-secondary">{fr ? "Le kit collectif en ligne existant reste accessible ci-dessous. Il complète le dispositif d’ateliers physiques en conception." : "The existing online group kit remains available below. It complements the educational workshops in development."}</p>
        </section>
        <div role="tablist" aria-label={fr ? "Mode École" : "School mode"} className={tabStripClassName("family", "grid-cols-2 lg:grid-cols-4")}>
          {TABS.map((tab, index) => (
            <button key={tab.id} id={tab.anchor} type="button" role="tab"
              aria-selected={active === tab.id} aria-controls={"school-panel-" + tab.id}
              tabIndex={active === tab.id ? 0 : -1} onClick={() => activate(index)}
              onKeyDown={(event) => navigate(event, index)} className={tabItemClassName("family", active === tab.id) + " scroll-mt-24 gap-2"}>
              <tab.icon size={18} className="shrink-0" aria-hidden="true" />
              <span>{tab[locale]}</span>
            </button>
          ))}
        </div>
        {TABS.map((tab) => (
          <section key={tab.id} id={"school-panel-" + tab.id} role="tabpanel" aria-labelledby={tab.anchor}
            hidden={active !== tab.id} tabIndex={0} className="space-y-4">
            {tab.id === "launch" ? <>
              <QuizSchoolLevelLauncher locale={locale} />
              <CmmCard tone="slate" className="grid gap-3 p-4 sm:grid-cols-2">
                <div className="flex items-start gap-3"><Users size={22} className="shrink-0" aria-hidden="true" /><div><h3 className="font-bold cmm-text-primary">{fr ? "Classe entière" : "Whole class"}</h3><p className="cmm-text-small cmm-text-secondary">{fr ? "Vidéoprojecteur, vote collectif et discussion." : "Projector, collective vote and discussion."}</p></div></div>
                <div className="flex items-start gap-3"><ShieldCheck size={22} className="shrink-0" aria-hidden="true" /><div><h3 className="font-bold cmm-text-primary">{fr ? "Sans compte élève" : "No student account"}</h3><p className="cmm-text-small cmm-text-secondary">{fr ? "Aucun nom d’élève demandé. Les réponses et résultats collectifs restent en mémoire pendant la séance." : "No student names requested. Collective answers and results stay in memory during the session."}</p></div></div>
              </CmmCard>
              <p className="cmm-text-small cmm-text-secondary">{fr ? "Les niveaux sont des profils pédagogiques internes, pas un alignement officiel aux programmes scolaires." : "Grades are internal teaching profiles, not official curriculum alignment."}</p>
            </> : null}
            {tab.id === "teacher" ? <QuizSchoolSessionGuide locale={locale} view="teacher" /> : null}
            {tab.id === "student" ? <QuizSchoolSessionGuide locale={locale} view="student" /> : null}
            {tab.id === "bank" ? <QuizSchoolBankSection locale={locale} /> : null}
          </section>
        ))}
      </div>
    </LearnRubricShell>
  );
}
