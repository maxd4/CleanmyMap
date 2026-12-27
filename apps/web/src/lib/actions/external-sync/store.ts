import type { CandidateActionRow } from "./matching";
import type {
  ExternalActionEvent,
  ExternalActionFieldConflict,
  ExternalActionProposal,
  ExternalActionProposalKind,
  ExternalActionSourceId,
  ExternalActionSubscription,
} from "./types";

export type ReserveReferenceResult = {
  reservation_status:
    | "reserved"
    | "linked"
    | "suppressed"
    | "identity_conflict"
    | "organizer_mismatch"
    | "busy"
    | "claim_expired";
  identity_hash: string;
  action_id: string | null;
  creator_user_id: string | null;
};

export type StoredReferenceResult = {
  identity_hash: string;
  action_id: string | null;
  external_url: string;
  external_revision: string | null;
  source_snapshot: Record<string, unknown>;
  content_hash: string;
  applied_snapshot: Record<string, unknown> | null;
  applied_content_hash: string | null;
  applied_revision: string | null;
  applied_at: string | null;
  suppressed: boolean;
};

type SyncedActionSummary = {
  actionId: string;
  actionDate: string;
  actionTitle: string;
  actionStatus: string;
  publishedAt: string | null;
  sourceIds: ExternalActionSourceId[];
  suppressed: boolean;
};

type CandidateActionListResult = {
  candidates: CandidateActionRow[];
  truncated: boolean;
};

export type MandateVerificationResult =
  | { ok: true; subscription: ExternalActionSubscription }
  | { ok: false; reason: "mandate_revoked" | "consent_missing" | "owner_profile_unverified" };

export interface ExternalActionSyncStore {
  listSubscriptions(): Promise<ExternalActionSubscription[]>;
  verifyWriteMandate(
    organizerDirectoryId: string,
    sourceId: ExternalActionSourceId,
    actionId?: string,
  ): Promise<MandateVerificationResult>;
  recordRunResult(params: {
    organizerDirectoryId: string;
    sourceId: ExternalActionSourceId;
    status: "ok" | "partial" | "error" | "disabled";
    summary: Record<string, unknown>;
    error?: string | null;
  }): Promise<void>;
  reserveReference(params: {
    identityHash: string;
    organizerDirectoryId: string;
    creatorUserId: string;
    claimToken: string;
    sourceId: ExternalActionSourceId;
    externalEventId: string;
    externalUrl: string;
    externalRevision: string | null;
    sourceSnapshot: Record<string, unknown>;
    contentHash: string;
  }): Promise<ReserveReferenceResult>;
  getReference(
    sourceId: ExternalActionSourceId,
    externalEventId: string,
  ): Promise<StoredReferenceResult | null>;
  markReferenceApplied(params: {
    sourceId: ExternalActionSourceId;
    externalEventId: string;
    appliedSnapshot: Record<string, unknown>;
    appliedContentHash: string;
    appliedRevision: string | null;
    expectedActionUpdatedAt?: string | null;
  }): Promise<string>;
  completeIdentity(
    identityHash: string,
    claimToken: string,
    actionId: string,
  ): Promise<string>;
  linkReference(params: {
    identityHash: string;
    sourceId: ExternalActionSourceId;
    externalEventId: string;
    externalUrl: string;
    externalRevision: string | null;
    sourceSnapshot: Record<string, unknown>;
    contentHash: string;
  }): Promise<{ linkStatus: string; actionId: string | null }>;
  listCandidateActions(organizerDirectoryId: string): Promise<CandidateActionListResult>;
  getActionById(actionId: string): Promise<CandidateActionRow | null>;
  createPreAction(params: {
    subscription: ExternalActionSubscription;
    event: ExternalActionEvent;
    idempotencyKey: string;
  }): Promise<{ actionId: string }>;
  updatePreActionFields(
    actionId: string,
    expectedUpdatedAt: string | undefined,
    updates: Partial<{
      action_date: string;
      location_label: string;
      notes: string | null;
      preparation_data: Record<string, unknown>;
    }>,
    sourceContext?: {
      organizerDirectoryId: string;
      sourceId: ExternalActionSourceId;
      externalEventId: string;
      allowPublishedNotesOnly?: boolean;
      appliedSnapshot?: Record<string, unknown>;
      appliedContentHash?: string;
      appliedRevision?: string | null;
    },
  ): Promise<boolean | "mandate_revoked" | "suppressed" | "terminal_state" | "conflict" | "stale_revision">;
  publishPreAction(
    actionId: string,
    actorUserId: string,
    expectedUpdatedAt?: string,
    sourceContext?: {
      organizerDirectoryId: string;
      sourceId: ExternalActionSourceId;
      externalEventId: string;
    },
  ): Promise<{ published: boolean; pendingReview?: boolean; reason?: string }>;
  upsertProposal(params: {
    organizerDirectoryId: string;
    sourceId: ExternalActionSourceId;
    externalEventId: string;
    identityHash: string | null;
    actionId: string | null;
    proposalKind: ExternalActionProposalKind;
    externalEvent: Record<string, unknown>;
    candidateActionIds: string[];
    conflictFields: ExternalActionFieldConflict[];
    contentHash?: string | null;
  }): Promise<string>;
  listProposals(
    status?: "pending" | "resolved" | "dismissed" | null,
    organizerDirectoryId?: string | null,
  ): Promise<ExternalActionProposal[]>;
  resolveProposal(params: {
    proposalId: string;
    status: "resolved" | "dismissed";
    actorUserId: string;
    resolutionNote?: string | null;
    organizerDirectoryId?: string | null;
  }): Promise<string>;
  listSyncedActions(): Promise<SyncedActionSummary[]>;
  suppressAction(params: {
    actionId: string;
    actorUserId: string;
    operationId: string;
    reason: string;
  }): Promise<"suppressed" | "not_synced" | "organizer_mismatch" | "operation_conflict">;
}

export { createSupabaseExternalActionSyncStore } from "./store-supabase";
