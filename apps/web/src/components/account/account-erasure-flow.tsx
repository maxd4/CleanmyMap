"use client";

import { useReverification } from "@clerk/nextjs";
import { useRef, useState, type KeyboardEvent } from "react";
import { CmmDialog } from "@/components/ui/cmm-dialog";
import type { Locale } from "@/lib/ui/preferences";

const CONFIRMATION = "SUPPRIMER MON COMPTE";
const OPERATION = "account_erasure_request";

type Challenge = { token: string; expiresAt: string };
type RequestResult = {
  requestId: string;
  notificationStatus: "sent" | "failed" | "not_retried";
  deletionProcessed: false;
  message: string;
};

const COPY = {
  fr: {
    open: "Supprimer mon compte",
    infoTitle: "Avant d’envoyer votre demande",
    summary: "Cette demande sera examinée par l’équipe. Elle n’efface pas immédiatement votre compte.",
    personal: "Données personnelles et rapports générés : ils entrent dans le périmètre à traiter et leur suppression devra être vérifiée.",
    collective: "Contributions et faits collectifs admissibles : ils peuvent être conservés sous une forme anonymisée ou minimale, avec leurs décisions et mesures utiles.",
    legal: "Une conservation minimale peut s’appliquer aux obligations légales ou litiges ; elle doit être justifiée et limitée.",
    copy: "Vous pouvez demander une copie de vos données via le contact RGPD.",
    infoCancel: "Annuler",
    continue: "Continuer",
    confirmTitle: "Confirmer l’envoi de la demande",
    confirmDescription: "Saisissez exactement SUPPRIMER MON COMPTE. Une vérification récente de votre identité par Clerk sera demandée si nécessaire.",
    exactLabel: "Phrase de confirmation",
    exactPlaceholder: "SUPPRIMER MON COMPTE",
    finalCancel: "Retour",
    finalSubmit: "Envoyer la demande",
    submitting: "Enregistrement…",
    unavailable: "La demande n’a pas pu être préparée. Réessayez plus tard.",
    confirmUnavailable: "La demande n’a pas pu être enregistrée. Elle n’a pas été confirmée.",
    cancelRequest: "Annuler la demande enregistrée",
    canceling: "Annulation…",
    canceled: "La demande a été annulée avant son traitement. Aucune suppression n’a été effectuée.",
    cancelUnavailable: "La demande ne peut plus être annulée ici. Contactez l’équipe pour connaître son état.",
    requestPrefix: "Identifiant de suivi",
    notificationSent: "Notification transmise à l’équipe.",
    notificationFailed: "Notification en échec ; un traitement manuel est nécessaire.",
    notificationNotRetried: "Demande déjà enregistrée ; aucune nouvelle notification n’a été envoyée.",
    neverDeleted: "Suppression effectuée : non. La demande doit encore être traitée et vérifiée.",
    close: "Fermer",
  },
  en: {
    open: "Delete my account",
    infoTitle: "Before submitting your request",
    summary: "The team will review this request. It does not erase your account immediately.",
    personal: "Personal data and generated reports are in scope for review; their deletion must be verified.",
    collective: "Eligible contributions and collective facts may be retained in anonymized or minimal form, with useful decisions and measurements.",
    legal: "A minimal retention may apply to legal obligations or disputes; it must be justified and limited.",
    copy: "You can request a copy of your data through the privacy contact channel.",
    infoCancel: "Cancel",
    continue: "Continue",
    confirmTitle: "Confirm submission of the request",
    confirmDescription: "Enter exactly DELETE MY ACCOUNT. Clerk will request recent identity reverification if needed.",
    exactLabel: "Confirmation phrase",
    exactPlaceholder: "DELETE MY ACCOUNT",
    infoPhrase: "DELETE MY ACCOUNT",
    finalCancel: "Back",
    finalSubmit: "Submit request",
    submitting: "Submitting…",
    unavailable: "The request could not be prepared. Try again later.",
    confirmUnavailable: "The request could not be recorded. It was not confirmed.",
    cancelRequest: "Cancel the recorded request",
    canceling: "Cancelling…",
    canceled: "The request was cancelled before processing. No deletion was performed.",
    cancelUnavailable: "This request can no longer be cancelled here. Contact the team to check its status.",
    requestPrefix: "Tracking ID",
    notificationSent: "Notification sent to the team.",
    notificationFailed: "Notification failed; manual handling is required.",
    notificationNotRetried: "Request was already recorded; no new notification was sent.",
    neverDeleted: "Deletion performed: no. The request still needs processing and verification.",
    close: "Close",
  },
} as const;

