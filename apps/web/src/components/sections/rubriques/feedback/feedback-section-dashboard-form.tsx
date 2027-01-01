"use client";

import { localize, type FeedbackSource, type Locale } from "./feedback-section.shared";
import { FeedbackSectionDashboardHeader } from "./feedback-section-dashboard-header";
import { QUESTIONNAIRES, type FeedbackType } from "./questionnaire-config";
import { QuestionnaireCard } from "./questionnaire-card";
import { FEEDBACK_PAGE_TARGETS } from "@/lib/community/feedback-page-targets";
import type { FeedbackPageId } from "@/lib/community/feedback-page-targets";

export function FeedbackSectionDashboardForm({
  pagePath,
  locale,
  source,
  supportPrefill,
  selectedType,
  onSelectType,
  contextPageId,
  onContextPageIdChange,
  contextRevision,
  onContextRevisionChange,
}: {
  pagePath: string;
  locale: Locale;
  source: FeedbackSource;
  supportPrefill: Partial<Record<string, string>> | null;
  selectedType: FeedbackType;
  onSelectType: (type: FeedbackType) => void;
  contextPageId: FeedbackPageId | null;
  onContextPageIdChange: (pageId: FeedbackPageId | null) => void;
  contextRevision: string;
  onContextRevisionChange: (revision: string) => void;
}) {
  const selectedQuestionnaire =
    QUESTIONNAIRES.find((questionnaire) => questionnaire.id === selectedType) ??
    QUESTIONNAIRES[0];

  return (
    <>
      <FeedbackSectionDashboardHeader fr={locale === "fr"} />

      <div className="max-w-xl space-y-2">
        <label htmlFor="feedback-context-page" className="block text-sm font-semibold text-slate-800">
          {locale === "fr" ? "Page concernée (facultatif)" : "Related page (optional)"}
        </label>
        <select
          id="feedback-context-page"
          value={contextPageId ?? ""}
          onChange={(event) => onContextPageIdChange(
            FEEDBACK_PAGE_TARGETS.find((target) => target.pageId === event.target.value)?.pageId ?? null,
          )}
          className="min-h-11 w-full rounded-xl border border-slate-300 bg-white px-3 text-sm text-slate-900 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-pink-700"
        >
          <option value="">{locale === "fr" ? "Aucune page précise" : "No specific page"}</option>
          {FEEDBACK_PAGE_TARGETS.map((target) => (
            <option key={target.pageId} value={target.pageId}>{target.label[locale]}</option>
          ))}
        </select>
        <p className="cmm-text-small text-slate-600">
          {locale === "fr"
            ? "La page est vérifiée côté serveur avant l’enregistrement."
            : "The page is checked by the server before saving."}
        </p>
      </div>

      <section
        id="bug"
        className="rounded-[2.2rem] border border-rose-200/70 bg-[linear-gradient(180deg,rgba(255,255,255,0.96)_0%,rgba(255,248,250,0.99)_100%)] p-6 shadow-[0_28px_80px_-64px_rgba(236,72,153,0.6)]"
      >
        <div className="space-y-4">
          <div>
            <h2 className="text-base font-black uppercase tracking-[0.18em] text-pink-600">
              {locale === "fr" ? "Quel est votre retour ?" : "What is your feedback?"}
            </h2>
            <p className="mt-2 text-[0.96rem] leading-[1.65] text-slate-600">
              {locale === "fr"
                ? "Choisissez le parcours qui correspond le mieux à votre message."
                : "Choose the path that best matches your message."}
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label={locale === "fr" ? "Type de retour" : "Feedback type"}>
            {QUESTIONNAIRES.map((questionnaire) => {
              const Icon = questionnaire.icon;
              const isSelected = questionnaire.id === selectedType;

              return (
                <button
                  key={questionnaire.id}
                  id={questionnaire.id === "bug" ? undefined : questionnaire.id}
                  type="button"
                  data-feedback-type={questionnaire.id}
                  aria-pressed={isSelected}
                  onClick={() => onSelectType(questionnaire.id)}
                  className={[
                    "flex min-h-24 items-start gap-3 rounded-2xl border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pink-400",
                    isSelected
                      ? "border-pink-500 bg-pink-500 text-white shadow-[0_18px_32px_-20px_rgba(236,72,153,0.65)]"
                      : "border-rose-200 bg-white text-slate-700 hover:border-pink-300 hover:bg-pink-50",
                  ].join(" ")}
                >
                  <Icon size={18} aria-hidden="true" />
                  <span>
                    <span className="block text-sm font-bold">
                      {localize(locale, questionnaire.title)}
                    </span>
                    <span
                      className={[
                        "cmm-text-small mt-1 block leading-relaxed",
                        isSelected ? "text-white" : "text-slate-600",
                      ].join(" ")}
                    >
                      {localize(locale, questionnaire.intro)}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          <QuestionnaireCard
            key={`${selectedQuestionnaire.id}:${
              selectedQuestionnaire.id === "bug"
                ? JSON.stringify(supportPrefill ?? null)
                : "no-prefill"
            }`}
            questionnaire={selectedQuestionnaire}
            pagePath={pagePath}
            source={source}
            contextPageId={contextPageId}
            contextRevision={contextRevision}
            onContextRevisionChange={onContextRevisionChange}
            initialValues={
              selectedQuestionnaire.id === "bug"
                ? supportPrefill ?? undefined
                : undefined
            }
          />
        </div>
      </section>
    </>
  );
}
