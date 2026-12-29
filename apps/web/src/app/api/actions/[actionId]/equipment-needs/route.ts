import { NextResponse } from "next/server";
import { z } from "zod";
import { canManageAction } from "@/lib/actions/permissions";
import { loadActionById } from "@/lib/actions/store";
import { loadCanonicalActionOrganizerIdsForAction } from "@/lib/actions/participation/organizers";
import { readActionRegistrationRecord } from "@/lib/actions/participation/registration-records";
import { requireActionRequestAccess } from "@/lib/auth/action-request-access";
import { getCurrentUserIdentity } from "@/lib/authz";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import { handleApiError } from "@/lib/http/api-errors";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { canAccessOrganizationAction } from "@/lib/organizations/service";
import { isPublishedFuturePreAction } from "@/lib/actions/temporal";

export const runtime = "nodejs";
// Justification force-dynamic: the authenticated action equipment projection is mutable and user-specific.
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ actionId: string }> };
const mutationSchema = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("promise"), needId: z.string().uuid(), quantity: z.number().int().min(0).max(10000) }),
  z.object({ operation: z.literal("receive"), needId: z.string().uuid(), quantity: z.number().int().min(0).max(10000), expectedRevision: z.number().int().positive() }),
]);

function json(body: unknown, status = 200) {
  // Justification no-store: equipment promises and received quantities are private, mutable action data.
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

async function loadAccess(actionId: string, userId: string) {
  const supabase = getSupabaseServerClient(true);
  const [action, identity, organizerIds] = await Promise.all([
    loadActionById(supabase, actionId),
    getCurrentUserIdentity({ userId }),
    loadCanonicalActionOrganizerIdsForAction(supabase, actionId),
  ]);
  if (!action) return { ok: false as const, status: 404 as const };
  const manager = canManageAction(identity ? { userId, role: identity.role, activeRole: identity.activeRole } : null, { createdByClerkId: action.created_by_clerk_id }, organizerIds);
  return { ok: true as const, supabase, action, manager };
}

async function volunteerCanAccess(supabase: ReturnType<typeof getSupabaseServerClient>, action: NonNullable<Awaited<ReturnType<typeof loadActionById>>>, userId: string) {
  if (!isPublishedFuturePreAction(action)) return false;
  if (action.access_mode === "internal") return canAccessOrganizationAction(userId, action.id);
  if (action.access_mode === "public") return true;
  if (action.access_mode !== "invite_link") return false;
  const registration = await readActionRegistrationRecord(supabase, { actionId: action.id, userId });
  return registration?.registration_status === "confirmed";
}

export async function GET(request: Request, context: Context) {
  const auth = await requireActionRequestAccess(request);
  if (!auth.ok) return unauthorizedJsonResponse();
  try {
    const access = await loadAccess((await context.params).actionId.trim(), auth.userId);
    if (!access.ok) return json({ error: "Action introuvable." }, access.status);
    if (!access.manager && !(await volunteerCanAccess(access.supabase, access.action, auth.userId))) return json({ error: "Action introuvable." }, 404);
    const result = await access.supabase.rpc("get_action_equipment_needs", {
      p_action_id: access.action.id,
      p_volunteer_clerk_id: auth.userId,
      p_include_aggregates: access.manager,
    });
    if (result.error) throw result.error;
    const needs: unknown = result.data ?? [];
    return json({ needs, manager: access.manager });
  } catch (error) {
    return handleApiError(error, "GET /api/actions/[actionId]/equipment-needs");
  }
}

export async function POST(request: Request, context: Context) {
  const auth = await requireActionRequestAccess(request);
  if (!auth.ok) return unauthorizedJsonResponse();
  const parsed = mutationSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: "Paramètres invalides." }, 400);
  try {
    const access = await loadAccess((await context.params).actionId.trim(), auth.userId);
    if (!access.ok) return json({ error: "Action introuvable." }, access.status);
    if (parsed.data.operation === "promise") {
      if (!await volunteerCanAccess(access.supabase, access.action, auth.userId)) return json({ error: "Action introuvable." }, 404);
      const result = await access.supabase.rpc("set_action_equipment_commitment", {
        p_action_id: access.action.id,
        p_need_id: parsed.data.needId,
        p_volunteer_clerk_id: auth.userId,
        p_quantity: parsed.data.quantity,
      });
      if (result.error) throw result.error;
      const commitment: unknown = result.data;
      return json({ commitment });
    }
    if (!access.manager) return json({ error: "Accès refusé." }, 403);
    const result = await access.supabase.rpc("set_action_equipment_received", {
      p_action_id: access.action.id,
      p_need_id: parsed.data.needId,
      p_expected_revision: parsed.data.expectedRevision,
      p_received_quantity: parsed.data.quantity,
      p_actor_clerk_id: auth.userId,
    });
    if (result.error) throw result.error;
    const need: unknown = result.data;
    return json({ need });
  } catch (error) {
    const code = (error as { code?: string })?.code;
    if (code === "42501") return json({ error: "Action introuvable." }, 404);
    if ((code === "PT409" || code === "40001") || code === "P0001") return json({ error: "Cette donnée a changé. Rechargez les besoins." }, 409);
    if (code === "P0002") return json({ error: "Besoin introuvable." }, 404);
    if (code === "22023") return json({ error: "Quantité invalide." }, 400);
    return handleApiError(error, "POST /api/actions/[actionId]/equipment-needs");
  }
}
