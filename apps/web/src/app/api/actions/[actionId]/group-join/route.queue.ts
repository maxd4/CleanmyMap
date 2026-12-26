import { NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { canAccessOrganizationAction } from "@/lib/organizations/service";
import { handleApiError } from "@/lib/http/api-errors";
import { extractActionMetadataFromNotes } from "@/lib/actions/metadata";
import { summarizeCollectionAttributions } from "@/lib/actions/action-collection-balance";
import { loadActionParticipantImpactSnapshot } from "@/lib/actions/participation/group-participation-impact-read";
import type { ActionPhase } from "@/lib/actions/types";
import {
  loadActionParticipationReviews,
  searchActionParticipationCandidates,
} from "@/lib/actions/participation/group-participation";
import {
  type GroupJoinRouteContext,
  loadGroupJoinAction,
  type ReviewerAccessResolver,
  resolveGroupJoinActionId,
  searchSchema,
} from "./route.shared";

type QueueAccess = {
  supabase: ReturnType<typeof getSupabaseServerClient>;
  action: NonNullable<Awaited<ReturnType<typeof loadGroupJoinAction>>>;
  access: Awaited<ReturnType<ReviewerAccessResolver>>;
};

async function resolveQueueAccess(
  actionId: string,
  userId: string | null,
  resolveReviewerAccess: ReviewerAccessResolver,
): Promise<QueueAccess | Response> {
  const supabase = getSupabaseServerClient(true);
  const action = await loadGroupJoinAction(supabase, actionId);
  if (!action || action.status === "cancelled" || (action.status !== "approved" && action.action_phase !== "pre_action")) {
    return NextResponse.json({ error: "Action introuvable." }, { status: 404 });
  }
  if (action.access_mode === "internal" && (!userId || !(await canAccessOrganizationAction(userId, actionId)))) {
    return NextResponse.json({ error: "Action introuvable." }, { status: 404 });
  }
  const access = userId
    ? await resolveReviewerAccess({ supabase, actionId, creatorUserId: action.created_by_clerk_id, actorUserId: userId })
    : { ok: false as const };
  return { supabase, action, access };
}

async function collectionAttributionSummary(
  supabase: ReturnType<typeof getSupabaseServerClient>,
  actionId: string,
  action: NonNullable<Awaited<ReturnType<typeof loadGroupJoinAction>>>,
  canReview: boolean,
  requested: boolean,
) {
  if (!canReview || !requested || action.action_phase !== "post_action_complete"
    || !extractActionMetadataFromNotes(action.notes).wasteBreakdown?.collectionDeclaration) return null;
  try {
    const snapshot = await loadActionParticipantImpactSnapshot(supabase, actionId, { strict: true, collectionBalance: true });
    return snapshot.available ? summarizeCollectionAttributions([...snapshot.attributions.values()]) : null;
  } catch {
    console.warn("[group-join] collection attribution summary unavailable");
    return null;
  }
}

async function loadQueueParticipants(
  supabase: ReturnType<typeof getSupabaseServerClient>,
  actionId: string,
  actionPhase: ActionPhase,
  canReview: boolean,
) {
  if (!canReview) return { pendingRequests: [], confirmedParticipants: [] };
  const pendingRequests = await loadActionParticipationReviews(supabase, {
    actionId,
    limit: 50,
    statuses: ["pending"],
    actionPhase,
  });
  const confirmedParticipants = await loadActionParticipationReviews(supabase, {
    actionId,
    limit: 50,
    statuses: ["confirmed"],
    actionPhase,
  });
  return { pendingRequests, confirmedParticipants };
}

export async function handleGroupJoinQueue(
  request: Request,
  ctx: GroupJoinRouteContext,
  params: {
    userId: string | null;
    resolveReviewerAccess: ReviewerAccessResolver;
  },
) {
  const { userId, resolveReviewerAccess } = params;
  const url = new URL(request.url);
  const searchParsed = searchSchema.safeParse({
    q: url.searchParams.get("q"),
    limit: url.searchParams.get("limit") ?? undefined,
  });

  const { actionId } = await ctx.params;
  const actionIdResult = resolveGroupJoinActionId(actionId);
  if (!actionIdResult.ok) {
    return actionIdResult.response;
  }
  const trimmedActionId = actionIdResult.value;

  try {
    const queueAccess = await resolveQueueAccess(trimmedActionId, userId, resolveReviewerAccess);
    if (queueAccess instanceof Response) return queueAccess;
    const { supabase, action: actionResult, access } = queueAccess;

    if (searchParsed.success && searchParsed.data.q.length > 0) {
      if (!access.ok) {
        return NextResponse.json(
          { error: "Vous n'êtes pas autorisé à rechercher des comptes." },
          { status: 403 },
        );
      }

      const items = await searchActionParticipationCandidates(
        supabase,
        searchParsed.data.q,
        searchParsed.data.limit,
      );

      return NextResponse.json({
        status: "ok",
        mode: "search",
        canReview: true,
        count: items.length,
        items,
      });
    }

    const { pendingRequests, confirmedParticipants } = await loadQueueParticipants(
      supabase,
      trimmedActionId,
      actionResult.action_phase,
      access.ok,
    );

    const collectionAttributions = await collectionAttributionSummary(
      supabase,
      trimmedActionId,
      actionResult,
      access.ok,
      url.searchParams.get("collectionBalance") === "1",
    );

    return NextResponse.json({
      status: "ok",
      actionId: trimmedActionId,
      count: pendingRequests.length,
      pendingRequests,
      confirmedParticipants,
      ...(collectionAttributions ? { collectionAttributions } : {}),
      canReview: Boolean(access.ok),
    });
  } catch (error) {
    return handleApiError(error, "GET /api/actions/:actionId/group-join");
  }
}
