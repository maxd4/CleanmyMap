"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useUser } from "@clerk/nextjs";
import { CheckCircle2, LogIn, MessageSquarePlus, Send } from "lucide-react";
import { buildSignInRedirectHref } from "@/lib/auth/redirect-url";
import { CmmButton } from "@/components/ui/cmm-button";
import { CmmFeedback } from "@/components/ui/cmm-feedback";
import {
  CONTRIBUTION_INFO_TYPE_LABELS,
  PARIS_NETWORK_CONTRIBUTION_PAGE_PATH,
  submitParisNetworkContribution,
  validateAndBuildContributionPayload,
  type ContributionInfoType,
} from "./paris-network-contribution.model";

type SubmitState = "idle" | "submitting" | "success" | "error";

const contributionCopy = {
  fr: {
    tag: "Contribution citoyenne modérée",
    title: "Aidez-nous à compléter ce réseau",
    unsupportedTerritory: "Ce formulaire de contribution est actuellement réservé au pilote Paris intramuros (FR:REG:11). Sélectionnez l'Île-de-France / Paris intramuros pour proposer un acteur parisien.",
    introduction: "Signalez une structure, une collaboration, une action commune, un contact professionnel public ou une disponibilité de matériel. Toute proposition est relue avant intégration : rien n'est publié automatiquement.",
    signInPrompt: "La consultation du réseau est publique. Connectez-vous avec votre compte pour envoyer une proposition vérifiable.",
    signInAction: "Se connecter pour proposer une information",
    signInButton: "Se connecter pour contribuer",
    infoTypeLabel: "Type d'information (facultatif)",
    infoTypeAria: "Type d'information",
    unspecifiedType: "Non précisé (facultatif)",
    proofLabel: "URL justificative (facultatif)",
    proofAria: "URL justificative",
    descriptionLabel: "Description détaillée (structure, collaboration, contact public ou matériel)",
    descriptionAria: "Description de la proposition",
    descriptionPlaceholder: "Décrivez l'information constatée, les structures concernées et la source publique permettant de la vérifier...",
    savedTitle: "Contribution enregistrée",
    reference: "Référence",
    errorTitle: "Envoi impossible",
    privacy: "Aucune donnée personnelle privée n'est publiée.",
    submitAria: "Envoyer la proposition au réseau",
    submitting: "Envoi en cours...",
    submit: "Envoyer pour vérification",
    success: "Proposition enregistrée dans la file de vérification éditoriale. Elle n'est pas publiée automatiquement sur le graphe.",
    networkError: "Une erreur réseau est survenue lors de l'envoi.",
  },
  en: {
    tag: "Moderated citizen contribution",
    title: "Help us complete this network",
    unsupportedTerritory: "This contribution form is currently reserved for the Paris intramuros pilot (FR:REG:11). Select Île-de-France / Paris intramuros to submit a Paris actor.",
    introduction: "Suggest an organization, collaboration, joint action, public professional contact or equipment availability. Every submission is reviewed before integration: nothing is published automatically.",
    signInPrompt: "Exploring the network is public. Sign in to submit a verifiable suggestion.",
    signInAction: "Sign in to submit an update",
    signInButton: "Sign in to contribute",
    infoTypeLabel: "Information type (optional)",
    infoTypeAria: "Information type",
    unspecifiedType: "Unspecified (optional)",
    proofLabel: "Supporting URL (optional)",
    proofAria: "Supporting URL",
    descriptionLabel: "Detailed description",
    descriptionAria: "Suggestion description",
    descriptionPlaceholder: "Describe the observed information, organizations involved and public source...",
    savedTitle: "Contribution saved",
    reference: "Reference",
    errorTitle: "Submission failed",
    privacy: "No private personal data is ever published.",
    submitAria: "Submit suggestion",
    submitting: "Sending...",
    submit: "Submit for review",
    success: "Suggestion saved to the editorial review queue. It is not automatically published on the graph.",
    networkError: "A network error occurred during submission.",
  },
} as const;

