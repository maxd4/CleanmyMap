"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";
import { X } from "lucide-react";
import { CmmDialog } from "@/components/ui/cmm-dialog";
import { readAppErrorResponse } from "@/lib/errors/app-errors";
import type { ShareDestination } from "@/lib/chat/action-sharing";
import type { PublicActionShareKind } from "@/lib/chat/action-sharing";
import { getSupportedChatTerritoryOptions } from "@/lib/chat/channels";
import type { ChatUser } from "./chat-types";
import { ChatAvatar } from "./chat-avatar";
import { ChatActionReferenceCard } from "./ui/chat-action-reference-card";

type ShareStep = "choose" | "preview" | "done";

function ShareChooseStep({ shareKind, visibleDestinations, selectedDestinationId, setSelectedDestinationId, setSelectedTerritoryZone, selectedDestination, selectedTerritoryZone, recipientQuery, setRecipientQuery, setRecipientLoading, recipientLoading, isRecipientSearchActive, recipientSuggestions, setFirstContactRecipient, setRecipientSuggestions, onPreview }: { shareKind: PublicActionShareKind; visibleDestinations: ShareDestination[]; selectedDestinationId: string | null; setSelectedDestinationId: (id: string) => void; setSelectedTerritoryZone: (zone: string) => void; selectedDestination: ShareDestination | null; selectedTerritoryZone: string; recipientQuery: string; setRecipientQuery: (query: string) => void; setRecipientLoading: (loading: boolean) => void; recipientLoading: boolean; isRecipientSearchActive: boolean; recipientSuggestions: ChatUser[]; setFirstContactRecipient: (recipient: ChatUser) => void; setRecipientSuggestions: (users: ChatUser[]) => void; onPreview: () => void }) {
  return <div className="mt-5 space-y-4"><p className="text-sm text-slate-600">{shareKind === "result" ? "Partagez ce résultat dans un espace d’échange." : "Partagez cette invitation dans un espace d’échange."}</p><div className="space-y-2">{visibleDestinations.map((destination) => <label htmlFor={`share-destination-${destination.id}`} key={destination.id} className="flex cursor-pointer items-center gap-3 rounded-xl border border-slate-200 p-3 hover:border-pink-300"><input id={`share-destination-${destination.id}`} aria-label={destination.label} type="radio" name="share-destination" value={destination.id} checked={selectedDestinationId === destination.id} onChange={() => { setSelectedDestinationId(destination.id); if (destination.channelType === "territory") setSelectedTerritoryZone(destination.zoneName ?? ""); }} /><span className="min-w-0"><span className="block text-sm font-bold text-slate-800">{destination.label}</span><span className="block text-xs text-slate-500">{destination.description}</span></span></label>)}</div>{selectedDestination?.channelType === "territory" ? <label className="block space-y-1.5 rounded-xl border border-pink-100 bg-pink-50 p-3"><span className="block text-xs font-bold text-slate-700">Territoire consulté</span><select value={selectedTerritoryZone} onChange={(event) => setSelectedTerritoryZone(event.target.value)} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm text-slate-800 outline-none focus:border-pink-400 focus:ring-2 focus:ring-pink-200"><option value="">Choisir une zone</option>{getSupportedChatTerritoryOptions().map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select><span className="block cmm-text-caption text-slate-500">Ce choix ponctuel ne modifie pas votre profil.</span></label> : null}<div className="space-y-2 rounded-xl border border-dashed border-slate-200 p-3"><p className="text-xs font-bold text-slate-700">Nouveau contact</p><p className="text-xs text-slate-500">Recherchez explicitement un membre. Une demande sera envoyée sans révéler d’information privée avant son acceptation.</p><input value={recipientQuery} onChange={(event) => { const nextQuery = event.target.value; setRecipientQuery(nextQuery); setRecipientLoading(nextQuery.trim().length >= 2); if (nextQuery.trim().length < 2) setRecipientSuggestions([]); }} placeholder="Rechercher un membre" className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm text-slate-800 outline-none focus:border-pink-400 focus:ring-2 focus:ring-pink-200" aria-label="Rechercher un membre pour un premier contact" />{recipientLoading && isRecipientSearchActive ? <p className="text-xs text-slate-500" role="status">Recherche…</p> : null}{isRecipientSearchActive && recipientSuggestions.length > 0 ? <div className="space-y-1">{recipientSuggestions.map((candidate) => <button key={candidate.id} type="button" onClick={() => { setFirstContactRecipient(candidate); setSelectedDestinationId(`dm:${candidate.id}`); setRecipientSuggestions([]); setRecipientQuery(""); }} className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left hover:bg-slate-50"><ChatAvatar src={candidate.avatar_url} name={candidate.display_name} size="sm" tone="light" /><span className="text-sm font-semibold text-slate-800">{candidate.display_name}</span></button>)}</div> : null}</div><div className="flex justify-end"><button type="button" disabled={!selectedDestination || (selectedDestination.channelType === "territory" && !selectedTerritoryZone)} onClick={onPreview} className="rounded-full bg-pink-600 px-4 py-2 cmm-text-small font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pink-400 disabled:cursor-not-allowed disabled:opacity-50">Prévisualiser</button></div></div>;
}

function SharePreviewStep({ actionId, selectedDestination, message, setMessage, sending, onBack, onConfirm }: { actionId: string; selectedDestination: ShareDestination | null; message: string; setMessage: (value: string) => void; sending: boolean; onBack: () => void; onConfirm: () => void }) {
  return <div className="mt-5 space-y-4"><p className="text-sm text-slate-600">Aperçu vers <strong>{selectedDestination?.label}</strong>. La carte sera résolue depuis l’action courante.</p><textarea value={message} onChange={(event) => setMessage(event.target.value)} rows={3} maxLength={2000} className="w-full rounded-xl border border-slate-200 p-3 text-sm text-slate-800 outline-none focus:border-pink-400 focus:ring-2 focus:ring-pink-200" aria-label="Message accompagnant le partage" /><ChatActionReferenceCard actionId={actionId} tone="light" /><div className="flex flex-wrap justify-between gap-2"><button type="button" onClick={onBack} className="rounded-full border border-slate-200 px-4 py-2 cmm-text-small font-semibold text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pink-400">Retour</button><button type="button" disabled={sending || !selectedDestination} onClick={onConfirm} className="rounded-full bg-pink-600 px-4 py-2 cmm-text-small font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pink-400 disabled:cursor-wait disabled:opacity-50">{sending ? "Envoi…" : "Confirmer le partage"}</button></div></div>;
}

function ShareDialogHeader({ shareKind, onClose, closeButtonRef }: { shareKind: PublicActionShareKind; onClose: () => void; closeButtonRef: RefObject<HTMLButtonElement | null> }) {
  return <div className="flex items-start justify-between gap-4"><div><p className="cmm-text-caption font-semibold text-pink-700">Messagerie</p><h2 id="share-action-title" className="mt-1 text-xl font-black text-slate-900">{shareKind === "result" ? "Partager un résultat" : "Partager une invitation"}</h2></div><button ref={closeButtonRef} type="button" onClick={onClose} aria-label="Fermer la fenêtre" className="rounded-full p-2 text-slate-500 hover:bg-slate-100"><X size={18} /></button></div>;
}

function ShareDoneStep({ requestPending, shareKind, destinationLabel, onClose }: { requestPending: boolean; shareKind: PublicActionShareKind; destinationLabel?: string; onClose: () => void }) {
  return <div className="mt-5 space-y-4"><p className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">{requestPending ? `Demande envoyée à ${destinationLabel}. Le partage sera disponible après acceptation.` : `Le ${shareKind === "result" ? "résultat" : "partage"} a été envoyé dans ${destinationLabel}.`}</p><div className="flex justify-end"><button type="button" onClick={onClose} className="rounded-full bg-pink-600 px-4 py-2 cmm-text-small font-semibold text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pink-400">Fermer</button></div></div>;
}

function useShareConfirmation({ actionId, selectedDestination, selectedTerritoryZone, message, setSending, setError, setStep, setRequestPending, setMessage }: { actionId: string; selectedDestination: ShareDestination | null; selectedTerritoryZone: string; message: string; setSending: (value: boolean) => void; setError: (value: string | null) => void; setStep: (value: ShareStep) => void; setRequestPending: (value: boolean) => void; setMessage: (value: string) => void }) {
  return async function confirmShare() {
    if (!selectedDestination) return;
    setSending(true);
    setError(null);
    try {
      const response = await fetch("/api/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ channelType: selectedDestination.channelType, actionId, content: message.trim() || "Je vous partage cette action future publiée.", messageKind: "message", recipientId: selectedDestination.recipientId, zoneName: selectedDestination.channelType === "territory" ? selectedTerritoryZone || undefined : undefined }) });
      if (!response.ok) throw await readAppErrorResponse(response, "Le partage n’a pas pu être envoyé.");
      const body = (await response.json().catch(() => ({}))) as { status?: string };
      setStep("done");
      if (body.status === "request_pending") {
        setRequestPending(true);
        setMessage("Demande envoyée. Le partage sera disponible après acceptation.");
      }
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : "Le partage n’a pas pu être envoyé.");
    } finally {
      setSending(false);
    }
  };
}

function useShareDestinations(
  actionId: string,
  setters: {
    setDestinations: React.Dispatch<React.SetStateAction<ShareDestination[]>>;
    setSelectedDestinationId: React.Dispatch<React.SetStateAction<string | null>>;
    setSelectedTerritoryZone: React.Dispatch<React.SetStateAction<string>>;
    setShareKind: React.Dispatch<React.SetStateAction<PublicActionShareKind>>;
    setMessage: React.Dispatch<React.SetStateAction<string>>;
    setError: React.Dispatch<React.SetStateAction<string | null>>;
    setLoading: React.Dispatch<React.SetStateAction<boolean>>;
  },
): void {
  useEffect(() => {
    let active = true;
    void fetch(`/api/chat/share-destinations?actionId=${encodeURIComponent(actionId)}`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw await readAppErrorResponse(response, "Les destinations de partage sont indisponibles.");
        return (await response.json()) as { destinations?: ShareDestination[]; shareKind?: PublicActionShareKind };
      })
      .then((body) => {
        if (!active) return;
        const destinations = body.destinations ?? [];
        const shareKind = body.shareKind ?? "invitation";
        setters.setDestinations(destinations);
        setters.setSelectedDestinationId(destinations[0]?.id ?? null);
        setters.setSelectedTerritoryZone(destinations.find((item) => item.channelType === "territory")?.zoneName ?? "");
        setters.setShareKind(shareKind);
        setters.setMessage(shareKind === "result" ? "Je vous partage le résultat public de cette action." : "Je vous partage cette action future publiée.");
        setters.setError(null);
      })
      .catch((reason: unknown) => { if (active) setters.setError(reason instanceof Error ? reason.message : "Destinations indisponibles."); })
      .finally(() => { if (active) setters.setLoading(false); });
    return () => { active = false; };
  }, [actionId, setters]);
}

export function ChatActionShareDialog({
  actionId,
  onClose,
}: {
  actionId: string;
  onClose: () => void;
}) {
  const [step, setStep] = useState<ShareStep>("choose");
  const [destinations, setDestinations] = useState<ShareDestination[]>([]);
  const [selectedDestinationId, setSelectedDestinationId] = useState<string | null>(null);
  const [selectedTerritoryZone, setSelectedTerritoryZone] = useState("");
  const [message, setMessage] = useState("Je vous partage cette action future publiée.");
  const [shareKind, setShareKind] = useState<PublicActionShareKind>("invitation");
  const [recipientQuery, setRecipientQuery] = useState("");
  const [recipientSuggestions, setRecipientSuggestions] = useState<ChatUser[]>([]);
  const [recipientLoading, setRecipientLoading] = useState(false);
  const [firstContactRecipient, setFirstContactRecipient] = useState<ChatUser | null>(null);
  const [requestPending, setRequestPending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  const shareDestinationSetters = useMemo(() => ({ setDestinations, setSelectedDestinationId, setSelectedTerritoryZone, setShareKind, setMessage, setError, setLoading }), [setDestinations, setSelectedDestinationId, setSelectedTerritoryZone, setShareKind, setMessage, setError, setLoading]); useShareDestinations(actionId, shareDestinationSetters);

  useEffect(() => {
    const query = recipientQuery.trim();
    if (query.length < 2) {
      return;
    }

    let active = true;
    void fetch(`/api/chat/users?q=${encodeURIComponent(query)}`, { cache: "no-store" })
      .then(async (response) => {
        if (!response.ok) throw new Error("Recherche de membre indisponible.");
        return (await response.json()) as { users?: ChatUser[] };
      })
      .then((body) => {
        if (active) setRecipientSuggestions(body.users ?? []);
      })
      .catch(() => {
        if (active) setRecipientSuggestions([]);
      })
      .finally(() => {
        if (active) setRecipientLoading(false);
      });

    return () => {
      active = false;
    };
  }, [recipientQuery]);

  const visibleDestinations = useMemo(() => {
    const nextDestinations = [...destinations];
    if (
      firstContactRecipient &&
      !destinations.some((item) => item.id === `dm:${firstContactRecipient.id}`)
    ) {
      nextDestinations.push({
        id: `dm:${firstContactRecipient.id}`,
        channelType: "dm" as const,
        recipientId: firstContactRecipient.id,
        label: firstContactRecipient.display_name,
        description: "Demande de premier contact",
      });
    }
    if (!nextDestinations.some((item) => item.channelType === "territory")) {
      nextDestinations.push({
        id: "territory:manual",
        channelType: "territory",
        label: "Choisir un territoire",
        description: "Accès ponctuel à une zone valide, sans modifier le profil",
      });
    }
    return nextDestinations;
  }, [destinations, firstContactRecipient]);
  const isRecipientSearchActive = recipientQuery.trim().length >= 2;

  const selectedDestination = visibleDestinations.find((item) => item.id === selectedDestinationId) ?? null;

  const confirmShare = useShareConfirmation({ actionId, selectedDestination, selectedTerritoryZone, message, setSending, setError, setStep, setRequestPending, setMessage });

  return (
    <CmmDialog
      open
      onClose={onClose}
      ariaLabelledBy="share-action-title"
      initialFocusRef={closeButtonRef}
      size="lg"
      className="z-50 bg-slate-950/45 p-4"
      panelClassName="max-h-[90vh] rounded-[1.75rem] border border-pink-100 bg-white p-5 shadow-2xl"
    >
        <ShareDialogHeader shareKind={shareKind} onClose={onClose} closeButtonRef={closeButtonRef} />

        {step === "choose" ? <><>{loading ? <p className="mt-5 text-sm text-slate-500" role="status">Recherche des conversations autorisées…</p> : null}{!loading && destinations.length === 0 ? <p className="mt-5 rounded-xl border border-dashed border-slate-200 p-3 text-sm text-slate-600">Aucune conversation disponible pour ce partage.</p> : null}</><ShareChooseStep shareKind={shareKind} visibleDestinations={visibleDestinations} selectedDestinationId={selectedDestinationId} setSelectedDestinationId={setSelectedDestinationId} setSelectedTerritoryZone={setSelectedTerritoryZone} selectedDestination={selectedDestination} selectedTerritoryZone={selectedTerritoryZone} recipientQuery={recipientQuery} setRecipientQuery={setRecipientQuery} setRecipientLoading={setRecipientLoading} recipientLoading={recipientLoading} isRecipientSearchActive={isRecipientSearchActive} recipientSuggestions={recipientSuggestions} setFirstContactRecipient={setFirstContactRecipient} setRecipientSuggestions={setRecipientSuggestions} onPreview={() => setStep("preview")} /></> : null}

        {step === "preview" ? <SharePreviewStep actionId={actionId} selectedDestination={selectedDestination} message={message} setMessage={setMessage} sending={sending} onBack={() => setStep("choose")} onConfirm={() => { void /* fire-and-forget -- UI event boundary delegates to the existing stateful action. */ confirmShare(); }} /> : null}

        {step === "done" ? <ShareDoneStep requestPending={requestPending} shareKind={shareKind} destinationLabel={selectedDestination?.label} onClose={onClose} /> : null}
        {error ? <p className="mt-4 text-sm font-semibold text-rose-700" role="alert">{error}</p> : null}
    </CmmDialog>
  );
}
