import { NextResponse } from "next/server";
import { projectVerifiedActionBranding } from "@/lib/partners/organization-branding";
export const runtime = "nodejs";
export async function GET(_request: Request, context: { params: Promise<{ actionId: string }> }) {
  const { actionId } = await context.params;
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(actionId)) {
    return NextResponse.json({ organizations: [] }, { headers: { "Cache-Control": "public, max-age=60" } });
  }
  try {
    const projection = await projectVerifiedActionBranding([actionId]);
// Justification: keep this private response out of shared cache.
    return NextResponse.json({ organizations: projection[0]?.organizations ?? [] }, { headers: { "Cache-Control": "private, no-store" } });
  } catch { return NextResponse.json({ error: "Branding indisponible." }, { status: 503, headers: { "Cache-Control": "private, no-store" } }); }
}
