"use client";

import { useId, useState, type KeyboardEvent } from "react";
import dynamic from "next/dynamic";
import { ArrowRight, BarChart3, Brain, GraduationCap, PlayCircle } from "lucide-react";
import { CmmButton } from "@/components/ui/cmm-button";
import { CmmCard } from "@/components/ui/cmm-card";
import { tabItemClassName, tabStripClassName } from "@/components/ui/cmm-tab-strip.styles";
import type { SupportedLocale } from "@/lib/learning/cognitive-principles";
import type { QuizAccessTypeId } from "@/lib/learning/quiz/quiz-access-types";
import type { QuizTrapLevelId } from "@/lib/learning/quiz/quiz-trap-levels";
import type { QuizPersonalProgressSnapshot } from "@/lib/learning/quiz/quiz-personal-progress";
import { getQuizUiCopy } from "@/lib/learning/quiz/quiz-i18n";
import { QuizIndividualPicker } from "./quiz-individual-picker";

const QuizPersonalProgressOverview = dynamic(
  () => import("./quiz-personal-progress-overview").then((module) => module.QuizPersonalProgressOverview),
  { ssr: false, loading: () => <p role="status" className="cmm-text-secondary p-4">Chargement de la progression…</p> },
);

const TABS = [
  { id: "individual", fr: "Quiz individuel", en: "Individual quiz", icon: Brain },
  { id: "progress", fr: "Ma progression", en: "My progress", icon: BarChart3 },
  { id: "school", fr: "Mode École", en: "School mode", icon: GraduationCap },
  { id: "demo", fr: "Démo rapide", en: "Quick demo", icon: PlayCircle },
] as const;

type AccessTab = (typeof TABS)[number]["id"];

type QuizAccessPickerProps = {
  locale: SupportedLocale;
  selectedTrapLevel: QuizTrapLevelId | null;
  personalProgress?: QuizPersonalProgressSnapshot | null;
  onSelectTrapLevel: (trapLevel: QuizTrapLevelId | null) => void;
  onSelectAccessType: (accessType: QuizAccessTypeId) => void;
  onStartDemoMode: () => void;
};

function QuizSpecialAccess({ locale, kind, onStart }: {
  locale: SupportedLocale;
  kind: "school" | "demo";
  onStart: () => void;
}) {
  const school = kind === "school";
  const Icon = school ? GraduationCap : PlayCircle;
  return (
    <CmmCard tone="family" className="grid gap-4 p-5 sm:grid-cols-[auto_1fr] sm:items-start md:p-6">
      <Icon className="h-10 w-10 text-[color:var(--cmm-family-heading)]" aria-hidden="true" />
      <div className="min-w-0 space-y-3">
        <h3 className="text-xl font-bold cmm-text-primary">{getQuizUiCopy(locale, school ? "access.school.ctaTitle" : "access.demo.ctaTitle")}</h3>
        <p className="cmm-text-body">{getQuizUiCopy(locale, school ? "access.school.ctaText" : "access.demo.ctaText")}</p>
        <div className="flex flex-wrap gap-2">
          <CmmButton tone="primary" onClick={onStart}>{getQuizUiCopy(locale, school ? "access.school.ctaLabel" : "access.demo.ctaLabel")}<ArrowRight size={16} aria-hidden="true" /></CmmButton>
          {school ? <CmmButton tone="secondary" href="/learn/ecole">{getQuizUiCopy(locale, "school.linkTeacherKit")}</CmmButton> : null}
        </div>
      </div>
    </CmmCard>
  );
}

export function QuizAccessPicker({
  locale, selectedTrapLevel, personalProgress, onSelectTrapLevel, onSelectAccessType, onStartDemoMode,
}: QuizAccessPickerProps) {
  const baseId = useId();
  const [active, setActive] = useState<AccessTab>("individual");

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
    const tab = TABS[next].id;
    setActive(tab);
    document.getElementById(baseId + "-tab-" + tab)?.focus();
  }

  return (
    <div className="space-y-5">
      <div role="tablist" aria-label={locale === "fr" ? "Parcours d'entraînement" : "Practice paths"} className={tabStripClassName("family", "grid-cols-2 lg:grid-cols-4")}>
        {TABS.map((tab, index) => (
          <button key={tab.id} id={baseId + "-tab-" + tab.id} type="button" role="tab"
            aria-selected={active === tab.id} aria-controls={baseId + "-panel-" + tab.id}
            tabIndex={active === tab.id ? 0 : -1} onClick={() => setActive(tab.id)}
            onKeyDown={(event) => navigate(event, index)}
            className={tabItemClassName("family", active === tab.id)}>
            <tab.icon size={18} className="mr-2 shrink-0" aria-hidden="true" />{tab[locale]}
          </button>
        ))}
      </div>
      {TABS.map((tab) => (
        <section key={tab.id} id={baseId + "-panel-" + tab.id} role="tabpanel"
          aria-labelledby={baseId + "-tab-" + tab.id} hidden={active !== tab.id} tabIndex={0}>
          {active === tab.id && tab.id === "individual" ? (
            <QuizIndividualPicker locale={locale} selectedTrapLevel={selectedTrapLevel} personalProgress={personalProgress}
              onSelectTrapLevel={onSelectTrapLevel} onSelectAccessType={onSelectAccessType} />
          ) : null}
          {active === tab.id && tab.id === "progress" ? (
            personalProgress ? <QuizPersonalProgressOverview locale={locale} snapshot={personalProgress} density="full" /> : (
              <CmmCard tone="family" className="space-y-3 p-5">
                <BarChart3 size={32} aria-hidden="true" className="text-[color:var(--cmm-family-heading)]" />
                <h3 className="text-xl font-bold cmm-text-primary">{locale === "fr" ? "Aucune session individuelle terminée" : "No completed individual session"}</h3>
                <p className="cmm-text-body">{locale === "fr" ? "Termine une session pour retrouver ici tes résultats et les notions à revoir." : "Complete a session to see your results and topics to review here."}</p>
                <CmmButton tone="primary" onClick={() => { setActive("individual"); document.getElementById(baseId + "-tab-individual")?.focus(); }}>{locale === "fr" ? "Choisir un quiz" : "Choose a quiz"}</CmmButton>
              </CmmCard>
            )
          ) : null}
          {active === tab.id && tab.id === "school" ? <QuizSpecialAccess locale={locale} kind="school" onStart={() => onSelectAccessType("ecole")} /> : null}
          {active === tab.id && tab.id === "demo" ? <QuizSpecialAccess locale={locale} kind="demo" onStart={onStartDemoMode} /> : null}
        </section>
      ))}
    </div>
  );
}
