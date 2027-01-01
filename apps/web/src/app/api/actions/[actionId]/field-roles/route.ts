import { NextResponse } from "next/server";
import { requireActionRequestAccess } from "@/lib/auth/action-request-access";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import { handleApiError } from "@/lib/http/api-errors";
import { loadActionParticipationReviews } from "@/lib/actions/participation/group-participation";
import {
  ACTION_FIELD_ROLE_OPTIONS,
  loadActionFieldRoleState,
} from "@/lib/actions/field-roles";
import { resolveActionFieldRoleAccess } from "@/lib/actions/field-roles-http";

export const runtime = "nodejs";
// Justification Vercel: action field-role reads and writes are identity-scoped and private; no-store prevents shared-cache exposure of participant assignments.
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ actionId: string }> };

function toResponseState(
  state: Awaited<ReturnType<typeof loadActionFieldRoleState>>,
  userId: string,
  includeAll: boolean,
) {
  const transferProposals = state.transferProposals ?? [];
  const visibleTransferProposals = includeAll
    ? transferProposals
    : transferProposals.filter((proposal) => proposal.successor_user_id === userId || proposal.current_primary_user_id === userId);
  return {
    assignments: includeAll
      ? state.assignments
      : state.assignments.filter((assignment) => assignment.user_id === userId),
    pendingTransfer: visibleTransferProposals.find((proposal) => proposal.status === "pending") ?? null,
    transferProposals: visibleTransferProposals,
  };
}

async function loadResponse(access: Extract<Awaited<ReturnType<typeof resolveActionFieldRoleAccess>>, { ok: true }>, userId: string) {
  const state = await loadActionFieldRoleState(access.supabase, access.action.id);
  const confirmedParticipants = access.isManager
    ? await loadActionParticipationReviews(access.supabase, {
        actionId: access.action.id,
        statuses: ["confirmed"],
        actionPhase: access.action.action_phase,
        limit: 100,
      })
    : [{ userId, displayName: "Mes responsabilités", handle: null, previousHandle: null, participationStatus: "confirmed" as const }];
  return {
    status: "ok",
    actionId: access.action.id,
    canManage: access.isManager,
    canProposeTransfer: access.isGlobalAdmin || access.isCreator || access.isPrimary,
    canRejectTransfer: access.isGlobalAdmin || access.isCreator || access.isPrimary,
    currentUserId: userId,
    roleOptions: ACTION_FIELD_ROLE_OPTIONS.filter(({ code }) => code !== "organizer_primary" && code !== "welcome_contact"),
    organizers: access.organizerRows.map((row) => ({
      userId: row.organizer_clerk_id,
      displayName: row.organizer_label,
      handle: row.organizer_handle,
      isPrimary: row.is_primary,
    })),
    confirmedParticipants: confirmedParticipants.map((participant) => ({
      userId: participant.userId,
      displayName: participant.displayName,
      handle: participant.handle,
      previousHandle: participant.previousHandle ?? null,
      registrationStatus: participant.participationStatus,
    })),
    ...toResponseState(state, userId, access.isManager),
  };
}

export async function GET(request: Request, context: Context) {
  const auth = await requireActionRequestAccess(request);
  if (!auth.ok) return unauthorizedJsonResponse();
  try {
    const { actionId } = await context.params;
    const access = await resolveActionFieldRoleAccess(actionId.trim(), auth.userId);
    if (!access.ok) return NextResponse.json({ error: access.status === 404 ? "Action introuvable." : "Accès réservé aux inscrits confirmés et organisateurs autorisés." }, { status: access.status });
    // Justification Vercel: the response contains private roster/role data and must remain uncached.
    return NextResponse.json(await loadResponse(access, auth.userId), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return handleApiError(error, "GET /api/actions/[actionId]/field-roles");
  }
}

export async function PUT(request: Request, context: Context) {
  const auth = await requireActionRequestAccess(request);
  if (!auth.ok) return unauthorizedJsonResponse();
  // Operational assignments are maintained on presence records in the team editor.
  // Keep the authenticated legacy route explicit and mutation-free.
  void context;
  return NextResponse.json(
    { error: "Les responsabilités opérationnelles se gèrent depuis les équipes." },
    { status: 409, headers: { "Cache-Control": "private, no-store" } },
  );
}
