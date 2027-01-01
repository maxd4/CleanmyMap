"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type SetStateAction,
} from "react";
import { useUser } from "@clerk/nextjs";
import { CmmCard } from "@/components/ui/cmm-card";
import { CmmButton } from "@/components/ui/cmm-button";
import { useSitePreferences } from "@/components/ui/site-preferences-provider";
import { cn } from "@/lib/utils";
import { buildSignInRedirectHref } from "@/lib/auth/redirect-url";
import type { PersonalFeedbackItem } from "@/lib/community/feedback-history-contract";
import type { QuestionnaireConfig } from "./questionnaire-config";
import {
  FEEDBACK_DESCRIPTION_MAX_LENGTH,
  formatQuestionnaireDescription,
  buildSuggestedFeedbackTitle,
  submitFeedbackQuestionnaire,
  FeedbackContextChangedError,
} from "./feedback-submission";
import { fetchPersonalFeedbackPage } from "./feedback-history-loader";
import {
  createFeedbackScreenshotPreview,
  revokeFeedbackScreenshotPreview,
  validateFeedbackScreenshotFile,
  type FeedbackScreenshotPreview,
} from "@/lib/community/feedback-screenshot-client";
import { findPotentiallySimilarFeedback } from "@/lib/community/feedback-similarity";
import { useSpeechRecognition } from "./use-speech-recognition";
import { QuestionnaireCardForm } from "./questionnaire-card-form";
import type { FeedbackPageId } from "@/lib/community/feedback-page-targets";

type SubmitState = "idle" | "submitting" | "success" | "error";

const ACCENT_CLASSES = {
  rose: {
    border: "border-rose-200 dark:border-rose-500/30",
    bg: "bg-rose-100 dark:bg-rose-500/15",
    title: "cmm-text-secondary",
    icon: "text-rose-700 dark:text-rose-300",
    button:
      "border-rose-300 bg-rose-50 text-rose-900 hover:bg-rose-100 focus-visible:ring-rose-400",
  },
  amber: {
    border: "border-amber-200 dark:border-amber-500/30",
    bg: "bg-amber-100 dark:bg-amber-500/15",
    title: "cmm-text-secondary",
    icon: "text-amber-800 dark:text-amber-300",
    button:
      "border-amber-300 bg-amber-50 text-amber-950 hover:bg-amber-100 focus-visible:ring-amber-400",
  },
  emerald: {
    border: "border-emerald-200 dark:border-emerald-500/30",
    bg: "bg-emerald-100 dark:bg-emerald-500/15",
    title: "cmm-text-secondary",
    icon: "text-emerald-700 dark:text-emerald-300",
    button:
      "border-emerald-300 bg-emerald-50 text-emerald-950 hover:bg-emerald-100 focus-visible:ring-emerald-400",
  },
} as const;

function buildQuestionnaireReturnPath(pagePath: string, questionnaireId: string, contextPageId: FeedbackPageId | null) {
  if (typeof window === "undefined") return `${pagePath}#${questionnaireId}`;
  const url = new URL(window.location.href);
  url.searchParams.set("type", questionnaireId);
  if (contextPageId) url.searchParams.set("contextPageId", contextPageId);
  url.hash = questionnaireId;
  return `${url.pathname}${url.search}${url.hash}`;
}

function canSubmitQuestionnaire(questionnaire: QuestionnaireConfig, values: Record<string, string>, descriptionTooLong: boolean, submitState: SubmitState) {
  return questionnaire.fields.every((field) => (values[field.key]?.trim() ?? "").length >= (field.minLength ?? 1)) && !descriptionTooLong && submitState !== "submitting";
}

