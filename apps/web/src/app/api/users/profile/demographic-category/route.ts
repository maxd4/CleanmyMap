import { NextResponse } from "next/server";
import { z } from "zod";
import { requireActionRequestAccess } from "@/lib/auth/action-request-access";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { handleApiError, parseJsonBodyWithValidation } from "@/lib/http/api-errors";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";

export const runtime = "nodejs";
const updateSchema = z.object({ demographicCategory: z.enum(["child", "adult", "retired"]).nullable() }).strict();
// Justification no-store: the demographic category is private account data and is returned only to its authenticated owner.
const privateHeaders = { "Cache-Control": "private, no-store" };
const privateResponse = (body: Record<string, unknown>, status = 200) => NextResponse.json(body, { status, headers: privateHeaders });

export async function GET(request: Request) {
  const access = await requireActionRequestAccess(request);
  if (!access.ok) return unauthorizedJsonResponse();
  try {
    const result = await getSupabaseServerClient(true).from("private_profile_demographic_preferences")
      .select("demographic_category,updated_at").eq("user_id", access.userId).maybeSingle();
    if (result.error) throw result.error;
    return privateResponse({ demographicCategory: result.data?.demographic_category ?? null, updatedAt: result.data?.updated_at ?? null });
  } catch (error) {
    return handleApiError(error, "GET /api/users/profile/demographic-category");
  }
}

export async function PATCH(request: Request) {
  const access = await requireActionRequestAccess(request);
  if (!access.ok) return unauthorizedJsonResponse();
  const parsed = await parseJsonBodyWithValidation(request, updateSchema);
  if (!parsed.ok) return parsed.response;
  try {
    const supabase = getSupabaseServerClient(true);
    if (parsed.data.demographicCategory === null) {
      const result = await supabase.from("private_profile_demographic_preferences").delete().eq("user_id", access.userId);
      if (result.error) throw result.error;
      return privateResponse({ status: "updated", demographicCategory: null, updatedAt: null });
    }
    const result = await supabase.from("private_profile_demographic_preferences")
      .upsert({ user_id: access.userId, demographic_category: parsed.data.demographicCategory, updated_at: new Date().toISOString() }, { onConflict: "user_id" })
      .select("demographic_category,updated_at").single();
    if (result.error) throw result.error;
    return privateResponse({ status: "updated", demographicCategory: result.data.demographic_category, updatedAt: result.data.updated_at });
  } catch (error) {
    return handleApiError(error, "PATCH /api/users/profile/demographic-category");
  }
}
