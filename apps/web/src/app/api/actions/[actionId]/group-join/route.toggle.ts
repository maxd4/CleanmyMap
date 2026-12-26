import { NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { canAccessOrganizationAction } from "@/lib/organizations/service";
import { handleApiError, validationErrorResponse } from "@/lib/http/api-errors";
import {
  extractActionMetadataFromNotes,
  setActionGroupJoinEnabledInNotes,
} from "@/lib/actions/metadata";
import {
  type GroupJoinRouteContext,
  type GroupJoinModerationParams,
  type ModerationAuditAppender,
  toggleSchema,
  resolveCanonicalClerkUserId,
  loadGroupJoinAction,
  resolveGroupJoinRequestContext,
} from "./route.shared";

type ToggleAuditContext = {
  actorUserId: string;
  targetUserId: string | null;
  previousValue: { groupJoinEnabled: boolean };
  newValue: { groupJoinEnabled: boolean };
};

async function recordToggleError({
  actionId,
  actionKnown,
  appendAudit,
  auditContext,
  resolveAdminAuditIdentity,
  userId,
}: {
  actionId: string;
  actionKnown: boolean;
  appendAudit: ModerationAuditAppender;
  auditContext: ToggleAuditContext | null;
  resolveAdminAuditIdentity: GroupJoinModerationParams["resolveAdminAuditIdentity"];
  userId: string;
}) {
  if (auditContext) {
    await appendAudit({
      operationId: `action-group-join-toggle-${actionId}-${Date.now()}`,
      actorUserId: auditContext.actorUserId,
      targetActionId: actionId,
      operation: "toggle_group_join",
      outcome: "error",
      previousValue: auditContext.previousValue,
      newValue: auditContext.newValue,
      ...(auditContext.targetUserId
        ? { targetUserId: auditContext.targetUserId }
        : {}),
      details: { stage: "update", partialMutation: false },
    });
    return;
  }
  if (!actionKnown) {
    const adminIdentity = await resolveAdminAuditIdentity(userId);
    if (adminIdentity) {
      await appendAudit({
        operationId: `action-group-join-toggle-${actionId}-${Date.now()}`,
        actorUserId: adminIdentity.actorUserId,
        targetActionId: actionId,
        operation: "toggle_group_join",
        outcome: "error",
        details: { stage: "lookup", partialMutation: false },
      });
    }
  }
}

async function resolveToggleAction(params: {
  supabase: ReturnType<typeof getSupabaseServerClient>;
  actionId: string;
  userId: string;
  resolveAdminAuditIdentity: GroupJoinModerationParams["resolveAdminAuditIdentity"];
  appendAuditOnce: ModerationAuditAppender;
}): Promise<
  | { ok: true; action: NonNullable<Awaited<ReturnType<typeof loadGroupJoinAction>>> }
  | { ok: false; response: Response; actionKnown: boolean }
> {
  const action = await loadGroupJoinAction(params.supabase, params.actionId);
  if (!action) {
    const adminIdentity = await params.resolveAdminAuditIdentity(params.userId);
    if (adminIdentity) {
      await params.appendAuditOnce({
        operationId: `action-group-join-toggle-${params.actionId}-${Date.now()}`,
        actorUserId: adminIdentity.actorUserId,
        targetActionId: params.actionId,
        operation: "toggle_group_join",
        outcome: "error",
        details: { stage: "lookup", partialMutation: false },
      });
    }
    return { ok: false, response: NextResponse.json({ error: "Action introuvable." }, { status: 404 }), actionKnown: false };
  }
  if (action.access_mode === "internal" && !(await canAccessOrganizationAction(params.userId, params.actionId))) {
    return { ok: false, response: NextResponse.json({ error: "Action introuvable." }, { status: 404 }), actionKnown: false };
  }
  if (action.status === "cancelled" || (action.status !== "approved" && action.action_phase !== "pre_action")) {
    return {
      ok: false,
      response: validationErrorResponse({ actionId: ["Le formulaire ne peut être modifié qu'en pré-action ou après validation."] }),
      actionKnown: true,
    };
  }
  return { ok: true, action };
}

async function persistGroupJoinSetting(params: {
  supabase: ReturnType<typeof getSupabaseServerClient>;
  actionId: string;
  updatedNotes: string | null;
  auditContext: ToggleAuditContext | null;
  appendAuditOnce: ModerationAuditAppender;
}) {
  const updateResult = await params.supabase
    .from("actions")
    .update({ notes: params.updatedNotes })
    .eq("id", params.actionId)
    .select("id, notes")
    .single();
  if (updateResult.error || !updateResult.data) throw new Error("Action update failed.");
  const updatedMetadata = extractActionMetadataFromNotes(updateResult.data.notes ?? params.updatedNotes);
  if (params.auditContext) {
    await params.appendAuditOnce({
      operationId: `action-group-join-toggle-${params.actionId}-${Date.now()}`,
      actorUserId: params.auditContext.actorUserId,
      targetActionId: params.actionId,
      operation: "toggle_group_join",
      outcome: "success",
      previousValue: params.auditContext.previousValue,
      newValue: { groupJoinEnabled: updatedMetadata.groupJoinEnabled },
      ...(params.auditContext.targetUserId ? { targetUserId: params.auditContext.targetUserId } : {}),
    });
  }
  return NextResponse.json({ status: "ok", actionId: params.actionId, groupJoinEnabled: updatedMetadata.groupJoinEnabled });
}

export async function handleGroupJoinToggle(
  request: Request,
  ctx: GroupJoinRouteContext,
  params: GroupJoinModerationParams,
) {
  const { userId, resolveReviewerAccess, canOverrideActionParticipants, appendActionModerationAudit, resolveAdminAuditIdentity } = params;
  const context = await resolveGroupJoinRequestContext(request, ctx, toggleSchema);
  if (!context.ok) return context.response;
  const parsed = { success: true as const, data: context.parsed };
  const { trimmedActionId } = context;

  let toggleAdminAuditRecorded = false;
  let toggleAdminAuditContext: ToggleAuditContext | null = null;
  let toggleActionKnown = false;
  const appendToggleAuditOnce: ModerationAuditAppender = async (audit) => {
    if (toggleAdminAuditRecorded) {
      return;
    }
    toggleAdminAuditRecorded = true;
    await appendActionModerationAudit(audit);
  };

  try {
    const supabase = getSupabaseServerClient(true);
    const resolution = await resolveToggleAction({
      supabase,
      actionId: trimmedActionId,
      userId,
      resolveAdminAuditIdentity,
      appendAuditOnce: appendToggleAuditOnce,
    });
    toggleActionKnown = resolution.ok || resolution.actionKnown;
    if (!resolution.ok) return resolution.response;
    const actionResult = resolution.action;

    const access = await resolveReviewerAccess({
      supabase,
      actionId: trimmedActionId,
      creatorUserId: actionResult.created_by_clerk_id,
      actorUserId: userId,
    });
    const actorUserId = access.identity?.userId ?? userId;

    if (!access.ok) {
      return NextResponse.json(
        { error: "Vous n'êtes pas autorisé à modifier ce formulaire." },
        { status: 403 },
      );
    }

    const shouldAuditToggle =
      Boolean(access.identity) &&
      canOverrideActionParticipants(access.identity) &&
      actorUserId !== actionResult.created_by_clerk_id;
    const previousValue = {
      groupJoinEnabled: extractActionMetadataFromNotes(actionResult.notes)
        .groupJoinEnabled,
    };
    if (shouldAuditToggle) {
      toggleActionKnown = true;
      toggleAdminAuditContext = {
        actorUserId,
        targetUserId: resolveCanonicalClerkUserId(
          actionResult.created_by_clerk_id,
        ),
        previousValue,
        newValue: { groupJoinEnabled: parsed.data.groupJoinEnabled },
      };
    }

    const updatedNotes = setActionGroupJoinEnabledInNotes(
      actionResult.notes,
      parsed.data.groupJoinEnabled,
    );

    return await persistGroupJoinSetting({
      supabase,
      actionId: trimmedActionId,
      updatedNotes,
      auditContext: toggleAdminAuditContext,
      appendAuditOnce: appendToggleAuditOnce,
    });
  } catch (error) {
    await recordToggleError({
      actionId: trimmedActionId,
      actionKnown: toggleActionKnown,
      appendAudit: appendToggleAuditOnce,
      auditContext: toggleAdminAuditContext,
      resolveAdminAuditIdentity,
      userId,
    });
    return handleApiError(error, "PATCH /api/actions/:actionId/group-join");
  }
}
