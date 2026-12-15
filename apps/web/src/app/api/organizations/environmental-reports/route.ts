import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuthenticatedAccess } from "@/lib/authz";
import { enforceServerRateLimitForAuthenticatedUser } from "@/lib/rate-limit/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
export const runtime = "nodejs";
// no-store and force-dynamic ensure revocation and membership changes take effect on the next request.
export const dynamic = "force-dynamic";
const command = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("version"), organizationId: z.string().uuid(), reportId: z.string().uuid().nullable(),
    title: z.string().trim().min(1).max(120), source: z.enum(["cleanmymap_2027","authorized_declarations"]),
    publish: z.boolean().default(false), expected: z.number().int().positive().nullable() }).strict(),
  z.object({ operation: z.literal("publication"), organizationId: z.string().uuid(), reportId: z.string().uuid(),
    version: z.number().int().positive().nullable() }).strict(),
]);
// Justification: private/no-store protects membership-scoped report data.
function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
async function access(request: Request) {
  const session = await requireAuthenticatedAccess();
  if (!session.ok) return { ok: false as const, response: json({ error: "Connexion requise." }, 401) };
  const rate = await enforceServerRateLimitForAuthenticatedUser(request, session.userId, { limit: 20, window: 60 });
  if (rate) { rate.headers.set("Cache-Control", "private, no-store"); return { ok: false as const, response: rate }; }
  return { ok: true as const, actor: session.userId };
}
function failure(error: { code?: string }) {
  const status = error.code === "42501" ? 403 : ["22023","23514","23505"].includes(error.code ?? "") ? 409 : 503;
  return json({ error: "Bilan indisponible ou opération refusée." }, status);
}
export async function GET(request: Request) {
  const auth = await access(request);
  if (!auth.ok) return auth.response;
  const org = z.string().uuid().safeParse(new URL(request.url).searchParams.get("organizationId"));
  if (!org.success) return json({ error: "Organisation invalide." }, 400);
  const { data, error } = await getSupabaseServerClient(true).rpc("read_organization_environmental_reports", { p_org: org.data, p_actor: auth.actor });
  return error ? failure(error) : json({ reports: data });
}
export async function POST(request: Request) {
  const auth = await access(request);
  if (!auth.ok) return auth.response;
  const parsed = command.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: "Paramètres invalides." }, 400);
  const c = parsed.data;
  const client = getSupabaseServerClient(true);
  const result = c.operation === "version"
    ? await client.rpc("write_organization_environmental_report", { p_org: c.organizationId, p_actor: auth.actor,
        p_report: c.reportId, p_title: c.title, p_source: c.source, p_publish: c.publish, p_expected: c.expected })
    : await client.rpc("set_organization_environmental_publication", { p_org: c.organizationId, p_actor: auth.actor,
        p_report: c.reportId, p_version: c.version });
  return result.error ? failure(result.error) : json({ ok: true, id: result.data });
}
