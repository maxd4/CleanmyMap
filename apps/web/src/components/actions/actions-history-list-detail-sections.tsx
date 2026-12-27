import { CmmButton } from "@/components/ui/cmm-button";
import { CmmSkeleton } from "@/components/ui/cmm-skeleton";
import { OperationAuditTimeline } from "@/components/actions/operation-audit-timeline";
import type { AdminOperationAuditEntry } from "@/lib/admin/audit/operation-audit";
import type { ActionParticipationReviewItem } from "@/lib/actions/participation/group-participation";
import { isSignalementRecordType } from "@/lib/actions/signalement/signalement-media-contract";
import { SignalementMediaProofs } from "@/components/actions/signalement-media/signalement-media-proofs";
import { formatDate } from "./actions-history-list.helpers";
import { formatScorePercent } from "@/lib/formatters/score";
import { getPlaceTypeLabel } from "@/lib/actions/place-type-options";
import { ActionDataQualityPanel } from "@/components/actions/action-data-quality-panel";
import { WasteMeasurementDisclosure } from "@/components/actions/waste-measurement-disclosure";
import { isVisualWasteEstimate } from "@/lib/waste/measurement-presentation";
import { auditActionData } from "@/lib/actions/quality/data-quality";
import type { ActionListItem, ActionVisionEstimate } from "@/lib/actions/types";
import type { ActionWasteMeasurementMethod } from "@/lib/waste/measurement";

export type ActionQualityResult = {
  score: number;
  grade: "A" | "B" | "C";
  breakdown: { geoloc: number; traceability: number; freshness: number };
  flags: string[];
};

export type SelectedOperationalContext = {
  placeTypeLabel: string;
  routeStyleLabel: string;
  volunteersCount: number | null;
  durationMinutes: number;
  engagementHours: number | null;
  routeAdjustmentMessage?: string | null;
} | null;

export type ActionHistorySelectedItem = {
  id: string;
  location_label: string | null;
  status?: ActionListItem["status"] | null;
  published_at?: string | null;
  record_type?: string | null;
  created_by_clerk_id?: string | null;
  action_date?: string | null;
  observed_at?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  waste_kg?: number | null;
  cigarette_butts?: number | null;
  volunteers_count?: number | null;
  duration_minutes?: number | null;
  geometry_geojson?: string | null;
  geometry_source?: ActionListItem["geometry_source"];
  geometry_confidence?: number | null;
  manual_drawing?: ActionListItem["manual_drawing"];
  contract?: {
    type?: string;
    metadata: {
      placeType?: string | null;
      actionPhase?: string | null;
      wasteKg?: number | null;
      cigaretteButts?: number | null;
      volunteersCount?: number | null;
      durationMinutes?: number | null;
      wasteMeasurementMethod?: ActionWasteMeasurementMethod | null;
      visionEstimate?: ActionVisionEstimate | null;
    };
    dates?: { observedAt?: string | null };
    location?: { label?: string | null; latitude?: number | null; longitude?: number | null };
    geometry?: { coordinates?: unknown[]; geometrySource?: ActionListItem["geometry_source"]; confidence?: number | null };
  } | null;
};

export function isSingleActionReportEligible(item: ActionHistorySelectedItem): boolean {
  return item.status === "approved" &&
    item.record_type === "action" &&
    Boolean(item.published_at) &&
    item.contract?.type === "action" &&
    item.contract.metadata.actionPhase === "post_action_complete";
}

function ActionHistoryQualityEvidence({ selectedItem, summary, actionId }: {
  selectedItem: ActionHistorySelectedItem;
  summary: ReturnType<typeof auditActionData>;
  actionId: string | null;
}) {
  const metadata = selectedItem.contract?.metadata;
  const observedAt = selectedItem.contract?.dates?.observedAt ?? selectedItem.observed_at ?? selectedItem.action_date;
  const wasteKg = metadata?.wasteKg ?? selectedItem.waste_kg;
  const butts = metadata?.cigaretteButts ?? selectedItem.cigarette_butts;
  const volunteers = metadata?.volunteersCount ?? selectedItem.volunteers_count;
  return <ActionDataQualityPanel summary={summary} correctionActionId={actionId} fields={[
    { label: "Date observée", value: observedAt ?? "Absente" },
    { label: "Déchets", value: wasteKg != null ? `${wasteKg} kg` : "Absents", wasteMeasurementMethod: metadata?.wasteMeasurementMethod ?? null },
    { label: "Mégots", value: butts != null ? String(butts) : "Absents" },
    { label: "Présences déclarées", value: volunteers != null ? String(volunteers) : "Absentes" },
  ]} />;
}

