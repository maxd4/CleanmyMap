"use client";

import { useEffect, useState } from "react";
import { useUser } from "@clerk/nextjs";
import { buildSignInRedirectHref } from "@/lib/auth/redirect-url";
import {
  FEEDBACK_PAGE_TARGETS,
  type FeedbackPageId,
} from "@/lib/community/feedback-page-targets";
import type { Locale } from "./feedback-section.shared";
import type { PageEvaluationSummary } from "@/lib/community/page-evaluation";

type PersonalEvaluation = {
  utilityScore: number | null;
  requestedPriority: string | null;
  declaredFrequency: string | null;
};

const EMPTY_FIELDS: PersonalEvaluation = {
  utilityScore: null,
  requestedPriority: null,
  declaredFrequency: null,
};

function displaySummary(summary: PageEvaluationSummary, locale: Locale): string {
  if (summary.status === "no_responses") {
    return locale === "fr" ? "Aucun avis pour le moment." : "No feedback yet.";
  }
  if (summary.status === "insufficient") {
    return locale === "fr"
      ? "Les avis restent masqués tant que cinq comptes distincts n’ont pas répondu."
      : "Feedback stays hidden until five distinct accounts have responded.";
  }
  const utility = summary.utility.average === null
    ? (locale === "fr" ? "non renseignée" : "not provided")
    : new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(summary.utility.average);
  return locale === "fr"
    ? `${summary.responseCount} avis · utilité moyenne ${utility}/10 (${summary.utility.responseCount} réponses) · priorité élevée ${summary.priority.high}/${summary.priority.responseCount}`
    : `${summary.responseCount} responses · average usefulness ${utility}/10 (${summary.utility.responseCount} responses) · high priority ${summary.priority.high}/${summary.priority.responseCount}`;
}

