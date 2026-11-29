import type { SupabaseClient } from "@supabase/supabase-js";
import { extractActionMetadataFromNotes } from "@/lib/actions/metadata";
import { runSingleActionQuery } from "@/lib/actions/query";
import { isJoinableFuturePreAction } from "@/lib/actions/temporal";
import type { ActionPhase } from "@/lib/actions/types";
import type { ActionRow } from "@/types/database";
import {
  ACTION_PARTICIPATION_COLUMNS,
  ACTIVE_PARTICIPATION_STATUS,
  ADMIN_PARTICIPATION_SOURCE,
  GROUP_PARTICIPATION_SOURCE,
  PENDING_PARTICIPATION_STATUS,
  type ParticipationStatus,
} from "./group-participation.helpers";
import {
  countActiveRegistrationsForAction,
  insertActionRegistrationRecord,
  readActionRegistrationRecord,
  resolveRegisteredAt,
  resolveRegistrationUpdatedAt,
  updateActionRegistrationRecord,
  RegistrationStateConflictError,
  type ActionRegistrationStatusRow,
} from "./registration-records";
import {
  createActionParticipationMutationResult,
  type JoinableParticipationSource,
  type ActionParticipationMutationResult,
} from "./group-participation-contract";

function buildMembershipResult(params: {
  alreadyJoined: boolean;
  joinedAt: string;
  participationStatus: ParticipationStatus;
  participationSource: JoinableParticipationSource;
  participationUpdatedAt: string | null;
  participantsCount: number;
}): ActionParticipationMutationResult {
  return createActionParticipationMutationResult(params);
}
async function updateRegistrationAndBuildResult(
  supabase: SupabaseClient,
  params: {
    actionId: string;
    userId: string;
    registeredAt: string;
    registrationStatus: ActionRegistrationStatusRow["registration_status"];
    registrationSource: ActionRegistrationStatusRow["registration_source"];
    alreadyJoined: boolean;
    expectedRegistrationStatus?: ActionRegistrationStatusRow["registration_status"];
  },
): Promise<ActionParticipationMutationResult> {
  const updatedRecord = await updateActionRegistrationRecord(supabase, params);
  const participantsCount = await countActiveRegistrationsForAction(
    supabase,
    params.actionId,
  );
  return buildMembershipResult({
    alreadyJoined: params.alreadyJoined,
    joinedAt: resolveRegisteredAt(updatedRecord),
    participationStatus: updatedRecord.registration_status,
    participationSource: updatedRecord.registration_source,
    participationUpdatedAt: resolveRegistrationUpdatedAt(updatedRecord),
    participantsCount,
  });
}

function isRegistrationStateConflict(error: unknown): error is RegistrationStateConflictError {
  return error instanceof RegistrationStateConflictError;
}

async function cancelRegistrationRecord(
  supabase: SupabaseClient,
  params: { actionId: string; userId: string },
  existing: ActionRegistrationStatusRow,
): Promise<{ record: ActionRegistrationStatusRow; alreadyCancelled: boolean }> {
  try {
    const record = await updateActionRegistrationRecord(supabase, {
      actionId: params.actionId,
      userId: params.userId,
      registeredAt: resolveRegisteredAt(existing),
      registrationStatus: "cancelled",
      registrationSource: existing.registration_source,
      expectedRegistrationStatus: existing.registration_status,
      registrationCancellationReason: existing.registration_source !== "manual_add"
        ? null
        : existing.registration_status === "confirmed"
          ? "accepted_cancelled"
          : existing.registration_status === "pending"
            ? "recipient_rejected"
            : null,
    });
    return { record, alreadyCancelled: false };
  } catch (error) {
    if (!isRegistrationStateConflict(error)) throw error;
    const latest = await readActionRegistrationRecord(supabase, params);
    if (latest?.registration_status === "cancelled") return { record: latest, alreadyCancelled: true };
    throw new ParticipationStateConflictError();
  }
}

