import { createHash, randomUUID } from "node:crypto";
import { buildExternalActionIdentityHash, isExternalActionPublishAdmissible } from "./normalization";
import { buildSourceSnapshotPayload, findMatchingCandidateActions } from "./matching";
import { handleLinkedActionUpdate } from "./engine-handlers";
import type { ExternalActionSyncStore, ReserveReferenceResult, StoredReferenceResult } from "./store";
import type { ExternalActionEvent, ExternalActionSubscription, ExternalActionSyncMode, ExternalActionSyncOutcome } from "./types";

function computeSnapshotContentHash(snapshot: Record<string, unknown>): string {
  const canonical = JSON.stringify(
    Object.keys(snapshot)
      .sort()
      .reduce<Record<string, unknown>>((acc, key) => {
        if (key !== "observedAt") acc[key] = snapshot[key];
        return acc;
      }, {}),
  );
  return createHash("sha256").update(canonical).digest("hex");
}

function getTodayParis(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(now);
}

type EventContext = { store: ExternalActionSyncStore; subscription: ExternalActionSubscription; event: ExternalActionEvent; mode: ExternalActionSyncMode; actorUserId?: string; now: Date };
type ReservedEventContext = EventContext & { identityHash: string; claimToken: string; snapshot: Record<string, unknown>; contentHash: string; existingRef: StoredReferenceResult | null; reservation: ReserveReferenceResult };

export async function processSingleExternalEvent(context: EventContext): Promise<ExternalActionSyncOutcome> {
  const { subscription, event, now } = context;
  if (event.actionDate < getTodayParis(now) || event.actionDate < subscription.syncStartDate) {
    return { status: "skipped_past", source: event.source, externalId: event.externalId, reason: "past_or_before_sync_start" };
  }
  const identityHash = buildExternalActionIdentityHash(event, subscription.organizerDirectoryId);
  if (!identityHash) return createIncompleteIdentityProposal(context);
  const reserved = await reserveEventIdentity(context, identityHash);
  const rejected = reservationOutcome(context, reserved.reservation);
  if (rejected) return rejected;
  const hasPendingProposal = await eventHasPendingProposal(context, reserved.reservation);
  if (reserved.reservation.reservation_status === "linked" && reserved.reservation.action_id) {
    return handleLinkedActionUpdate({
      store: context.store, subscription, event, identityHash: reserved.reservation.identity_hash,
      actionId: reserved.reservation.action_id, appliedSnapshot: reserved.existingRef?.applied_snapshot ?? null,
      appliedContentHash: reserved.existingRef?.applied_content_hash ?? null, incomingSnapshot: reserved.snapshot,
      incomingContentHash: reserved.contentHash, hasPendingProposal, mode: context.mode,
      actorUserId: context.actorUserId, now,
    });
  }
  return handleUnlinkedReservation({ ...context, ...reserved });
}

async function createIncompleteIdentityProposal(context: EventContext): Promise<ExternalActionSyncOutcome> {
  const { store, subscription, event } = context;
  const proposalId = await store.upsertProposal({
    organizerDirectoryId: subscription.organizerDirectoryId, sourceId: event.source, externalEventId: event.externalId,
    identityHash: null, actionId: null, proposalKind: "incomplete_event",
    externalEvent: buildSourceSnapshotPayload(event), candidateActionIds: [], conflictFields: [],
  });
  return { status: "incomplete_proposal", source: event.source, externalId: event.externalId, proposalId, reason: "missing_required_identity_facts" };
}

