import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuthenticatedAccess } from "@/lib/authz";
import { enforceServerRateLimitForAuthenticatedUser } from "@/lib/rate-limit/server";
import { organizationCommandSchema } from "@/lib/organizations/contracts";
import { listOrganizations, readOrganization, readOrganizationCampaignCalendar, mutateOrganization, OrganizationServiceError } from "@/lib/organizations/service";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { normalizePublicWebUrl } from "@/lib/partners/onboarding-types";

export const runtime = "nodejs";
// Private organization projections are never eligible for a shared cache.
export const dynamic = "force-dynamic";
function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
function unavailable(error: unknown) {
  const status = error instanceof OrganizationServiceError ? error.status : 503;
  return json({ error: status === 403 ? "Périmètre indisponible." : status === 409 ? "Demande invalide ou état modifié." : "Service temporairement indisponible." }, status);
}
const query = z.object({ organizationId: z.string().uuid().optional(), entryId: z.string().min(1).max(255).optional(), offset: z.coerce.number().int().min(0).max(10000).default(0), view: z.enum(["workspace", "campaign_calendar", "directory_profile", "directory_access"]).default("workspace") });
const directoryCommand = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("claim_directory"), entryId: z.string().trim().min(1).max(255) }).strict(),
  z.object({ operation: z.literal("set_public_action_contributions_consent"), organizationId: z.string().uuid(), enabled: z.boolean() }).strict(),
  z.object({ operation: z.literal("update_directory"), organizationId: z.string().uuid(),
    description: z.string().trim().min(1).max(1000), websiteUrl: z.string().max(2048).nullable() }).strict(),
]);
function directoryFailure(error: { code?: string }) {
  return json({ error: "Opération indisponible ou refusée." }, error.code === "42501" ? 403
    : ["22023", "23514", "23505", "PT409"].includes(error.code ?? "") ? 409 : 503);
}
export async function GET(request: Request) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return json({ error: "Connexion requise." }, 401);
  const rate = await enforceServerRateLimitForAuthenticatedUser(request, access.userId, { limit: 30, window: 60 });
  if (rate) { rate.headers.set("Cache-Control", "private, no-store"); return rate; }
  const params = query.safeParse(Object.fromEntries(new URL(request.url).searchParams));
  if (!params.success) return json({ error: "Paramètres invalides." }, 400);
  try {
    if (params.data.view === "directory_access") {
      if (!params.data.entryId) return json({ error: "Fiche invalide." }, 400);
      const result = await getSupabaseServerClient(true).rpc("organization_directory_access", { p_entry: params.data.entryId, p_actor: access.userId });
      if (result.error) return directoryFailure(result.error);
      const organizationId: unknown = result.data;
      return json({ organizationId });
    }
    if (params.data.view === "directory_profile") {
      if (!params.data.organizationId) return json({ error: "Organisation invalide." }, 400);
      const result = await getSupabaseServerClient(true).rpc("read_organization_directory_profile", { p_org: params.data.organizationId, p_actor: access.userId });
      if (result.error) return directoryFailure(result.error);
      const profile: unknown = result.data;
      return json({ profile });
    }
    if (!params.data.organizationId) return json({ memberships: await listOrganizations(access.userId) });
    if (params.data.view === "campaign_calendar") return json({ campaigns: await readOrganizationCampaignCalendar(access.userId, params.data.organizationId) });
    return json({ workspace: await readOrganization(access.userId, params.data.organizationId, params.data.offset) });
  } catch (error) { return unavailable(error); }
}
export async function POST(request: Request) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return json({ error: "Connexion requise." }, 401);
  const rate = await enforceServerRateLimitForAuthenticatedUser(request, access.userId, { limit: 10, window: 60 });
  if (rate) { rate.headers.set("Cache-Control", "private, no-store"); return rate; }
  const body: unknown = await request.json().catch(() => null);
  const directory = directoryCommand.safeParse(body);
  if (directory.success) {
    const c = directory.data;
    if (c.operation === "update_directory" && c.websiteUrl !== null && normalizePublicWebUrl(c.websiteUrl) !== c.websiteUrl)
      return json({ error: "Adresse web invalide." }, 400);
    const client = getSupabaseServerClient(true);
    const result = c.operation === "claim_directory"
      ? await client.rpc("request_organization_directory_claim", { p_entry: c.entryId, p_actor: access.userId })
      : c.operation === "set_public_action_contributions_consent"
        ? await client.rpc("set_organization_public_action_contributions_consent", {
          p_org: c.organizationId,
          p_actor: access.userId,
          p_enabled: c.enabled,
        })
        : await client.rpc("update_organization_directory_profile", { p_org: c.organizationId, p_actor: access.userId,
          p_description: c.description, p_website: c.websiteUrl });
    if (result.error) return directoryFailure(result.error);
    const id: unknown = result.data;
    return json({ ok: true, id });
  }
  const command = organizationCommandSchema.safeParse(body);
  if (!command.success) return json({ error: "Paramètres invalides." }, 400);
  try { await mutateOrganization(access.userId, command.data); return json({ ok: true }); }
  catch (error) { return unavailable(error); }
}