async function mutateInternalActionParticipation(
  supabase: SupabaseClient,
  params: { actionId: string; userId: string; organizationId?: string; operation: "join" | "cancel"; isAdminLike?: boolean },
): Promise<ActionParticipationMutationResult & { alreadyCancelled: boolean }> {
  if (!params.organizationId) {
    const notFoundError = new Error("Action not found.");
    notFoundError.name = "NotFoundError";
    throw notFoundError;
  }
  const result = await supabase.rpc("mutate_internal_action_registration", {
    p_action_id: params.actionId,
    p_organization_id: params.organizationId,
    p_actor_id: params.userId,
    p_operation: params.operation,
    p_status: params.operation === "join" ? (params.isAdminLike ? "confirmed" : "pending") : null,
    p_source: params.operation === "join" ? (params.isAdminLike ? ADMIN_PARTICIPATION_SOURCE : GROUP_PARTICIPATION_SOURCE) : null,
  });
  if (result.error) {
    if (["P0002", "42501"].includes(result.error.code ?? "")) {
      const notFoundError = new Error("Action not found.");
      notFoundError.name = "NotFoundError";
      throw notFoundError;
    }
    throw new Error(result.error.message);
  }
  const row = Array.isArray(result.data) ? result.data[0] : result.data;
  if (!row || typeof row !== "object") throw new Error("Internal registration mutation returned no row.");
  const record = row as ActionRegistrationStatusRow & { already_cancelled?: boolean };
  const participantsCount = await countActiveRegistrationsForAction(supabase, params.actionId);
  return {
    ...buildMembershipResult({
      alreadyJoined: params.operation === "join" && record.registration_status === ACTIVE_PARTICIPATION_STATUS,
      joinedAt: resolveRegisteredAt(record),
      participationStatus: record.registration_status,
      participationSource: record.registration_source,
      participationUpdatedAt: resolveRegistrationUpdatedAt(record),
      participantsCount,
    }),
      alreadyCancelled: params.operation === "cancel" && record.already_cancelled === true,
  };
}

class ParticipationStateConflictError extends Error {
  constructor() {
    super("Participation conflict: the registration changed concurrently.");
    this.name = "ParticipationStateConflictError";
  }
}

async function buildExistingRegistrationResult(
  supabase: SupabaseClient,
  params: { actionId: string },
  existing: ActionRegistrationStatusRow,
  desiredStatus: ActionRegistrationStatusRow["registration_status"],
): Promise<ActionParticipationMutationResult | null> {
  if (
    existing.registration_status !== desiredStatus &&
    !(existing.registration_status === ACTIVE_PARTICIPATION_STATUS && desiredStatus === PENDING_PARTICIPATION_STATUS)
  ) {
    return null;
  }
  const participantsCount = await countActiveRegistrationsForAction(supabase, params.actionId);
  return buildMembershipResult({
    alreadyJoined: existing.registration_status === ACTIVE_PARTICIPATION_STATUS,
    joinedAt: resolveRegisteredAt(existing),
    participationStatus: existing.registration_status,
    participationSource: existing.registration_source,
    participationUpdatedAt: resolveRegistrationUpdatedAt(existing),
    participantsCount,
  });
}

export async function cancelActionParticipation(
  supabase: SupabaseClient,
  params: {
    actionId: string;
    userId: string;
    organizationId?: string;
  },
): Promise<{
  alreadyCancelled: boolean;
  joinedAt: string;
  participationStatus: ParticipationStatus;
  participationSource: JoinableParticipationSource;
  participationUpdatedAt: string | null;
  participantsCount: number;
}> {
  const actionResult = await runSingleActionQuery<{ access_mode?: JoinableActionRow["access_mode"] }>(
    supabase,
    (query) => query.select("access_mode").eq("id", params.actionId).maybeSingle(),
  );
  if (actionResult?.access_mode === "internal" && !params.organizationId) {
    const notFoundError = new Error("Action not found.");
    notFoundError.name = "NotFoundError";
    throw notFoundError;
  }
  if (actionResult?.access_mode === "internal" || params.organizationId) {
    return mutateInternalActionParticipation(supabase, { ...params, operation: "cancel" });
  }
  const existing = await readActionRegistrationRecord(supabase, params);

  if (!existing) {
    const notFoundError = new Error("Participation request not found.");
    notFoundError.name = "NotFoundError";
    throw notFoundError;
  }

  const currentParticipantsCount = await countActiveRegistrationsForAction(supabase, params.actionId);

  if (existing.registration_status === "cancelled") {
    return {
      alreadyCancelled: true,
      joinedAt: resolveRegisteredAt(existing),
      participationStatus: existing.registration_status,
      participationSource: existing.registration_source,
      participationUpdatedAt: resolveRegistrationUpdatedAt(existing),
      participantsCount: currentParticipantsCount,
    };
  }

  const { record: updatedRecord, alreadyCancelled } = await cancelRegistrationRecord(supabase, params, existing);
  const participantsCount = await countActiveRegistrationsForAction(supabase, params.actionId);

  return {
    alreadyCancelled,
    joinedAt: resolveRegisteredAt(updatedRecord),
    participationStatus: updatedRecord.registration_status,
    participationSource: updatedRecord.registration_source,
    participationUpdatedAt: resolveRegistrationUpdatedAt(updatedRecord),
    participantsCount,
  };
}