export function FeedbackPageEvaluation({
  locale,
  pageId,
}: {
  locale: Locale;
  pageId: FeedbackPageId | null;
}) {
  const { isLoaded, isSignedIn } = useUser();
  const [summary, setSummary] = useState<PageEvaluationSummary | null>(null);
  const [personal, setPersonal] = useState<PersonalEvaluation | null>(null);
  const [fields, setFields] = useState<PersonalEvaluation>(EMPTY_FIELDS);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const target = FEEDBACK_PAGE_TARGETS.find((item) => item.pageId === pageId);

  useEffect(() => {
    if (!target) {
      return;
    }
    const controller = new AbortController();
    const base = `/api/community/page-evaluations?pageId=${encodeURIComponent(target.pageId)}`;
    void fetch(base, { signal: controller.signal, cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Évaluation indisponible.");
        setSummary(await response.json() as PageEvaluationSummary);
      })
      .catch(() => {
        if (!controller.signal.aborted) setMessage(locale === "fr" ? "Impossible de charger les avis." : "Unable to load feedback.");
      });
    if (isLoaded && isSignedIn) {
      void fetch(`${base}&mine=true`, { signal: controller.signal, cache: "no-store" })
        .then(async (response) => {
          if (!response.ok) throw new Error("Évaluation personnelle indisponible.");
          const body = await response.json() as { evaluation: PersonalEvaluation | null };
          setPersonal(body.evaluation);
          setFields(body.evaluation ?? EMPTY_FIELDS);
        })
        .catch(() => {
          if (!controller.signal.aborted) setMessage(locale === "fr" ? "Impossible de charger votre avis." : "Unable to load your feedback.");
        });
    }
    return () => controller.abort();
  }, [isLoaded, isSignedIn, locale, target]);

  if (!target) return null;

  async function saveEvaluation() {
    if (!target) return;
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/community/page-evaluations", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ pageId: target.pageId, ...fields }),
      });
      const body = await response.json() as { evaluation?: PersonalEvaluation | null; error?: string; message?: string };
      if (!response.ok) throw new Error(body.message ?? body.error ?? "Unable to save feedback.");
      setPersonal(body.evaluation ?? fields);
      const aggregateResponse = await fetch(`/api/community/page-evaluations?pageId=${encodeURIComponent(target.pageId)}`, { cache: "no-store" });
      if (aggregateResponse.ok) setSummary(await aggregateResponse.json() as PageEvaluationSummary);
      setMessage(locale === "fr" ? "Votre avis est enregistré." : "Your feedback was saved.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : (locale === "fr" ? "Enregistrement impossible." : "Unable to save feedback."));
    } finally {
      setBusy(false);
    }
  }

  async function removeEvaluation() {
    if (!target) return;
    setBusy(true);
    setMessage(null);
    try {
      const response = await fetch("/api/community/page-evaluations", {
        method: "DELETE",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ pageId: target.pageId }),
      });
      if (!response.ok) throw new Error(locale === "fr" ? "Retrait impossible." : "Unable to remove feedback.");
      setPersonal(null);
      setFields(EMPTY_FIELDS);
      const aggregateResponse = await fetch(`/api/community/page-evaluations?pageId=${encodeURIComponent(target.pageId)}`, { cache: "no-store" });
      if (aggregateResponse.ok) setSummary(await aggregateResponse.json() as PageEvaluationSummary);
      setMessage(locale === "fr" ? "Votre avis a été retiré." : "Your feedback was removed.");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : (locale === "fr" ? "Retrait impossible." : "Unable to remove feedback."));
    } finally {
      setBusy(false);
    }
  }

  const fr = locale === "fr";
  const signInHref = buildSignInRedirectHref("/sections/feedback#evaluations");
  return (
    <section id="evaluations" aria-labelledby="page-evaluation-title" className="rounded-[2rem] border border-indigo-200 bg-white/90 p-6 shadow-sm">
      <h2 id="page-evaluation-title" className="text-base font-black uppercase tracking-[0.16em] text-indigo-700">
        {fr ? "Évaluer cette page" : "Evaluate this page"}
      </h2>
      <p className="mt-2 text-sm text-slate-700">{target.label[locale]}</p>
      <p className="mt-3 text-sm leading-relaxed text-slate-700" aria-live="polite">
        {summary ? displaySummary(summary, locale) : (fr ? "Chargement des avis…" : "Loading feedback…")}
      </p>
      {isLoaded && isSignedIn ? (
        <div className="mt-5 grid gap-4 sm:grid-cols-3">
          <label className="grid gap-1 text-sm font-semibold">
            {fr ? "Utilité (0 à 10)" : "Usefulness (0 to 10)"}
            <select value={fields.utilityScore ?? ""} disabled={busy} onChange={(event) => setFields((current) => ({ ...current, utilityScore: event.target.value === "" ? null : Number(event.target.value) }))} className="min-h-11 rounded-xl border border-slate-300 bg-white px-3">
              <option value="">{fr ? "Sans réponse" : "No answer"}</option>
              {Array.from({ length: 11 }, (_, score) => <option key={score} value={score}>{score}</option>)}
            </select>
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            {fr ? "Priorité demandée" : "Requested priority"}
            <select value={fields.requestedPriority ?? ""} disabled={busy} onChange={(event) => setFields((current) => ({ ...current, requestedPriority: event.target.value || null }))} className="min-h-11 rounded-xl border border-slate-300 bg-white px-3">
              <option value="">{fr ? "Sans réponse" : "No answer"}</option>
              <option value="high">{fr ? "Haute" : "High"}</option>
              <option value="medium">{fr ? "Moyenne" : "Medium"}</option>
              <option value="low">{fr ? "Basse" : "Low"}</option>
            </select>
          </label>
          <label className="grid gap-1 text-sm font-semibold">
            {fr ? "Fréquence déclarée" : "Declared frequency"}
            <select value={fields.declaredFrequency ?? ""} disabled={busy} onChange={(event) => setFields((current) => ({ ...current, declaredFrequency: event.target.value || null }))} className="min-h-11 rounded-xl border border-slate-300 bg-white px-3">
              <option value="">{fr ? "Sans réponse" : "No answer"}</option>
              <option value="never">{fr ? "Jamais" : "Never"}</option>
              <option value="occasionally">{fr ? "Occasionnellement" : "Occasionally"}</option>
              <option value="monthly">{fr ? "Mensuellement" : "Monthly"}</option>
              <option value="weekly">{fr ? "Hebdomadairement" : "Weekly"}</option>
              <option value="daily">{fr ? "Quotidiennement" : "Daily"}</option>
            </select>
          </label>
          <div className="flex flex-wrap gap-3 sm:col-span-3">
            <button type="button" disabled={busy} onClick={() => void saveEvaluation()} className="min-h-11 rounded-xl bg-indigo-700 px-5 font-semibold text-white focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700 disabled:opacity-50">
              {personal ? (fr ? "Modifier mon avis" : "Update my feedback") : (fr ? "Enregistrer mon avis" : "Save my feedback")}
            </button>
            {personal ? <button type="button" disabled={busy} onClick={() => void removeEvaluation()} className="min-h-11 rounded-xl border border-slate-300 px-5 font-semibold text-slate-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700 disabled:opacity-50">{fr ? "Retirer mon avis" : "Remove my feedback"}</button> : null}
          </div>
        </div>
      ) : isLoaded ? (
        <p className="mt-4 text-sm"><a className="font-semibold text-indigo-800 underline" href={signInHref}>{fr ? "Connectez-vous pour donner votre avis." : "Sign in to share your feedback."}</a></p>
      ) : null}
      {message ? <p className="mt-3 text-sm font-medium text-slate-700" role="status">{message}</p> : null}
    </section>
  );
}
