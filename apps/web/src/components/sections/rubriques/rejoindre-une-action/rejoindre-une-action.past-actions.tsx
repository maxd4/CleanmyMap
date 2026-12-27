"use client";
import { InterstructureCooperation } from "@/components/actions/interstructure-cooperation";
import { PersonalCollectionBalance } from "@/components/actions/personal-collection-balance";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { CalendarDays, MapPin, Route, Users2 } from "lucide-react";
import type { ActionListItem } from "@/lib/actions/types";
import type { JoinableActionHistoryItem } from "@/lib/actions/participation/group-participation";
import { extractEventRefFromNotes } from "@/lib/actions/event-link";
import { buildCommunityEventHref } from "@/lib/community/event-links";
import { buildSignInRedirectHref } from "@/lib/auth/redirect-url";
import { CmmButton } from "@/components/ui/cmm-button";
import { ParticipantVisibilityConsentControl } from "@/components/actions/participant-visibility-consent-control";
import { ParticipationStructureChoice } from "@/components/actions/participation-structure-choice";
import { SpogomiContextLink } from "@/components/spogomi/spogomi-context-link";
import { formatBusinessDurationMinutes } from "@/lib/actions/time-contract";
import { buildJoinActionTabHref } from "@/lib/sections/join-action-routes";
import { formatCount, formatDate } from "./rejoindre-un-formulaire-section.format";
import { JoinCommunityEventsPanel } from "./rejoindre-une-action.community-events";
import {
  PublicActionContinuity,
  usePublicActionContinuity,
  type PublicActionContinuityState,
} from "./rejoindre-une-action.public-continuity";
import type { OpsDraft } from "../community/types";

function actionTitle(item: ActionListItem): string {
  return item.contract?.metadata.preparationData?.actionTitle?.trim() || item.location_label;
}

function finalParticipants(item: ActionListItem): number | null {
  const count = item.contract?.metadata.volunteerParticipation?.participantsCount;
  return typeof count === "number" && Number.isFinite(count) ? Math.max(0, Math.trunc(count)) : null;
}

type ClaimState = Pick<
  JoinableActionHistoryItem,
  "participationStatus" | "participationSource"
> & {
  personalImpactAttribution?: JoinableActionHistoryItem["personalImpactAttribution"];
};

type PersonalImpactAttribution = NonNullable<JoinableActionHistoryItem["personalImpactAttribution"]>;
type AttributionKind = PersonalImpactAttribution["wasteKind"];

function attributionKindLabel(kind: AttributionKind, fr: boolean): string {
  if (kind === "individual") return fr ? "Mesure individuelle" : "Individual measurement";
  if (kind === "quote_part") return fr ? "Quote-part calculée" : "Calculated share";
  return fr ? "Indisponible" : "Unavailable";
}

function formatAttributionValue(value: number | null, unit: string, fr: boolean): string {
  if (value === null || !Number.isFinite(value)) return fr ? "Indisponible" : "Unavailable";
  return `${value.toLocaleString(fr ? "fr-FR" : "en-US", { maximumFractionDigits: 2 })} ${unit}`;
}

function claimStatusLabel(state: ClaimState, fr: boolean): string {
  if (state.participationStatus === "confirmed") {
    return fr ? "Participation confirmée" : "Participation confirmed";
  }
  if (state.participationStatus === "pending") {
    return fr ? "Participation à confirmer" : "Participation awaiting confirmation";
  }
  return fr ? "Demande refusée" : "Request refused";
}