function ActionHistoryOperationalContext({ selectedOperational }: { selectedOperational: NonNullable<SelectedOperationalContext> }) {
  return <div className="mt-3 rounded-xl border border-slate-200 bg-white p-3">
    <p className="cmm-text-caption font-semibold uppercase tracking-wide cmm-text-muted">Contexte métier</p>
    <div className="mt-2 flex flex-wrap gap-2">
      <span className="rounded-full bg-emerald-50 px-2 py-0.5 cmm-text-caption font-semibold text-emerald-800">{selectedOperational.placeTypeLabel}</span>
      <span className="rounded-full bg-slate-100 px-2 py-0.5 cmm-text-caption font-semibold cmm-text-secondary">{selectedOperational.routeStyleLabel}</span>
      <span className="rounded-full bg-sky-50 px-2 py-0.5 cmm-text-caption font-semibold text-sky-800">{selectedOperational.volunteersCount === null ? "Participants non renseignés" : `${selectedOperational.volunteersCount} bénévoles`}</span>
      <span className="rounded-full bg-indigo-50 px-2 py-0.5 cmm-text-caption font-semibold text-indigo-800">{selectedOperational.durationMinutes} min</span>
      <span className="rounded-full bg-amber-50 px-2 py-0.5 cmm-text-caption font-semibold text-amber-800">{selectedOperational.engagementHours === null ? "Engagement non calculable" : `${selectedOperational.engagementHours} h-personnes`}</span>
    </div>
    {selectedOperational.routeAdjustmentMessage ? <p className="mt-2 cmm-text-caption cmm-text-secondary">Ajustement trajet: {selectedOperational.routeAdjustmentMessage}</p> : null}
  </div>;
}

function resolveHistoryObservationAndLocation(selectedItem: ActionHistorySelectedItem) {
  return {
    observedAt: selectedItem.contract?.dates?.observedAt ?? selectedItem.observed_at ?? selectedItem.action_date,
    locationLabel: selectedItem.contract?.location?.label ?? selectedItem.location_label,
    latitude: selectedItem.contract?.location?.latitude ?? selectedItem.latitude,
    longitude: selectedItem.contract?.location?.longitude ?? selectedItem.longitude,
  };
}

function resolveHistoryMeasurementAudit(selectedItem: ActionHistorySelectedItem) {
  const metadata = selectedItem.contract?.metadata;
  return {
    wasteKg: metadata?.wasteKg ?? selectedItem.waste_kg,
    cigaretteButts: metadata?.cigaretteButts ?? selectedItem.cigarette_butts,
    volunteersCount: metadata?.volunteersCount ?? selectedItem.volunteers_count,
    durationMinutes: metadata?.durationMinutes ?? selectedItem.duration_minutes,
    wasteMeasurementMethod: metadata?.wasteMeasurementMethod,
    visionEstimate: metadata?.visionEstimate,
  };
}

function resolveHistoryGeometryAudit(selectedItem: ActionHistorySelectedItem) {
  return {
    geometrySource: selectedItem.contract?.geometry?.geometrySource ?? selectedItem.geometry_source,
    geometryConfidence: selectedItem.contract?.geometry?.confidence ?? selectedItem.geometry_confidence,
    hasGeometry: Boolean(selectedItem.contract?.geometry?.coordinates?.length || selectedItem.geometry_geojson || selectedItem.manual_drawing),
  };
}

function buildActionHistoryAudit(selectedItem: ActionHistorySelectedItem) {
  return auditActionData({
    status: selectedItem.status,
    ...resolveHistoryObservationAndLocation(selectedItem),
    ...resolveHistoryMeasurementAudit(selectedItem),
    ...resolveHistoryGeometryAudit(selectedItem),
  });
}

