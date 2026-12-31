import "server-only";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import type { ActionBrandingProjection, OrganizationBrandingVersion, VerifiedOrganizationBranding } from "./organization-branding-contract";
import { organizationBrandingVersionSchema, verifiedOrganizationBrandingSchema } from "./organization-branding-contract";
import { z } from "zod";
import { ORGANIZATION_BRANDING_BUCKET, validateOrganizationLogoBytes, type OrganizationLogoMime } from "./organization-branding-logo";

const brandingRowSchema = z.object({
  id: z.string().uuid(), organization_id: z.string().uuid(), partner_entry_id: z.string(), version: z.number().int().positive(),
  logo_storage_path: z.string().nullable(), logo_mime: z.enum(["image/jpeg", "image/png", "image/webp"]).nullable(),
  website_https: z.string().nullable(), public_contact: z.object({ label: z.string().optional(), email: z.string().optional(), phone: z.string().optional() }).strict(),
  public_contact_consent: z.boolean(), social_links: z.record(z.string(), z.string()), status: z.enum(["draft", "active", "revoked"]),
  created_by_clerk_id: z.string(), created_at: z.string(), validated_by_clerk_id: z.string().nullable(),
  validated_at: z.string().nullable(), revoked_at: z.string().nullable(),
}).passthrough();
type BrandingRow = z.infer<typeof brandingRowSchema>;

const projectedBrandRowSchema = z.object({
  action_id: z.string().uuid(), organization_id: z.string().uuid(), organization_name: z.string(),
  logo_storage_path: z.string(), logo_mime: z.enum(["image/jpeg", "image/png", "image/webp"]), logo_version: z.number().int().positive(),
  website_https: z.string().nullable(), public_contact: z.record(z.string(), z.string()), social_links: z.record(z.string(), z.string()),
}).strict();

export class OrganizationBrandingError extends Error {
  constructor(public readonly status: 400 | 403 | 404 | 409 | 503) { super("Organization branding operation unavailable"); }
}

function parseBrandingRow(row: BrandingRow): OrganizationBrandingVersion {
  const parsed = organizationBrandingVersionSchema.safeParse({
    id: row.id,
    organizationId: row.organization_id,
    partnerEntryId: row.partner_entry_id,
    version: row.version,
    logoStoragePath: row.logo_storage_path,
    logoMime: row.logo_mime,
    websiteHttps: row.website_https,
    publicContact: row.public_contact,
    publicContactConsent: row.public_contact_consent,
    socialLinks: row.social_links,
    status: row.status,
    createdByClerkId: row.created_by_clerk_id,
    createdAt: row.created_at,
    validatedByClerkId: row.validated_by_clerk_id,
    validatedAt: row.validated_at,
    revokedAt: row.revoked_at,
  });
  if (!parsed.success) throw new OrganizationBrandingError(503);
  return parsed.data;
}

function failRpc(error: { code?: string } | null) {
  if (!error) return;
  if (error.code === "42501") throw new OrganizationBrandingError(403);
  if (["22023", "23503", "23505", "23514"].includes(error.code ?? "")) throw new OrganizationBrandingError(409);
  throw new OrganizationBrandingError(503);
}

export async function createOrganizationBrandingDraft(params: {
  organizationId: string;
  actorUserId: string;
  isAdmin: boolean;
  websiteHttps: string | null;
  publicContact: Record<string, string>;
  publicContactConsent: boolean;
  socialLinks: Record<string, string>;
  requestId: string;
}) {
  const result = await getSupabaseServerClient(true).rpc("create_organization_branding_draft", {
    p_org: params.organizationId,
    p_actor: params.actorUserId,
    p_admin: params.isAdmin,
    p_website_https: params.websiteHttps,
    p_public_contact: params.publicContact,
    p_public_contact_consent: params.publicContactConsent,
    p_social_links: params.socialLinks,
    p_provenance: { kind: "owner_submission", channel: "organization_workspace", requestId: params.requestId },
  });
  failRpc(result.error);
  const data: unknown = result.data;
  if (typeof data !== "string") throw new OrganizationBrandingError(503);
  return { brandingId: data };
}

