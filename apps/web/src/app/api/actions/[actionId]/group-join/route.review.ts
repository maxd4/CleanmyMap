import { NextResponse } from "next/server";
import { z } from "zod";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { canAccessOrganizationAction } from "@/lib/organizations/service";
import { handleApiError, validationErrorResponse } from "@/lib/http/api-errors";
import {
  hasPersistedAdministrativeParticipantRejection,
  normalizeModerationReason,
} from "@/lib/actions/moderation-audit";
import {
  addActionParticipationByAdmin,
  ActionParticipationOperationError,
  reviewActionParticipation,
} from "@/lib/actions/participation/group-participation";
import { POST_ACTION_CLAIM_PARTICIPATION_SOURCE } from "@/lib/actions/participation/group-participation.helpers";
import { refreshProgressionProfile } from "@/lib/gamification/reconciliation/progression-tracking";
import { rebuildUserGamificationBadges } from "@/lib/gamification/badges/rebuild";
import {
  captureActionParticipantImpactSnapshot,
  emitActionParticipantImpactNotifications,
} from "@/lib/actions/action-participant-impact-notifications";
import {
  type ActionParticipantImpactSnapshot,
} from "@/lib/actions/participation/group-participation-read";
import {
  type GroupJoinAuditErrorStage,
  type GroupJoinAction,
  type GroupJoinModerationParams,
  type GroupJoinRouteContext,
  type ModerationAuditAppender,
  getAdminParticipationOperation,
  loadGroupJoinAction,
  resolveGroupJoinRequestContext,
  reviewOrAddParticipantSchema,
} from "./route.shared";

type ReviewInput = z.infer<typeof reviewOrAddParticipantSchema>;
type ReviewAuditContext = {
  actorUserId: string;
  operation: string;
  reason: string | null;
  targetUserId: string | null;
};

type ReviewAuditErrorAppender = ReturnType<typeof createReviewAuditHandlers>["appendError"];

async function loadReviewableAction(
  supabase: ReturnType<typeof getSupabaseServerClient>,
  actionId: string,
  userId: string,
  resolveAdminAuditIdentity: GroupJoinModerationParams["resolveAdminAuditIdentity"],
  operation: string,
  reason: string | null,
  targetUserId: string | null,
  appendError: ReviewAuditErrorAppender,
): Promise<{ action: GroupJoinAction } | { response: Response }> {
  const action = await loadGroupJoinAction(supabase, actionId);
  if (action?.access_mode === "internal" && !(await canAccessOrganizationAction(userId, actionId))) {
    return { response: NextResponse.json({ error: "Action introuvable." }, { status: 404 }) };
  }
  if (
    action &&
    action.status === "approved" ||
    action && action.status !== "cancelled" && action.action_phase === "pre_action"
  ) {
    return { action };
  }
  const adminIdentity = await resolveAdminAuditIdentity(userId);
  if (adminIdentity) {
    await appendError({
      actorUserId: adminIdentity.actorUserId,
      operation,
      reason,
      targetUserId,
      stage: "lookup",
      partialMutation: false,
    });
  }
  return { response: NextResponse.json({ error: "Action introuvable." }, { status: 404 }) };
}

