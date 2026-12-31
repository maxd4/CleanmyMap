import { NextResponse } from "next/server";
import { requireAuthenticatedAccess } from "@/lib/authz";
import { unauthorizedJsonResponse, forbiddenJsonResponse } from "@/lib/http/auth-responses";
import { handleApiError } from "@/lib/http/api-errors";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { loadSpogomiEventForOrganizer, updateSpogomiEvent, updateSpogomiRegistrationPolicy } from "@/lib/spogomi/preparation-service";
import { loadSpogomiManagementProjection } from "@/lib/spogomi/management-projection";
import { z } from "zod";
import { readBoundedRequestJson, RequestBodyTooLargeError } from "@/lib/http/bounded-request-body";

export const runtime = "nodejs";
// Justification Vercel: event metadata and permissions are mutable and must be resolved dynamically.
export const dynamic = "force-dynamic";

const MAX_SPOGOMI_EVENT_PATCH_BYTES = 16 * 1024;
const eventPatchSchema = z.object({
  name: z.string().trim().min(1).max(160).optional(),
  locationLabel: z.string().trim().min(1).max(240).optional(),
  startsAt: z.string().datetime({ offset: true }).optional(),
  endsAt: z.string().datetime({ offset: true }).nullable().optional(),
  mode: z.enum(["casual", "world_cup", "mixed"]).optional(),
  casualTeamSize: z.number().int().min(1).max(100).nullable().optional(),
  publicVisibility: z.enum(["private", "published"]).optional(),
  publicResultsVisibility: z.enum(["hidden", "provisional", "certified"]).optional(),
}).strict().refine((value) => Object.keys(value).length > 0);
const registrationPolicyPatchSchema = z.object({
  capacity: z.union([z.number().int().min(1).max(2_147_483_647), z.string().regex(/^[1-9][0-9]{0,9}$/), z.null()]).optional(),
  safetyInstructions: z.string().max(4000).nullable().optional(),
  safetyInstructionsVerified: z.boolean().optional(),
  organizationContact: z.string().max(4000).nullable().optional(),
  organizationContactVerified: z.boolean().optional(),
  assistanceProcedure: z.string().max(4000).nullable().optional(),
  assistanceProcedureVerified: z.boolean().optional(),
  minorsApplicable: z.boolean().optional(),
  minorInformation: z.string().max(4000).nullable().optional(),
  minorInformationVerified: z.boolean().optional(),
}).strict().refine((value) => Object.keys(value).length > 0);
const patchRequestSchema = z.union([
  z.object({ registrationPolicy: registrationPolicyPatchSchema }).strict(),
  eventPatchSchema,
]);

export async function GET(request: Request, context: { params: Promise<{ eventId: string }> }) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return unauthorizedJsonResponse();
  try {
    const event = await loadSpogomiEventForOrganizer(getSupabaseServerClient(true), (await context.params).eventId, access.userId);
    if (event === false) return forbiddenJsonResponse();
    if (!event) return NextResponse.json({ error: "Événement introuvable." }, { status: 404 });
    const projection = await loadSpogomiManagementProjection({
      supabase: getSupabaseServerClient(true),
      event,
      divisionId: new URL(request.url).searchParams.get("divisionId"),
    });
    return NextResponse.json(projection);
  } catch (error) {
    return handleApiError(error, "spogomi.event.read");
  }
}

export async function PATCH(request: Request, context: { params: Promise<{ eventId: string }> }) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return unauthorizedJsonResponse();
  try {
    const supabase = getSupabaseServerClient(true);
    const event = await loadSpogomiEventForOrganizer(supabase, (await context.params).eventId, access.userId);
    if (event === false) return forbiddenJsonResponse();
    if (!event) return NextResponse.json({ error: "Événement introuvable." }, { status: 404 });
    let body: unknown;
    try {
      body = await readBoundedRequestJson(request, MAX_SPOGOMI_EVENT_PATCH_BYTES);
    } catch (error) {
      return NextResponse.json({ error: error instanceof RequestBodyTooLargeError ? "Payload trop volumineux." : "JSON invalide." }, { status: error instanceof RequestBodyTooLargeError ? 413 : 400 });
    }
    const parsed = patchRequestSchema.safeParse(body);
    if (!parsed.success) return NextResponse.json({ error: "Payload invalide." }, { status: 400 });
    if ("registrationPolicy" in parsed.data) {
      const updatedPolicy = await updateSpogomiRegistrationPolicy({
        supabase,
        event,
        actorClerkId: access.userId,
        patch: parsed.data.registrationPolicy,
      });
      return NextResponse.json({ event: updatedPolicy });
    }
    const updated = await updateSpogomiEvent({
      supabase,
      event,
      actorClerkId: access.userId,
      input: parsed.data,
    });
    return NextResponse.json({ event: updated });
  } catch (error) {
    return handleApiError(error, "spogomi.event.update");
  }
}