function useContributionCardController(fr: boolean) {
  const copy = contributionCopy[fr ? "fr" : "en"];
  const { isLoaded, isSignedIn } = useUser();
  const [message, setMessage] = useState("");
  const [infoType, setInfoType] = useState<ContributionInfoType>("");
  const [proofUrl, setProofUrl] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const [submitState, setSubmitState] = useState<SubmitState>("idle");
  const [feedbackMessage, setFeedbackMessage] = useState<string | null>(null);
  const [savedRequestId, setSavedRequestId] = useState<string | null>(null);
  const openedAtRef = useRef<number>(0);

  useEffect(() => {
    if (openedAtRef.current === 0) openedAtRef.current = Date.now();
  }, []);

  const ensureOpenedTimestamp = () => {
    if (openedAtRef.current === 0) openedAtRef.current = Date.now();
    return openedAtRef.current;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!isSignedIn || submitState === "submitting") return;
    const built = validateAndBuildContributionPayload({ message, infoType, proofUrl, honeypot, submittedAt: ensureOpenedTimestamp(), fr });
    if (!built.ok) {
      setSubmitState("error");
      setFeedbackMessage(built.error);
      return;
    }
    setSubmitState("submitting");
    setFeedbackMessage(null);
    setSavedRequestId(null);
    try {
      const result = await submitParisNetworkContribution(built.payload, fr);
      setSubmitState("success");
      setSavedRequestId(result.requestId);
      setFeedbackMessage(copy.success);
      setMessage("");
      setInfoType("");
      setProofUrl("");
    } catch (error) {
      setSubmitState("error");
      setFeedbackMessage(error instanceof Error ? error.message : copy.networkError);
    }
  };

  return { isLoaded, isSignedIn, message, setMessage, infoType, setInfoType, proofUrl, setProofUrl, honeypot, setHoneypot, submitState, feedbackMessage, savedRequestId, ensureOpenedTimestamp, handleSubmit };
}