function ActionHistoryScoreSummary({ selectedItem, selectedQuality, selectedLostPoints, correctiveAction }: {
  selectedItem: ActionHistorySelectedItem;
  selectedQuality: ActionQualityResult;
  selectedLostPoints: number;
  correctiveAction: string | null;
}) {
  const placeType = selectedItem.contract?.metadata.placeType;
  const wasteKg = selectedItem.contract?.metadata.wasteKg ?? selectedItem.waste_kg;
  const wasteMethod = selectedItem.contract?.metadata.wasteMeasurementMethod;
  return <>
    <p className="cmm-text-caption font-semibold uppercase tracking-wide cmm-text-muted">Detail score qualite</p>
    <p className="mt-1 cmm-text-small cmm-text-secondary">
      <span className="font-semibold">{selectedQuality.grade} ({formatScorePercent(selectedQuality.score)})</span>{" "}- points perdus: {selectedLostPoints}
      {placeType ? <span className="ml-2 rounded-full bg-slate-200 px-2 py-0.5 cmm-text-caption cmm-text-secondary">Type: {getPlaceTypeLabel(placeType)}</span> : null}
    </p>
    <p className="mt-1 cmm-text-caption cmm-text-secondary">Facteurs: {" "}{selectedQuality.flags.length > 0 ? selectedQuality.flags.join(",") : "Aucun facteur critique."}</p>
    <p className="mt-1 cmm-text-caption cmm-text-secondary">Piste de correction : {correctiveAction} La date observée est une trace historique ; ne la modifiez pas pour améliorer le diagnostic.</p>
    {wasteKg !== null && wasteKg !== undefined && isVisualWasteEstimate(wasteMethod) ? (
      <WasteMeasurementDisclosure method={wasteMethod} className="mt-2 cmm-text-caption font-semibold text-amber-800" />
    ) : null}
  </>;
}

export function ActionHistoryQualitySection({
  selectedItem,
  selectedQuality,
  selectedOperational,
  selectedLostPoints,
  correctiveAction,
  canCorrect,
}: {
  selectedItem: ActionHistorySelectedItem;
  selectedQuality: ActionQualityResult;
  selectedOperational: SelectedOperationalContext;
  selectedLostPoints: number;
  correctiveAction: string | null;
  canCorrect: boolean;
}) {
  const audit = buildActionHistoryAudit(selectedItem);
  const actionId = canCorrect ? selectedItem.id : null;
  return (
    <>
      <ActionHistoryScoreSummary selectedItem={selectedItem} selectedQuality={selectedQuality} selectedLostPoints={selectedLostPoints} correctiveAction={correctiveAction} />
      <div className="mt-3"><ActionHistoryQualityEvidence selectedItem={selectedItem} summary={audit} actionId={actionId} /></div>
      {selectedOperational ? <ActionHistoryOperationalContext selectedOperational={selectedOperational} /> : null}
      {isSignalementRecordType(selectedItem.contract?.type) ? <div className="mt-3"><SignalementMediaProofs signalementId={selectedItem.id} variant="panel" /></div> : null}
    </>
  );
}