export function QuestionnaireCard({
  questionnaire,
  pagePath,
  source,
  initialValues,
  contextPageId,
  contextRevision,
  onContextRevisionChange,
}: {
  questionnaire: QuestionnaireConfig;
  pagePath: string;
  source: "feedback_section" | "feedback_discussion";
  initialValues?: Partial<Record<string, string>>;
  contextPageId: FeedbackPageId | null;
  contextRevision: string;
  onContextRevisionChange: (revision: string) => void;
}) {
  const { locale } = useSitePreferences();
  const { isLoaded, isSignedIn, user } = useUser();
  const initialQuestionnaireValues = useMemo(
    () =>
      Object.fromEntries(
        questionnaire.fields.map((field) => [field.key, initialValues?.[field.key] ?? ""]),
      ),
    [initialValues, questionnaire.fields],
  );
  const [valuesOverride, setValuesOverride] = useState<Record<string, string>>();
  const values = valuesOverride ?? initialQuestionnaireValues;
  const setValues = (nextValue: SetStateAction<Record<string, string>>) => {
    setValuesOverride((current) => {
      const currentValues = current ?? initialQuestionnaireValues;
      return typeof nextValue === "function" ? nextValue(currentValues) : nextValue;
    });
  };
  const [honeypot, setHoneypot] = useState("");
  const formStartedAt = useRef<number | null>(null);
  const submissionKey = useRef<string | null>(null);
  const submissionInFlightRef = useRef(false);
  const [submitState, setSubmitState] = useState<SubmitState>("idle");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [requestId, setRequestId] = useState<string | null>(null);
  const [screenshotFile, setScreenshotFile] = useState<File | null>(null);
  const [screenshotPreview, setScreenshotPreview] = useState<FeedbackScreenshotPreview | null>(null);
  const screenshotPreviewRef = useRef<FeedbackScreenshotPreview | null>(null);
  const [screenshotError, setScreenshotError] = useState<string | null>(null);
  const [personalFeedback, setPersonalFeedback] = useState<PersonalFeedbackItem[]>([]);
  const [personalFeedbackOwnerId, setPersonalFeedbackOwnerId] = useState<string | null>(null);
  const questionnairePagePath = `${pagePath}#${questionnaire.id}`;
  const serializedDescription = useMemo(
    () => formatQuestionnaireDescription(questionnaire, values, questionnairePagePath, locale),
    [locale, questionnaire, questionnairePagePath, values],
  );
  const descriptionTooLong = serializedDescription.length > FEEDBACK_DESCRIPTION_MAX_LENGTH;

  useEffect(() => {
    submissionKey.current = null;
  }, [contextPageId]);

  useEffect(() => {
    if (!isLoaded || !isSignedIn || !user?.id || questionnaire.id === "collaboration") return;
    let active = true;
    void fetchPersonalFeedbackPage(null)
      .then((page) => {
        if (active) {
          setPersonalFeedback(page.items);
          setPersonalFeedbackOwnerId(user.id);
        }
      })
      .catch(() => {
        if (active) setPersonalFeedback([]);
      });
    return () => {
      active = false;
    };
  }, [isLoaded, isSignedIn, questionnaire.id, user?.id]);

  const similarFeedback = useMemo(
    () =>
      findPotentiallySimilarFeedback(
        {
          id: "current-draft",
          title: buildSuggestedFeedbackTitle(questionnaire, values, locale),
          text: serializedDescription,
        },
        (personalFeedbackOwnerId === user?.id ? personalFeedback : []).map((item) => ({
          id: item.id,
          title: item.title,
          text: item.description,
        })),
      ),
    [locale, personalFeedback, personalFeedbackOwnerId, questionnaire, serializedDescription, user?.id, values],
  );

  useEffect(() => {
    formStartedAt.current = Date.now();
  }, []);

  useEffect(() => () => {
    revokeFeedbackScreenshotPreview(screenshotPreviewRef.current);
  }, []);

  function replaceScreenshotFile(file: File | null) {
    const nextPreview = file ? createFeedbackScreenshotPreview(file) : null;
    revokeFeedbackScreenshotPreview(screenshotPreviewRef.current);
    screenshotPreviewRef.current = nextPreview;
    setScreenshotPreview(nextPreview);
    setScreenshotFile(nextPreview ? file : null);
  }

  const canSubmit = canSubmitQuestionnaire(questionnaire, values, descriptionTooLong, submitState);

  function updateField(fieldKey: string, value: string) {
    submissionKey.current = null;
    if (submitState !== "idle") {
      setSubmitState("idle");
      setErrorMessage(null);
      setRequestId(null);
    }
    setValues((current) => ({ ...current, [fieldKey]: value }));
  }

  function appendSpeechTranscript(fieldKey: string, transcript: string) {
    const normalizedTranscript = transcript.trim().replace(/\s+/g, " ");
    if (!normalizedTranscript) return;
    submissionKey.current = null;
    if (submitState !== "idle") {
      setSubmitState("idle");
      setErrorMessage(null);
      setRequestId(null);
    }
    setValues((current) => {
      const existingValue = current[fieldKey]?.trimEnd() ?? "";
      return {
        ...current,
        [fieldKey]: existingValue ? `${existingValue} ${normalizedTranscript}` : normalizedTranscript,
      };
    });
  }

  const speech = useSpeechRecognition({ locale, onFinalTranscript: appendSpeechTranscript });

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit || submissionInFlightRef.current) return;
    submissionInFlightRef.current = true;
    setSubmitState("submitting");
    setErrorMessage(null);
    speech.cancel();
    try {
      submissionKey.current ??= crypto.randomUUID();
      await submitQuestionnaireForm({ questionnaire, values, pagePath, source, locale, honeypot, submittedAt: formStartedAt.current ?? Date.now(), screenshotFile: questionnaire.id === "bug" ? screenshotFile : null, contextPageId, contextRevision, submissionKey: submissionKey.current, onContextRevisionChange, setSubmitState, setErrorMessage, setRequestId, setScreenshotError, setValues, onSuccess: () => { submissionKey.current = null; } });
    } finally {
      submissionInFlightRef.current = false;
    }
  }

  function handleScreenshotChange(event: ChangeEvent<HTMLInputElement>) {
    handleScreenshotFileChange(event, setScreenshotError, replaceScreenshotFile);
  }

  const Icon = questionnaire.icon;
  const returnPath = buildQuestionnaireReturnPath(pagePath, questionnaire.id, contextPageId);
  const accentClasses = ACCENT_CLASSES[questionnaire.accent];

  return <QuestionnaireCardView questionnaire={questionnaire} locale={locale} accentClasses={accentClasses} Icon={Icon} isLoaded={isLoaded} isSignedIn={isSignedIn} returnPath={returnPath} honeypot={honeypot} setHoneypot={setHoneypot} values={values} submitState={submitState} speech={speech} similarFeedback={similarFeedback} screenshotFile={screenshotFile} screenshotPreview={screenshotPreview} screenshotError={screenshotError} serializedDescription={serializedDescription} descriptionTooLong={descriptionTooLong} requestId={requestId} errorMessage={errorMessage} handleSubmit={handleSubmit} updateField={updateField} handleScreenshotChange={handleScreenshotChange} removeScreenshot={() => { replaceScreenshotFile(null); setScreenshotError(null); }} />;
}