async function prepareReviewModeration({
  action,
  actionId,
  appendError,
  canOverrideActionParticipants,
  data,
  resolveReviewerAccess,
  supabase,
  userId,
}: {
  action: GroupJoinAction;
  actionId: string;
  appendError: ReviewAuditErrorAppender;
  canOverrideActionParticipants: GroupJoinModerationParams["canOverrideActionParticipants"];
  data: ReviewInput;
  resolveReviewerAccess: GroupJoinModerationParams["resolveReviewerAccess"];
  supabase: ReturnType<typeof getSupabaseServerClient>;
  userId: string;
}): Promise<{ ok: true; access: Extract<Awaited<ReturnType<GroupJoinModerationParams["resolveReviewerAccess"]>>, { ok: true }>; reason: string | null; auditContext: ReviewAuditContext | null } | { ok: false; response: Response }> {
  const access = await resolveReviewerAccess({
    supabase,
    actionId,
    creatorUserId: action.created_by_clerk_id,
    actorUserId: userId,
  });
  if (!access.ok) {
    return { ok: false, response: NextResponse.json({ error: "Vous n'êtes pas autorisé à modérer cette file." }, { status: 403 }) };
  }
  const adminOperation = getAdminParticipationOperation(data);
  const adminOverrideOperation = canOverrideActionParticipants(access.identity)
    ? adminOperation
    : null;
  const reasonRequired = adminOverrideOperation === "admin_add_participant" || adminOverrideOperation === "admin_review_reject";
  const reason = normalizeModerationReason(data.reason, { required: reasonRequired });
  const auditContext = adminOverrideOperation
    ? {
        actorUserId: access.identity?.userId ?? userId,
        operation: adminOverrideOperation,
        reason,
        targetUserId: getReviewTargetUserId(data),
      }
    : null;
  if (adminOverrideOperation && reasonRequired && !reason) {
    if (!auditContext) return { ok: false, response: NextResponse.json({ error: "Opération admin non résolue." }, { status: 400 }) };
    await appendError({
      actorUserId: auditContext.actorUserId,
      operation: auditContext.operation,
      reason: auditContext.reason,
      targetUserId: auditContext.targetUserId,
      stage: "lookup",
      partialMutation: false,
    });
    return { ok: false, response: NextResponse.json({ error: "Un motif d'au moins 5 caractères est requis pour cette opération de modération." }, { status: 400 }) };
  }
  return { ok: true, access, reason, auditContext };
}

function createReviewAuditHandlers(
  trimmedActionId: string,
  appendActionModerationAudit: ModerationAuditAppender,
) {
  let recorded = false;
  const appendOnce: ModerationAuditAppender = async (audit) => {
    if (recorded) return;
    recorded = true;
    await appendActionModerationAudit(audit);
  };
  const appendError = async (params: {
    actorUserId: string;
    operation: string;
    reason: string | null;
    targetUserId?: string | null;
    stage: GroupJoinAuditErrorStage;
    partialMutation: boolean;
  }) => {
    await appendOnce({
      operationId: `action-group-join-${trimmedActionId}-${Date.now()}`,
      actorUserId: params.actorUserId,
      targetActionId: trimmedActionId,
      operation: params.operation,
      outcome: "error",
      reason: params.reason,
      ...(params.targetUserId ? { targetUserId: params.targetUserId } : {}),
      details: { stage: params.stage, partialMutation: params.partialMutation },
    });
  };
  return { appendOnce, appendError };
}

function getReviewTargetUserId(data: ReviewInput): string | null {
  return "participantUserId" in data ? data.participantUserId : null;
}

function getReviewSuccessOperation(
  data: ReviewInput,
  result: { previousValue?: { participationStatus?: string } | null },
  isPostActionClaim: boolean,
): string {
  if (isPostActionClaim) return "post_action_claim_review";
  if ("participantUserId" in data) return "admin_add_participant";
  if (data.decision === "reject" && result.previousValue?.participationStatus === "confirmed") {
    return "admin_remove_participant";
  }
  return `admin_review_${data.decision}`;
}

type ReviewMutationResult =
  | Awaited<ReturnType<typeof addActionParticipationByAdmin>>
  | Awaited<ReturnType<typeof reviewActionParticipation>>;

function shouldReconcileParticipantImpact(data: ReviewInput, result: ReviewMutationResult, staleRegistrationRequest: boolean) {
  if (staleRegistrationRequest) return false;
  const administrativelyAdded = "participantUserId" in data;
  const accepted = "decision" in data && data.decision === "accept";
  const wasConfirmed = result.previousValue?.participationStatus === "confirmed";
  const alreadyRejected = "decision" in data && data.decision === "reject"
    && "alreadyReviewed" in result && result.alreadyReviewed === true;
  return administrativelyAdded || accepted || wasConfirmed || alreadyRejected;
}

