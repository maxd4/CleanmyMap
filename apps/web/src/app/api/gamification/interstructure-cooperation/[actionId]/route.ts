import { NextResponse } from "next/server";
import { z } from "zod";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { CURRENT_INTERSTRUCTURE_COOPERATION } from "@/lib/gamification/progression/current-milestones";

// Vercel: dynamic reads reflect current publication and revocation immediately.
export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export async function GET(_request: Request, context: { params: Promise<{ actionId: string }> }) {
  const id = z.string().uuid().safeParse((await context.params).actionId);
  // Cache justification: a withdrawn public recognition must not remain available.
  const headers = { "Cache-Control": "no-store" };
  if (!id.success) return NextResponse.json({ error: "Invalid action" }, { status: 400, headers });
  const result = await getSupabaseServerClient(true).rpc("read_public_interstructure_cooperation", { p_action: id.data });
  if (result.error) return NextResponse.json({ error: "Recognition unavailable" }, { status: 503, headers });
  if (result.data === null) return NextResponse.json({ error: "Action unavailable" }, { status: 404, headers });
  if (typeof result.data !== "boolean") return NextResponse.json({ error: "Recognition unavailable" }, { status: 503, headers });
  return NextResponse.json({ recognition: result.data ? CURRENT_INTERSTRUCTURE_COOPERATION.id : null }, { headers });
}
