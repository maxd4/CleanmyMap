import type { ExternalActionSyncStore, ReserveReferenceResult, StoredReferenceResult } from "./store";
import type { CandidateActionRow } from "./matching";
import type { ExternalActionProposal, ExternalActionSubscription } from "./types";
type InMemorySyncSeed = { subscriptions: ExternalActionSubscription[]; actions?: CandidateActionRow[]; suppressedIdentities?: Set<string>; blockPublicationReason?: string };
type InMemorySyncState = { seed: InMemorySyncSeed; actions: Map<string, CandidateActionRow>; identities: Map<string, { organizerDirectoryId: string; actionId: string | null; claimToken: string | null; suppressed: boolean }>; references: Map<string, StoredReferenceResult>; proposals: Map<string, ExternalActionProposal>; runResults: Array<{ sourceId: string; status: string }>; seq: number };

function createInMemorySyncState(seed: InMemorySyncSeed): InMemorySyncState {
  const actions = new Map<string, CandidateActionRow>((seed.actions ?? []).map((action) => [action.id, { ...action }]));
  const identities = new Map<string, { organizerDirectoryId: string; actionId: string | null; claimToken: string | null; suppressed: boolean }>();
  for (const hash of seed.suppressedIdentities ?? []) identities.set(hash, { organizerDirectoryId: "association-brigade-verte-paris", actionId: null, claimToken: null, suppressed: true });
  return { seed, actions, identities, references: new Map(), proposals: new Map(), runResults: [], seq: 1 };
}

function createSubscriptionMethods(state: InMemorySyncState): Pick<ExternalActionSyncStore, "listSubscriptions" | "verifyWriteMandate" | "recordRunResult"> {
  return {
    async listSubscriptions() {
      return state.seed.subscriptions;
    },
    async verifyWriteMandate(organizerDirectoryId, sourceId) {
      const sub = state.seed.subscriptions.find(
        (s) => s.organizerDirectoryId === organizerDirectoryId && s.sourceId === sourceId,
      );
      if (!sub || !sub.enabled || sub.revokedAt || sub.accessMode === "disabled") {
        return { ok: false, reason: "mandate_revoked" };
      }
      if (!sub.consentGrantedAt) {
        return { ok: false, reason: "consent_missing" };
      }
      return { ok: true, subscription: sub };
    },
    async recordRunResult(params) {
      state.runResults.push({ sourceId: params.sourceId, status: params.status });
    }
  };
}

