import Link from "next/link";
import { CalendarDays, CheckCircle2, ChevronRight, Leaf, MapPin, ShieldCheck, Sparkles, UserRound, X } from "lucide-react";
import type { ReactNode } from "react";
import type { ActionParticipationReviewItem, JoinableActionItem } from "@/lib/actions/participation/group-participation";
import { usesRegistrationStore } from "@/lib/actions/participation/action-phase";
import { CmmButton } from "@/components/ui/cmm-button";
import { ParticipantVisibilityConsentControl } from "@/components/actions/participant-visibility-consent-control";
import { ParticipationStructureChoice } from "@/components/actions/participation-structure-choice";
import { formatCount, formatDate } from "./rejoindre-un-formulaire-section.format";
import { ActionThumbnail } from "./rejoindre-un-formulaire-section.illustrations";
import { ActionCardActions } from "./rejoindre-un-formulaire-section.card-actions";
import { ActionPracticalInformation } from "./rejoindre-un-formulaire-section.practical-info";
import { getActionDisplayStatus, getCardDisplayStatus, getLifecycleLabel, getParticipationStatusLabel, getRegistrationStatusLabel, getStatusDotTone, type ActionCardStatus } from "./rejoindre-un-formulaire-section.status";
import { buildCommunityEventHref } from "@/lib/community/event-links";
import { ActionBuddyPanel } from "../action-buddy-panel";
import { ActionAccessibilitySupportPanel } from "../action-accessibility-support-panel";
import { ActionRidesPanel } from "../action-rides-panel";
import { ActionEquipmentNeedsPanel } from "@/components/actions/action-equipment-needs-panel";

export function PillBadge({
  tone,
  children,
}: {
  tone: "emerald" | "amber" | "slate";
  children: ReactNode;
}) {
  const toneClasses = {
    emerald: "border-emerald-200 bg-emerald-50 text-emerald-800",
    amber: "border-amber-200 bg-amber-50 text-amber-800",
    slate: "border-slate-200 bg-slate-50 text-slate-700",
  }[tone];

  return (
    <span className={`inline-flex min-h-8 items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold tracking-normal ${toneClasses}`}>
      {children}
    </span>
  );
}
export function FilterField({
  label,
  icon,
  children,
  className = "",
}: {
  label: string;
  icon: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label
      className={`flex min-h-[56px] flex-col justify-between rounded-[1rem] border border-slate-200 bg-white px-3.5 py-2.5 shadow-[0_12px_22px_-20px_rgba(15,23,42,0.18)] ${className}`}
    >
      <span className="flex items-center gap-2 text-xs font-semibold tracking-normal text-slate-600">
        {icon}
        {label}
      </span>
      {children}
    </label>
  );
}

export function ShortcutsCard() {
  return (
    <div className="rounded-[1.25rem] border border-slate-200 bg-white p-4 shadow-[0_18px_36px_-30px_rgba(15,23,42,0.18)]">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-base font-black tracking-tight text-emerald-900">Raccourcis</h3>
      </div>
      <div className="divide-y divide-slate-100 overflow-hidden rounded-[1.1rem] border border-slate-100">
        {[
          { href: "#mon-suivi", label: "Mon suivi", icon: <UserRound size={18} /> },
          { href: "/actions/new", label: "Devenir organisateur", icon: <Sparkles size={18} /> },
        ].map((shortcut) => (
          <Link
            key={shortcut.label}
            href={shortcut.href}
            className="flex min-h-14 items-center justify-between gap-3 bg-white px-4 py-3 transition-colors motion-reduce:transition-none hover:bg-emerald-50/60"
          >
            <span className="flex items-center gap-3 text-sm font-medium text-slate-700">
              <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-emerald-100 bg-emerald-50 text-emerald-700">
                {shortcut.icon}
              </span>
              {shortcut.label}
            </span>
            <ChevronRight size={16} className="text-emerald-700" />
          </Link>
        ))}
      </div>
    </div>
  );
}

