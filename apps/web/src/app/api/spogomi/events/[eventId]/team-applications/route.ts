import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { requireAuthenticatedAccess } from "@/lib/authz";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import { handleApiError, validationErrorResponse } from "@/lib/http/api-errors";
import { enforceServerRateLimitForAuthenticatedUser } from "@/lib/rate-limit/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { buildStorageBusinessMetadata } from "@/lib/supabase/storage-business-classification";
import { verifyMediaStorageObject } from "@/lib/actions/media/media-storage-verification";
import { validateMediaUploadInput } from "@/lib/actions/media/media-upload-validation";
import { readBoundedRequestFormData, RequestBodyTooLargeError } from "@/lib/http/bounded-request-body";
import { ACTION_MEDIA_ALLOWED_MIME_TYPES, ACTION_MEDIA_MAX_SIZE_BYTES } from "@/lib/actions/action-media/action-media-contract";
import { SpogomiTeamSelectionError, loadSpogomiTeamSelectionConfig, submitSpogomiTeamApplication, withdrawSpogomiTeamApplication } from "@/lib/spogomi/team-selection-service";

export const runtime = "nodejs";
// Justification force-dynamic: authenticated team application reads, uploads, and withdrawals depend on current event state.
export const dynamic = "force-dynamic";
const BUCKET = "spogomi-team-applications";
type TeamApplicationMember = { memberId: string; name: string };
type TeamApplicationForm = {
  divisionId: string;
  teamName: string;
  challengeComment: string;
  membersConsent: boolean;
  members: TeamApplicationMember[];
  answers: Record<string, string>;
  photo: File;
};

function failure(error: unknown) {
  if (error instanceof SpogomiTeamSelectionError) return NextResponse.json({ error: error.message }, { status: error.kind === "forbidden" ? 403 : error.kind === "conflict" ? 409 : error.kind === "unavailable" ? 404 : 422 });
  return handleApiError(error, "spogomi.team-applications");
}
const extension = (mime: string) => mime === "image/jpeg" ? "jpg" : mime.slice("image/".length);

function isValidTeamApplicationRoster(value: unknown): value is TeamApplicationMember[] {
  if (!Array.isArray(value) || value.length !== 3) return false;
  const validMembers = value.every((member) => /^[0-9a-f-]{36}$/i.test(member.memberId)
    && typeof member.name === "string"
    && Boolean(member.name.trim())
    && member.name.length <= 160);
  return validMembers && new Set(value.map((member) => member.memberId)).size === 3;
}

function parseTeamApplicationForm(form: FormData): TeamApplicationForm | Response {
  const divisionId = String(form.get("divisionId") ?? "");
  const teamName = String(form.get("teamName") ?? "").trim();
  const challengeComment = String(form.get("challengeComment") ?? "").trim();
  const membersConsent = form.get("membersConsent") === "yes";
  const photo = form.get("photo");
  let rawMembers: unknown;
  let answers: Record<string, string>;
  try {
    rawMembers = JSON.parse(String(form.get("members") ?? ""));
    answers = JSON.parse(String(form.get("answers") ?? ""));
  } catch {
    return validationErrorResponse({ body: ["Les membres ou réponses sont invalides."] });
  }
  const invalidApplicationFields = !/^[0-9a-f-]{36}$/i.test(divisionId)
    || teamName.length < 1
    || teamName.length > 80
    || challengeComment.length < 1
    || challengeComment.length > 500
    || !membersConsent;
  if (invalidApplicationFields) {
    return validationErrorResponse({ body: ["Candidature collective incomplète; confirmez aussi l’accord des trois membres."] });
  }
  if (!isValidTeamApplicationRoster(rawMembers)
    || !answers
    || typeof answers !== "object"
    || Array.isArray(answers)
    || !(photo instanceof File)) {
    return validationErrorResponse({ body: ["Candidature collective incomplète; confirmez aussi l’accord des trois membres."] });
  }
  return { divisionId, teamName, challengeComment, membersConsent, members: rawMembers, answers, photo };
}

async function decodeChallengePhoto(photo: File): Promise<{ bytes: Buffer; width: number; height: number } | Response> {
  try {
    validateMediaUploadInput(
      { originalName: photo.name || "challenge", mimeType: photo.type, sizeBytes: photo.size, clientUploadId: randomUUID() },
      { allowedMimeTypes: ACTION_MEDIA_ALLOWED_MIME_TYPES, maxSizeBytes: ACTION_MEDIA_MAX_SIZE_BYTES, createError: (message) => new Error(message) },
    );
  } catch {
    return validationErrorResponse({ body: ["La photo dépasse les formats ou la taille autorisés."] });
  }
  const bytes = Buffer.from(await photo.arrayBuffer());
  const sharpModule = await import("sharp");
  let metadata;
  try {
    metadata = await sharpModule.default(bytes, { limitInputPixels: 100_000_000, failOn: "error" }).metadata();
  } catch {
    return validationErrorResponse({ body: ["La photo n’est pas une image décodable."] });
  }
  const decodedMime = metadata.format === "jpeg" ? "image/jpeg" : metadata.format === "png" ? "image/png" : metadata.format === "webp" ? "image/webp" : null;
  if (decodedMime !== photo.type || !metadata.width || !metadata.height) {
    return validationErrorResponse({ body: ["La photo doit être une image JPEG, PNG ou WebP valide."] });
  }
  return { bytes, width: metadata.width, height: metadata.height };
}