async function reconcileParticipantProgression(
  supabase: ReturnType<typeof getSupabaseServerClient>,
  participantUserId: string,
) {
  try {
    await refreshProgressionProfile(supabase, participantUserId, { reconcileLegacyImpact: true });
    await rebuildUserGamificationBadges(supabase, participantUserId);
  } catch (error) {
    // Keep the persisted participation transition idempotent when reconciliation is unavailable.
    console.error("Post-review progression reconciliation failed", { errorName: error instanceof Error ? error.name : "unknown" });
  }
}

async function recordReviewSuccess(params: {
  administrativeRejectionRetry: boolean;
  staleRegistrationRequest: boolean;
  isPostActionClaim: boolean;
  access: Extract<Awaited<ReturnType<GroupJoinModerationParams["resolveReviewerAccess"]>>, { ok: true }>;
  canOverrideActionParticipants: GroupJoinModerationParams["canOverrideActionParticipants"];
  appendAudit: ModerationAuditAppender;
  actionId: string;
  userId: string;
  data: ReviewInput;
  reason: string | null;
  result: ReviewMutationResult;
}) {
  const shouldRecord = !params.administrativeRejectionRetry && !params.staleRegistrationRequest
    && (params.isPostActionClaim || params.canOverrideActionParticipants(params.access.identity));
  if (!shouldRecord) return;
  const { actionId, userId, data, reason, result, access } = params;
  await params.appendAudit({
    operationId: `action-group-join-${actionId}-${Date.now()}`,
    actorUserId: access.identity?.userId ?? userId,
    targetActionId: actionId,
    operation: getReviewSuccessOperation(data, result, params.isPostActionClaim),
    outcome: "success",
    reason,
    previousValue: result.previousValue,
    newValue: result.newValue,
    targetUserId: result.participantUserId,
    details: {
      participantUserId: result.participantUserId,
      participationStatus: result.participationStatus,
      participationSource: result.participationSource,
      decision: "decision" in data ? data.decision : "accept",
    },
  });
}

async function finalizeReviewResult(params: {
  supabase: ReturnType<typeof getSupabaseServerClient>;
  actionId: string;
  userId: string;
  data: ReviewInput;
  access: Extract<Awaited<ReturnType<GroupJoinModerationParams["resolveReviewerAccess"]>>, { ok: true }>;
  reason: string | null;
  result: ReviewMutationResult;
  previousImpactSnapshot: ActionParticipantImpactSnapshot | null;
  administrativeRejectionRetry?: boolean;
  appendAudit: ModerationAuditAppender;
  canOverrideActionParticipants: GroupJoinModerationParams["canOverrideActionParticipants"];
}) {
  const {
    actionId,
    data,
    result,
  } = params;
  const administrativeRejectionRetry = params.administrativeRejectionRetry === true;
  const alreadyReviewed = "alreadyReviewed" in result && result.alreadyReviewed === true;
  const staleRegistrationRequest =
    "requestKind" in data && data.requestKind === "registration_request" && alreadyReviewed;
  const isPostActionClaim = result.participationSource === POST_ACTION_CLAIM_PARTICIPATION_SOURCE;
  if (shouldReconcileParticipantImpact(data, result, staleRegistrationRequest)) {
    await reconcileParticipantProgression(params.supabase, result.participantUserId);
  }
  await recordReviewSuccess({
    ...params,
    administrativeRejectionRetry,
    staleRegistrationRequest,
    isPostActionClaim,
  });

  if (params.previousImpactSnapshot && !administrativeRejectionRetry) {
    await emitActionParticipantImpactNotifications({
      supabase: params.supabase,
      actionId,
      previousSnapshot: params.previousImpactSnapshot,
      persistedRevision:
        !alreadyReviewed && result.updatedAt
          ? `participant:${result.participantUserId}:${result.updatedAt}`
          : null,
    });
  }

  return NextResponse.json({
    status: "ok",
    actionId,
    participantId: "participantId" in data ? data.participantId : result.participantUserId,
    participantUserId: result.participantUserId,
    decision: "decision" in data ? data.decision : "accept",
    participationStatus: result.participationStatus,
    participationSource: result.participationSource,
    alreadyReviewed,
    joinedAt: result.joinedAt,
    updatedAt: result.updatedAt,
    participantsCount: result.participantsCount,
  });
}

