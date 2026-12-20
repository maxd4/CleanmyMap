import { NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { canAccessOrganizationAction } from "@/lib/organizations/service";
import { handleApiError } from "@/lib/http/api-errors";
import { extractActionMetadataFromNotes } from "@/lib/actions/metadata";
import { summarizeCollectionAttributions } from "@/lib/actions/action-collection-balance";
import { loadActionParticipantImpactSnapshot } from "@/lib/actions/participation/group-participation-impact-read";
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
    const supabase = getSupabaseServerClient(true);
    const actionResult = await loadGroupJoinAction(supabase, trimmedActionId);

    if (
      !actionResult ||
      actionResult.status === "cancelled" ||
      (actionResult.status !== "approved" && actionResult.action_phase !== "pre_action")
    ) {
      return NextResponse.json(
        { error: "Action introuvable." },
        { status: 404 },
      );
    }
    if (actionResult.access_mode === "internal" && (!userId || !(await canAccessOrganizationAction(userId, trimmedActionId)))) {
      return NextResponse.json({ error: "Action introuvable." }, { status: 404 });
    }

    const access = userId
      ? await resolveReviewerAccess({
          supabase,
          actionId: trimmedActionId,
          creatorUserId: actionResult.created_by_clerk_id,
          actorUserId: userId,
        })
      : { ok: false as const };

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

    const pendingRequests = access.ok
      ? await loadActionParticipationReviews(supabase, {
          actionId: trimmedActionId,
          limit: 50,
          statuses: ["pending"],
          actionPhase: actionResult.action_phase,
        })
      : [];
    const confirmedParticipants = access.ok
      ? await loadActionParticipationReviews(supabase, {
          actionId: trimmedActionId,
          limit: 50,
          statuses: ["confirmed"],
          actionPhase: actionResult.action_phase,
        })
      : [];

    let collectionAttributions = null;
    if (access.ok && url.searchParams.get("collectionBalance") === "1" &&
        actionResult.action_phase === "post_action_complete" &&
        extractActionMetadataFromNotes(actionResult.notes).wasteBreakdown?.collectionDeclaration) {
      try {
        const snapshot = await loadActionParticipantImpactSnapshot(supabase, trimmedActionId, { strict: true, collectionBalance: true });
        if (snapshot.available) collectionAttributions = summarizeCollectionAttributions([...snapshot.attributions.values()]);
      } catch {
        console.warn("[group-join] collection attribution summary unavailable");
      }
    }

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
