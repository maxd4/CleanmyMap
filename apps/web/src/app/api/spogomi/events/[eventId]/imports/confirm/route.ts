import { NextResponse } from "next/server";
import { z } from "zod";
import { requireAuthenticatedAccess } from "@/lib/authz";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import { handleApiError, validationErrorResponse } from "@/lib/http/api-errors";
import { confirmRosterImport } from "@/lib/spogomi/preparation-service";
import { readSpogomiRosterImportForm } from "@/lib/spogomi/import-route-schemas";
import { loadAuthorizedSpogomiEvent } from "@/lib/spogomi/route-auth";
import { readBoundedRequestFormData, RequestBodyTooLargeError } from "@/lib/http/bounded-request-body";

export const runtime = "nodejs";
// Justification Vercel: import confirmation mutates certified event data and must not be statically rendered.
export const dynamic = "force-dynamic";

const selectionSchema = z.object({
  divisionId: z.guid().optional(),
  sheetName: z.string().min(1).max(255).optional(),
  headerRow: z.coerce.number().int().min(1).max(60).optional(),
  acceptedRowNumbers: z.array(z.number().int().min(2).max(10002)).max(10000).optional(),
}).strict();
const MAX_SPOGOMI_IMPORT_REQUEST_BYTES = 6 * 1024 * 1024;

export async function POST(request: Request, context: { params: Promise<{ eventId: string }> }) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return unauthorizedJsonResponse();
  try {
    const { supabase, authorized } = await loadAuthorizedSpogomiEvent((await context.params).eventId, access.userId);
    if ("response" in authorized) return authorized.response;
    const { event } = authorized;
    const form = await readBoundedRequestFormData(request, MAX_SPOGOMI_IMPORT_REQUEST_BYTES);
    const { file, mappingResult, divisionId: formDivisionId, sheetName: formSheetName, headerRow: formHeaderRow, acceptedRowNumbers: formAcceptedRowNumbers } = readSpogomiRosterImportForm(form);
    if (!(file instanceof File)) return validationErrorResponse({ body: ["Le fichier original est requis pour confirmer l'import."] });
    if (!mappingResult.ok) return validationErrorResponse({ body: ["La correspondance de colonnes est invalide."] });
    const mapping = mappingResult.mapping;
    let rawAcceptedRowNumbers: unknown;
    try {
      rawAcceptedRowNumbers = formAcceptedRowNumbers ? JSON.parse(formAcceptedRowNumbers) : undefined;
    } catch {
      return validationErrorResponse({ body: ["La sélection de lignes est invalide."] });
    }
    const rawSelection = {
      ...(formDivisionId ? { divisionId: formDivisionId } : {}),
      ...(formSheetName ? { sheetName: formSheetName } : {}),
      ...(formHeaderRow ? { headerRow: formHeaderRow } : {}),
      ...(rawAcceptedRowNumbers !== undefined ? { acceptedRowNumbers: rawAcceptedRowNumbers } : {}),
    };
    const parsedSelection = selectionSchema.safeParse(rawSelection);
    if (!parsedSelection.success) return validationErrorResponse({ body: ["La sélection de feuille, d’en-tête ou de lignes est invalide."] });
    const { divisionId, sheetName, headerRow, acceptedRowNumbers } = parsedSelection.data;
    const result = await confirmRosterImport({ supabase, event, userId: access.userId, file, mapping, importOptions: { sheetName, headerRow }, acceptedRowNumbers, divisionId });
    return NextResponse.json(result, { status: result.alreadyImported ? 200 : 201 });
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError) return NextResponse.json({ error: "Fichier ou formulaire trop volumineux." }, { status: 413 });
    return handleApiError(error, "spogomi.roster.confirm");
  }
}