function createReferenceMethods(state: InMemorySyncState): Pick<ExternalActionSyncStore, "reserveReference" | "getReference" | "markReferenceApplied" | "completeIdentity" | "linkReference"> {
  return {
    async reserveReference(params): Promise<ReserveReferenceResult> {
      const refKey = `${params.sourceId}:${params.externalEventId}`;
      const existingRef = state.references.get(refKey);
      if (existingRef) {
        if (existingRef.suppressed) {
          return {
            reservation_status: "suppressed",
            identity_hash: existingRef.identity_hash,
            action_id: existingRef.action_id,
            creator_user_id: params.creatorUserId,
          };
        }
        state.references.set(refKey, {
          ...existingRef,
          external_url: params.externalUrl,
          external_revision: params.externalRevision,
          source_snapshot: params.sourceSnapshot,
          content_hash: params.contentHash,
        });
        const idState = state.identities.get(existingRef.identity_hash);
        return {
          reservation_status: idState?.actionId ? "linked" : "reserved",
          identity_hash: existingRef.identity_hash,
          action_id: idState?.actionId ?? null,
          creator_user_id: params.creatorUserId,
        };
      }

      const idState = state.identities.get(params.identityHash);
      if (idState?.suppressed) {
        return {
          reservation_status: "suppressed",
          identity_hash: params.identityHash,
          action_id: idState.actionId,
          creator_user_id: params.creatorUserId,
        };
      }

      if (!idState) {
        state.identities.set(params.identityHash, {
          organizerDirectoryId: params.organizerDirectoryId,
          actionId: null,
          claimToken: params.claimToken,
          suppressed: false,
        });
      }

      const currentId = state.identities.get(params.identityHash)!;
      state.references.set(refKey, {
        identity_hash: params.identityHash,
        action_id: currentId.actionId,
        external_url: params.externalUrl,
        external_revision: params.externalRevision,
        source_snapshot: params.sourceSnapshot,
        content_hash: params.contentHash,
        applied_snapshot: null,
        applied_content_hash: null,
        applied_revision: null,
        applied_at: null,
        suppressed: false,
      });

      return {
        reservation_status: currentId.actionId ? "linked" : "reserved",
        identity_hash: params.identityHash,
        action_id: currentId.actionId,
        creator_user_id: params.creatorUserId,
      };
    },
    async getReference(sourceId, externalEventId) {
      return state.references.get(`${sourceId}:${externalEventId}`) ?? null;
    },
    async markReferenceApplied(params) {
      const key = `${params.sourceId}:${params.externalEventId}`;
      const existing = state.references.get(key);
      if (!existing) return "not_found";
      if (
        existing.content_hash !== params.appliedContentHash
        || (existing.external_revision ?? null) !== (params.appliedRevision ?? null)
      ) return "stale_revision";
      const action = existing.action_id ? state.actions.get(existing.action_id) : null;
      if (params.expectedActionUpdatedAt && action?.updated_at !== params.expectedActionUpdatedAt) {
        return "conflict";
      }
      if (
        JSON.stringify(existing.applied_snapshot) === JSON.stringify(params.appliedSnapshot)
        && existing.applied_content_hash === params.appliedContentHash
        && (existing.applied_revision ?? null) === (params.appliedRevision ?? null)
      ) return "applied";
      state.references.set(key, {
        ...existing,
        applied_snapshot: params.appliedSnapshot,
        applied_content_hash: params.appliedContentHash,
        applied_revision: params.appliedRevision,
        applied_at: new Date().toISOString(),
      });
      return "applied";
    },
    async completeIdentity(identityHash, _claimToken, actionId) {
      const idState = state.identities.get(identityHash);
      if (!idState) return "not_found";
      if (idState.suppressed) return "suppressed";
      idState.actionId = actionId;
      idState.claimToken = null;
      for (const [k, ref] of state.references.entries()) {
        if (ref.identity_hash === identityHash) {
          state.references.set(k, { ...ref, action_id: actionId });
        }
      }
      return "linked";
    },
    async linkReference() {
      return { linkStatus: "linked", actionId: null };
    }
  };
}

function createActionMethods(state: InMemorySyncState): Pick<ExternalActionSyncStore, "listCandidateActions" | "getActionById" | "createPreAction" | "updatePreActionFields" | "publishPreAction"> {
  return {
    async listCandidateActions(organizerDirectoryId) {
      return {
        candidates: [...state.actions.values()].filter((a) => a.organizer_id === organizerDirectoryId),
        truncated: false,
      };
    },
    async getActionById(actionId) {
      return state.actions.get(actionId) ?? null;
    },
    async createPreAction({ subscription, event }) {
      const id = `00000000-0000-4000-8000-${String(state.seq++).padStart(12, "0")}`;
      state.actions.set(id, {
        id,
        organizer_id: subscription.organizerDirectoryId,
        action_date: event.actionDate,
        action_phase: "pre_action",
        status: "pending",
        published_at: null,
        location_label: `${event.meetingPoint} — ${event.commune}`,
        notes: event.description ?? null,
        updated_at: "2026-11-26T10:00:00.000Z",
        preparation_data: {
          actionTitle: event.title,
          meetingTime: event.startTime ?? undefined,
          zoneCiblePrevue: event.routeReference ?? undefined,
        },
      });
      return { actionId: id };
    },
    async updatePreActionFields(actionId, expectedUpdatedAt, updates, sourceContext) {
      const existing = state.actions.get(actionId);
      if (!existing) return false;
      if (expectedUpdatedAt && existing.updated_at !== expectedUpdatedAt) {
        return false;
      }
      if (sourceContext?.appliedSnapshot !== undefined) {
        const key = `${sourceContext.sourceId}:${sourceContext.externalEventId}`;
        const reference = state.references.get(key);
        if (!reference) return false;
        state.references.set(key, {
          ...reference,
          applied_snapshot: sourceContext.appliedSnapshot,
          applied_content_hash: sourceContext.appliedContentHash ?? null,
          applied_revision: sourceContext.appliedRevision ?? null,
          applied_at: new Date().toISOString(),
        });
      }
      state.actions.set(actionId, {
        ...existing,
        ...(updates.action_date !== undefined ? { action_date: updates.action_date } : {}),
        ...(updates.location_label !== undefined ? { location_label: updates.location_label } : {}),
        ...(updates.preparation_data !== undefined
          ? { preparation_data: updates.preparation_data }
          : {}),
      });
      return true;
    },
    async publishPreAction(actionId) {
      if (state.seed.blockPublicationReason) {
        return { published: false, reason: state.seed.blockPublicationReason };
      }
      const existing = state.actions.get(actionId);
      if (!existing || existing.published_at || existing.action_phase !== "pre_action") {
        return { published: false, reason: "not_publishable" };
      }
      state.actions.set(actionId, { ...existing, published_at: new Date().toISOString() });
      return { published: true };
    }
  };
}

