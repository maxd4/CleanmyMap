import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveActionFieldRoleAccess } from "@/lib/actions/field-roles-http";
import { requireActionRequestAccess } from "@/lib/auth/action-request-access";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { handleApiError } from "@/lib/http/api-errors";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";

export const runtime = "nodejs";
const paramsSchema = z.object({ actionId: z.string().uuid() });
// Justification no-store: contextual consent for private demographic data is scoped to the authenticated holder and one action.
function privateResponse(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
const consentVersion = "demographic-category-share-v1";
type Context = { params: Promise<{ actionId: string }> };

export async function GET(request: Request, context: Context) {
  const access = await requireActionRequestAccess(request);
  if (!access.ok) return unauthorizedJsonResponse();
  const parsed = paramsSchema.safeParse(await context.params);
  if (!parsed.success) return privateResponse({ error: "Action invalide." }, 400);
  try {
    const result = await getSupabaseServerClient(true).from("action_attendance_demographic_share_consents")
      .select("consented_at,revoked_at,consent_version").eq("action_id", parsed.data.actionId).eq("user_id", access.userId).maybeSingle();
    if (result.error) throw result.error;
    return privateResponse({ enabled: Boolean(result.data?.consented_at && !result.data.revoked_at), version: result.data?.consent_version ?? consentVersion });
  } catch (error) {
    return handleApiError(error, "GET /api/actions/[actionId]/demographic-share-consent");
  }
}

export async function POST(request: Request, context: Context) {
  const access = await requireActionRequestAccess(request);
  if (!access.ok) return unauthorizedJsonResponse();
  const parsed = paramsSchema.safeParse(await context.params);
  if (!parsed.success) return privateResponse({ error: "Action invalide." }, 400);
  try {
    const contextualAccess = await resolveActionFieldRoleAccess(parsed.data.actionId, access.userId);
    if (!contextualAccess.ok) {
      return privateResponse({ error: "Accès à l’action requis pour autoriser le partage." }, contextualAccess.status);
    }
    const now = new Date().toISOString();
    const result = await getSupabaseServerClient(true).from("action_attendance_demographic_share_consents").upsert({
      action_id: parsed.data.actionId, user_id: access.userId, consent_version: consentVersion, consented_at: now, revoked_at: null, updated_at: now,
    }, { onConflict: "action_id,user_id" });
    if (result.error) throw result.error;
    return privateResponse({ status: "updated", enabled: true, version: consentVersion });
  } catch (error) {
    return handleApiError(error, "POST /api/actions/[actionId]/demographic-share-consent");
  }
}

export async function DELETE(request: Request, context: Context) {
  const access = await requireActionRequestAccess(request);
  if (!access.ok) return unauthorizedJsonResponse();
  const parsed = paramsSchema.safeParse(await context.params);
  if (!parsed.success) return privateResponse({ error: "Action invalide." }, 400);
  try {
    const now = new Date().toISOString();
    const result = await getSupabaseServerClient(true).from("action_attendance_demographic_share_consents")
      .update({ revoked_at: now, updated_at: now })
      .eq("action_id", parsed.data.actionId).eq("user_id", access.userId).not("consented_at", "is", null);
    if (result.error) throw result.error;
    return privateResponse({ status: "updated", enabled: false, version: consentVersion });
  } catch (error) {
    return handleApiError(error, "DELETE /api/actions/[actionId]/demographic-share-consent");
  }
}