export async function loadOrganizationBrandingDraft(organizationId: string, brandingId: string) {
  const { data, error } = await getSupabaseServerClient(true).from("organization_branding_versions")
    .select("id,organization_id,partner_entry_id,version,logo_storage_path,logo_mime,website_https,public_contact,public_contact_consent,social_links,status,created_by_clerk_id,created_at,validated_by_clerk_id,validated_at,revoked_at")
    .eq("organization_id", organizationId).eq("id", brandingId).maybeSingle();
  if (error) throw new OrganizationBrandingError(503);
  if (!data) return null;
  const parsed = brandingRowSchema.safeParse(data);
  if (!parsed.success) throw new OrganizationBrandingError(503);
  return parseBrandingRow(parsed.data);
}

export async function saveOrganizationBrandingLogo(params: {
  organizationId: string;
  brandingId: string;
  actorUserId: string;
  isAdmin: boolean;
  storagePath: string;
  mime: OrganizationLogoMime;
}) {
  const client = getSupabaseServerClient(true);
  const draft = await loadOrganizationBrandingDraft(params.organizationId, params.brandingId);
  if (!draft || draft.status !== "draft" || (!params.isAdmin && draft.createdByClerkId !== params.actorUserId)) {
    throw new OrganizationBrandingError(403);
  }
  const update = await client.from("organization_branding_versions").update({
    logo_storage_path: params.storagePath,
    logo_mime: params.mime,
    updated_at: new Date().toISOString(),
  }).eq("id", params.brandingId).eq("organization_id", params.organizationId).eq("status", "draft")
    .select("id,logo_storage_path").maybeSingle();
  if (update.error) throw new OrganizationBrandingError(503);
  if (!update.data) throw new OrganizationBrandingError(409);
  return update.data;
}

async function downloadLogo(storagePath: string | null, mime: OrganizationLogoMime | null): Promise<string | null> {
  if (!storagePath || !mime) return null;
  const { data, error } = await getSupabaseServerClient(true).storage.from(ORGANIZATION_BRANDING_BUCKET).download(storagePath);
  if (error || !data || data.size <= 0) return null;
  try {
    const bytes = new Uint8Array(await data.arrayBuffer());
    const verifiedMime = await validateOrganizationLogoBytes(bytes, mime);
    if (verifiedMime !== mime) return null;
    return `data:${verifiedMime};base64,${Buffer.from(bytes).toString("base64")}`;
  } catch {
    return null;
  }
}

export async function listAdminOrganizationBranding(): Promise<Array<OrganizationBrandingVersion & {
  organizationName: string;
  logoPreviewDataUrl: string | null;
}>> {
  const client = getSupabaseServerClient(true);
  const { data, error } = await client.from("organization_branding_versions")
    .select("id,organization_id,partner_entry_id,version,logo_storage_path,logo_mime,website_https,public_contact,public_contact_consent,social_links,status,created_by_clerk_id,created_at,validated_by_clerk_id,validated_at,revoked_at")
    .in("status", ["draft", "active"]).order("created_at", { ascending: true }).limit(100);
  if (error) throw new OrganizationBrandingError(503);
  const rawRows: unknown = data;
  const rows = Array.isArray(rawRows)
    ? rawRows.flatMap((raw) => {
        const parsed = brandingRowSchema.safeParse(raw);
        return parsed.success ? [parsed.data] : [];
      })
    : [];
  const entryIds = [...new Set(rows.map((row) => row.partner_entry_id))];
  if (entryIds.length === 0) return [];
  const entries = await client.from("partner_annuaire_entries").select("id,source_request_id").in("id", entryIds);
  if (entries.error) throw new OrganizationBrandingError(503);
  const requestIds = [...new Set((entries.data ?? []).map((row) => row.source_request_id as string))];
  const requests = requestIds.length
    ? await client.from("partner_onboarding_requests").select("id,organization_name").in("id", requestIds)
    : { data: [], error: null };
  if (requests.error) throw new OrganizationBrandingError(503);
  const entryToRequest = new Map((entries.data ?? []).map((row) => [row.id as string, row.source_request_id as string]));
  const nameByRequest = new Map((requests.data ?? []).map((row) => [row.id as string, row.organization_name as string]));
  return Promise.all(rows.map(async (row) => ({
    ...parseBrandingRow(row),
    organizationName: nameByRequest.get(entryToRequest.get(row.partner_entry_id) ?? "") ?? "Structure sans nom",
    logoPreviewDataUrl: await downloadLogo(row.logo_storage_path, row.logo_mime),
  })));
}