async function recordReviewError(
  error: unknown,
  context: ReviewAuditContext | null,
  data: ReviewInput,
  userId: string,
  resolveAdminAuditIdentity: GroupJoinModerationParams["resolveAdminAuditIdentity"],
  appendError: ReturnType<typeof createReviewAuditHandlers>["appendError"],
) {
  if (context) {
    const operationError =
      error instanceof ActionParticipationOperationError ? error : null;
    const stage: GroupJoinAuditErrorStage = operationError?.stage ??
      (error instanceof Error &&
      (error.name === "NotFoundError" || error.name === "ValidationError")
        ? "lookup"
        : "participation_update");
    await appendError({
      actorUserId: context.actorUserId,
      operation: context.operation,
      reason: context.reason,
      targetUserId: operationError?.targetUserId ?? context.targetUserId,
      stage,
      partialMutation: operationError?.partialMutation ?? false,
    });
    return;
  }
  const adminIdentity = await resolveAdminAuditIdentity(userId);
  if (adminIdentity) {
    await appendError({
      actorUserId: adminIdentity.actorUserId,
      operation: getAdminParticipationOperation(data),
      reason: normalizeModerationReason(data.reason),
      targetUserId: getReviewTargetUserId(data),
      stage: "lookup",
      partialMutation: false,
    });
  }
}

async function respondToReviewError(
  error: unknown,
  auditContext: ReviewAuditContext | null,
  data: ReviewInput,
  userId: string,
  resolveAdminAuditIdentity: GroupJoinModerationParams["resolveAdminAuditIdentity"],
  appendError: ReviewAuditErrorAppender,
) {
  await recordReviewError(error, auditContext, data, userId, resolveAdminAuditIdentity, appendError);
  if (error instanceof Error && error.name === "NotFoundError") {
    return NextResponse.json({ error: "Demande introuvable." }, { status: 404 });
  }
  if (error instanceof Error && error.name === "ValidationError") {
    return validationErrorResponse({ participantId: [error.message] });
  }
  return handleApiError(error, "POST /api/actions/:actionId/group-join");
}

async function applyReviewMutation(params: {
  supabase: ReturnType<typeof getSupabaseServerClient>;
  actionId: string;
  userId: string;
  data: ReviewInput;
  actionPhase: GroupJoinAction["action_phase"];
  administrativeRejectionRetry: boolean;
}) {
  if ("participantUserId" in params.data) {
    return addActionParticipationByAdmin(params.supabase, {
      actionId: params.actionId,
      targetUserId: params.data.participantUserId,
      actionPhase: params.actionPhase,
    });
  }
  return reviewActionParticipation(params.supabase, {
    actionId: params.actionId,
    participantId: params.data.participantId,
    decision: params.data.decision,
    reviewerUserId: params.userId,
    actionPhase: params.actionPhase,
    allowAdministrativeRejectionRetry: params.administrativeRejectionRetry,
    requirePending:
      params.data.requestKind === "registration_request" ||
      params.data.requestKind === "post_action_claim",
  });
}

async function resolveReviewModeration(params: {
  actionId: string;
  userId: string;
  data: ReviewInput;
  resolveAdminAuditIdentity: GroupJoinModerationParams["resolveAdminAuditIdentity"];
  appendError: ReviewAuditErrorAppender;
  canOverrideActionParticipants: GroupJoinModerationParams["canOverrideActionParticipants"];
  resolveReviewerAccess: GroupJoinModerationParams["resolveReviewerAccess"];
}) {
  const supabase = getSupabaseServerClient(true);
  const actionResolution = await loadReviewableAction(
    supabase,
    params.actionId,
    params.userId,
    params.resolveAdminAuditIdentity,
    getAdminParticipationOperation(params.data),
    normalizeModerationReason(params.data.reason),
    getReviewTargetUserId(params.data),
    params.appendError,
  );
  if ("response" in actionResolution) return { ok: false as const, response: actionResolution.response };
  const moderation = await prepareReviewModeration({
    action: actionResolution.action,
    actionId: params.actionId,
    appendError: params.appendError,
    canOverrideActionParticipants: params.canOverrideActionParticipants,
    data: params.data,
    resolveReviewerAccess: params.resolveReviewerAccess,
    supabase,
    userId: params.userId,
  });
  if (!moderation.ok) return moderation;
  return { ok: true as const, supabase, action: actionResolution.action, moderation };
}

