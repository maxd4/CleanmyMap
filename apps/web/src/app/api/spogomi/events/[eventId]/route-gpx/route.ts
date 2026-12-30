import { NextResponse } from "next/server";
import { requireAuthenticatedAccess } from "@/lib/authz";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import { handleApiError } from "@/lib/http/api-errors";
import { attachOfficialGpx } from "@/lib/spogomi/preparation-service";
import { loadAuthorizedSpogomiEvent } from "@/lib/spogomi/route-auth";
import { readBoundedRequestFormData, RequestBodyTooLargeError } from "@/lib/http/bounded-request-body";

export const runtime = "nodejs";
const MAX_SPOGOMI_GPX_REQUEST_BYTES = 6 * 1024 * 1024;
// Justification Vercel: the official route reference can be replaced and must be resolved dynamically.
export const dynamic = "force-dynamic";

export async function POST(request: Request, context: { params: Promise<{ eventId: string }> }) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return unauthorizedJsonResponse();
  try {
    const { supabase, authorized } = await loadAuthorizedSpogomiEvent((await context.params).eventId, access.userId);
    if ("response" in authorized) return authorized.response;
    const { event } = authorized;
    const form = await readBoundedRequestFormData(request, MAX_SPOGOMI_GPX_REQUEST_BYTES);
    const file = form.get("file");
    if (!(file instanceof File)) return NextResponse.json({ error: "Fichier GPX requis." }, { status: 422 });
    const divisionId = form.get("divisionId");
    const correctionReason = form.get("correctionReason");
    const expectedRevision = form.get("expectedRevision");
    if (divisionId !== null && typeof divisionId !== "string") return NextResponse.json({ error: "Division de parcours invalide." }, { status: 422 });
    if (correctionReason !== null && typeof correctionReason !== "string") return NextResponse.json({ error: "Motif de correction invalide." }, { status: 422 });
    if (typeof expectedRevision !== "string" || !/^\d+$/.test(expectedRevision)) {
      return NextResponse.json({ error: "La révision du parcours est obligatoire." }, { status: 422 });
    }
    const parsedRevision = Number(expectedRevision);
    if (Number(event.composition_revision ?? 0) !== parsedRevision) {
      return NextResponse.json({ error: "Le parcours a été modifié entre-temps. Rechargez l’édition avant de réessayer." }, { status: 409 });
    }
    return NextResponse.json(await attachOfficialGpx({
      supabase,
      event,
      userId: access.userId,
      file,
      divisionId: divisionId || null,
      correctionReason: correctionReason || null,
      expectedRevision: parsedRevision,
    }), { status: 201 });
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError) return NextResponse.json({ error: "Fichier ou formulaire trop volumineux." }, { status: 413 });
    return handleApiError(error, "spogomi.route.attach");
  }
}
