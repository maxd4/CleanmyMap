import { useState } from "react";
import { ArrowRight, Check, PlayCircle } from "lucide-react";
import { CmmCard } from "@/components/ui/cmm-card";
import { cn } from "@/lib/utils";
import { QUIZ_SCHOOL_WORKSHOP_PRE_ASSESSMENT_SIZE, QUIZ_SCHOOL_WORKSHOP_POST_ASSESSMENT_SIZE } from "@/lib/learning/quiz/school/quiz-school-workshop-assessment";
import { CmmButton } from "@/components/ui/cmm-button";
import type { SupportedLocale } from "@/lib/learning/cognitive-principles";
import { getQuizUiCopy } from "@/lib/learning/quiz/quiz-i18n";
import {
  QUIZ_SCHOOL_FORMAT_ORDER,
  QUIZ_SCHOOL_SESSION_SIZE,
  DEFAULT_QUIZ_SCHOOL_FORMAT,
  QUIZ_SCHOOL_LEVEL_ORDER,
  type QuizSchoolFormat,
  type QuizSchoolLevel,
} from "@/lib/learning/quiz/school/quiz-school-types";

export function getQuizSchoolLaunchHref(level: QuizSchoolLevel, format: QuizSchoolFormat): string {
  return `/learn/s-entrainer?mode=ecole&level=${level}&format=${format}`;
}

export function getQuizSchoolLaunchFormatFacts(format: QuizSchoolFormat, locale: SupportedLocale) {
  const facts = {
    "quiz-30": {
      duration: { fr: "Séance de 30 min", en: "30-minute session" },
      materials: {
        fr: "Matériel minimal : vidéoprojecteur, tableau et vote à main levée.",
        en: "Minimal equipment: projector, board and a show-of-hands vote.",
      },
      flow: {
        fr: "Fonctionnement : question → vote collectif → révélation → explication courte → question suivante.",
        en: "Flow: question → collective vote → reveal → short explanation → next question.",
      },
    },
    "atelier-60": {
      duration: { fr: "Séance de 60 min", en: "60-minute session" },
      materials: {
        fr: "Matériel minimal : vidéoprojecteur, tableau et quelques feuilles de vote.",
        en: "Minimal equipment: projector, board and a few voting sheets.",
      },
      flow: {
        fr: "Fonctionnement : pré-quiz 15 min → atelier 30 min → post-quiz 15 min.",
        en: "Flow: 15-minute pre-quiz → 30-minute workshop → 15-minute post-quiz.",
      },
    },
  } as const;

  return {
    duration: facts[format].duration[locale],
    materials: facts[format].materials[locale],
    flow: facts[format].flow[locale],
  };
}