export async function reviewOrganizationBranding(params: {
  action: "validate" | "revoke";
  brandingId: string;
  adminUserId: string;
  reason?: string;
}) {
  const client = getSupabaseServerClient(true);
  const result = params.action === "validate"
    ? await client.rpc("validate_organization_branding", { p_branding: params.brandingId, p_admin: params.adminUserId })
    : await client.rpc("revoke_organization_branding", { p_branding: params.brandingId, p_admin: params.adminUserId, p_reason: params.reason ?? "" });
  failRpc(result.error);
}

async function findReferencedActionIds(actionIds: readonly string[]): Promise<Set<string>> {
  const client = getSupabaseServerClient(true);
  const [actions, coorganizations] = await Promise.all([
    client.from("actions").select("id,organizer_id").in("id", actionIds),
    client.from("action_organizations").select("action_id").in("action_id", actionIds),
  ]);
  if (actions.error || coorganizations.error) throw new OrganizationBrandingError(503);
  const referenced = new Set<string>();
  const actionRows: unknown = actions.data;
  if (Array.isArray(actionRows)) {
    for (const raw of actionRows) {
      const parsed = z.object({ id: z.string().uuid(), organizer_id: z.string().nullable() }).safeParse(raw);
      if (parsed.success && parsed.data.organizer_id) referenced.add(parsed.data.id);
    }
  }
  const coorganizationRows: unknown = coorganizations.data;
  if (Array.isArray(coorganizationRows)) {
    for (const raw of coorganizationRows) {
      const parsed = z.object({ action_id: z.string().uuid() }).safeParse(raw);
      if (parsed.success) referenced.add(parsed.data.action_id);
    }
  }
  return referenced;
}

export async function projectVerifiedActionBranding(actionIds: readonly string[]): Promise<ActionBrandingProjection[]> {
  const uniqueIds = [...new Set(actionIds)].filter(Boolean);
  if (uniqueIds.length === 0) return [];
  const result = await getSupabaseServerClient(true).rpc("project_verified_action_organization_branding", { p_action_ids: uniqueIds });
  if (result.error) throw new OrganizationBrandingError(503);
  const rawRows: unknown = result.data;
  const rows = Array.isArray(rawRows)
    ? rawRows.flatMap((raw) => {
        const parsed = projectedBrandRowSchema.safeParse(raw);
        return parsed.success ? [parsed.data] : [];
      })
    : [];
  const grouped = new Map<string, VerifiedOrganizationBranding[]>();
  for (const row of rows) {
    const logoDataUrl = await downloadLogo(row.logo_storage_path, row.logo_mime);
    if (!logoDataUrl) continue;
    const brands = grouped.get(row.action_id) ?? [];
    const parsedBrand = verifiedOrganizationBrandingSchema.safeParse({
      kind: "verified_organizer",
      organizationId: row.organization_id,
      organizationName: row.organization_name,
      logoDataUrl,
      logoMime: row.logo_mime,
      version: row.logo_version,
      websiteHttps: row.website_https,
      publicContact: row.public_contact,
      socialLinks: row.social_links,
    });
    if (!parsedBrand.success) continue;
    brands.push(parsedBrand.data);
    grouped.set(row.action_id, brands);
  }
  const referenced = await findReferencedActionIds(uniqueIds);
  return uniqueIds.map((actionId) => ({
    actionId,
    kind: grouped.has(actionId) ? "verified_organizer" : referenced.has(actionId) ? "referenced" : "unattributed",
    organizations: grouped.get(actionId) ?? [],
  }));
}

export function commonActionBranding(projections: readonly ActionBrandingProjection[]): VerifiedOrganizationBranding[] {
  if (projections.length === 0 || projections.some((item) => item.organizations.length === 0)) return [];
  const common = new Map(projections[0]?.organizations.map((brand) => [brand.organizationId, brand]) ?? []);
  for (const projection of projections.slice(1)) {
    const ids = new Set(projection.organizations.map((brand) => brand.organizationId));
    for (const id of common.keys()) if (!ids.has(id)) common.delete(id);
  }
  return [...common.values()].slice(0, 3);
}