function createProposalMethods(state: InMemorySyncState): Pick<ExternalActionSyncStore, "upsertProposal" | "listProposals" | "resolveProposal" | "listSyncedActions" | "suppressAction"> {
  return {
    async upsertProposal(params) {
      const key = `${params.sourceId}:${params.externalEventId}`;
      const id = state.proposals.get(key)?.id ?? `prop-${state.proposals.size + 1}`;
      state.proposals.set(key, {
        id,
        organizerDirectoryId: params.organizerDirectoryId,
        sourceId: params.sourceId,
        externalEventId: params.externalEventId,
        identityHash: params.identityHash,
        actionId: params.actionId,
        proposalKind: params.proposalKind,
        status: "pending",
        externalEvent: params.externalEvent,
        candidateActionIds: params.candidateActionIds,
        conflictFields: params.conflictFields,
      });
      return id;
    },
    async listProposals(status = "pending", organizerDirectoryId = null) {
      return [...state.proposals.values()].filter(
        (p) =>
          (!status || p.status === status) &&
          (!organizerDirectoryId || p.organizerDirectoryId === organizerDirectoryId),
      );
    },
    async resolveProposal() {
      return "resolved";
    },
    async listSyncedActions() {
      return [];
    },
    async suppressAction({ actionId }) {
      for (const [k, v] of state.identities.entries()) {
        if (v.actionId === actionId) {
          state.identities.set(k, { ...v, suppressed: true });
        }
      }
      for (const [k, r] of state.references.entries()) {
        if (r.action_id === actionId) {
          state.references.set(k, { ...r, suppressed: true });
        }
      }
      const existing = state.actions.get(actionId);
      if (existing) {
        state.actions.set(actionId, { ...existing, published_at: null, status: "cancelled" });
      }
      return "suppressed";
    }
  };
}

export function createInMemorySyncStore(seed: InMemorySyncSeed) {
  const state = createInMemorySyncState(seed);
  const store: ExternalActionSyncStore = { ...createSubscriptionMethods(state), ...createReferenceMethods(state), ...createActionMethods(state), ...createProposalMethods(state) };
  return { store, actions: state.actions, proposals: state.proposals, references: state.references, runResults: state.runResults };
}

export const baseSubs: ExternalActionSubscription[] = [
  {
    organizerDirectoryId: "association-brigade-verte-paris",
    sourceId: "jagis_pour_la_nature",
    ownerUserId: "user_brigade_1",
    coOrganizerUserIds: [],
    sourceStructureRef: "brigade-verte-paris",
    accessMode: "synthetic_fixture",
    enabled: true,
    authorizationRef: "mandat-2026-11",
    syncStartDate: "2026-11-01",
    consentGrantedAt: "2026-11-01T09:00:00.000Z",
  },
  {
    organizerDirectoryId: "association-brigade-verte-paris",
    sourceId: "fondation_de_la_mer",
    ownerUserId: "user_brigade_1",
    coOrganizerUserIds: [],
    sourceStructureRef: "birgade-verte",
    accessMode: "synthetic_fixture",
    enabled: true,
    authorizationRef: "mandat-2026-11",
    syncStartDate: "2026-11-01",
    consentGrantedAt: "2026-11-01T09:00:00.000Z",
  },
];
