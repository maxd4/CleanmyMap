import { NextResponse } from "next/server";
import { z } from "zod";
import { requireActionRequestAccess } from "@/lib/auth/action-request-access";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import { enforceServerRateLimit } from "@/lib/rate-limit/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
// Justification force-dynamic : autorisation et prix privé réévalués à chaque requête.
export const dynamic = "force-dynamic";

const priceSchema = z.discriminatedUnion("status", [
  z.object({ status: z.literal("unknown"), amountCents: z.null() }).strict(),
  z.object({ status: z.literal("free"), amountCents: z.null() }).strict(),
  z.object({ status: z.literal("paid"), amountCents: z.number().int().positive().max(100000000) }).strict(),
]);

async function handle(request: Request, context: { params: Promise<{ actionId: string }> }, write: boolean) {
  const limited = await enforceServerRateLimit(request, { limit: 30, window: 60 });
  if (limited) return limited;
  const access = await requireActionRequestAccess(request);
  if (!access.ok) return unauthorizedJsonResponse();
  const { actionId } = await context.params;
  const input = write ? priceSchema.safeParse(await request.json().catch(() => null)) : null;
  if (!z.string().uuid().safeParse(actionId).success || (input && !input.success)) {
    return NextResponse.json({ error: "Prix invalide." }, { status: 400 });
  }
  const { data, error } = await getSupabaseServerClient(true).rpc("action_collection_private_price", {
    p_action_id: actionId, p_actor: access.userId, p_write: write,
    p_value: input?.success ? input.data : null,
  });
  const status = error?.code === "42501" ? 403 : error?.code === "22023" ? 400 : error ? 503 : 200;
  // Justification no-store : le montant privé ne doit être conservé par aucun cache.
  return NextResponse.json(error ? { error: "Accès au prix indisponible." } : data, {
    status, headers: { "Cache-Control": "private, no-store" },
  });
}
export function GET(request: Request, context: { params: Promise<{ actionId: string }> }) {
  return handle(request, context, false);
}
export function PUT(request: Request, context: { params: Promise<{ actionId: string }> }) {
  return handle(request, context, true);
}
