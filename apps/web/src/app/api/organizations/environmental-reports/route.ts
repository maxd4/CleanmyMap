import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuthenticatedAccess } from "@/lib/authz";
import { enforceServerRateLimitForAuthenticatedUser } from "@/lib/rate-limit/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { projectEnvironmentalContributions } from "@/lib/organizations/environmental-contributions";
import { organizationReportScopeSchema } from "@/lib/organizations/contracts";
import { loadOrganizationReport } from "@/lib/organizations/report";
import { summarizeOrganizationReport } from "@/lib/organizations/report-summary";
import { buildOrganizationLongitudinalSeries } from "@/lib/organizations/longitudinal-series";
import { OrganizationServiceError } from "@/lib/organizations/service";
export const runtime = "nodejs";
// no-store and force-dynamic ensure revocation and membership changes take effect on the next request.
export const dynamic = "force-dynamic";
const command = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("impact_draft"), scope: organizationReportScopeSchema,
    title: z.string().trim().min(1).max(120) }).strict(),
  z.object({ operation: z.literal("version"), organizationId: z.string().uuid(), reportId: z.string().uuid().nullable(),
    title: z.string().trim().min(1).max(120), source: z.enum(["cleanmymap_2027","authorized_declarations"]),
    publish: z.boolean().default(false), expected: z.number().int().positive().nullable() }).strict(),
  z.object({ operation: z.literal("publication"), organizationId: z.string().uuid(), reportId: z.string().uuid(),
    version: z.number().int().positive().nullable() }).strict(),
  z.object({ operation: z.literal("engagement"), reportId: z.string().uuid(), active: z.boolean() }).strict(),
  z.object({ operation: z.literal("configure"), organizationId: z.string().uuid(), reportId: z.string().uuid(),
    open: z.boolean(), invitee: z.string().trim().min(1).max(255).nullable(), allow: z.boolean().nullable() }).strict(),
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
  const params = new URL(request.url).searchParams;
  if (params.get("view") === "engagements") {
    const { data, error } = await getSupabaseServerClient(true).rpc("list_environmental_engagements", { p_actor: auth.actor });
    return error ? failure(error) : json({ engagements: data });
  }
  const org = z.string().uuid().safeParse(params.get("organizationId"));
  if (!org.success) return json({ error: "Organisation invalide." }, 400);
  const { data, error } = await getSupabaseServerClient(true).rpc("read_organization_environmental_reports", { p_org: org.data, p_actor: auth.actor });
  if (error) return failure(error);
  try {
    const reports = z.array(z.object({ id: z.string().uuid() }).passthrough()).parse(data);
    const projectedReports = await projectEnvironmentalContributions(reports, false);
    const from = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).safeParse(params.get("from"));
    const to = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).safeParse(params.get("to"));
    const includeSeries = params.get("includeSeries") === "1" && from.success && to.success;
    if (!includeSeries) return json({ reports: projectedReports });
    const scope = organizationReportScopeSchema.safeParse({ organizationId: org.data, siteId: null,
      campaignId: null, from: from.data, to: to.data });
    if (!scope.success) return json({ error: "Périmètre invalide." }, 400);
    const rows = await loadOrganizationReport(auth.actor, scope.data);
    return json({ reports: projectedReports, longitudinalSeries: buildOrganizationLongitudinalSeries(rows) });
  } catch (error) {
    if (error instanceof OrganizationServiceError) {
      return json({ error: error.status === 403 ? "Périmètre non autorisé." : "Bilan indisponible." }, error.status);
    }
    return json({ error: "Contributions indisponibles." }, 503);
  }
}
export async function POST(request: Request) {
  const auth = await access(request);
  if (!auth.ok) return auth.response;
  const parsed = command.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: "Paramètres invalides." }, 400);
  const c = parsed.data;
  const client = getSupabaseServerClient(true);
  if (c.operation === "impact_draft") {
    try {
      const rows = await loadOrganizationReport(auth.actor, c.scope);
      const s = summarizeOrganizationReport(rows);
      const metrics = { actions: s.actions, massDeclaredKg: s.massDeclaredKg, butts: s.butts,
        participationsCumulative: s.participationsCumulative, actionDurationMinutes: s.actionDurationMinutes };
      const { data, error } = await client.rpc("create_organization_impact_report", { p_org: c.scope.organizationId,
        p_actor: auth.actor, p_title: c.title, p_metrics: metrics });
      return error ? failure(error) : json({ ok: true, id: data });
    } catch { return json({ error: "Bilan indisponible ou périmètre refusé." }, 403); }
  }
  const result = c.operation === "engagement"
    ? await client.rpc("set_environmental_engagement", { p_report: c.reportId, p_actor: auth.actor, p_active: c.active })
    : c.operation === "configure"
    ? await client.rpc("configure_environmental_engagement", { p_org: c.organizationId, p_report: c.reportId,
        p_actor: auth.actor, p_open: c.open, p_invitee: c.invitee, p_allow: c.allow })
    : c.operation === "version"
    ? await client.rpc("write_organization_environmental_report", { p_org: c.organizationId, p_actor: auth.actor,
        p_report: c.reportId, p_title: c.title, p_source: c.source, p_publish: c.publish, p_expected: c.expected })
    : await client.rpc("set_organization_environmental_publication", { p_org: c.organizationId, p_actor: auth.actor,
        p_report: c.reportId, p_version: c.version });
  return result.error ? failure(result.error) : json({ ok: true, id: result.data });
}