export async function GET(_request: Request, context: { params: Promise<{ eventId: string }> }) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return unauthorizedJsonResponse();
  try {
    const { eventId } = await context.params;
    const supabase = getSupabaseServerClient(true);
    const result = await supabase.from("spogomi_team_applications").select("id,team_name,status,decision_revision,submitted_at,updated_at,division_id").eq("event_id", eventId).eq("referrer_clerk_id", access.userId).order("submitted_at", { ascending: false });
    if (result.error) throw result.error;
    return NextResponse.json({ applications: result.data ?? [] });
  } catch (error) { return failure(error); }
}

export async function POST(request: Request, context: { params: Promise<{ eventId: string }> }) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return unauthorizedJsonResponse();
  const limited = await enforceServerRateLimitForAuthenticatedUser(request, access.userId, { limit: 3, window: 60 });
  if (limited) return limited;
  try {
    const formData = await readBoundedRequestFormData(request, ACTION_MEDIA_MAX_SIZE_BYTES + 96 * 1024);
    const { eventId } = await context.params;
    if (!/^[0-9a-f-]{36}$/i.test(eventId)) return validationErrorResponse({ params: ["Édition invalide."] });
    const form = parseTeamApplicationForm(formData);
    if (form instanceof Response) return form;
    const supabase = getSupabaseServerClient(true);
    const config = await loadSpogomiTeamSelectionConfig(supabase, eventId);
    if (!config.enabled) return NextResponse.json({ error: "Le parcours de candidature collective n’est pas ouvert." }, { status: 403 });
    const decoded = await decodeChallengePhoto(form.photo);
    if (decoded instanceof Response) return decoded;
    validateMediaUploadInput({ originalName: form.photo.name || "challenge", mimeType: form.photo.type, sizeBytes: form.photo.size, width: decoded.width, height: decoded.height, clientUploadId: randomUUID() }, { allowedMimeTypes: ACTION_MEDIA_ALLOWED_MIME_TYPES, maxSizeBytes: ACTION_MEDIA_MAX_SIZE_BYTES, createError: (message) => new Error(message) });
    const path = `${eventId}/${access.userId}/${randomUUID()}.${extension(form.photo.type)}`;
    const upload = await supabase.storage.from(BUCKET).upload(path, decoded.bytes, { contentType: form.photo.type, upsert: false, metadata: buildStorageBusinessMetadata({ businessDomain: "pieces_jointes_photo", sourceTable: "spogomi_team_applications", businessContext: "team_selection_challenge" }) });
    if (upload.error) throw upload.error;
    try {
      const verified = await verifyMediaStorageObject(supabase, { bucket: BUCKET, storagePath: path, sizeBytes: form.photo.size, mimeType: form.photo.type, width: decoded.width, height: decoded.height });
      if (verified !== "valid") throw new Error("La photo privée n’a pas pu être vérifiée.");
      const application = await submitSpogomiTeamApplication({ supabase, eventId, divisionId: form.divisionId, actorClerkId: access.userId, teamName: form.teamName, members: form.members, answers: form.answers, challengePhotoStoragePath: path, challengeComment: form.challengeComment, membersConsent: form.membersConsent });
      return NextResponse.json({ application }, { status: 201 });
    } catch (error) {
      await supabase.storage.from(BUCKET).remove([path]).catch(() => undefined);
      throw error;
    }
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError) return NextResponse.json({ error: "La photo dépasse la taille autorisée." }, { status: 413 });
    return failure(error);
  }
}

export async function DELETE(request: Request, context: { params: Promise<{ eventId: string }> }) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return unauthorizedJsonResponse();
  const limited = await enforceServerRateLimitForAuthenticatedUser(request, access.userId, { limit: 10, window: 60 });
  if (limited) return limited;
  try {
    const { eventId } = await context.params;
    const body = await request.json() as { applicationId?: unknown };
    if (typeof body.applicationId !== "string" || !/^[0-9a-f-]{36}$/i.test(body.applicationId)) return validationErrorResponse({ body: ["Candidature invalide."] });
    const result = await withdrawSpogomiTeamApplication({ supabase: getSupabaseServerClient(true), eventId, applicationId: body.applicationId, actorClerkId: access.userId });
    return NextResponse.json(result);
  } catch (error) { return failure(error); }
}