async function reserveEventIdentity(context: EventContext, identityHash: string): Promise<ReservedEventContext> {
  const { store, subscription, event } = context;
  const snapshot = buildSourceSnapshotPayload(event);
  const contentHash = computeSnapshotContentHash(snapshot);
  const existingRef = await store.getReference(event.source, event.externalId);
  const claimToken = randomUUID();
  const reservation = await store.reserveReference({
    identityHash, organizerDirectoryId: subscription.organizerDirectoryId, creatorUserId: subscription.ownerUserId, claimToken,
    sourceId: event.source, externalEventId: event.externalId, externalUrl: event.externalUrl,
    externalRevision: event.sourceRevision ?? null, sourceSnapshot: snapshot, contentHash,
  });
  return { ...context, identityHash, snapshot, contentHash, existingRef, claimToken, reservation };
}

function reservationOutcome(context: EventContext, reservation: ReserveReferenceResult): ExternalActionSyncOutcome | null {
  const { event } = context;
  if (reservation.reservation_status === "suppressed") {
    return { status: "suppressed", source: event.source, externalId: event.externalId, actionId: reservation.action_id ?? undefined };
  }
  if (["identity_conflict", "organizer_mismatch", "busy", "claim_expired"].includes(reservation.reservation_status)) {
    return { status: "needs_review", source: event.source, externalId: event.externalId, reason: reservation.reservation_status };
  }
  return null;
}

async function eventHasPendingProposal(context: EventContext, reservation: ReserveReferenceResult): Promise<boolean> {
  const { store, subscription, event } = context;
  const pending = await store.listProposals("pending", subscription.organizerDirectoryId);
  return pending.some((proposal) =>
    (proposal.sourceId === event.source && proposal.externalEventId === event.externalId)
    || (reservation.action_id !== null && proposal.actionId === reservation.action_id));
}

async function handleUnlinkedReservation(context: ReservedEventContext): Promise<ExternalActionSyncOutcome> {
  const { candidates, truncated } = await context.store.listCandidateActions(context.subscription.organizerDirectoryId);
  const match = findMatchingCandidateActions(context.event, context.subscription.organizerDirectoryId, candidates, { truncated });
  if (match.kind === "ambiguous") return createAmbiguousMatchProposal(context, match.candidateIds, truncated);
  if (match.kind === "unambiguous") return linkUnambiguousMatch(context, match.action);
  if (context.event.externalStatus === "cancelled") return createCancelledBeforeLinkProposal(context);
  return createAndLinkPreAction(context);
}

async function createAmbiguousMatchProposal(context: ReservedEventContext, candidateActionIds: string[], truncated: boolean): Promise<ExternalActionSyncOutcome> {
  const { store, subscription, event, reservation, snapshot, contentHash } = context;
  const proposalId = await store.upsertProposal({
    organizerDirectoryId: subscription.organizerDirectoryId, sourceId: event.source, externalEventId: event.externalId,
    identityHash: reservation.identity_hash, actionId: null, proposalKind: "ambiguous_match", externalEvent: snapshot,
    candidateActionIds, conflictFields: [], contentHash,
  });
  return { status: "needs_review", source: event.source, externalId: event.externalId, proposalId,
    reason: truncated ? "candidate_list_truncated" : "ambiguous_existing_action" };
}

async function linkUnambiguousMatch(context: ReservedEventContext, action: { id: string; updated_at?: string }): Promise<ExternalActionSyncOutcome> {
  const { store, event, reservation, claimToken } = context;
  const completeStatus = await store.completeIdentity(reservation.identity_hash, claimToken, action.id);
  if (completeStatus !== "linked") return identityCompletionReview(context, completeStatus, action.id);
  const referenceOutcome = await applyReferenceSnapshot(context, action.id, action.updated_at);
  return referenceOutcome ?? { status: "linked", source: event.source, externalId: event.externalId, actionId: action.id };
}

async function createCancelledBeforeLinkProposal(context: ReservedEventContext): Promise<ExternalActionSyncOutcome> {
  const { store, subscription, event, reservation, snapshot, contentHash } = context;
  const proposalId = await store.upsertProposal({
    organizerDirectoryId: subscription.organizerDirectoryId, sourceId: event.source, externalEventId: event.externalId,
    identityHash: reservation.identity_hash, actionId: null, proposalKind: "cancellation_review", externalEvent: snapshot,
    candidateActionIds: [], conflictFields: [], contentHash,
  });
  return { status: "needs_review", source: event.source, externalId: event.externalId, proposalId, reason: "cancelled_before_creation" };
}