async function prepareReviewMutationState(params: {
  supabase: ReturnType<typeof getSupabaseServerClient>;
  actionId: string;
  userId: string;
  data: ReviewInput;
  action: GroupJoinAction;
  access: Extract<Awaited<ReturnType<GroupJoinModerationParams["resolveReviewerAccess"]>>, { ok: true }>;
  canOverrideActionParticipants: GroupJoinModerationParams["canOverrideActionParticipants"];
}) {
  const { data, action, access } = params;
  const administrativeRejectionRetry = "decision" in data && data.decision === "reject"
    && !("requestKind" in data && data.requestKind)
    && params.canOverrideActionParticipants(access.identity)
    ? await hasPersistedAdministrativeParticipantRejection({ actionId: params.actionId, participantUserId: data.participantId }).catch((error: unknown) => {
      console.error("Administrative rejection retry lookup failed", { errorName: error instanceof Error ? error.name : "unknown" });
      return false;
    })
    : false;
  const previousImpactSnapshot = await captureActionParticipantImpactSnapshot(params.supabase, params.actionId);
  const result = await applyReviewMutation({
    supabase: params.supabase,
    actionId: params.actionId,
    userId: params.userId,
    data,
    actionPhase: action.action_phase,
    administrativeRejectionRetry,
  });
  return { administrativeRejectionRetry, previousImpactSnapshot, result };
}

export async function handleGroupJoinReview(
  request: Request,
  ctx: GroupJoinRouteContext,
  params: GroupJoinModerationParams,
) {
  const { userId, resolveReviewerAccess, canOverrideActionParticipants, appendActionModerationAudit, resolveAdminAuditIdentity } = params;
  const context = await resolveGroupJoinRequestContext(request, ctx, reviewOrAddParticipantSchema);
  if (!context.ok) return context.response;
  const parsed = { success: true as const, data: context.parsed };
  const { trimmedActionId } = context;

  const {
    appendOnce: appendAdminParticipationAuditOnce,
    appendError: appendAdminParticipationError,
  } = createReviewAuditHandlers(
    trimmedActionId,
    appendActionModerationAudit,
  );
  let adminParticipationAuditContext: ReviewAuditContext | null = null;

  try {
    const prepared = await resolveReviewModeration({
      actionId: trimmedActionId,
      userId,
      data: parsed.data,
      resolveAdminAuditIdentity,
      appendError: appendAdminParticipationError,
      canOverrideActionParticipants,
      resolveReviewerAccess,
    });
    if (!prepared.ok) return prepared.response;
    const { supabase, action: actionResult, moderation } = prepared;
    const { access, reason } = moderation;
    adminParticipationAuditContext = moderation.auditContext;
    const mutationState = await prepareReviewMutationState({
      supabase,
      actionId: trimmedActionId,
      userId,
      data: parsed.data,
      action: actionResult,
      access,
      canOverrideActionParticipants,
    });
    return await finalizeReviewResult({
      supabase,
      actionId: trimmedActionId,
      userId,
      data: parsed.data,
      access,
      reason,
      ...mutationState,
      appendAudit: appendAdminParticipationAuditOnce,
      canOverrideActionParticipants,
    });
  } catch (error) {
    return respondToReviewError(
      error,
      adminParticipationAuditContext,
      parsed.data,
      userId,
      resolveAdminAuditIdentity,
      appendAdminParticipationError,
    );
  }
}