export function HelpCard() {
  return (
    <div className="relative overflow-hidden rounded-[1.25rem] border border-emerald-100 bg-[linear-gradient(135deg,#f7fbf4_0%,#eef7e5_100%)] p-4 shadow-[0_18px_36px_-30px_rgba(15,23,42,0.18)]">
      <div className="absolute -right-10 bottom-0 h-32 w-32 rounded-full bg-emerald-200/30 blur-3xl" />
      <div className="relative flex items-end justify-between gap-4">
        <div className="space-y-2">
          <h3 className="text-base font-black tracking-tight text-emerald-900">Besoin d’aide ?</h3>
          <p className="max-w-xs text-sm leading-relaxed text-slate-700">
            Consultez notre FAQ ou contactez-nous.
          </p>
          <CmmButton href="/sections/feedback" tone="secondary" variant="pill" size="sm" className="mt-2">
            Centre d&apos;aide
          </CmmButton>
        </div>
        <div className="relative h-24 w-24 shrink-0">
          <div className="absolute bottom-1 right-1 h-14 w-14 rounded-full bg-emerald-200/70" />
          <Leaf size={38} className="absolute right-2 top-1 text-emerald-700" />
          <div className="absolute bottom-2 left-0 h-12 w-16 rounded-[999px] border-2 border-emerald-300/70 bg-white/70" />
          <div className="absolute bottom-1 left-7 h-8 w-8 rotate-[-18deg] rounded-full border-2 border-emerald-400/70 bg-emerald-50" />
        </div>
      </div>
    </div>
  );
}


function ActionCardStatusBadge({ cardStatus, statusLabel }: { cardStatus: ActionCardStatus; statusLabel: string }) {
  const tone = cardStatus === "pending" ? "amber" : cardStatus === "closed" || cardStatus === "cancelled" ? "slate" : "emerald";
  return <PillBadge tone={tone}><span className={`h-2 w-2 rounded-full ${getStatusDotTone(cardStatus)}`} />{statusLabel}</PillBadge>;
}

function ActionCardParticipationBadges({ item, fr, usesRegistration, isPreAction, status, requestCountLabel }: { item: JoinableActionItem; fr: boolean; usesRegistration: boolean; isPreAction: boolean; status: ReturnType<typeof getActionDisplayStatus>; requestCountLabel: string }) {
  const participationLabel = usesRegistration ? fr ? "Inscriptions confirmées" : "Confirmed registrations" : fr ? "Participations confirmées" : "Confirmed participations";
  const lifecycleNote = isPreAction ? status === "closed" ? fr ? "Action future fermée" : "Future action closed" : fr ? "Ouvert aux bénévoles" : "Open to volunteers" : fr ? "Déclaration complète" : "Complete declaration";
  return <div className="flex flex-wrap gap-2"><span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700">{formatCount(item.participantsCount)}/{item.volunteers_count === null ? (fr ? "non renseigné" : "not provided") : formatCount(item.volunteers_count)} {participationLabel}</span><span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700">{requestCountLabel}</span><span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700">{lifecycleNote}</span></div>;
}

function ActionCardDetails({
  item,
  fr,
  status,
  usesRegistration,
  isPreAction,
  cardStatus,
  statusLabel,
  lifecycleLabel,
  requestCountLabel,
}: {
  item: JoinableActionItem;
  fr: boolean;
  status: ReturnType<typeof getActionDisplayStatus>;
  usesRegistration: boolean;
  isPreAction: boolean;
  cardStatus: ActionCardStatus;
  statusLabel: string;
  lifecycleLabel: string;
  requestCountLabel: string;
}) {
  return (
    <div className="min-w-0 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h3 className="text-xl font-black text-emerald-950">
            {item.actionTitle?.trim() || item.location_label}
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <PillBadge tone={usesRegistration ? "amber" : "emerald"}>
              {lifecycleLabel}
            </PillBadge>
            <p className="flex items-center gap-2 text-sm text-slate-600">
              <MapPin size={14} className="text-slate-400" />
              {item.location_label}
            </p>
          </div>
        </div>
        <ActionCardStatusBadge cardStatus={cardStatus} statusLabel={statusLabel} />
      </div>

      <div className="space-y-1 text-sm text-slate-600">
        {item.status === "cancelled" ? (
          <p className="font-semibold text-slate-700">
            {fr ? "Cette action a été annulée." : "This action was cancelled."}
          </p>
        ) : null}
        <p className="flex items-center gap-2">
          <CalendarDays size={14} className="text-slate-400" />
          {fr ? formatDate(item.action_date, "fr") : formatDate(item.action_date, "en")}
          <span className="text-slate-300">•</span>
          {item.duration_minutes > 0 ? `${formatCount(item.duration_minutes)} min` : "—"}
        </p>
      </div>

      <ActionCardParticipationBadges item={item} fr={fr} usesRegistration={usesRegistration} isPreAction={isPreAction} status={status} requestCountLabel={requestCountLabel} />
    </div>
  );
}