export function QuizSchoolLevelLauncher({ locale }: { locale: SupportedLocale }) {
  const fr = locale === "fr";
  const [selectedLevel, setSelectedLevel] = useState<QuizSchoolLevel | null>(null);
  const [selectedFormat, setSelectedFormat] = useState<QuizSchoolFormat>(DEFAULT_QUIZ_SCHOOL_FORMAT);
  const facts = getQuizSchoolLaunchFormatFacts(selectedFormat, locale);
  return (
    <div className="space-y-4">
      <CmmCard tone="family" className="space-y-4 p-4 md:p-5">
        <div>
          <h2 className="text-2xl font-bold cmm-text-primary">{fr ? "Configurer la séance" : "Configure the session"}</h2>
          <p className="mt-1 cmm-text-body">{getQuizUiCopy(locale, "school.levelNote")}</p>
        </div>
        <div role="group" aria-label={getQuizUiCopy(locale, "school.levelPrompt")}>
          <h3 className="mb-2 font-bold cmm-text-primary">1. {getQuizUiCopy(locale, "school.levelPrompt")}</h3>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {QUIZ_SCHOOL_LEVEL_ORDER.map((level) => (
              <button key={level} type="button" aria-pressed={selectedLevel === level} onClick={() => setSelectedLevel(level)}
                className={cn("min-w-0 rounded-xl border p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600", selectedLevel === level ? "border-[color:var(--cmm-family-primary)] bg-[color:var(--cmm-family-tint)]" : "border-[color:var(--border-default)] bg-[color:var(--bg-elevated)]")}>
                <span className="flex items-center justify-between gap-1 text-lg font-bold cmm-text-primary">{getQuizUiCopy(locale, `school.level.${level}.label`)}{selectedLevel === level ? <Check size={18} aria-hidden="true" /> : null}</span>
                <p className="mt-1 cmm-text-small cmm-text-secondary">{getQuizUiCopy(locale, `school.level.${level}.description`)}</p>
              </button>
            ))}
          </div>
        </div>
        <div role="group" aria-label={getQuizUiCopy(locale, "school.formatPrompt")}>
          <h3 className="mb-2 font-bold cmm-text-primary">2. {getQuizUiCopy(locale, "school.formatPrompt")}</h3>
          <div className="grid gap-2 sm:grid-cols-2">
            {QUIZ_SCHOOL_FORMAT_ORDER.map((format) => (
              <button key={format} type="button" aria-pressed={selectedFormat === format} onClick={() => setSelectedFormat(format)}
                className={cn("rounded-xl border p-4 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600", selectedFormat === format ? "border-[color:var(--cmm-family-primary)] bg-[color:var(--cmm-family-tint)]" : "border-[color:var(--border-default)] bg-[color:var(--bg-elevated)]")}>
                <span className="flex items-center justify-between gap-2 font-bold cmm-text-primary">{getQuizUiCopy(locale, `school.format.${format}.label`)}{selectedFormat === format ? <Check size={18} aria-hidden="true" /> : null}</span>
                <p className="mt-1 cmm-text-small font-semibold cmm-text-primary">{format === "quiz-30" ? (fr ? "Jusqu’à " : "Up to ") + QUIZ_SCHOOL_SESSION_SIZE + " questions" : (fr ? "Avant : " : "Before: ") + QUIZ_SCHOOL_WORKSHOP_PRE_ASSESSMENT_SIZE + " · " + (fr ? "Après : " : "After: ") + QUIZ_SCHOOL_WORKSHOP_POST_ASSESSMENT_SIZE}</p>
                <p className="mt-1 cmm-text-small cmm-text-secondary">{getQuizUiCopy(locale, `school.format.${format}.description`)}</p>
              </button>
            ))}
          </div>
        </div>
        <div aria-live="polite" className="rounded-xl border border-[color:var(--border-default)] bg-[color:var(--bg-elevated)] p-4">
          <h3 className="font-bold cmm-text-primary">{facts.duration}{selectedLevel ? " · " + getQuizUiCopy(locale, `school.level.${selectedLevel}.label`) : ""}</h3>
          <p className="mt-1 cmm-text-small cmm-text-secondary">{facts.materials}</p>
          <p className="mt-1 cmm-text-small cmm-text-secondary">{facts.flow}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {selectedLevel ? <CmmButton href={getQuizSchoolLaunchHref(selectedLevel, selectedFormat)} tone="primary">{getQuizUiCopy(locale, "school.format.cta")}<ArrowRight size={16} aria-hidden="true" /></CmmButton> : <CmmButton tone="primary" disabled>{getQuizUiCopy(locale, "school.format.cta")}</CmmButton>}
          <CmmButton href="/learn/s-entrainer?mode=demo" tone="secondary"><PlayCircle size={16} aria-hidden="true" />{fr ? "Lancer la démo" : "Launch the demo"}</CmmButton>
          {!selectedLevel ? <span className="cmm-text-small cmm-text-secondary">{fr ? "Sélectionnez d’abord une classe." : "Select a grade first."}</span> : null}
        </div>
      </CmmCard>
    </div>
  );
}
