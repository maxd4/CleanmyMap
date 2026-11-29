import { NextResponse } from "next/server";
import {
  getCurrentUserIdentity,
  requireAuthenticatedAccess,
} from "@/lib/authz";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { normalizeActionId } from "@/lib/actions/action-id";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import { handleApiError, validationErrorResponse } from "@/lib/http/api-errors";
import {
  canReviewActionParticipants,
  canOverrideActionParticipants,
} from "@/lib/actions/permissions";
import { appendActionModerationAudit } from "@/lib/actions/moderation-audit";
import { loadCanonicalActionOrganizerIdsForAction } from "@/lib/actions/participation/organizers";
import { cancelActionParticipation } from "@/lib/actions/participation/group-participation";
import { refreshProgressionProfile } from "@/lib/gamification/reconciliation/progression-tracking";
import { handleGroupJoinQueue } from "./route.queue";
import { handleGroupJoinReview } from "./route.review";
import { handleGroupJoinToggle } from "./route.toggle";
import type {
  GroupJoinRouteContext,
  ModerationAuditAppender,
  ReviewerAccess,
  ReviewerAccessResolver,
} from "./route.shared";

export const runtime = "nodejs";
// Justification Vercel: la jonction est resolue par action et par utilisateur, donc pas de cache.
export const dynamic = "force-dynamic";

const appendModerationAudit: ModerationAuditAppender = async (params) => {
  await appendActionModerationAudit(params);
};

async function resolveAdminAuditIdentity(
  fallbackUserId?: string,
): Promise<{ actorUserId: string } | null> {
  try {
    const identity = await getCurrentUserIdentity();
    if (!identity || !canOverrideActionParticipants(identity)) {
      return null;
    }
    const actorUserId = identity.userId ?? fallbackUserId ?? null;
    return actorUserId ? { actorUserId } : null;
  } catch {
    return null;
  }
}

async function resolveGroupJoinUserId(operation: string): Promise<string | null> {
  try {
    const identity = await getCurrentUserIdentity();
    return identity?.userId ?? null;
  } catch (error) {
    console.warn(`[group-join] Clerk auth unavailable during ${operation}`, {
      error: error instanceof Error ? error.message : String(error),
    });
    return null;
  }
}

export const resolveReviewerAccess: ReviewerAccessResolver = async (params) => {
  const identity = await getCurrentUserIdentity();
  if (canOverrideActionParticipants(identity)) {
    return {
      ok: true,
      identity,
    } satisfies ReviewerAccess;
  }

  const permissionIdentity = {
    userId: params.actorUserId,
    role: identity?.role ?? null,
    activeRole: identity?.activeRole ?? null,
  };
  const organizerIds = await loadCanonicalActionOrganizerIdsForAction(
    params.supabase,
    params.actionId,
  );
  if (
    canReviewActionParticipants(
      permissionIdentity,
      { createdByClerkId: params.creatorUserId },
      organizerIds,
    )
  ) {
    return {
      ok: true,
      identity,
    } satisfies ReviewerAccess;
  }

  return { ok: false } satisfies ReviewerAccess;
};

export async function PATCH(
  request: Request,
  ctx: GroupJoinRouteContext,
) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) {
    return unauthorizedJsonResponse();
  }

  return handleGroupJoinToggle(request, ctx, {
    userId: access.userId,
    resolveReviewerAccess,
    canOverrideActionParticipants,
    appendActionModerationAudit: appendModerationAudit,
    resolveAdminAuditIdentity,
  });
}

export async function GET(
  request: Request,
  ctx: GroupJoinRouteContext,
) {
  const userId = await resolveGroupJoinUserId(
    "GET /api/actions/:actionId/group-join",
  );
  return handleGroupJoinQueue(request, ctx, {
    userId,
    resolveReviewerAccess,
  });
}

export async function POST(
  request: Request,
  ctx: GroupJoinRouteContext,
) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) {
    return unauthorizedJsonResponse();
  }

  return handleGroupJoinReview(request, ctx, {
    userId: access.userId,
    resolveReviewerAccess,
    canOverrideActionParticipants,
    appendActionModerationAudit: appendModerationAudit,
    resolveAdminAuditIdentity,
  });
}

export async function DELETE(
  request: Request,
  ctx: GroupJoinRouteContext,
) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) {
    return unauthorizedJsonResponse();
  }
  const { userId } = access;

  const { actionId } = await ctx.params;
  const trimmedActionId = normalizeActionId(actionId);
  if (!trimmedActionId) {
    return validationErrorResponse({
      actionId: ["Identifiant d'action manquant."],
    });
  }

  try {
    const supabase = getSupabaseServerClient(true);
    let organizationId: string | undefined;
    const body = await request.json().catch(() => null) as { organizationId?: unknown } | null;
    if (typeof body?.organizationId === "string") {
      const organization = await import("@/lib/organizations/service");
      const workspace = await organization.readOrganization(userId, body.organizationId, 0);
      if (!workspace.actions.some(({ id }) => id === trimmedActionId)) {
        return NextResponse.json({ error: "Action introuvable." }, { status: 404 });
      }
      organizationId = body.organizationId;
    }
    const result = await cancelActionParticipation(supabase, {
      actionId: trimmedActionId,
      userId,
      organizationId,
    });

    await refreshProgressionProfile(supabase, userId, {
      reconcileLegacyImpact: true,
    }).catch(() => null);

    return NextResponse.json({
      status: "ok",
      actionId: trimmedActionId,
      alreadyCancelled: result.alreadyCancelled,
      joinedAt: result.joinedAt,
      participationStatus: result.participationStatus,
      participationSource: result.participationSource,
      participationUpdatedAt: result.participationUpdatedAt,
      participantsCount: result.participantsCount,
    });
  } catch (error) {
    if (error instanceof Error && error.name === "NotFoundError") {
      return NextResponse.json(
        { error: "Participation introuvable." },
        { status: 404 },
      );
    }

    return handleApiError(error, "DELETE /api/actions/:actionId/group-join");
  }
}