function exactPhrase(locale: Locale) {
  return locale === "fr" ? CONFIRMATION : "DELETE MY ACCOUNT";
}

async function postJson<T>(path: string, body: Record<string, string>): Promise<T> {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`Account erasure request failed (${response.status}).`);
  return await response.json() as T;
}

type ErasureCopy = typeof COPY[Locale];

function InformationSurface({ copy, open, busy, onClose, onContinue }: {
  copy: ErasureCopy;
  open: boolean;
  busy: boolean;
  onClose: () => void;
  onContinue: () => void;
}) {
  return (
    <CmmDialog open={open} onClose={onClose} ariaLabelledBy="account-erasure-info-title" size="md">
      <div className="p-6 sm:p-8">
        <h2 id="account-erasure-info-title" className="text-xl font-black text-slate-950">{copy.infoTitle}</h2>
        <p className="mt-3 text-sm leading-6 text-slate-700">{copy.summary}</p>
        <ul className="mt-4 list-disc space-y-3 pl-5 text-sm leading-6 text-slate-700">
          <li>{copy.personal}</li>
          <li>{copy.collective}</li>
          <li>{copy.legal}</li>
          <li>{copy.copy} <a className="font-bold underline" href="/contact">/contact</a></li>
        </ul>
        <p className="mt-4 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm font-semibold text-amber-950">{copy.neverDeleted}</p>
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <button type="button" onClick={onClose} className="inline-flex min-h-11 items-center rounded-full border border-slate-300 px-4 py-2 text-sm font-bold text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600">{copy.infoCancel}</button>
          <button type="button" disabled={busy} onClick={onContinue} className="inline-flex min-h-11 items-center rounded-full bg-sky-700 px-4 py-2 text-sm font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-700 focus-visible:ring-offset-2 disabled:opacity-60">{busy ? copy.submitting : copy.continue}</button>
        </div>
      </div>
    </CmmDialog>
  );
}

function ConfirmationSurface({ copy, locale, open, busy, confirmation, onChange, onClose, onSubmit }: {
  copy: ErasureCopy;
  locale: Locale;
  open: boolean;
  busy: boolean;
  confirmation: string;
  onChange: (value: string) => void;
  onClose: () => void;
  onSubmit: () => void;
}) {
  const phrase = exactPhrase(locale);
  const preventEnter = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") event.preventDefault();
  };

  return (
    <CmmDialog open={open} onClose={onClose} ariaLabelledBy="account-erasure-confirm-title" size="md">
      <div className="p-6 sm:p-8">
        <h2 id="account-erasure-confirm-title" className="text-xl font-black text-slate-950">{copy.confirmTitle}</h2>
        <p className="mt-3 text-sm leading-6 text-slate-700">{copy.confirmDescription.replace("DELETE MY ACCOUNT", phrase)}</p>
        <label htmlFor="account-erasure-confirmation" className="mt-5 block text-sm font-bold text-slate-900">{copy.exactLabel}</label>
        <input
          id="account-erasure-confirmation"
          type="text"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          value={confirmation}
          placeholder={phrase}
          onChange={(event) => onChange(event.target.value)}
          onKeyDown={preventEnter}
          className="mt-2 min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-slate-950 outline-none focus-visible:ring-2 focus-visible:ring-sky-600"
        />
        <div className="mt-7 flex flex-wrap justify-end gap-3">
          <button type="button" disabled={busy} onClick={onClose} className="inline-flex min-h-11 items-center rounded-full border border-slate-300 px-4 py-2 text-sm font-bold text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600 disabled:opacity-60">{copy.finalCancel}</button>
          <button type="button" disabled={busy || confirmation !== phrase} onClick={onSubmit} className="inline-flex min-h-11 items-center rounded-full bg-rose-700 px-4 py-2 text-sm font-bold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-700 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60">{busy ? copy.submitting : copy.finalSubmit}</button>
        </div>
      </div>
    </CmmDialog>
  );
}

