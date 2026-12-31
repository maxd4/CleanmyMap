import { NextResponse } from "next/server";
import { requireAdminAccess } from "@/lib/authz";
import { enforceServerRateLimitForAuthenticatedUser } from "@/lib/rate-limit/server";
import { listAdminOrganizationBranding, OrganizationBrandingError, reviewOrganizationBranding } from "@/lib/partners/organization-branding";
import { organizationBrandingReviewSchema } from "@/lib/partners/organization-branding-contract";
export const runtime = "nodejs";
// Justification: keep this private response out of shared cache.
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
export async function GET(request: Request) {
  const access = await requireAdminAccess(); if (!access.ok) return json({ error: "Accès refusé." }, access.status);
  const rate = await enforceServerRateLimitForAuthenticatedUser(request, access.userId, { limit: 20, window: 60 });
// Justification: keep this private response out of shared cache.
  if (rate) { rate.headers.set("Cache-Control", "private, no-store"); return rate; }
  try { return json({ applications: await listAdminOrganizationBranding() }); }
  catch { return json({ error: "Demandes de branding indisponibles." }, 503); }
}
export async function PATCH(request: Request) {
  const access = await requireAdminAccess(); if (!access.ok) return json({ error: "Accès refusé." }, access.status);
  const rate = await enforceServerRateLimitForAuthenticatedUser(request, access.userId, { limit: 10, window: 60 });
// Justification: keep this private response out of shared cache.
  if (rate) { rate.headers.set("Cache-Control", "private, no-store"); return rate; }
  let body: unknown;
  try { body = await request.json(); } catch { return json({ error: "Décision de modération invalide." }, 400); }
  const parsed = organizationBrandingReviewSchema.safeParse(body);
  if (!parsed.success) return json({ error: "Décision de modération invalide." }, 400);
  try { await reviewOrganizationBranding({ ...parsed.data, adminUserId: access.userId }); return json({ ok: true }); }
  catch (error) { return json({ error: "Décision indisponible." }, error instanceof OrganizationBrandingError ? error.status : 503); }
}
