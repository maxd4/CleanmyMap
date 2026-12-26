import { NextResponse } from "next/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { requireActionRequestAccess } from "@/lib/auth/action-request-access";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import { handleApiError } from "@/lib/http/api-errors";
import { loadActionById } from "@/lib/actions/store";
import { normalizeActionId } from "@/lib/actions/action-id";
import { resolvePrivateInvitationActionState } from "@/lib/actions/private-invitation";
import { hashPrivateAccessCode, isPrivateAccessCodeFormat } from "@/lib/actions/private-access-code";
import { isPrivateActionRegistrationRow } from "@/lib/actions/runtime-contracts";
import { parseActionSingleRow, parseActionSupabaseResult } from "@/lib/actions/query";
import { verifyRateLimit, createServerRateLimitResponse } from "@/lib/rate-limit/server";

// Justification force-dynamic: invitation by private code depends on current action, rate-limit, and registration state.
export const dynamic = "force-dynamic";

function invalidCodeResponse() {
  // Justification no-store: code-entry errors do not reveal or retain private action invitation state.
  return NextResponse.json({ error: "Code invalide ou action indisponible." }, {
    status: 404,
    headers: { "Cache-Control": "private, no-store" },
  });
}

async function registerPrivateInvitation(request: Request, supabase: ReturnType<typeof getSupabaseServerClient>, actionIdInput: unknown, codeHash: string) {
  const actionId = normalizeActionId(typeof actionIdInput === "string" ? actionIdInput : "");
  if (!actionId) return invalidCodeResponse();
  const access = await requireActionRequestAccess(request);
  if (!access.ok) return unauthorizedJsonResponse();
  const result = parseActionSupabaseResult(await supabase.rpc("request_private_action_registration", {
    p_action_id: actionId,
    p_user_id: access.userId,
    p_token_hash: codeHash,
  }));
  if (result.error) {
    if (result.error.message.includes("private_registration_invitation_invalid") || result.error.message.includes("private_registration_action_unavailable")) return invalidCodeResponse();
    throw result.error;
  }
  const row = parseActionSingleRow(result.data, isPrivateActionRegistrationRow);
  if (!row) throw new Error("La réponse d’inscription privée est invalide.");
  return NextResponse.json({ status: "ok", actionId, registrationStatus: row.registration_status }, {
    headers: { "Cache-Control": "private, no-store" },
  });
}

async function readPrivateInvitationPreview(supabase: ReturnType<typeof getSupabaseServerClient>, codeHash: string) {
  const result = parseActionSupabaseResult(await supabase.from("action_invitation_links")
    .select("action_id, access_code_expires_at, access_code_revoked_at")
    .eq("access_code_hash", codeHash)
    .maybeSingle());
  if (result.error) throw result.error;
  const link = result.data as { action_id?: unknown; access_code_expires_at?: unknown; access_code_revoked_at?: unknown } | null;
  if (!link || typeof link.action_id !== "string" || typeof link.access_code_expires_at !== "string" || link.access_code_revoked_at) return invalidCodeResponse();
  if (Date.parse(link.access_code_expires_at) <= Date.now()) return invalidCodeResponse();
  const action = await loadActionById(supabase, link.action_id);
  if (!action || resolvePrivateInvitationActionState(action) !== "pre_action") return invalidCodeResponse();
  const preparation = action.preparation_data ?? {};
  return NextResponse.json({
    status: "ok",
    action: {
      id: action.id,
      title: typeof preparation.actionTitle === "string" ? preparation.actionTitle : action.location_label,
      date: action.action_date,
      meetingTime: typeof preparation.meetingTime === "string" ? preparation.meetingTime : action.event_start_time,
      location: typeof preparation.pointDeRendezVous === "string" ? preparation.pointDeRendezVous : action.location_label,
      organizer: action.organizer_name,
    },
  }, { headers: { "Cache-Control": "private, no-store" } });
}

export async function POST(request: Request) {
  try {
    const limit = await verifyRateLimit(request, { limit: 5, window: 300 });
    const limited = createServerRateLimitResponse(limit.allowed, limit.retryAfter, limit);
    if (limited) return limited;

    const body: unknown = await request.json();
    if (!body || typeof body !== "object") return invalidCodeResponse();
    const input = body as { code?: unknown; actionId?: unknown; intent?: unknown };
    const code = typeof input.code === "string" ? input.code.trim().toUpperCase() : "";
    if (!isPrivateAccessCodeFormat(code)) return invalidCodeResponse();
    const codeHash = hashPrivateAccessCode(code);
    const supabase = getSupabaseServerClient(true);

    if (input.intent === "register") return await registerPrivateInvitation(request, supabase, input.actionId, codeHash);
    return await readPrivateInvitationPreview(supabase, codeHash);
  } catch (error) {
    return handleApiError(error, "POST /api/actions/private-code");
  }
}