async function createAndLinkPreAction(context: ReservedEventContext): Promise<ExternalActionSyncOutcome> {
  const { store, subscription, event, reservation, claimToken } = context;
  const created = await store.createPreAction({ subscription, event, idempotencyKey: "external-sync:" + reservation.identity_hash });
  const completeStatus = await store.completeIdentity(reservation.identity_hash, claimToken, created.actionId);
  if (completeStatus !== "linked") return identityCompletionReview(context, completeStatus, created.actionId);
  const action = await store.getActionById(created.actionId);
  if (!action) return { status: "needs_review", source: event.source, externalId: event.externalId, actionId: created.actionId, reason: "linked_action_missing" };
  const referenceOutcome = await applyReferenceSnapshot(context, created.actionId, action.updated_at);
  if (referenceOutcome) return referenceOutcome;
  return publishNewPreActionIfRequested(context, created.actionId, action.updated_at);
}

function identityCompletionReview(context: EventContext, status: string, actionId: string): ExternalActionSyncOutcome {
  return { status: "needs_review", source: context.event.source, externalId: context.event.externalId, actionId, reason: status };
}

async function applyReferenceSnapshot(context: ReservedEventContext, actionId: string, expectedActionUpdatedAt: string | undefined): Promise<ExternalActionSyncOutcome | null> {
  const { store, event, snapshot, contentHash } = context;
  const appliedStatus = await store.markReferenceApplied({
    sourceId: event.source, externalEventId: event.externalId, appliedSnapshot: snapshot, appliedContentHash: contentHash,
    appliedRevision: event.sourceRevision ?? null, expectedActionUpdatedAt,
  });
  if (appliedStatus === "applied") return null;
  if (appliedStatus === "suppressed") return { status: "suppressed", source: event.source, externalId: event.externalId, actionId };
  if (appliedStatus === "stale_revision" || appliedStatus === "conflict") {
    return { status: "needs_review", source: event.source, externalId: event.externalId, actionId, reason: appliedStatus };
  }
  return { status: "mandate_revoked", source: event.source, reason: appliedStatus };
}

async function publishNewPreActionIfRequested(context: EventContext, actionId: string, expectedActionUpdatedAt: string | undefined): Promise<ExternalActionSyncOutcome> {
  const { store, subscription, event, mode, actorUserId, now } = context;
  if (mode !== "admin_sync_now" || !isExternalActionPublishAdmissible(event, now)) {
    return { status: "created", source: event.source, externalId: event.externalId, actionId };
  }
  const result = await store.publishPreAction(actionId, actorUserId ?? subscription.ownerUserId, expectedActionUpdatedAt, {
    organizerDirectoryId: subscription.organizerDirectoryId, sourceId: event.source, externalEventId: event.externalId,
  });
  return publicationOutcome(event, actionId, result);
}

function publicationOutcome(event: ExternalActionEvent, actionId: string, result: { published: boolean; pendingReview?: boolean; reason?: string }): ExternalActionSyncOutcome {
  if (result.published) return { status: "created_and_published", source: event.source, externalId: event.externalId, actionId };
  if (result.pendingReview) return { status: "created_and_pending_review", source: event.source, externalId: event.externalId, actionId, reason: result.reason };
  if (result.reason === "mandate_revoked") return { status: "mandate_revoked", source: event.source, reason: "mandate_revoked" };
  if (result.reason === "suppressed") return { status: "suppressed", source: event.source, externalId: event.externalId, actionId };
  return { status: "needs_review", source: event.source, externalId: event.externalId, actionId, reason: result.reason ?? "publication_blocked" };
}