function handleScreenshotFileChange(event: ChangeEvent<HTMLInputElement>, setScreenshotError: (message: string | null) => void, replaceScreenshotFile: (file: File | null) => void) {
  setScreenshotError(null);
  const file = event.target.files?.[0];
  if (!file) return replaceScreenshotFile(null);
  const validationError = validateFeedbackScreenshotFile(file);
  if (validationError) {
    replaceScreenshotFile(null);
    return setScreenshotError(validationError);
  }
  replaceScreenshotFile(file);
}

async function submitQuestionnaireForm({ questionnaire, values, pagePath, source, locale, honeypot, submittedAt, screenshotFile, contextPageId, contextRevision, submissionKey, onContextRevisionChange, setSubmitState, setErrorMessage, setRequestId, setScreenshotError, setValues, onSuccess }: {
  questionnaire: QuestionnaireConfig;
  values: Record<string, string>;
  pagePath: string;
  source: "feedback_section" | "feedback_discussion";
  locale: "fr" | "en";
  honeypot: string;
  submittedAt: number;
  screenshotFile: File | null;
  contextPageId: FeedbackPageId | null;
  contextRevision: string;
  submissionKey: string;
  onContextRevisionChange: (revision: string) => void;
  setSubmitState: (state: SubmitState) => void;
  setErrorMessage: (message: string | null) => void;
  setRequestId: (id: string | null) => void;
  setScreenshotError: (message: string | null) => void;
  setValues: (values: Record<string, string>) => void;
  onSuccess: () => void;
}) {
  try {
    const result = await submitFeedbackQuestionnaire({ questionnaire, values, pagePath, source, locale, honeypot, submittedAt, screenshotFile, contextPageId, contextRevision, submissionKey });
    onSuccess();
    setSubmitState("success");
    setRequestId(result.requestId);
    setScreenshotError(result.screenshotError);
    setValues(Object.fromEntries(questionnaire.fields.map((field) => [field.key, ""])));
  } catch (error) {
    setSubmitState("error");
    if (error instanceof FeedbackContextChangedError) {
      onContextRevisionChange(error.targetRevision);
      setErrorMessage(locale === "fr"
        ? "La page liée à votre retour a changé. Vérifiez la cible affichée, puis renvoyez pour confirmer."
        : "The page linked to your feedback changed. Check the selected target, then submit again to confirm.");
    } else {
      setErrorMessage(error instanceof Error ? error.message : locale === "fr" ? "Une erreur inattendue est survenue." : "An unexpected error occurred.");
    }
  }
}