function PastActionCardFacts({ item, fr, participants, hasRoute }: { item: ActionListItem; fr: boolean; participants: number | null; hasRoute: boolean }) {
  return <div className="grid gap-2 text-sm text-slate-600"><p className="flex items-center gap-2"><CalendarDays size={14} className="text-slate-400" />{formatDate(item.action_date, fr ? "fr" : "en")}</p>{participants !== null ? <p className="flex items-center gap-2"><Users2 size={14} className="text-slate-400" />{formatCount(participants)} {fr ? "participants déclarés" : "reported participants"}</p> : null}{item.waste_kg !== null ? <p>{formatCount(item.waste_kg)} kg {fr ? "collectés" : "collected"}</p> : null}{item.cigarette_butts !== null ? <p>{formatCount(item.cigarette_butts)} {fr ? "mégots collectés" : "cigarette butts collected"}</p> : null}<p className="flex items-center gap-2"><Route size={14} className="text-slate-400" />{hasRoute ? (fr ? "Parcours final/opérationnel disponible" : "Final/operational route available") : (fr ? "Localisation seule" : "Location only")}</p><p className="text-sm font-semibold text-slate-700">{formatBusinessDurationMinutes(item.duration_minutes)} {fr ? "finales" : "final"}</p></div>;
}

function PastActionCardLinks({ item, fr, eventRef, onShareAction }: { item: ActionListItem; fr: boolean; eventRef: string | null; onShareAction?: (actionId: string) => void }) {
  return <>{eventRef ? <Link href={buildCommunityEventHref(eventRef, "past")} className="inline-flex text-xs font-semibold text-emerald-800 underline underline-offset-2">{fr ? "Voir l’événement communautaire" : "View community event"}</Link> : null}{onShareAction ? <CmmButton type="button" tone="secondary" variant="pill" size="sm" onClick={() => onShareAction(item.id)}>{fr ? "Partager le résultat" : "Share the result"}</CmmButton> : null}</>;
}

function PastActionCardSummary({
  item,
  fr,
  onShareAction,
}: {
  item: ActionListItem;
  fr: boolean;
  onShareAction?: (actionId: string) => void;
}) {
  const participants = finalParticipants(item);
  const hasRoute = Boolean(item.geometry_kind || item.contract?.geometry.coordinates.length);
  const eventRef = extractEventRefFromNotes(item.notes ?? item.contract?.metadata.notes);
  return (
    <>
      <div>
        <h3 className="text-lg font-black tracking-tight text-slate-950">{actionTitle(item)}</h3>
        <p className="mt-1 flex items-center gap-2 text-sm text-slate-600"><MapPin size={14} className="text-slate-400" />{item.location_label}</p>
      </div>
      <PastActionCardFacts item={item} fr={fr} participants={participants} hasRoute={hasRoute} />
      <p className="text-xs text-slate-500">{fr ? "Organisateur : " : "Organizer: "}{item.association_name || item.actor_name || "—"}</p>
      <PastActionCardLinks item={item} fr={fr} eventRef={eventRef} onShareAction={onShareAction} />
    </>
  );
}

function PersonalAttributionMetric({
  label,
  value,
  unit,
  kind,
  fr,
}: {
  label: string;
  value: number | null;
  unit: string;
  kind: AttributionKind;
  fr: boolean;
}) {
  return (
    <div className="flex items-start justify-between gap-3">
      <span>{label}</span>
      <span className="text-right">
        <span className="block font-bold">{formatAttributionValue(value, unit, fr)}</span>
        <span className="block text-xs font-medium text-emerald-800">{attributionKindLabel(kind, fr)}</span>
      </span>
    </div>
  );
}

