import { NextResponse } from "next/server";
import { requireCollectionDistributionAccess } from "@/lib/actions/participation/collection-distribution-access";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import { CollectionDistributionError, readPersonalCollectionDistribution } from "@/lib/actions/participation/collection-distribution.server";

export const runtime = "nodejs";
// Justification cache : le solde personnel dépend de l’identité et des décisions courantes.
export const dynamic = "force-dynamic";
export async function GET(request: Request) {
  const access = await requireCollectionDistributionAccess(request);
  if (!access.ok) return unauthorizedJsonResponse();
  // Justification no-store : aucun solde personnel ne doit être partagé ou conservé en cache.
  try {
    return NextResponse.json(await readPersonalCollectionDistribution(access.userId), { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    return NextResponse.json({ error: "Solde indisponible." }, {
      status: error instanceof CollectionDistributionError ? error.status : 503, headers: { "Cache-Control": "private, no-store" },
    });
  }
}