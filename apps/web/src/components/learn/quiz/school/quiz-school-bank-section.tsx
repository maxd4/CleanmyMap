import { ArrowRight, ChevronDown, ShieldAlert } from "lucide-react";
import { CmmCard } from "@/components/ui/cmm-card";
import type { SupportedLocale } from "@/lib/learning/cognitive-principles";
import { cn } from "@/lib/utils";
import { getQuizSchoolTrackLabel, QUIZ_SCHOOL_TRACKS } from "@/components/learn/quiz/school/quiz-school-modes";
import {
  QUIZ_SCHOOL_KIT_BANK,
  groupQuizSchoolKitQuestionsByTrack,
  type QuizSchoolKitQuestion,
} from "@/lib/learning/quiz/school/quiz-school-kit";

const bankByTrack = groupQuizSchoolKitQuestionsByTrack(QUIZ_SCHOOL_KIT_BANK);

function SupportQuestion({ question, locale, index }: { question: QuizSchoolKitQuestion; locale: SupportedLocale; index: number }) {
  const fr = locale === "fr";
  const status = question.status;
  return (
    <CmmCard as="article" tone="slate" className="space-y-3 p-4">
      <div>
        <p lang="fr" className="cmm-text-caption cmm-text-secondary">{index + 1} · {question.typeLabel}</p>
        <h4 lang="fr" className="mt-1 font-bold cmm-text-primary">{question.question}</h4>
      </div>
      {status?.kind === "needsReview" ? <div className="rounded-xl border border-amber-300 bg-[color:var(--bg-muted)] p-3 cmm-text-small cmm-text-primary">
        <p className="flex gap-2 font-bold"><ShieldAlert size={18} className="shrink-0" aria-hidden="true" />{fr ? "À vérifier · hors séance publique" : "Needs review · excluded from public sessions"}</p>
        <p lang="fr" className="mt-1">{status.note}</p>
      </div> : null}
      <dl className="space-y-2">
        <div><dt className="font-semibold cmm-text-primary">{fr ? "Réponse attendue" : "Expected answer"}</dt><dd lang="fr" className="cmm-text-body">{question.answer}</dd></div>
        <div><dt className="font-semibold cmm-text-primary">{fr ? "Explication courte" : "Short explanation"}</dt><dd lang="fr" className="cmm-text-body">{question.explanation}</dd></div>
        <div className="rounded-xl bg-[color:var(--bg-muted)] p-3"><dt className="font-semibold cmm-text-primary">{fr ? "À retenir" : "Takeaway"}</dt><dd lang="fr" className="cmm-text-body">{question.takeaway}</dd></div>
      </dl>
      {status?.kind === "source" ? <a href={status.href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 font-semibold underline underline-offset-2 cmm-text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600" aria-describedby="cmm-new-tab-hint"><span lang="fr">{status.label}</span><ArrowRight size={14} aria-hidden="true" /></a> : null}
    </CmmCard>
  );
}

export function QuizSchoolBankSection({ locale }: { locale: SupportedLocale }) {
  const fr = locale === "fr";
  return (
    <div className="space-y-4">
      <CmmCard tone="family" className="space-y-2 p-4 md:p-5">
        <h2 className="text-2xl font-bold cmm-text-primary">{fr ? "Banque de questions du kit" : "Teaching kit question bank"}</h2>
        <p className="font-semibold cmm-text-primary">{QUIZ_SCHOOL_KIT_BANK.length} {fr ? "questions de support" : "support questions"} · {QUIZ_SCHOOL_TRACKS.length} {fr ? "thèmes" : "themes"}</p>
        <p className="cmm-text-body">{fr ? "Exemples pour préparer ou prolonger le débat. Ce support est distinct des questions sélectionnées automatiquement par le moteur pour la séance." : "Examples for preparing or extending discussion. This support is separate from the questions automatically selected by the session engine."}</p>
        <p className="cmm-text-small cmm-text-secondary">{fr ? "Les corrigés sont visibles à l’ouverture d’un thème : ne pas projeter cet onglet pendant le vote." : "Answers are visible when a theme is opened: do not project this tab during voting. The original support questions and answers are in French."}</p>
      </CmmCard>
      <div className="grid gap-3 lg:grid-cols-2 lg:items-start">
        {QUIZ_SCHOOL_TRACKS.map((track) => {
          const questions = bankByTrack[track.id];
          const reviewCount = questions.filter((question) => question.status?.kind === "needsReview").length;
          return (
            <details key={track.id} className="group rounded-xl border border-[color:var(--border-default)] bg-[color:var(--bg-elevated)]">
              <summary className="flex cursor-pointer list-none items-start gap-3 rounded-xl p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-600">
                <span className={cn("grid h-10 w-10 shrink-0 place-items-center rounded-xl", track.tone)} aria-hidden="true">{track.icon}</span>
                <div className="min-w-0 flex-1">
                  <h3 className="font-bold cmm-text-primary">{getQuizSchoolTrackLabel(track.id, locale)}</h3>
                  <p className="mt-1 cmm-text-small cmm-text-secondary">{track.description[locale]}</p>
                  <p className="mt-2 cmm-text-small font-semibold cmm-text-primary">{questions.length} questions{reviewCount ? " · " + reviewCount + (fr ? " à vérifier" : " need review") : ""}</p>
                </div>
                <ChevronDown size={18} className="shrink-0 transition group-open:rotate-180" aria-hidden="true" />
              </summary>
              <div className="space-y-3 border-t border-[color:var(--border-default)] p-3">
                {questions.map((question, index) => <SupportQuestion key={question.id} question={question} locale={locale} index={index} />)}
              </div>
            </details>
          );
        })}
      </div>
    </div>
  );
}