export function ParisNetworkContributionCard({
  fr = true,
  territoryId = "FR:REG:11",
}: {
  fr?: boolean;
  territoryId?: string;
}) {
  const copy = contributionCopy[fr ? "fr" : "en"];
  const { isLoaded, isSignedIn, message, setMessage, infoType, setInfoType, proofUrl, setProofUrl, honeypot, setHoneypot, submitState, feedbackMessage, savedRequestId, ensureOpenedTimestamp, handleSubmit } = useContributionCardController(fr);

  const signInHref = buildSignInRedirectHref(PARIS_NETWORK_CONTRIBUTION_PAGE_PATH);

  if (territoryId !== "FR:REG:11") {
    return (
      <section
        id="reseau-cleanwalks"
        aria-labelledby="paris-network-contribution-heading"
        className="rounded-[var(--radius-lg)] border border-violet-300/18 bg-slate-900/50 p-6 md:p-8"
      >
        <div className="max-w-3xl space-y-2">
          <div className="inline-flex items-center gap-2 rounded-full border border-violet-400/25 bg-violet-500/10 px-3.5 py-1 text-xs font-black uppercase tracking-[0.2em] text-violet-300">
            <MessageSquarePlus size={13} aria-hidden="true" />
            {copy.tag}
          </div>
          <h3
            id="paris-network-contribution-heading"
            className="text-2xl font-black tracking-tight text-white md:text-3xl"
          >
            {copy.title}
          </h3>
          <p role="status" className="text-sm leading-relaxed text-slate-300">
            {copy.unsupportedTerritory}
          </p>
        </div>
      </section>
    );
  }

  return (
    <section
      id="reseau-cleanwalks"
      aria-labelledby="paris-network-contribution-heading"
      className="rounded-[var(--radius-lg)] border border-violet-300/18 bg-slate-900/50 p-6 md:p-8"
    >
      <div className="max-w-3xl space-y-2">
        <div className="inline-flex items-center gap-2 rounded-full border border-violet-400/25 bg-violet-500/10 px-3.5 py-1 text-xs font-black uppercase tracking-[0.2em] text-violet-300">
          <MessageSquarePlus size={13} aria-hidden="true" />
          {copy.tag}
        </div>
        <h3
          id="paris-network-contribution-heading"
          className="text-2xl font-black tracking-tight text-white md:text-3xl"
        >
          {copy.title}
        </h3>
        <p className="text-sm leading-relaxed text-slate-300">
            {copy.introduction}
        </p>
      </div>

      {isLoaded && !isSignedIn ? (
        <div className="mt-6 flex flex-col items-start justify-between gap-4 rounded-2xl border border-violet-300/20 bg-slate-950/70 p-5 sm:flex-row sm:items-center">
          <p className="text-sm font-medium text-slate-200">
            {copy.signInPrompt}
          </p>
          <CmmButton
            href={signInHref}
            tone="important"
            variant="pill"
            ariaLabel={copy.signInAction}
            className="inline-flex shrink-0 items-center gap-2"
          >
            <LogIn size={15} aria-hidden="true" />
            <span>{copy.signInButton}</span>
          </CmmButton>
        </div>
      ) : (
        <form onSubmit={(event) => { void handleSubmit(event); }} className="mt-6 space-y-4" noValidate>
          <div className="hidden" aria-hidden="true">
            <label>
              Ne pas remplir
              <input
                type="text"
                tabIndex={-1}
                autoComplete="off"
                value={honeypot}
                onChange={(e) => setHoneypot(e.target.value)}
              />
            </label>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-black uppercase tracking-wider text-violet-200">
                {copy.infoTypeLabel}
              </span>
              <select
                aria-label={copy.infoTypeAria}
                value={infoType}
                onChange={(e) => setInfoType(e.target.value as ContributionInfoType)}
                className="h-11 rounded-xl border border-violet-300/20 bg-slate-950/70 px-3 text-sm font-semibold text-white focus:border-violet-400 focus:outline-none focus:ring-2 focus:ring-violet-400/30"
              >
                <option value="">
                  {copy.unspecifiedType}
                </option>
                {(
                  Object.entries(CONTRIBUTION_INFO_TYPE_LABELS) as [
                    Exclude<ContributionInfoType, "">,
                    string,
                  ][]
                ).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-black uppercase tracking-wider text-violet-200">
                {copy.proofLabel}
              </span>
              <input
                type="url"
                inputMode="url"
                aria-label={copy.proofAria}
                placeholder="https://..."
                value={proofUrl}
                onChange={(e) => setProofUrl(e.target.value)}
                className="h-11 rounded-xl border border-violet-300/20 bg-slate-950/70 px-3 text-sm text-white placeholder:text-slate-500 focus:border-violet-400 focus:outline-none focus:ring-2 focus:ring-violet-400/30"
              />
            </label>
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-black uppercase tracking-wider text-violet-200">
              {copy.descriptionLabel}
            </span>
            <textarea
              rows={5}
              required
              aria-label={copy.descriptionAria}
              placeholder={copy.descriptionPlaceholder}
              value={message}
              onFocus={ensureOpenedTimestamp}
              onChange={(e) => setMessage(e.target.value)}
              className="w-full rounded-2xl border border-violet-300/20 bg-slate-950/70 p-4 text-sm leading-relaxed cmm-text-inverse placeholder:opacity-60 focus:border-violet-400 focus:outline-none focus:ring-2 focus:ring-violet-400/30"
            />
          </label>

          {submitState === "success" && feedbackMessage ? (
            <CmmFeedback
              tone="success"
              title={
                <span className="inline-flex items-center gap-2">
                  <CheckCircle2 size={16} aria-hidden="true" />
                  {copy.savedTitle}
                </span>
              }
            >
              {feedbackMessage}
              {savedRequestId ? (
                <span className="mt-1 block text-xs opacity-80">
                  {copy.reference} : {savedRequestId}
                </span>
              ) : null}
            </CmmFeedback>
          ) : null}

          {submitState === "error" && feedbackMessage ? (
            <CmmFeedback
              tone="error"
              title={copy.errorTitle}
            >
              {feedbackMessage}
            </CmmFeedback>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-slate-400">
              {copy.privacy}
            </p>
            <CmmButton
              type="submit"
              tone="important"
              variant="pill"
              loading={submitState === "submitting"}
              disabled={!isLoaded || submitState === "submitting"}
              ariaLabel={copy.submitAria}
              className="inline-flex items-center gap-2"
            >
              <Send size={14} aria-hidden="true" />
              <span>
                {submitState === "submitting"
                  ? copy.submitting
                  : copy.submit}
              </span>
            </CmmButton>
          </div>
        </form>
      )}
    </section>
  );
}
