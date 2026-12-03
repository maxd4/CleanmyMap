import { NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { requireActionRequestAccess } from "@/lib/auth/action-request-access";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import { handleApiError } from "@/lib/http/api-errors";
import { normalizeActionId } from "@/lib/actions/action-id";
import { loadActionById } from "@/lib/actions/store";
import { canManageAction } from "@/lib/actions/permissions";
import { getCurrentUserIdentity } from "@/lib/authz";
import { loadCanonicalActionOrganizerIdsForAction } from "@/lib/actions/participation/organizers";
import { hashPrivateAccessCode, isPrivateAccessCodeFormat } from "@/lib/actions/private-access-code";

type Context = { params: Promise<{ actionId: string }> };

export async function GET(request: Request, ctx: Context) {
  try {
    const access = await requireActionRequestAccess(request);
    if (!access.ok) return unauthorizedJsonResponse();
    const actionId = normalizeActionId((await ctx.params).actionId);
    if (!actionId) return NextResponse.json({ error: "Identifiant invalide." }, { status: 400 });
    const supabase = getSupabaseServerClient(true);
    const action = await loadActionById(supabase, actionId);
    if (!action) return NextResponse.json({ error: "Action introuvable." }, { status: 404 });
    const identity = await getCurrentUserIdentity({ userId: access.userId });
    const organizerIds = await loadCanonicalActionOrganizerIdsForAction(supabase, actionId);
    if (!canManageAction(identity ? { userId: access.userId, role: identity.role, activeRole: identity.activeRole } : null, { createdByClerkId: action.created_by_clerk_id }, organizerIds)) {
      return NextResponse.json({ error: "Vous n'êtes pas autorisé à gérer ce code." }, { status: 403 });
    }
    const result = await supabase.from("action_invitation_links").select("access_code_expires_at, access_code_revoked_at").eq("action_id", actionId).maybeSingle();
    if (result.error) throw result.error;
    // Justification no-store: invitation-code status is confidential and action-scoped.
    return NextResponse.json({
      active: Boolean(result.data?.access_code_expires_at && !result.data.access_code_revoked_at && Date.parse(result.data.access_code_expires_at) > Date.now()),
      expiresAt: result.data?.access_code_expires_at ?? null,
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return handleApiError(error, "GET /api/actions/:actionId/private-code");
  }
}

export async function POST(request: Request, ctx: Context) {
  try {
    const access = await requireActionRequestAccess(request);
    if (!access.ok) return unauthorizedJsonResponse();
    const actionId = normalizeActionId((await ctx.params).actionId);
    const code = (await request.json().catch(() => null) as { code?: unknown } | null)?.code;
    if (!actionId || typeof code !== "string" || !isPrivateAccessCodeFormat(code)) {
      return NextResponse.json({ error: "Code invalide." }, { status: 400 });
    }
    const supabase = getSupabaseServerClient(true);
    const action = await loadActionById(supabase, actionId);
    if (!action) return NextResponse.json({ error: "Action introuvable." }, { status: 404 });
    const identity = await getCurrentUserIdentity({ userId: access.userId });
    const organizerIds = await loadCanonicalActionOrganizerIdsForAction(supabase, actionId);
    if (!canManageAction(identity ? { userId: access.userId, role: identity.role, activeRole: identity.activeRole } : null, { createdByClerkId: action.created_by_clerk_id }, organizerIds)) {
      return NextResponse.json({ error: "Vous n'êtes pas autorisé à gérer ce code." }, { status: 403 });
    }
    if (action.access_mode !== "invite_link" || action.action_phase !== "pre_action") {
      return NextResponse.json({ error: "Le code est réservé aux pré-actions privées." }, { status: 409 });
    }
    const result = await supabase.rpc("set_action_private_access_code", {
      p_action_id: actionId,
      p_code_hash: hashPrivateAccessCode(code),
      p_actor_id: access.userId,
    });
    if (result.error) throw result.error;
    // Justification no-store: code rotation must not be cached outside this authenticated manager session.
    return NextResponse.json({ status: "ok", expiresAt: result.data }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return handleApiError(error, "POST /api/actions/:actionId/private-code");
  }
}