function getActionCardViewModel(item: JoinableActionItem, fr: boolean) {
  const status = getActionDisplayStatus(item);
  const usesRegistration = usesRegistrationStore(item.actionPhase);
  const isPreAction = item.actionPhase === "pre_action";
  const cardStatus = getCardDisplayStatus(item);
  const isPendingInvitation = item.participationStatus === "pending" && item.participationSource === "manual_add";
  return {
    status,
    usesRegistration,
    isPreAction,
    cardStatus,
    isPendingInvitation,
    statusLabel: usesRegistration ? getRegistrationStatusLabel(cardStatus, fr, item.participationSource ?? undefined) : getParticipationStatusLabel(cardStatus, fr),
    lifecycleLabel: getLifecycleLabel(item.actionPhase, fr),
    footerLabel: isPreAction ? fr ? "Action future visible" : "Visible future action" : fr ? "Déclaration complète" : "Complete declaration",
    requestCountLabel: `${formatCount(item.pendingRequestsCount)} ${fr ? "demandes" : "requests"}`,
  };
}

export function ActionCard({
  item,
  index,
  fr,
  authenticated,
  isFocused = false,
  joining,
  leaving,
  onRequestJoin,
  onRequestLeave,
  onShareAction,
}: {
  item: JoinableActionItem;
  index: number;
  fr: boolean;
  authenticated: boolean;
  isFocused?: boolean;
  joining: boolean;
  leaving: boolean;
  onRequestJoin: (actionId: string) => void;
  onRequestLeave: (actionId: string) => void;
  onShareAction?: (actionId: string) => void;
}) {
  const { status, usesRegistration, isPreAction, cardStatus, isPendingInvitation, statusLabel, lifecycleLabel, footerLabel, requestCountLabel } = getActionCardViewModel(item, fr);

  return (
    <article
      id={`join-action-${item.id}`}
      tabIndex={isFocused ? -1 : undefined}
      aria-describedby={isFocused ? `join-action-${item.id}-target` : undefined}
      className={`rounded-2xl border bg-white p-4 shadow-[0_20px_50px_-38px_rgba(15,23,42,0.35)] transition motion-reduce:transition-none motion-reduce:hover:transform-none hover:-translate-y-0.5 hover:shadow-[0_24px_56px_-34px_rgba(15,23,42,0.38)] ${isFocused ? "border-emerald-500 bg-emerald-50/30 ring-2 ring-emerald-300/80 ring-offset-2" : "border-slate-200"}`}
    >
      {isFocused ? (
        <p id={`join-action-${item.id}-target`} className="mb-3 inline-flex rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-900">
          {fr ? "Action ciblée par le lien" : "Action targeted by this link"}
        </p>
      ) : null}
      <div className="grid gap-4 md:grid-cols-[minmax(150px,180px)_minmax(0,1fr)_minmax(180px,auto)] md:items-stretch">
        <ActionThumbnail item={item} index={index} />

        <ActionCardDetails
          item={item}
          fr={fr}
          status={status}
          usesRegistration={usesRegistration}
          isPreAction={isPreAction}
          cardStatus={cardStatus}
          statusLabel={statusLabel}
          lifecycleLabel={lifecycleLabel}
          requestCountLabel={requestCountLabel}
        />

        <ActionCardActions
          item={item}
          status={status}
          fr={fr}
          authenticated={authenticated}
          isPreAction={isPreAction}
          isPendingInvitation={isPendingInvitation}
          joining={joining}
          leaving={leaving}
          onRequestJoin={onRequestJoin}
          onRequestLeave={onRequestLeave}
          onShareAction={onShareAction}
        />
      </div>
      <ActionCardAdditionalSections item={item} fr={fr} authenticated={authenticated} isPreAction={isPreAction} footerLabel={footerLabel} />
    </article>
  );
}

function ActionCardAdditionalSections({ item, fr, authenticated, isPreAction, footerLabel }: {
  item: JoinableActionItem; fr: boolean; authenticated: boolean; isPreAction: boolean; footerLabel: string;
}) {
  const confirmed = item.participationStatus === "confirmed";
  const showParticipantControls = authenticated && isPreAction && item.joined && !item.awaitingApproval;
  const showPostActionChoice = authenticated && item.actionPhase === "post_action_complete" && confirmed;
  return <>
    <ActionPracticalInformation info={item.practicalInfo} fr={fr} />
    {authenticated && item.practicalInfo.equipmentNeeds?.length ? <ActionEquipmentNeedsPanel actionId={item.id} authenticated fr={fr} /> : null}
    {isPreAction ? <ActionAccessibilitySupportPanel actionId={item.id} isRegistrationConfirmed={confirmed} fr={fr} /> : null}
    {showParticipantControls ? <>
      {confirmed ? <ParticipantVisibilityConsentControl actionId={item.id} fr={fr} /> : null}
      <ActionBuddyPanel actionId={item.id} fr={fr} hasConfirmedFinalParticipation={item.hasConfirmedFinalParticipation} />
      {confirmed ? <ActionRidesPanel actionId={item.id} fr={fr} /> : null}
    </> : null}
    {showPostActionChoice ? <ParticipationStructureChoice actionId={item.id} fr={fr} /> : null}
    <ActionCardFooter item={item} fr={fr} footerLabel={footerLabel} />
  </>;
}