function PastActionCardAttribution({ claimState, fr }: { claimState: ClaimState | null; fr: boolean }) {
  if (claimState?.participationStatus !== "confirmed") return null;
  const personalAttribution = claimState.personalImpactAttribution ?? null;
  const unavailableAttribution: PersonalImpactAttribution = {
    wasteKg: null,
    wasteKind: "unavailable",
    wasteEquivalentSecKg: null,
    wasteMohsValue: null,
    wasteMohsSource: null,
    cigaretteButts: null,
    cigaretteButtsKind: "unavailable",
    cigaretteButtsProvenance: null,
    wasteInconsistent: false,
    cigaretteButtsInconsistent: false,
    wasteMohsEligible: false,
    cigaretteButtsMohsEligible: false,
  };
  const attribution = personalAttribution ?? unavailableAttribution;
  return (
    <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-950">
      <p className="font-bold">{fr ? "Votre part des résultats" : "Your share of the results"}</p>
      <p className="mt-1">{fr ? "Chaque valeur reprend la projection canonique de votre participation confirmée. Une quote-part calculée n’est pas une mesure physique individuelle." : "Each value uses the canonical projection of your confirmed participation. A calculated share is not an individual physical measurement."}</p>
      <div className="mt-2 grid gap-1 font-semibold">
        <PersonalAttributionMetric label={fr ? "Déchets" : "Waste"} value={attribution.wasteKg} unit="kg" kind={attribution.wasteKind} fr={fr} />
        <PersonalAttributionMetric label={fr ? "Mégots" : "Cigarette butts"} value={attribution.cigaretteButts} unit={fr ? "mégots" : "cigarette butts"} kind={attribution.cigaretteButtsKind} fr={fr} />
      </div>
      <CmmButton href="/sections/gamification" tone="secondary" variant="pill" size="sm" className="mt-2 w-full justify-center text-xs">
        {fr ? "Voir ma progression actuelle" : "View my current progression"}
      </CmmButton>
    </div>
  );
}

function PastActionCardActions({
  item,
  fr,
  authenticated,
  claimState,
  claiming,
  claimError,
  onRequestClaim,
}: {
  item: ActionListItem;
  fr: boolean;
  authenticated: boolean;
  claimState: ClaimState | null;
  claiming: boolean;
  claimError?: string;
  onRequestClaim: (actionId: string, rosterEntryId?: string) => void;
}) {
  const [rosterEntryId, setRosterEntryId] = useState("");
  return (
    <div className="space-y-2 border-t border-slate-100 pt-3">
      {claimState ? <p className="text-sm font-bold text-emerald-800" role="status">{claimStatusLabel(claimState, fr)}</p> : authenticated ? <CmmButton type="button" tone="primary" variant="pill" className="w-full justify-center text-xs" loading={claiming} onClick={() => onRequestClaim(item.id)}>{fr ? "J’ai participé à cette action" : "I participated in this action"}</CmmButton> : <CmmButton href={buildSignInRedirectHref("/sections/rejoindre-une-action?tab=past")} tone="primary" variant="pill" className="w-full justify-center text-xs">{fr ? "J’ai participé à cette action" : "I participated in this action"}</CmmButton>}
      {authenticated && !claimState ? <div className="space-y-2 rounded-xl bg-slate-50 p-3">
        <label htmlFor={`attendance-entry-${item.id}`} className="block text-xs font-semibold text-slate-800">
          {fr ? "Vous avez un identifiant communiqué par l’organisateur ?" : "Did the organizer give you an attendance ID?"}
        </label>
        <input
          id={`attendance-entry-${item.id}`}
          value={rosterEntryId}
          onChange={(event) => setRosterEntryId(event.target.value)}
          autoComplete="off"
          inputMode="text"
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          aria-describedby={`attendance-entry-help-${item.id}`}
        />
        <p id={`attendance-entry-help-${item.id}`} className="text-xs text-slate-600">
          {fr ? "Saisissez uniquement cet identifiant. La liste nominative reste privée." : "Enter only that ID. The named roster stays private."}
        </p>
        <CmmButton type="button" tone="secondary" variant="pill" className="w-full justify-center text-xs" loading={claiming} disabled={!rosterEntryId.trim()} onClick={() => onRequestClaim(item.id, rosterEntryId.trim())}>
          {fr ? "Revendiquer cette présence identifiée" : "Claim this identified attendance"}
        </CmmButton>
      </div> : null}
      {authenticated && claimState?.participationStatus === "confirmed" ? <CmmButton href={`/sections/messagerie?channel=action&actionId=${encodeURIComponent(item.id)}`} tone="secondary" variant="pill" className="w-full justify-center text-xs">{fr ? "Discussion de l’action" : "Action discussion"}</CmmButton> : null}
      {authenticated && claimState?.participationStatus === "confirmed" ? <ParticipantVisibilityConsentControl actionId={item.id} fr={fr} /> : null}
      {authenticated && claimState?.participationStatus === "confirmed" ? <ParticipationStructureChoice actionId={item.id} fr={fr} /> : null}
      <CmmButton href={buildJoinActionTabHref("past", item.id)} tone="tertiary" variant="pill" className="w-full justify-center text-xs">{fr ? "Voir le retour et les prochaines actions" : "View the retrospective and next actions"}</CmmButton>
      <SpogomiContextLink actionId={item.id} />
      {claimError ? <p className="text-xs font-semibold text-rose-700" role="alert">{claimError}</p> : null}
    </div>
  );
}