export function ActionHistoryGroupJoinSection({
  fr,
  pendingGroupJoinRequests,
  pendingGroupJoinLoading,
  pendingGroupJoinError,
  reviewingParticipantId,
  onRefreshPending,
  onReviewGroupJoin,
}: {
  fr: boolean;
  pendingGroupJoinRequests: ActionParticipationReviewItem[];
  pendingGroupJoinLoading: boolean;
  pendingGroupJoinError: string | null;
  reviewingParticipantId: string | null;
  onRefreshPending: () => void;
  onReviewGroupJoin: (request: ActionParticipationReviewItem, decision: "accept" | "reject") => void;
}) {
  return (
    <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50/70 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="cmm-text-caption font-semibold uppercase tracking-wide text-amber-800">Modération</p>
          <p className="mt-0.5 cmm-text-small cmm-text-secondary">{fr ? `${pendingGroupJoinRequests.length} demande${pendingGroupJoinRequests.length > 1 ? "s" : ""} à traiter.` : `${pendingGroupJoinRequests.length} request${pendingGroupJoinRequests.length > 1 ? "s" : ""} to review.`}</p>
        </div>
        <button type="button" onClick={onRefreshPending} className="rounded-lg border border-amber-200 bg-white px-3 py-1.5 cmm-text-small font-semibold text-amber-900 transition hover:bg-amber-100">{pendingGroupJoinLoading ? "..." : fr ? "Actualiser" : "Refresh"}</button>
      </div>
      {pendingGroupJoinError ? <p className="mt-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 cmm-text-small text-rose-700">{pendingGroupJoinError}</p> : null}
      {pendingGroupJoinLoading ? (
        <div className="mt-2 space-y-2">{Array.from({ length: 2 }, (_, index) => <div key={index} className="rounded-lg border border-amber-100 bg-white px-3 py-2.5"><CmmSkeleton className="h-4 w-40" /><CmmSkeleton className="mt-2 h-3 w-24" /></div>)}</div>
      ) : pendingGroupJoinRequests.length > 0 ? (
        <div className="mt-2 space-y-2.5">
          {pendingGroupJoinRequests.map((request) => (
            <div key={request.id} className="rounded-lg border border-amber-100 bg-white px-3 py-2.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-slate-900">{request.displayName}</p>
                  <p className="text-xs text-slate-600">{request.handle ? `@${request.handle}` : request.displayName} · {fr ? `depuis ${formatDate(request.joinedAt.slice(0, 10), "fr")}` : `since ${formatDate(request.joinedAt.slice(0, 10), "en")}`}</p>
                  {request.wasRegisteredBeforeAction ? <p className="mt-1 text-xs font-medium text-sky-700">{fr ? "Cette personne était inscrite avant l’action." : "This person was registered before the action."}</p> : null}
                  {request.spogomiIdentityStatus ? <p className="mt-1 text-xs font-medium text-emerald-700">{fr ? `Identité SPOGOMI vérifiée · ${request.spogomiIdentityStatus === "verified_present" ? "présence attestée" : "présence non attestée"}. Ce contexte n’emporte pas la décision.` : `Verified SPOGOMI identity · ${request.spogomiIdentityStatus === "verified_present" ? "attendance attested" : "attendance not attested"}. This context does not decide the review.`}</p> : null}
                </div>
                <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 cmm-text-caption font-bold uppercase tracking-[0.16em] text-amber-800">{fr ? "À traiter" : "To review"}</span>
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                <CmmButton type="button" tone="primary" variant="pill" size="sm" disabled={reviewingParticipantId === request.id} onClick={() => onReviewGroupJoin(request, "accept")}>{reviewingParticipantId === request.id ? "..." : fr ? "Accepter" : "Accept"}</CmmButton>
                <CmmButton type="button" tone="secondary" variant="pill" size="sm" disabled={reviewingParticipantId === request.id} onClick={() => onReviewGroupJoin(request, "reject")}>{reviewingParticipantId === request.id ? "..." : fr ? "Refuser" : "Reject"}</CmmButton>
              </div>
            </div>
          ))}
        </div>
      ) : <div className="mt-2 rounded-lg border border-dashed border-amber-200 bg-white/80 px-3 py-2.5 cmm-text-small cmm-text-secondary">{fr ? "Aucune demande en attente." : "No requests waiting."}</div>}
    </div>
  );
}

export function ActionHistoryAuditSection({
  selectedItem,
  selectedCanViewActionAudit,
  actionAudit,
  fr,
}: {
  selectedItem: ActionHistorySelectedItem;
  selectedCanViewActionAudit: boolean;
  actionAudit: { data?: { items?: AdminOperationAuditEntry[] }; isLoading: boolean; error: unknown };
  fr: boolean;
}) {
  if (!selectedCanViewActionAudit) return null;
  const locationLabel = selectedItem.location_label;
  return (
    <div className="mt-3">
      <OperationAuditTimeline
        title={fr ? "Journal de modifications" : "Change log"}
        scopeLabel={fr ? locationLabel ? `Fiche action · ${locationLabel}` : "Fiche action" : locationLabel ? `Action sheet · ${locationLabel}` : "Action sheet"}
        items={actionAudit.data?.items ?? []}
        loading={actionAudit.isLoading}
        errorMessage={actionAudit.error ? actionAudit.error instanceof Error ? actionAudit.error.message : fr ? "Journal indisponible." : "Audit unavailable." : null}
        emptyMessage={fr ? "Aucune modification enregistrée sur cette action pour le moment." : "No change recorded for this action yet."}
      />
    </div>
  );
}
