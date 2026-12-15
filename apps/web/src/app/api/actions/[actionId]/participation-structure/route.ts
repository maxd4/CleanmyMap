import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuthenticatedAccess } from "@/lib/authz";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
// Justification cache : Le choix de structure dépend de la participation et de l’identité authentifiée.
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ actionId: string }> };
const choice = z.object({ key: z.string().uuid().nullable(), revision: z.number().int().min(0) }).strict();
async function respond(request: Request, context: Context, set: boolean) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return unauthorizedJsonResponse();
  const { actionId } = await context.params;
  const input = set ? choice.safeParse(await request.json().catch(() => null)) : null;
  if (!z.string().uuid().safeParse(actionId).success || (set && !input?.success)) {
    return NextResponse.json({ error: "Paramètres invalides." }, { status: 400 });
  }
  const data = input?.success ? input.data : null;
  const result = await getSupabaseServerClient(true).rpc("action_participation_structure_choice", {
    p_action_id: actionId, p_actor: access.userId, p_set: set, p_key: data?.key ?? null,
    p_expected_revision: data?.revision ?? null,
  });
  const status = result.error?.code === "P0002" ? 404 : result.error?.code === "PT409" ? 409 : result.error?.code === "42501" ? 403 : result.error ? 400 : 200;
  // Justification no-store : Le choix de structure dépend de la participation et de l’identité authentifiée.
  return NextResponse.json(result.error ? { error: "Participation indisponible ou modifiée." } : result.data, {
    status, headers: { "Cache-Control": "private, no-store" },
  });
}
export async function GET(request: Request, context: Context) { return respond(request, context, false); }
export async function PUT(request: Request, context: Context) { return respond(request, context, true); }
