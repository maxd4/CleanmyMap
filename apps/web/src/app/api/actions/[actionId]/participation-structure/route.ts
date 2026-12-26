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

function responseStatus(code: string | undefined) {
  switch (code) {
    case "P0002": return 404;
    case "PT409": return 409;
    case "42501": return 403;
    case undefined: return 200;
    default: return 400;
  }
}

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
  const status = responseStatus(result.error?.code);
  // Justification no-store : Le choix de structure dépend de la participation et de l’identité authentifiée.
  return NextResponse.json(result.error ? { error: "Participation indisponible ou modifiée." } : result.data, {
    status, headers: { "Cache-Control": "private, no-store" },
  });
}
export async function GET(request: Request, context: Context) { return respond(request, context, false); }
export async function PUT(request: Request, context: Context) { return respond(request, context, true); }