type JoinableActionRow = {
  status: "pending" | "approved" | "rejected" | "cancelled";
  review_state?: ActionRow["review_state"];
  moderation_visibility?: "visible" | "hidden" | null;
  action_phase: ActionPhase;
  action_date: string;
  event_start_time?: string | null;
  published_at?: string | null;
  notes: string | null;
  access_mode?: "public" | "internal" | "invite_link" | null;
};

async function loadJoinableFutureAction(
  supabase: SupabaseClient,
  actionId: string,
  accessScope: "public" | "organization" = "public",
): Promise<JoinableActionRow> {
  const actionResult = await runSingleActionQuery<JoinableActionRow>(
    supabase,
    (query) =>
      query
        .select(ACTION_PARTICIPATION_COLUMNS)
        .eq("id", actionId)
        .maybeSingle(),
  );
  const actionMetadata = actionResult
    ? extractActionMetadataFromNotes(actionResult.notes)
    : null;
  const accessMode = actionResult?.access_mode ?? "public";
  const joinMetadata = accessMode === "internal" ? { groupJoinEnabled: true } : actionMetadata ?? { groupJoinEnabled: false };
  if (
    !actionResult ||
    actionResult.status === "cancelled" ||
    (accessScope === "public" && accessMode !== "public") ||
    (accessScope === "organization" && accessMode !== "public" && accessMode !== "internal") ||
    !isJoinableFuturePreAction(
      actionResult,
      joinMetadata,
    )
  ) {
    const notFoundError = new Error("Action not found.");
    notFoundError.name = "NotFoundError";
    throw notFoundError;
  }
  return actionResult;
}

async function buildExistingMembershipResult(
  supabase: SupabaseClient,
  params: { actionId: string; userId: string },
  existing: ActionRegistrationStatusRow,
  alreadyJoined: boolean,
): Promise<ActionParticipationMutationResult> {
  const participantsCount = await countActiveRegistrationsForAction(supabase, params.actionId);
  return buildMembershipResult({
    alreadyJoined,
    joinedAt: resolveRegisteredAt(existing),
    participationStatus: existing.registration_status,
    participationSource: existing.registration_source,
    participationUpdatedAt: resolveRegistrationUpdatedAt(existing),
    participantsCount,
  });
}

async function insertNewRegistration(
  supabase: SupabaseClient,
  params: { actionId: string; userId: string },
  desiredStatus: ActionRegistrationStatusRow["registration_status"],
  desiredSource: ActionRegistrationStatusRow["registration_source"],
): Promise<ActionParticipationMutationResult> {
  const insertedRecord = await insertActionRegistrationRecord(supabase, {
    actionId: params.actionId,
    userId: params.userId,
    registeredAt: new Date().toISOString(),
    registrationStatus: desiredStatus,
    registrationSource: desiredSource,
  });
  return buildExistingMembershipResult(supabase, params, insertedRecord, false);
}

