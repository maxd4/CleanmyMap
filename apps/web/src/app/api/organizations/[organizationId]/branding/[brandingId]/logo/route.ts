import { randomUUID } from "node:crypto";
import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { resolveOrganizationBrandingAccess } from "@/lib/partners/organization-branding-access";
import { OrganizationBrandingError, loadOrganizationBrandingDraft, saveOrganizationBrandingLogo } from "@/lib/partners/organization-branding";
import { ORGANIZATION_BRANDING_BUCKET, MAX_ORGANIZATION_LOGO_BYTES, validateOrganizationLogoBytes, type OrganizationLogoMime } from "@/lib/partners/organization-branding-logo";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
type Context = { params: Promise<{ organizationId: string; brandingId: string }> };
// Justification: keep this private response out of shared cache.
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
const MIME_TYPES = new Set<string>(["image/jpeg", "image/png", "image/webp"]);

class LogoUploadError extends Error {
  constructor(readonly status: 400 | 413) { super("Logo upload unavailable"); }
}

async function readBoundedBody(request: Request): Promise<Uint8Array> {
  const reader = request.body?.getReader();
  if (!reader) throw new LogoUploadError(400);
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const item = await reader.read();
    if (item.done) break;
    size += item.value.byteLength;
    if (size > MAX_ORGANIZATION_LOGO_BYTES) {
      await reader.cancel();
      throw new LogoUploadError(413);
    }
    chunks.push(item.value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

async function persistLogo(params: {
  organizationId: string;
  brandingId: string;
  actorUserId: string;
  isAdmin: boolean;
  previousPath: string | null;
  bytes: Uint8Array;
  mime: OrganizationLogoMime;
}) {
  const extension = params.mime === "image/jpeg" ? "jpg" : params.mime === "image/png" ? "png" : "webp";
  const storagePath = `${params.organizationId}/${params.brandingId}/${randomUUID()}.${extension}`;
  const storage = getSupabaseServerClient(true).storage.from(ORGANIZATION_BRANDING_BUCKET);
  const uploaded = await storage.upload(storagePath, params.bytes, { contentType: params.mime, upsert: false });
  if (uploaded.error) throw new OrganizationBrandingError(503);
  try {
    await saveOrganizationBrandingLogo({ organizationId: params.organizationId, brandingId: params.brandingId,
      actorUserId: params.actorUserId, isAdmin: params.isAdmin, storagePath, mime: params.mime });
  } catch (error) {
    await storage.remove([storagePath]);
    throw error;
  }
  if (params.previousPath) await storage.remove([params.previousPath]);
}

export async function PUT(request: Request, context: Context) {
  const { userId } = await auth();
  if (!userId) return json({ error: "Authentification requise." }, 401);
  const { organizationId, brandingId } = await context.params;
  const declaredMime = request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() ?? "";
  if (!MIME_TYPES.has(declaredMime)) return json({ error: "Format de logo refusé." }, 415);
  try {
    const access = await resolveOrganizationBrandingAccess(userId, organizationId);
    if (!access.allowed) return json({ error: "Accès refusé." }, 403);
    const draft = await loadOrganizationBrandingDraft(organizationId, brandingId);
    if (!draft || draft.status !== "draft" || (!access.isAdmin && draft.createdByClerkId !== userId)) {
      return json({ error: "Brouillon indisponible." }, 404);
    }
    const bytes = await readBoundedBody(request);
    const mime = await validateOrganizationLogoBytes(bytes, declaredMime);
    if (!mime) return json({ error: "Le contenu ne correspond pas à un logo JPEG, PNG ou WebP valide." }, 415);
    await persistLogo({ organizationId, brandingId, actorUserId: userId, isAdmin: access.isAdmin,
      previousPath: draft.logoStoragePath, bytes, mime });
    return json({ ok: true });
  } catch (error) {
    const status = error instanceof LogoUploadError ? error.status : error instanceof OrganizationBrandingError ? error.status : 503;
    return json({ error: status === 413 ? "Logo trop volumineux." : "Envoi du logo impossible." }, status);
  }
}
