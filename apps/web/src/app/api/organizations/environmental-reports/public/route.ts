import { NextResponse } from "next/server";
import { z } from "zod";
import { getSupabaseServerClient } from "@/lib/supabase/server";
export const runtime = "nodejs";
// no-store and force-dynamic ensure revocation and membership changes take effect on the next request.
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  // Justification: no-store makes publication revocation effective on the next read.
  const headers = { "Cache-Control": "no-store" };
  const params = new URL(request.url).searchParams;
  const entry = params.get("entryId");
  if (entry !== null && (entry.length < 1 || entry.length > 255 || params.has("organizationId"))) return NextResponse.json({ error: "Référence invalide." }, { status: 400, headers });
  const value = params.get("organizationId");
  const org = z.string().uuid().safeParse(value);
  if (value !== null && !org.success) return NextResponse.json({ error: "Organisation invalide." }, { status: 400, headers });
  const client = getSupabaseServerClient(true);
  const { data, error } = entry !== null ? await client.rpc("public_environmental_reports_by_entry", { p_entry: entry }) : org.success
    ? await client.rpc("public_organization_environmental_reports", { p_org: org.data })
    : await client.rpc("list_public_organization_environmental_reports");
  return error ? NextResponse.json({ error: "Service indisponible." }, { status: 503, headers })
    : NextResponse.json({ reports: data }, { headers });
}