function PastActionCard({
  item,
  fr,
  focused,
  authenticated,
  claimState,
  claiming,
  claimError,
  onRequestClaim,
  onShareAction,
  continuity,
}: {
  item: ActionListItem;
  fr: boolean;
  focused: boolean;
  authenticated: boolean;
  claimState: ClaimState | null;
  claiming: boolean;
  claimError?: string;
  onRequestClaim: (actionId: string, rosterEntryId?: string) => void;
  onShareAction?: (actionId: string) => void;
  continuity?: PublicActionContinuityState;
}) {
  return (
    <article
      id={`join-action-${item.id}`}
      tabIndex={focused ? -1 : undefined}
      aria-describedby={focused ? `join-action-${item.id}-target` : undefined}
      className={`rounded-2xl border bg-white p-4 shadow-sm ${focused ? "border-emerald-500 bg-emerald-50/30 ring-2 ring-emerald-300/80 ring-offset-2" : "border-emerald-100"}`}
    >
      {focused ? (
        <p id={`join-action-${item.id}-target`} className="mb-3 inline-flex rounded-full border border-emerald-300 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-900">
          {fr ? "Action ciblée par le lien" : "Action targeted by this link"}
        </p>
      ) : null}
      <div className="space-y-3">
        <PastActionCardSummary item={item} fr={fr} onShareAction={onShareAction} />
        <PastActionCardAttribution claimState={claimState} fr={fr} />
        <InterstructureCooperation actionId={item.id} fr={fr} />
        <PastActionCardActions item={item} fr={fr} authenticated={authenticated} claimState={claimState} claiming={claiming} claimError={claimError} onRequestClaim={onRequestClaim} />
        {focused && continuity ? <PublicActionContinuity state={continuity} fr={fr} /> : null}
      </div>
    </article>
  );
}

function usePastActionClaims(historyItems: readonly JoinableActionHistoryItem[], fr: boolean) {
  const [claimOverrides, setClaimOverrides] = useState<Record<string, ClaimState>>({});
  const [claimingActionId, setClaimingActionId] = useState<string | null>(null);
  const [claimErrors, setClaimErrors] = useState<Record<string, string>>({});
  const historyByActionId = useMemo(() => new Map(historyItems.map((item) => [item.id, {
    participationStatus: item.participationStatus,
    participationSource: item.participationSource,
    personalImpactAttribution: item.personalImpactAttribution,
  }] as const)), [historyItems]);

  async function requestClaim(actionId: string, rosterEntryId?: string) {
    if (claimingActionId) return;
    setClaimingActionId(actionId);
    setClaimErrors((previous) => ({ ...previous, [actionId]: "" }));
    try {
      const response = await fetch(`/api/actions/${encodeURIComponent(actionId)}/participation-claim`, {
        method: "POST",
        ...(rosterEntryId ? {
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ rosterEntryId }),
        } : {}),
      });
      const payload = await response.json() as { participationStatus?: ClaimState["participationStatus"]; participationSource?: ClaimState["participationSource"]; error?: string };
      if (!response.ok || !payload.participationStatus || !payload.participationSource) {
        setClaimErrors((previous) => ({ ...previous, [actionId]: payload.error || (fr ? "La demande n’a pas pu être envoyée." : "The request could not be sent.") }));
        return;
      }
      setClaimOverrides((previous) => ({ ...previous, [actionId]: { participationStatus: payload.participationStatus!, participationSource: payload.participationSource! } }));
    } catch {
      setClaimErrors((previous) => ({ ...previous, [actionId]: fr ? "La demande n’a pas pu être envoyée." : "The request could not be sent." }));
    } finally {
      setClaimingActionId(null);
    }
  }

  return { claimOverrides, claimingActionId, claimErrors, historyByActionId, requestClaim };
}

