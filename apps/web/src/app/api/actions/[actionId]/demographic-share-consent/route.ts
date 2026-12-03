import { NextResponse } from "next/server";
import { z } from "zod";
import { requireActionRequestAccess } from "@/lib/auth/action-request-access";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { handleApiError } from "@/lib/http/api-errors";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";

export const runtime = "nodejs";
const paramsSchema = z.object({ actionId: z.string().uuid() });
const headers = { "Cache-Control": "private, no-store" };
const consentVersion = "demographic-category-share-v1";
type Context = { params: Promise<{ actionId: string }> };

export async function GET(request: Request, context: Context) {
  const access = await requireActionRequestAccess(request);
  if (!access.ok) return unauthorizedJsonResponse();
  const parsed = paramsSchema.safeParse(await context.params);
  if (!parsed.success) return NextResponse.json({ error: "Action invalide." }, { status: 400, headers });
  try {
    const result = await getSupabaseServerClient(true).from("action_attendance_demographic_share_consents")
      .select("consented_at,revoked_at,consent_version").eq("action_id", parsed.data.actionId).eq("user_id", access.userId).maybeSingle();
    if (result.error) throw result.error;
    return NextResponse.json({ enabled: Boolean(result.data?.consented_at && !result.data.revoked_at), version: result.data?.consent_version ?? consentVersion }, { headers });
  } catch (error) {
    return handleApiError(error, "GET /api/actions/[actionId]/demographic-share-consent");
  }
}

export async function POST(request: Request, context: Context) {
  const access = await requireActionRequestAccess(request);
  if (!access.ok) return unauthorizedJsonResponse();
  const parsed = paramsSchema.safeParse(await context.params);
  if (!parsed.success) return NextResponse.json({ error: "Action invalide." }, { status: 400, headers });
  try {
    const now = new Date().toISOString();
    const result = await getSupabaseServerClient(true).from("action_attendance_demographic_share_consents").upsert({
      action_id: parsed.data.actionId, user_id: access.userId, consent_version: consentVersion, consented_at: now, revoked_at: null, updated_at: now,
    }, { onConflict: "action_id,user_id" });
    if (result.error) throw result.error;
    return NextResponse.json({ status: "updated", enabled: true, version: consentVersion }, { headers });
  } catch (error) {
    return handleApiError(error, "POST /api/actions/[actionId]/demographic-share-consent");
  }
}

export async function DELETE(request: Request, context: Context) {
  const access = await requireActionRequestAccess(request);
  if (!access.ok) return unauthorizedJsonResponse();
  const parsed = paramsSchema.safeParse(await context.params);
  if (!parsed.success) return NextResponse.json({ error: "Action invalide." }, { status: 400, headers });
  try {
    const now = new Date().toISOString();
    const result = await getSupabaseServerClient(true).from("action_attendance_demographic_share_consents")
      .update({ revoked_at: now, updated_at: now })
      .eq("action_id", parsed.data.actionId).eq("user_id", access.userId).not("consented_at", "is", null);
    if (result.error) throw result.error;
    return NextResponse.json({ status: "updated", enabled: false, version: consentVersion }, { headers });
  } catch (error) {
    return handleApiError(error, "DELETE /api/actions/[actionId]/demographic-share-consent");
  }
}