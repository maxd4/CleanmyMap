import { z } from "zod";
import { hasPersistedAdministrativeParticipantRejection } from "@/lib/actions/moderation-audit";
import {
  addActionParticipationByAdmin,
  reviewActionParticipation,
} from "@/lib/actions/participation/group-participation";
import { captureActionParticipantImpactSnapshot } from "@/lib/actions/action-participant-impact-notifications";
import type { getSupabaseServerClient } from "@/lib/supabase/server";
import {
  type GroupJoinAction,
  type GroupJoinModerationParams,
  reviewOrAddParticipantSchema,
} from "./route.shared";

type ReviewInput = z.infer<typeof reviewOrAddParticipantSchema>;

export type ReviewMutationResult =
  | Awaited<ReturnType<typeof addActionParticipationByAdmin>>
  | Awaited<ReturnType<typeof reviewActionParticipation>>;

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

export async function prepareReviewMutationState(params: {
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