function usePastActionFocus(focusedActionId: string | null | undefined, loading: boolean, itemCount: number, focusCommunityEventId: string | null, communityEventsLoading: boolean, communityEventCount: number) {
  useEffect(() => {
    if (!focusedActionId || loading) return;
    const target = document.getElementById(`join-action-${focusedActionId}`);
    if (!(target instanceof HTMLElement)) return;
    target.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    target.focus({ preventScroll: true });
  }, [focusedActionId, itemCount, loading]);

  useEffect(() => {
    if (!focusCommunityEventId || communityEventsLoading) return;
    const target = document.getElementById(`join-community-event-${focusCommunityEventId}`);
    if (!(target instanceof HTMLElement)) return;
    target.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [communityEventsLoading, communityEventCount, focusCommunityEventId]);
}

function PastActionItemsGrid({
  items,
  fr,
  focusedActionId,
  authenticated,
  claimOverrides,
  historyByActionId,
  claimingActionId,
  claimErrors,
  requestClaim,
  onShareAction,
  continuity,
}: {
  items: ActionListItem[];
  fr: boolean;
  focusedActionId?: string | null;
  authenticated: boolean;
  claimOverrides: Record<string, ClaimState>;
  historyByActionId: Map<string, ClaimState>;
  claimingActionId: string | null;
  claimErrors: Record<string, string>;
  requestClaim: (actionId: string, rosterEntryId?: string) => Promise<void>;
  onShareAction?: (actionId: string) => void;
  continuity?: PublicActionContinuityState;
}) {
  return <div className="grid gap-3 md:grid-cols-2">{items.map((item) => {
    const claimState = claimOverrides[item.id] ?? historyByActionId.get(item.id) ?? null;
    return <PastActionCard key={item.id} item={item} fr={fr} focused={focusedActionId === item.id} authenticated={authenticated} claimState={claimState} claiming={claimingActionId === item.id} claimError={claimErrors[item.id]} onRequestClaim={(actionId, rosterEntryId) => { void requestClaim(actionId, rosterEntryId); }} onShareAction={onShareAction} continuity={continuity} />;
  })}</div>;
}

function PastActionsStatus({ fr, loading, error, itemCount }: { fr: boolean; loading: boolean; error: string | null; itemCount: number }) {
  return <>
    {loading ? <p role="status" className="rounded-xl border border-emerald-100 bg-emerald-50/60 px-4 py-4 text-sm font-semibold text-emerald-900">{fr ? "Chargement des actions passées..." : "Loading past actions..."}</p> : null}
    {error ? <p role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-4 text-sm font-semibold text-rose-800">{error}</p> : null}
    {!loading && !error && itemCount === 0 ? <p className="rounded-xl border border-dashed border-emerald-200 bg-emerald-50/30 px-4 py-4 text-sm text-slate-700">{fr ? "Aucune action passée publique pour le moment." : "No public past action yet."}</p> : null}
  </>;
}

function PastActionsHeader({ fr, itemCount }: { fr: boolean; itemCount: number }) {
  return <div className="space-y-1">
    <div className="flex flex-wrap items-center gap-3">
      <h2 className="text-2xl font-black tracking-tight text-slate-950">{fr ? "Actions passées" : "Past actions"}</h2>
      <span className="rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-semibold text-emerald-800">{formatCount(itemCount)}</span>
    </div>
    <p className="text-sm leading-relaxed text-slate-600">
      {fr ? "Les résultats affichés proviennent des déclarations publiques terminées. Si vous y avez réellement participé, vous pouvez demander votre rattachement." : "These results come from public completed declarations. If you actually participated, you can request to be linked."}
    </p>
  </div>;
}

export function PastActionsPanel({
  items,
  loading,
  error,
  fr,
  focusedActionId,
  authenticated = false,
  historyItems = [],
  onShareAction,
  communityPastEvents = [],
  communityPastEventsLoading = false,
  communityPastEventsError = null,
  communityPastEventsRetry,
  communityPastEventsHasMore = false,
  communityPastEventsLoadingMore = false,
  communityPastEventsLoadMore,
  focusCommunityEventId = null,
  communityMutationError = null,
  communitySuccessMessage = null,
  isUpdatingEventOpsId = null,
  getOpsDraft,
  updateOpsDraft,
  onSaveEventOps,
}: {
  items: ActionListItem[];
  loading: boolean;
  error: string | null;
  fr: boolean;
  focusedActionId?: string | null;
  authenticated?: boolean;
  historyItems?: readonly JoinableActionHistoryItem[];
  onShareAction?: (actionId: string) => void;
  communityPastEvents?: import("@/lib/community/http").CommunityEventItem[];
  communityPastEventsLoading?: boolean;
  communityPastEventsError?: import("@/lib/errors/app-errors").AppError | null;
  communityPastEventsRetry?: () => Promise<unknown> | void;
  communityPastEventsHasMore?: boolean;
  communityPastEventsLoadingMore?: boolean;
  communityPastEventsLoadMore?: () => Promise<unknown> | void;
  focusCommunityEventId?: string | null;
  communityMutationError?: import("@/lib/errors/app-errors").AppError | null;
  communitySuccessMessage?: string | null;
  isUpdatingEventOpsId?: string | null;
  getOpsDraft?: (event: import("@/lib/community/http").CommunityEventItem) => OpsDraft;
  updateOpsDraft?: (event: import("@/lib/community/http").CommunityEventItem, patch: Partial<OpsDraft>) => void;
  onSaveEventOps?: (event: import("@/lib/community/http").CommunityEventItem) => Promise<void>;
}) {
  const { claimOverrides, claimingActionId, claimErrors, historyByActionId, requestClaim } = usePastActionClaims(historyItems, fr);
  const continuity = usePublicActionContinuity(
    items.some((item) => item.id === focusedActionId) ? focusedActionId : null,
    fr,
  );
  usePastActionFocus(focusedActionId, loading, items.length, focusCommunityEventId, communityPastEventsLoading, communityPastEvents.length);

  return (
    <section className="space-y-4 rounded-2xl border border-emerald-100 bg-white p-4 shadow-sm md:p-5">
      {authenticated && <PersonalCollectionBalance fr={fr} />}
      <PastActionsHeader fr={fr} itemCount={items.length} />

      <PastActionsStatus fr={fr} loading={loading} error={error} itemCount={items.length} />

      <PastActionItemsGrid items={items} fr={fr} focusedActionId={focusedActionId} authenticated={authenticated} claimOverrides={claimOverrides} historyByActionId={historyByActionId} claimingActionId={claimingActionId} claimErrors={claimErrors} requestClaim={requestClaim} onShareAction={onShareAction} continuity={continuity} />

      <JoinCommunityEventsPanel
        fr={fr}
        events={communityPastEvents}
        loading={communityPastEventsLoading}
        error={communityPastEventsError}
        focusedEventId={focusCommunityEventId}
        onRetry={communityPastEventsRetry}
        hasMore={communityPastEventsHasMore}
        loadingMore={communityPastEventsLoadingMore}
        onLoadMore={communityPastEventsLoadMore}
        mutationError={communityMutationError}
        successMessage={communitySuccessMessage}
        tab="past"
        isUpdatingEventOpsId={isUpdatingEventOpsId}
        getOpsDraft={getOpsDraft}
        updateOpsDraft={updateOpsDraft}
        onSaveEventOps={onSaveEventOps}
      />
    </section>
  );
}
