"use client";

import { useState } from "react";
import { ArrowLeft, ArrowRight, GraduationCap } from "lucide-react";
import { CmmButton } from "@/components/ui/cmm-button";
import { CmmCard } from "@/components/ui/cmm-card";
import { tabItemClassName, tabStripClassName } from "@/components/ui/cmm-tab-strip.styles";
import type { SupportedLocale } from "@/lib/learning/cognitive-principles";
import { cn } from "@/lib/utils";
import { QUIZ_SCHOOL_FORMAT_ORDER, QUIZ_SCHOOL_LEVEL_ORDER, type QuizSchoolFormat, type QuizSchoolLevel } from "@/lib/learning/quiz/school/quiz-school-types";
import { getQuizUiCopy } from "@/lib/learning/quiz/quiz-i18n";

type QuizSchoolPickerProps = {
  locale: SupportedLocale;
  collectiveMode: boolean;
  onToggleCollectiveMode: () => void;
  onLaunchSchoolSession: (level: QuizSchoolLevel, format: QuizSchoolFormat) => void;
  onBackToAccessType: () => void;
};

export function QuizSchoolPicker({ locale, collectiveMode, onToggleCollectiveMode, onLaunchSchoolSession, onBackToAccessType }: QuizSchoolPickerProps) {
  const [selectedLevel, setSelectedLevel] = useState<QuizSchoolLevel | null>(null);
  const [selectedFormat, setSelectedFormat] = useState<QuizSchoolFormat>(QUIZ_SCHOOL_FORMAT_ORDER[0]);
  return (
    <div className="space-y-4">
      <CmmButton tone="secondary" size="sm" onClick={onBackToAccessType}><ArrowLeft size={16} aria-hidden="true" />{getQuizUiCopy(locale, "school.back")}</CmmButton>
      <div>
        <p className="flex items-center gap-2 cmm-text-caption font-semibold cmm-text-secondary"><GraduationCap size={18} aria-hidden="true" />{getQuizUiCopy(locale, "school.bannerLabel")}</p>
        <h2 className="mt-1 text-2xl font-bold cmm-text-primary">{getQuizUiCopy(locale, "school.title")}</h2>
        <p className="mt-1 cmm-text-body">{getQuizUiCopy(locale, "school.description")}</p>
      </div>
      <CmmCard tone="family" className="flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <h3 className="font-bold cmm-text-primary">{getQuizUiCopy(locale, "school.collectiveTitle")}</h3>
          <p className="mt-1 cmm-text-body">{getQuizUiCopy(locale, "school.collectiveDescription")}</p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <CmmButton tone={collectiveMode ? "primary" : "secondary"} ariaPressed={collectiveMode} onClick={onToggleCollectiveMode}>{getQuizUiCopy(locale, collectiveMode ? "school.collective.enabled" : "school.collective.disabled")}</CmmButton>
          <CmmButton href="/learn/ecole" tone="secondary">{getQuizUiCopy(locale, "school.linkTeacherKit")}</CmmButton>
        </div>
      </CmmCard>
      <CmmCard tone="slate" className="space-y-3 p-4">
        <h3 className="font-bold cmm-text-primary">{getQuizUiCopy(locale, "school.levelPrompt")}</h3>
        <p className="cmm-text-small cmm-text-secondary">{getQuizUiCopy(locale, "school.levelNote")}</p>
        <div role="group" aria-label={getQuizUiCopy(locale, "school.levelPrompt")} className={tabStripClassName("family", "grid-cols-2 sm:grid-cols-4")}>
          {QUIZ_SCHOOL_LEVEL_ORDER.map((level) => (
            <button key={level} type="button" aria-pressed={selectedLevel === level} onClick={() => setSelectedLevel(level)} className={cn(tabItemClassName("family", selectedLevel === level), "flex-col gap-1")}>
              <span>{getQuizUiCopy(locale, `school.level.${level}.label`)}</span>
              <span className="text-xs font-normal">{getQuizUiCopy(locale, `school.level.${level}.description`)}</span>
            </button>
          ))}
        </div>
      </CmmCard>
      {selectedLevel ? (
        <CmmCard tone="family" className="space-y-3 p-4">
          <h3 className="font-bold cmm-text-primary">{getQuizUiCopy(locale, "school.formatPrompt")} · {selectedLevel}</h3>
          <div role="group" aria-label={getQuizUiCopy(locale, "school.formatPrompt")} className={tabStripClassName("family", "grid-cols-1 sm:grid-cols-2")}>
            {QUIZ_SCHOOL_FORMAT_ORDER.map((format) => (
              <button key={format} type="button" aria-pressed={selectedFormat === format} onClick={() => setSelectedFormat(format)} className={cn(tabItemClassName("family", selectedFormat === format), "flex-col gap-2")}>
                <span>{getQuizUiCopy(locale, `school.format.${format}.label`)}</span>
                <span className="text-xs font-normal">{getQuizUiCopy(locale, `school.format.${format}.description`)}</span>
              </button>
            ))}
          </div>
          <CmmButton tone="primary" onClick={() => onLaunchSchoolSession(selectedLevel, selectedFormat)}>{getQuizUiCopy(locale, "school.format.cta")}<ArrowRight size={16} aria-hidden="true" /></CmmButton>
        </CmmCard>
      ) : <p className="cmm-text-small cmm-text-secondary">{locale === "fr" ? "Choisis une classe pour sélectionner le format de séance." : "Choose a grade to select the session format."}</p>}
    </div>
  );
}
