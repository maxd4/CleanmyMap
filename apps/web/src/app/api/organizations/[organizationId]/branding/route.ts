import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { resolveOrganizationBrandingAccess } from "@/lib/partners/organization-branding-access";
import { organizationBrandingMetadataSchema } from "@/lib/partners/organization-branding-contract";
import { createOrganizationBrandingDraft, OrganizationBrandingError } from "@/lib/partners/organization-branding";

export const runtime = "nodejs";
type Context = { params: Promise<{ organizationId: string }> };
// Justification: keep this private response out of shared cache.
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
function statusOf(error: unknown) { return error instanceof OrganizationBrandingError ? error.status : 503; }
const brandingRouteRowSchema = z.object({
  id: z.string().uuid(), version: z.number().int().positive(), website_https: z.string().nullable(),
  public_contact: z.record(z.string(), z.unknown()), public_contact_consent: z.boolean(), social_links: z.record(z.string(), z.unknown()),
  status: z.enum(["draft", "active", "revoked"]), created_by_clerk_id: z.string(),
  logo_storage_path: z.string().nullable(), logo_mime: z.string().nullable(), created_at: z.string(),
}).passthrough();

export async function GET(_request: Request, context: Context) {
  const { userId } = await auth();
  if (!userId) return json({ error: "Authentification requise." }, 401);
  const { organizationId } = await context.params;
  try {
    const access = await resolveOrganizationBrandingAccess(userId, organizationId);
    if (!access.allowed) return json({ error: "Accès refusé." }, 403);
    const { getSupabaseServerClient } = await import("@/lib/supabase/server");
    const result = await getSupabaseServerClient(true).from("organization_branding_versions")
      .select("id,organization_id,partner_entry_id,version,logo_storage_path,logo_mime,website_https,public_contact,public_contact_consent,social_links,status,created_by_clerk_id,created_at,validated_by_clerk_id,validated_at,revoked_at")
      .eq("organization_id", organizationId).order("version", { ascending: false }).limit(20);
    if (result.error) return json({ error: "Branding indisponible." }, 503);
    const rawData: unknown = result.data;
    const rawRows: unknown[] = Array.isArray(rawData) ? rawData : [];
    const versions = rawRows.flatMap((raw) => {
      const row = brandingRouteRowSchema.safeParse(raw);
      if (!row.success || (!access.isAdmin && row.data.status !== "active" && row.data.created_by_clerk_id !== userId)) return [];
      return [{ brandingId: row.data.id, version: row.data.version, websiteHttps: row.data.website_https, publicContact: row.data.public_contact,
        publicContactConsent: row.data.public_contact_consent, socialLinks: row.data.social_links, status: row.data.status,
        hasLogo: Boolean(row.data.logo_storage_path && row.data.logo_mime), createdAt: row.data.created_at }];
    });
    return json({ canSubmit: access.isOwner, versions });
  } catch { return json({ error: "Branding indisponible." }, 503); }
}

export async function POST(request: Request, context: Context) {
  const { userId } = await auth();
  if (!userId) return json({ error: "Authentification requise." }, 401);
  const { organizationId } = await context.params;
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: "Métadonnées de branding invalides." }, 400); }
  const parsed = organizationBrandingMetadataSchema.safeParse(body);
  if (!parsed.success) return json({ error: "Métadonnées de branding invalides." }, 400);
  try {
    const access = await resolveOrganizationBrandingAccess(userId, organizationId);
    if (!access.allowed) return json({ error: "Accès refusé." }, 403);
    const result = await createOrganizationBrandingDraft({ organizationId, actorUserId: userId, isAdmin: access.isAdmin,
      websiteHttps: parsed.data.websiteHttps, publicContact: parsed.data.publicContact, publicContactConsent: parsed.data.publicContactConsent,
      socialLinks: parsed.data.socialLinks, requestId: parsed.data.requestId });
    return json(result, 201);
  } catch (error) { return json({ error: "Création du branding impossible." }, statusOf(error)); }
}
