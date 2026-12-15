import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuthenticatedAccess } from "@/lib/authz";
import { requireSupabaseClerkRlsClient } from "@/lib/supabase/clerk-rls";
import { getSupabaseAdminClient } from "@/lib/supabase/server";
import { calculatePersonalAiDeclaration, parsePersonalAiNormalizedDeclaration } from "@/lib/environmental-impact-estimator/personal-ai-declaration-http";
import { parseRequestJson } from "../../route.shared";

// Vercel no-store justification: scientific declaration history is private owner data and must never be reused from a shared cache.
const noStore = { "Cache-Control": "private, no-store" };
const requestSchema = z.object({ idempotencyKey: z.string().uuid() }).strict();

function projectRevision(row: Record<string, unknown>) {
  const revision = { ...row };
  delete revision.owner_clerk_id;
  return revision;
}

function logStorageFailure(operation: string, step: string, error: unknown) {
  const rawCode = error && typeof error === "object" && "code" in error ? (error as { code?: unknown }).code : null;
  const code = typeof rawCode === "string" && /^[A-Z0-9_]{2,24}$/.test(rawCode) ? rawCode : "UNCLASSIFIED";
  console.error("[personal-ai] storage operation failed", { operation, step, code });
}

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return NextResponse.json({ error: "Connexion requise" }, { status: 401, headers: noStore });
  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: "Identifiant de déclaration invalide" }, { status: 400, headers: noStore });
  try {
    const client = await requireSupabaseClerkRlsClient();
    const { data, error } = await client.from("personal_ai_scientific_revisions").select("*")
      .eq("owner_clerk_id", access.userId).eq("declaration_id", id).order("created_at", { ascending: false }).limit(100);
    if (error) throw error;
    return NextResponse.json({ items: (data ?? []).map((row) => projectRevision(row as Record<string, unknown>)) }, { headers: noStore });
  } catch (error) {
    logStorageFailure("list_scientific_revisions", "rls_select", error);
    return NextResponse.json({ error: "Révisions indisponibles" }, { status: 503, headers: noStore });
  }
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return NextResponse.json({ error: "Connexion requise" }, { status: 401, headers: noStore });
  let input: z.infer<typeof requestSchema>;
  const parsed = await parseRequestJson(request);
  if (!parsed.ok) return NextResponse.json({ error: parsed.error }, { status: parsed.status, headers: noStore });
  try { input = requestSchema.parse(parsed.value); } catch { return NextResponse.json({ error: "Demande de révision invalide" }, { status: 400, headers: noStore }); }
  const { id } = await context.params;
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: "Identifiant de déclaration invalide" }, { status: 400, headers: noStore });
  let step = "create_rls_client";
  try {
    const client = await requireSupabaseClerkRlsClient();
    step = "rls_read_declaration";
    const { data: row, error: readError } = await client.from("personal_ai_declarations")
      .select("declaration,snapshot,source_identity_hash,quick_scenario").eq("id", id).eq("owner_clerk_id", access.userId).maybeSingle();
    if (readError) throw readError;
    if (!row || row.source_identity_hash !== null || row.quick_scenario !== null) return NextResponse.json({ error: "Cette déclaration ne peut pas être recalculée ici." }, { status: 404, headers: noStore });
    step = "rls_read_idempotent_revision";
    const { data: existingRevision, error: revisionReadError } = await client.from("personal_ai_scientific_revisions").select("*")
      .eq("owner_clerk_id", access.userId).eq("declaration_id", id).eq("idempotency_key", input.idempotencyKey).maybeSingle();
    if (revisionReadError) throw revisionReadError;
    if (existingRevision) return NextResponse.json({ item: projectRevision(existingRevision as Record<string, unknown>) }, { status: 201, headers: noStore });
    step = "calculate_snapshot";
    const calculated = calculatePersonalAiDeclaration(parsePersonalAiNormalizedDeclaration(row.declaration));
    step = "service_role_rpc";
    const { data, error } = await getSupabaseAdminClient().rpc("append_personal_ai_scientific_revision_for_owner", {
      p_owner_clerk_id: access.userId, p_declaration_id: id, p_idempotency_key: input.idempotencyKey,
      p_expected_snapshot: row.snapshot, p_methodology_version: calculated.methodologyVersion,
      p_factor_version: calculated.factorVersion, p_revised_snapshot: calculated.snapshot,
    });
    if (error?.code === "PT409" || error?.code === "40001") return NextResponse.json({ error: "La déclaration a changé. Rechargez-la avant de recommencer." }, { status: 409, headers: noStore });
    if (error) throw error;
    const item = Array.isArray(data) ? data[0] : data;
    return item ? NextResponse.json({ item: projectRevision(item as Record<string, unknown>) }, { status: 201, headers: noStore }) : NextResponse.json({ error: "Révision indisponible" }, { status: 503, headers: noStore });
  } catch (error) {
    logStorageFailure("append_scientific_revision", step, error);
    return NextResponse.json({ error: "Révision indisponible" }, { status: 503, headers: noStore });
  }
}