async function resolveExistingRegistration(
  supabase: SupabaseClient,
  params: { actionId: string; userId: string },
  existing: ActionRegistrationStatusRow,
  desiredStatus: ActionRegistrationStatusRow["registration_status"],
  desiredSource: ActionRegistrationStatusRow["registration_source"],
): Promise<ActionParticipationMutationResult> {
  if (
    existing.registration_status === ACTIVE_PARTICIPATION_STATUS &&
    desiredStatus === PENDING_PARTICIPATION_STATUS
  ) {
    return buildExistingMembershipResult(supabase, params, existing, true);
  }
  if (existing.registration_status === desiredStatus) {
    return buildExistingMembershipResult(supabase, params, existing, desiredStatus === ACTIVE_PARTICIPATION_STATUS);
  }
  const joinedAt = new Date().toISOString();
  try {
    return await updateRegistrationAndBuildResult(supabase, {
      actionId: params.actionId,
      userId: params.userId,
      registeredAt: joinedAt,
      registrationStatus: desiredStatus,
      registrationSource: desiredSource,
      expectedRegistrationStatus: existing.registration_status,
      alreadyJoined:
        desiredStatus === ACTIVE_PARTICIPATION_STATUS &&
        existing.registration_status === ACTIVE_PARTICIPATION_STATUS,
    });
  } catch (error) {
    if (!isRegistrationStateConflict(error)) throw error;
    const latest = await readActionRegistrationRecord(supabase, params);
    const idempotentResult = latest
      ? await buildExistingRegistrationResult(supabase, params, latest, desiredStatus)
      : null;
    if (idempotentResult) return idempotentResult;
    throw new ParticipationStateConflictError();
  }
}

async function insertRegistrationWithRecovery(
  supabase: SupabaseClient,
  params: { actionId: string; userId: string },
  desiredStatus: ActionRegistrationStatusRow["registration_status"],
  desiredSource: ActionRegistrationStatusRow["registration_source"],
): Promise<ActionParticipationMutationResult> {
  const joinedAt = new Date().toISOString();
  try {
    return await insertNewRegistration(supabase, params, desiredStatus, desiredSource);
  } catch (error) {
    if (!(error instanceof Error && "code" in error && (error as { code?: string }).code === "23505")) {
      throw error;
    }
    const duplicateRecord = await readActionRegistrationRecord(supabase, params);
    if (!duplicateRecord) throw error;
    if (duplicateRecord.registration_status === desiredStatus) {
      return buildExistingMembershipResult(supabase, params, duplicateRecord, desiredStatus === ACTIVE_PARTICIPATION_STATUS);
    }
    try {
      return await updateRegistrationAndBuildResult(supabase, {
        actionId: params.actionId,
        userId: params.userId,
        registeredAt: joinedAt,
        registrationStatus: desiredStatus,
        registrationSource: desiredSource,
        expectedRegistrationStatus: duplicateRecord.registration_status,
        alreadyJoined:
          desiredStatus === ACTIVE_PARTICIPATION_STATUS &&
          duplicateRecord.registration_status === ACTIVE_PARTICIPATION_STATUS,
      });
    } catch (updateError) {
      if (!(updateError instanceof RegistrationStateConflictError)) throw updateError;
      const latest = await readActionRegistrationRecord(supabase, params);
      const idempotentResult = latest
        ? await buildExistingRegistrationResult(supabase, params, latest, desiredStatus)
        : null;
      if (idempotentResult) return idempotentResult;
      throw new ParticipationStateConflictError();
    }
  }
}

export async function joinActionParticipation(
  supabase: SupabaseClient,
  params: { actionId: string; userId: string; isAdminLike: boolean; accessScope?: "public" | "organization"; organizationId?: string },
): Promise<ActionParticipationMutationResult> {
  const action = await loadJoinableFutureAction(supabase, params.actionId, params.accessScope);
  if (action.access_mode === "internal") {
    if (params.accessScope !== "organization" || !params.organizationId) {
      const notFoundError = new Error("Action not found.");
      notFoundError.name = "NotFoundError";
      throw notFoundError;
    }
    return mutateInternalActionParticipation(supabase, { ...params, operation: "join" });
  }
  const desiredStatus = params.isAdminLike
    ? ACTIVE_PARTICIPATION_STATUS
    : PENDING_PARTICIPATION_STATUS;
  const desiredSource = params.isAdminLike
    ? ADMIN_PARTICIPATION_SOURCE
    : GROUP_PARTICIPATION_SOURCE;
  const existingResult = await readActionRegistrationRecord(supabase, params);
  return existingResult
    ? resolveExistingRegistration(
        supabase,
        params,
        existingResult,
        desiredStatus,
        desiredSource,
      )
    : insertRegistrationWithRecovery(
        supabase,
        params,
        desiredStatus,
        desiredSource,
      );
}
