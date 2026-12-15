import { NextResponse } from "next/server";
import { z } from "zod";
import { requireCollectionDistributionAccess } from "@/lib/actions/participation/collection-distribution-access";
import { readGoalMobilization } from "@/lib/environmental-impact-estimator/environmental-goals.server";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import { CollectionDistributionError, readExternalCollectionParts, readOrganizationCollectionDistribution, setExternalCollectionParts } from "@/lib/actions/participation/collection-distribution.server";

export const runtime = "nodejs";
// Justification cache : le bilan et les paramètres sont réservés aux responsables autorisés.
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ organizationId: string }> };
function reply(body: unknown, status = 200) {
  // Justification no-store : les agrégats privés et les permissions peuvent changer immédiatement.
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}
function failure(error: unknown) {
  return reply({ error: "Bilan indisponible ou accès refusé." }, error instanceof CollectionDistributionError ? error.status : 503);
}
export async function GET(request: Request, context: Context) {
  const access = await requireCollectionDistributionAccess(request);
  if (!access.ok) return unauthorizedJsonResponse();
  const id = z.string().uuid().safeParse((await context.params).organizationId);
  if (!id.success) return reply({ error: "Identifiant invalide." }, 400);
  try {
    const open = await readExternalCollectionParts(access.userId, id.data);
    const balance = await readOrganizationCollectionDistribution(access.userId, id.data);
    const mobilized = await readGoalMobilization({ kind: "organization", id: id.data }, access.userId).catch(() => null);
    const metrics = (key: "wasteKg" | "butts") => ({ ...balance[key], mobilized: mobilized?.[key] ?? null,
      available: mobilized && balance[key].effective !== null ? Math.max(0, balance[key].effective - mobilized[key]) : null });
    return reply({ ...balance, wasteKg: metrics("wasteKg"), butts: metrics("butts"), acceptsExternal: open });
  } catch (error) { return failure(error); }
}
export async function PUT(request: Request, context: Context) {
  const access = await requireCollectionDistributionAccess(request);
  if (!access.ok) return unauthorizedJsonResponse();
  const id = z.string().uuid().safeParse((await context.params).organizationId);
  const body = z.object({ acceptsExternal: z.boolean(), requestId: z.string().uuid() }).strict().safeParse(await request.json().catch(() => null));
  if (!id.success || !body.success) return reply({ error: "Paramètres invalides." }, 400);
  try { return reply({ acceptsExternal: await setExternalCollectionParts(access.userId, id.data, body.data.acceptsExternal, body.data.requestId) }); }
  catch (error) { return failure(error); }
}