export function AccountErasureFlow({ locale }: { locale: Locale }) {
  const copy = COPY[locale];
  const [infoOpen, setInfoOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const [confirmation, setConfirmation] = useState("");
  const [requestResult, setRequestResult] = useState<RequestResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const inFlight = useRef(false);

  const confirmWithReverification = useReverification(async () => {
    const activeChallenge = challenge;
    if (!activeChallenge) throw new Error("Account erasure confirmation expired.");
    return await postJson<RequestResult>("/api/account/deletion-request/confirm", {
      confirmation: exactPhrase(locale),
      token: activeChallenge.token,
    });
  });

  async function prepare() {
    setBusy(true);
    setMessage(null);
    try {
      const prepared = await postJson<Challenge & { operation: string }>("/api/account/deletion-request/prepare", { operation: OPERATION });
      if (prepared.operation !== OPERATION || Date.parse(prepared.expiresAt) <= Date.now()) throw new Error("Account erasure confirmation expired.");
      setChallenge({ token: prepared.token, expiresAt: prepared.expiresAt });
      setConfirmation("");
      setInfoOpen(false);
      setConfirmOpen(true);
    } catch {
      setMessage(copy.unavailable);
    } finally {
      setBusy(false);
    }
  }

  async function cancelChallenge() {
    const activeChallenge = challenge;
    setConfirmOpen(false);
    setConfirmation("");
    setChallenge(null);
    if (!activeChallenge) return;
    try {
      const result = await postJson<{ cancelled: boolean; requestId: string | null; deletionProcessed: false }>(
        "/api/account/deletion-request/cancel",
        { token: activeChallenge.token },
      );
      if (result.cancelled && result.requestId) {
        setRequestResult(null);
        setMessage(copy.canceled);
      }
    } catch {
      // The unconsumed challenge expires server-side; closing the dialog does not submit a request.
    }
  }

  async function submit() {
    if (busy || inFlight.current || confirmation !== exactPhrase(locale)) return;
    inFlight.current = true;
    setBusy(true);
    setMessage(null);
    try {
      const result = await confirmWithReverification();
      if (!result) return;
      setRequestResult(result);
      setChallenge(challenge);
      setConfirmOpen(false);
      setConfirmation("");
      const notificationMessage = result.notificationStatus === "sent"
        ? copy.notificationSent
        : result.notificationStatus === "failed" ? copy.notificationFailed : copy.notificationNotRetried;
      setMessage(`${copy.requestPrefix}: ${result.requestId}. ${notificationMessage} ${copy.neverDeleted}`);
    } catch {
      setMessage(copy.confirmUnavailable);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  async function cancelRecordedRequest() {
    if (!challenge || !requestResult || busy || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      const result = await postJson<{ cancelled: boolean; requestId: string | null; deletionProcessed: false }>(
        "/api/account/deletion-request/cancel",
        { token: challenge.token },
      );
      if (result.cancelled) {
        setRequestResult(null);
        setChallenge(null);
        setMessage(copy.canceled);
      }
    } catch {
      setMessage(copy.cancelUnavailable);
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4">
      <p className="font-bold text-slate-900">{copy.open}</p>
      <p className="mt-1 text-sm text-slate-700">{copy.summary}</p>
      <button
        type="button"
        disabled={busy || Boolean(requestResult)}
        onClick={() => setInfoOpen(true)}
        className="mt-3 inline-flex min-h-11 items-center rounded-full bg-rose-600 px-4 py-2 text-sm font-bold text-white hover:bg-rose-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-700 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {copy.open}
      </button>
      {message ? <p className="mt-3 text-sm text-slate-800" role="status" aria-live="polite">{message}</p> : null}
      {requestResult ? <button type="button" disabled={busy} onClick={() => void cancelRecordedRequest()} className="mt-3 inline-flex min-h-11 items-center rounded-full border border-rose-700 px-4 py-2 text-sm font-bold text-rose-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-700 focus-visible:ring-offset-2 disabled:opacity-60">{busy ? copy.canceling : copy.cancelRequest}</button> : null}

      <InformationSurface
        copy={copy}
        open={infoOpen}
        busy={busy}
        onClose={() => setInfoOpen(false)}
        onContinue={() => void prepare()}
      />
      <ConfirmationSurface
        copy={copy}
        locale={locale}
        open={confirmOpen}
        busy={busy}
        confirmation={confirmation}
        onChange={setConfirmation}
        onClose={() => void cancelChallenge()}
        onSubmit={() => void submit()}
      />
    </div>
  );
}
