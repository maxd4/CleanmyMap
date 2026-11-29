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
    userId,
    data,
    access,
    reason,
    result,
    appendAudit,
    canOverrideActionParticipants,
  } = params;
  const administrativeRejectionRetry = params.administrativeRejectionRetry === true;
  const alreadyReviewed = "alreadyReviewed" in result && result.alreadyReviewed === true;
  const staleRegistrationRequest =
    "requestKind" in data && data.requestKind === "registration_request" && alreadyReviewed;
  const isPostActionClaim = result.participationSource === POST_ACTION_CLAIM_PARTICIPATION_SOURCE;

  const wasConfirmed = result.previousValue?.participationStatus === "confirmed";
  const alreadyRejectedTransition = alreadyReviewed && "decision" in data && data.decision === "reject";
  const requiresImpactReconciliation =
    !staleRegistrationRequest &&
    ("participantUserId" in data || data.decision === "accept" || wasConfirmed || alreadyRejectedTransition);
  if (requiresImpactReconciliation) {
    let progressionRefreshed = false;
    try {
      await refreshProgressionProfile(params.supabase, result.participantUserId, {
        reconcileLegacyImpact: true,
      });
      progressionRefreshed = true;
    } catch {
      // The participation mutation is already persisted. Keep the HTTP
      // transition idempotent, but do not refresh badges from a stale Mohs
      // projection; a later retry can converge the same user again.
    }
    if (progressionRefreshed) {
      await rebuildUserGamificationBadges(params.supabase, result.participantUserId).catch(() => null);
    }
  }

  if (
    !administrativeRejectionRetry &&
    !staleRegistrationRequest &&
    (isPostActionClaim || canOverrideActionParticipants(access.identity))
  ) {
    await appendAudit({
      operationId: `action-group-join-${actionId}-${Date.now()}`,
      actorUserId: access.identity?.userId ?? userId,
      targetActionId: actionId,
      operation: getReviewSuccessOperation(data, result, isPostActionClaim),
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
    const supabase = getSupabaseServerClient(true);
    const actionResolution = await loadReviewableAction(
      supabase,
      trimmedActionId,
      userId,
      resolveAdminAuditIdentity,
      getAdminParticipationOperation(parsed.data),
      normalizeModerationReason(parsed.data.reason),
      getReviewTargetUserId(parsed.data),
      appendAdminParticipationError,
    );
    if ("response" in actionResolution) return actionResolution.response;
    const actionResult = actionResolution.action;
    const moderation = await prepareReviewModeration({
      action: actionResult,
      actionId: trimmedActionId,
      appendError: appendAdminParticipationError,
      canOverrideActionParticipants,
      data: parsed.data,
      resolveReviewerAccess,
      supabase,
      userId,
    });
    if (!moderation.ok) return moderation.response;
    const { access, reason } = moderation;
    adminParticipationAuditContext = moderation.auditContext;
    const administrativeRejectionRetry =
      "decision" in parsed.data &&
      parsed.data.decision === "reject" &&
      !("requestKind" in parsed.data && parsed.data.requestKind) &&
      canOverrideActionParticipants(access.identity)
        ? await hasPersistedAdministrativeParticipantRejection({
            actionId: trimmedActionId,
            participantUserId: parsed.data.participantId,
          }).catch(() => false)
        : false;
    const previousImpactSnapshot: ActionParticipantImpactSnapshot | null =
      await captureActionParticipantImpactSnapshot(supabase, trimmedActionId);

    const result =
      "participantUserId" in parsed.data
        ? await addActionParticipationByAdmin(supabase, {
            actionId: trimmedActionId,
            targetUserId: parsed.data.participantUserId,
            actionPhase: actionResult.action_phase,
          })
        : await reviewActionParticipation(supabase, {
            actionId: trimmedActionId,
            participantId: parsed.data.participantId,
            decision: parsed.data.decision,
            reviewerUserId: userId,
            actionPhase: actionResult.action_phase,
            allowAdministrativeRejectionRetry: administrativeRejectionRetry,
            requirePending:
              parsed.data.requestKind === "registration_request" ||
              parsed.data.requestKind === "post_action_claim",
          });
    return await finalizeReviewResult({
      supabase,
      actionId: trimmedActionId,
      userId,
      data: parsed.data,
      access,
      reason,
      result,
      previousImpactSnapshot,
      administrativeRejectionRetry,
      appendAudit: appendAdminParticipationAuditOnce,
      canOverrideActionParticipants,
    });
  } catch (error) {
    await recordReviewError(
      error,
      adminParticipationAuditContext,
      parsed.data,
      userId,
      resolveAdminAuditIdentity,
      appendAdminParticipationError,
    );
    if (error instanceof Error) {
      if (error.name === "NotFoundError") {
        return NextResponse.json(
          { error: "Demande introuvable." },
          { status: 404 },
        );
      }
      if (error.name === "ValidationError") {
        return validationErrorResponse({
          participantId: [error.message],
        });
      }
    }

    return handleApiError(error, "POST /api/actions/:actionId/group-join");
  }
}