function QuestionnaireCardView({ questionnaire, locale, accentClasses, Icon, isLoaded, isSignedIn, returnPath, honeypot, setHoneypot, values, submitState, speech, similarFeedback, screenshotFile, screenshotPreview, screenshotError, serializedDescription, descriptionTooLong, requestId, errorMessage, handleSubmit, updateField, handleScreenshotChange, removeScreenshot }: {
  questionnaire: QuestionnaireConfig;
  locale: "fr" | "en";
  accentClasses: (typeof ACCENT_CLASSES)[QuestionnaireConfig["accent"]];
  Icon: QuestionnaireConfig["icon"];
  isLoaded: boolean;
  isSignedIn: boolean | undefined;
  returnPath: string;
  honeypot: string;
  setHoneypot: (value: string) => void;
  values: Record<string, string>;
  submitState: SubmitState;
  speech: ReturnType<typeof useSpeechRecognition>;
  similarFeedback: ReturnType<typeof findPotentiallySimilarFeedback>;
  screenshotFile: File | null;
  screenshotPreview: FeedbackScreenshotPreview | null;
  screenshotError: string | null;
  serializedDescription: string;
  descriptionTooLong: boolean;
  requestId: string | null;
  errorMessage: string | null;
  handleSubmit: (event: FormEvent<HTMLFormElement>) => Promise<void>;
  updateField: (fieldKey: string, value: string) => void;
  handleScreenshotChange: (event: ChangeEvent<HTMLInputElement>) => void;
  removeScreenshot: () => void;
}) {
  return <CmmCard tone="family" variant="default" size="lg" className={cn("scroll-mt-28", accentClasses.border)} header={<div className="flex items-center gap-3"><div className={cn("flex h-11 w-11 items-center justify-center rounded-2xl border", accentClasses.border, accentClasses.bg)}><Icon className={cn("h-5 w-5", accentClasses.icon)} aria-hidden="true" /></div><div><p className="cmm-text-small font-semibold uppercase tracking-[0.2em] cmm-text-primary">{questionnaire.title[locale]}</p><p className={cn("mt-1 text-sm leading-relaxed", accentClasses.title)}>{questionnaire.intro[locale]}</p></div></div>}>
    <div className="absolute left-[-9999px] top-auto h-px w-px overflow-hidden opacity-0" aria-hidden="true"><label htmlFor={`feedback-website-${questionnaire.id}`}>Website</label><input id={`feedback-website-${questionnaire.id}`} name="website" tabIndex={-1} autoComplete="off" value={honeypot} onChange={(event) => setHoneypot(event.target.value)} /></div>
    {isLoaded && !isSignedIn ? <QuestionnaireSignInPrompt locale={locale} returnPath={returnPath} buttonClassName={accentClasses.button} /> : null}
    {isLoaded && isSignedIn ? <QuestionnaireCardForm questionnaire={questionnaire} locale={locale} values={values} submitState={submitState} speech={speech} similarFeedback={similarFeedback} screenshotFile={screenshotFile} screenshotPreview={screenshotPreview} screenshotError={screenshotError} serializedDescription={serializedDescription} descriptionTooLong={descriptionTooLong} requestId={requestId} errorMessage={errorMessage} accentButtonClassName={accentClasses.button} onSubmit={(event) => { void /* fire-and-forget -- the questionnaire form owns submission state and errors. */ handleSubmit(event); }} onUpdateField={updateField} onScreenshotChange={handleScreenshotChange} onRemoveScreenshot={removeScreenshot} /> : null}
  </CmmCard>;
}

function QuestionnaireSignInPrompt({ locale, returnPath, buttonClassName }: { locale: "fr" | "en"; returnPath: string; buttonClassName: string }) {
  return <div className="cmm-surface cmm-panel p-4">
    <p className="text-sm font-medium cmm-text-primary">{locale === "fr" ? "Connecte-toi pour envoyer ce questionnaire." : "Sign in to submit this questionnaire."}</p>
    <p className="mt-1 text-sm leading-relaxed cmm-text-primary">{locale === "fr" ? "Après envoi, le retour est transmis à CleanMyMap pour examen." : "After submission, your feedback is sent to CleanMyMap for review."}</p>
    <CmmButton href={buildSignInRedirectHref(returnPath)} tone="critical" variant="pill" className={cn("mt-4 inline-flex min-h-11 items-center justify-center px-4 py-2.5 text-sm font-semibold", buttonClassName)}>
      {locale === "fr" ? "Se connecter" : "Sign in"}
    </CmmButton>
  </div>;
}
