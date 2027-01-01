import { NextResponse } from "next/server";
import { requireAdminAccess } from "@/lib/authz";
import { adminAccessErrorJsonResponse } from "@/lib/http/auth-responses";
import { adminErrorResponse, newOperationId } from "@/lib/admin/response";
import { loadActionPollutionReferenceRecords } from "@/lib/admin/moderation/action-pollution-reference-records";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { parsePositiveInteger } from "@/lib/http/query-params";

export const runtime = "nodejs";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export async function GET(request: Request) {
  const operationId = newOperationId();
  const access = await requireAdminAccess();
  if (!access.ok) return adminAccessErrorJsonResponse(access, operationId);

  const url = new URL(request.url);
  const cursor = url.searchParams.get("cursor")?.trim() || null;
  if (cursor && !UUID_PATTERN.test(cursor)) {
    return NextResponse.json({ status: "error", error: "Invalid reference records cursor" }, { status: 400 });
  }
  const limit = parsePositiveInteger(url.searchParams.get("limit"), 1, 100, 50);
  try {
    const page = await loadActionPollutionReferenceRecords(getSupabaseAdminClient(), { afterActionId: cursor, limit });
    // Moderation records are private admin data and must not persist in browser or shared HTTP caches.
    return NextResponse.json({ status: "ok", ...page, operationId }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error("[Admin Moderation] Pollution reference records read failed", { operationId, message: error instanceof Error ? error.message : "Unknown error" });
    return adminErrorResponse({ status: 503, code: "server_error", message: "La lecture des records de référence a échoué.", hint: "Réessaie après vérification de la base de données.", operationId });
  }
}