function ActionCardFooter({ item, fr, footerLabel }: { item: JoinableActionItem; fr: boolean; footerLabel: string }) {
  return <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-4 text-xs text-slate-500">
    <span className="flex flex-wrap items-center gap-2">{footerLabel}{item.eventRef ? <Link href={buildCommunityEventHref(item.eventRef, "future")} className="font-semibold text-emerald-800 underline underline-offset-2">{fr ? "Voir l’événement communautaire" : "View community event"}</Link> : null}</span>
    <span className="inline-flex items-center gap-1.5"><ShieldCheck size={12} className="text-emerald-700" />{fr ? "Inscription sécurisée" : "Protected registration"}</span>
  </div>;
}

export function QueueRow({
  request,
  fr,
  queueCanReview,
  reviewingQueueId,
  onReviewQueueRequest,
  displayMode,
}: {
  request: ActionParticipationReviewItem;
  fr: boolean;
  queueCanReview: boolean;
  reviewingQueueId: string | null;
  onReviewQueueRequest: (requestId: string, decision: "accept" | "reject") => void;
  displayMode: "pending" | "confirmed";
}) {
  const initials = request.displayName
    .split(" ")
    .map((part) => part.slice(0, 1))
    .join("")
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="grid gap-3 border-b border-slate-100 px-4 py-3 last:border-b-0 md:grid-cols-[minmax(0,1.6fr)_minmax(0,1.1fr)_auto_auto] md:items-center">
      <div className="min-w-0">
        <p className="break-words text-sm font-semibold text-slate-900">
          {request.displayName}
        </p>
        <p className="text-xs text-slate-500">
          {request.handle ? `@${request.handle}` : fr ? "Compte public absent" : "No public handle"}
        </p>
        {request.wasRegisteredBeforeAction ? (
          <p className="mt-1 text-xs font-medium text-sky-700">
            {fr ? "Cette personne était inscrite avant l’action." : "This person was registered before the action."}
          </p>
        ) : null}
      </div>
      <div className="flex items-center gap-3">
        <div className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-100 text-xs font-black text-emerald-700">
          {initials || "?"}
        </div>
        <div className="min-w-0">
          <p className="text-sm font-medium text-slate-700">
            {fr ? "Demande reçue" : "Request received"}
          </p>
          <p className="text-xs text-slate-500">
            {fr ? formatDate(request.joinedAt.slice(0, 10), "fr") : formatDate(request.joinedAt.slice(0, 10), "en")}
          </p>
        </div>
      </div>
      <PillBadge tone={displayMode === "pending" ? "amber" : "emerald"}>
        {displayMode === "pending" ? (fr ? "En attente" : "Pending") : fr ? "Confirmé" : "Confirmed"}
      </PillBadge>
      {queueCanReview ? (
        <div className="flex items-center gap-2">
          {displayMode === "pending" && (
            <button
              type="button"
              aria-label={fr ? "Accepter la demande" : "Accept request"}
              disabled={reviewingQueueId === request.id}
              onClick={() => onReviewQueueRequest(request.id, "accept")}
              className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-emerald-200 bg-white text-emerald-700 transition-colors motion-reduce:transition-none hover:bg-emerald-50 disabled:opacity-50"
            >
              <CheckCircle2 size={16} />
            </button>
          )}
          <button
            type="button"
            aria-label={fr ? "Exclure le compte" : "Remove account"}
            disabled={reviewingQueueId === request.id}
            onClick={() => onReviewQueueRequest(request.id, "reject")}
              className="inline-flex h-11 w-11 items-center justify-center rounded-full border border-rose-200 bg-white text-rose-600 transition-colors motion-reduce:transition-none hover:bg-rose-50 disabled:opacity-50"
          >
            <X size={16} />
          </button>
        </div>
      ) : (
        <div className="hidden md:block text-sm text-slate-500">
          {fr ? "Lecture seule" : "Read only"}
        </div>
      )}
    </div>
  );
}
