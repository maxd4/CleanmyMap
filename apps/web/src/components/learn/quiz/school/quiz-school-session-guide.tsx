import { BookOpen, CheckCircle, ClipboardList, Clock } from "lucide-react";
import { CmmCard } from "@/components/ui/cmm-card";
import type { SupportedLocale } from "@/lib/learning/cognitive-principles";
import { getQuizSchoolKitSupport } from "@/lib/learning/quiz/school/quiz-school-kit";
import {
  QUIZ_SCHOOL_SESSION_DURATION_MINUTES,
  QUIZ_SCHOOL_WORKSHOP_DURATION_MINUTES,
  QUIZ_SCHOOL_WORKSHOP_QUIZ_DURATION_MINUTES,
  QUIZ_SCHOOL_WORKSHOP_ACTIVITY_DURATION_MINUTES,
} from "@/lib/learning/quiz/school/quiz-school-types";

export function QuizSchoolSessionGuide({ locale, view }: { locale: SupportedLocale; view: "teacher" | "student" }) {
  const fr = locale === "fr";
  const { teacher, student, steps } = getQuizSchoolKitSupport(locale);
  if (view === "student") return (
    <CmmCard tone="slate" className="space-y-4 p-4 md:p-6">
      <div className="flex items-start gap-3">
        <ClipboardList size={28} className="shrink-0 text-[color:var(--cmm-family-heading)]" aria-hidden="true" />
        <div><h2 className="text-2xl font-bold cmm-text-primary">{fr ? "Fiche élève" : "Student sheet"}</h2>
          <p className="mt-1 cmm-text-body">{fr ? "À compléter sur papier en fin de séance, sans nom ni saisie sur le site." : "Complete on paper at the end of the session, without names or online entry."}</p></div>
      </div>
      <ol className="grid gap-3 sm:grid-cols-2">
        {student.map((prompt, index) => (
          <li key={prompt} className="rounded-xl border border-[color:var(--border-default)] bg-[color:var(--bg-elevated)] p-4">
            <div className="flex items-start gap-3"><span className="font-bold text-[color:var(--cmm-family-heading)]">{index + 1}</span><h3 className="font-bold cmm-text-primary">{prompt}</h3></div>
            <p className="mt-2 cmm-text-small cmm-text-secondary">{fr ? "Formule une réponse courte avec tes propres mots." : "Write a short response in your own words."}</p>
          </li>
        ))}
      </ol>
    </CmmCard>
  );

  return (
    <div className="space-y-4">
      <CmmCard tone="family" className="space-y-3 p-4 md:p-5">
        <h2 className="flex items-center gap-2 text-xl font-bold cmm-text-primary"><Clock size={22} aria-hidden="true" />{fr ? "Déroulé de la séance" : "Session flow"}</h2>
        <div className="grid gap-3 lg:grid-cols-2">
          <div className="rounded-xl border border-[color:var(--border-default)] bg-[color:var(--bg-elevated)] p-4 space-y-2">
            <h3 className="font-bold cmm-text-primary">{QUIZ_SCHOOL_SESSION_DURATION_MINUTES} min · {fr ? "Quiz collectif" : "Collective quiz"}</h3>
            <p className="cmm-text-small cmm-text-secondary">{fr ? "Question, vote, justification, révélation et explication." : "Question, vote, justification, reveal and explanation."}</p>
            <p className="font-semibold cmm-text-primary">{fr ? "Faire argumenter avant de révéler." : "Ask for reasoning before revealing."}</p>
          </div>
          <div className="rounded-xl border border-[color:var(--border-default)] bg-[color:var(--bg-elevated)] p-4 space-y-2">
            <h3 className="font-bold cmm-text-primary">{QUIZ_SCHOOL_WORKSHOP_DURATION_MINUTES} min · {fr ? "Atelier complet" : "Full workshop"}</h3>
            <div className="grid grid-cols-[1fr_2fr_1fr] gap-1 text-center" aria-label={fr ? "Répartition de la durée de l’atelier" : "Workshop duration breakdown"}>
              {[
                { min: QUIZ_SCHOOL_WORKSHOP_QUIZ_DURATION_MINUTES, label: fr ? "Pré-quiz" : "Pre-quiz" },
                { min: QUIZ_SCHOOL_WORKSHOP_ACTIVITY_DURATION_MINUTES, label: fr ? "Atelier" : "Workshop" },
                { min: QUIZ_SCHOOL_WORKSHOP_QUIZ_DURATION_MINUTES, label: fr ? "Post-quiz" : "Post-quiz" },
              ].map((part, index) => <div key={part.label} className={"min-w-0 rounded-lg px-1 py-2 cmm-text-primary " + (index === 1 ? "bg-[color:var(--cmm-family-tint)]" : "bg-[color:var(--bg-muted)]")}><p className="font-bold">{part.min} min</p><p className="text-xs break-words">{part.label}</p></div>)}
            </div>
          </div>
        </div>
      </CmmCard>

      <CmmCard tone="slate" className="space-y-3 p-4 md:p-5">
        <h2 className="flex items-center gap-2 text-xl font-bold cmm-text-primary"><BookOpen size={22} aria-hidden="true" />{fr ? "Fiche enseignant" : "Teacher sheet"}</h2>
        <ul className="grid gap-3 md:grid-cols-2">
          {teacher.map((item) => <li key={item} className="flex items-start gap-2 cmm-text-body"><CheckCircle size={18} className="mt-0.5 shrink-0 text-emerald-600" aria-hidden="true" /><span>{item}</span></li>)}
        </ul>
      </CmmCard>

      <CmmCard tone="slate" className="space-y-3 p-4 md:p-5">
        <h2 className="text-xl font-bold cmm-text-primary">{fr ? "Conseils d’animation" : "Facilitation tips"}</h2>
        <p className="cmm-text-small cmm-text-secondary">{fr ? "Repères pédagogiques pour accompagner les deux formats, sans imposer un minutage supplémentaire." : "Teaching cues for both formats, without imposing additional timing."}</p>
        <ol className="grid gap-3 md:grid-cols-2">
          {steps.map((step, index) => <li key={step.title} className="rounded-xl border border-[color:var(--border-default)] bg-[color:var(--bg-elevated)] p-3"><div className="flex items-start gap-2"><span className="font-bold text-[color:var(--cmm-family-heading)]">{index + 1}</span><h3 className="font-bold cmm-text-primary">{step.title}</h3></div><p className="mt-1 font-semibold cmm-text-small cmm-text-primary">{step.lead}</p><p className="mt-1 cmm-text-small cmm-text-secondary">{step.detail}</p></li>)}
        </ol>
      </CmmCard>
    </div>
  );
}
