import { NextResponse } from "next/server";
import { z } from "zod";
import { requireActionRequestAccess } from "@/lib/auth/action-request-access";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
// Justification cache : La répartition privée dépend des permissions courantes de l’organisateur.
export const dynamic = "force-dynamic";
const inputSchema = z.object({
  keys: z.array(z.string().uuid()).max(20),
  expectedKeys: z.array(z.string().uuid()).max(20).nullable(),
}).strict();

export async function PUT(request: Request, context: { params: Promise<{ actionId: string }> }) {
  const access = await requireActionRequestAccess(request);
  if (!access.ok) return unauthorizedJsonResponse();
  const { actionId } = await context.params;
  const input = inputSchema.safeParse(await request.json().catch(() => null));
  if (!z.string().uuid().safeParse(actionId).success || !input.success) {
    return NextResponse.json({ error: "Paramètres invalides." }, { status: 400 });
  }
  const result = await getSupabaseServerClient(true).rpc("set_action_collection_contributors", {
    p_action_id: actionId, p_actor: access.userId, p_request_id: crypto.randomUUID(),
    p_keys: input.data.keys, p_expected: input.data.expectedKeys,
  });
  const status = result.error?.code === "42501" ? 403 : result.error?.code === "PT409" ? 409 : result.error ? 400 : 200;
  // Justification no-store : La répartition privée dépend des permissions courantes de l’organisateur.
  return NextResponse.json(result.error ? { error: "Modification refusée ou état modifié." } : result.data, {
    status, headers: { "Cache-Control": "private, no-store" },
  });
}
