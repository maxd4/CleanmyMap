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
import { ACTION_MEDIA_ALLOWED_MIME_TYPES, ACTION_MEDIA_MAX_SIZE_BYTES } from "@/lib/actions/action-media/action-media-contract";
import { assertSpogomiTeamChallengeSubmissionAccess, submitSpogomiTeamChallenge, decideSpogomiTeamChallenge, SpogomiTeamValidationError } from "@/lib/spogomi/team-validation-service";
import { loadAuthorizedSpogomiEvent } from "@/lib/spogomi/route-auth";

export const runtime = "nodejs";
// Justification force-dynamic: team challenge evidence and organizer review use current private event state.
export const dynamic = "force-dynamic";
const BUCKET = "spogomi-team-challenge-proofs";
const extension = (mime: string) => mime === "image/jpeg" ? "jpg" : mime.slice("image/".length);
function failure(error: unknown) {
  if (error instanceof SpogomiTeamValidationError) return NextResponse.json({ error: error.message }, { status: error.kind === "forbidden" ? 403 : error.kind === "stale" ? 409 : error.kind === "unavailable" ? 404 : 422 });
  return handleApiError(error, "spogomi.team-challenge");
}

export async function POST(request: Request, context: { params: Promise<{ eventId: string; teamId: string }> }) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return unauthorizedJsonResponse();
  const limited = await enforceServerRateLimitForAuthenticatedUser(request, access.userId, { limit: 5, window: 60 });
  if (limited) return limited;
  try {
    const declaredLength = Number(request.headers.get("content-length"));
    if (Number.isFinite(declaredLength) && declaredLength > ACTION_MEDIA_MAX_SIZE_BYTES + 64 * 1024) return validationErrorResponse({ body: ["La photo dépasse la taille autorisée."] });
    const { eventId, teamId } = await context.params;
    const form = await request.formData();
    const divisionId = String(form.get("divisionId") ?? "");
    if (!/^[0-9a-f-]{36}$/i.test(eventId) || !/^[0-9a-f-]{36}$/i.test(teamId) || !/^[0-9a-f-]{36}$/i.test(divisionId)) return validationErrorResponse({ body: ["Équipe ou division invalide."] });
    const supabase = getSupabaseServerClient(true);
    const [membership, applicationChallenge] = await Promise.all([
      supabase.from("spogomi_participants").select("id").eq("event_id", eventId).eq("division_id", divisionId).eq("team_id", teamId).eq("clerk_id", access.userId).eq("registration_status", "registered").limit(1).maybeSingle(),
      supabase.from("spogomi_team_challenge_submissions").select("id,submission_revision,source_application_id").eq("event_id", eventId).eq("division_id", divisionId).eq("team_id", teamId).not("source_application_id", "is", null).order("submission_revision", { ascending: false }).limit(1).maybeSingle(),
    ]);
    if (membership.error || applicationChallenge.error) throw membership.error ?? applicationChallenge.error;
    if (!membership.data) throw new SpogomiTeamValidationError("La soumission est réservée à un compétiteur de cette équipe.", "forbidden");
    if (applicationChallenge.data) return NextResponse.json({ submission: { submissionId: applicationChallenge.data.id, submissionRevision: applicationChallenge.data.submission_revision, status: "approved", reusedCollectiveApplication: true } });
    const comment = String(form.get("comment") ?? "").trim();
    const challengeVersion = "spogomi-team-challenge-v1";
    const photo = form.get("photo");
    if (!/^[0-9a-f-]{36}$/i.test(eventId) || !/^[0-9a-f-]{36}$/i.test(teamId) || !/^[0-9a-f-]{36}$/i.test(divisionId) || !comment || comment.length > 500 || !challengeVersion || challengeVersion.length > 100 || !(photo instanceof File)) return validationErrorResponse({ body: ["Défi, commentaire ou photo invalide."] });
    try {
      validateMediaUploadInput({ originalName: photo.name || "challenge", mimeType: photo.type, sizeBytes: photo.size, clientUploadId: randomUUID() }, { allowedMimeTypes: ACTION_MEDIA_ALLOWED_MIME_TYPES, maxSizeBytes: ACTION_MEDIA_MAX_SIZE_BYTES, createError: (message) => new Error(message) });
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
    if (decodedMime !== photo.type || !metadata.width || !metadata.height) return validationErrorResponse({ body: ["La photo n’est pas une image JPEG, PNG ou WebP valide."] });
    validateMediaUploadInput({ originalName: photo.name || "challenge", mimeType: photo.type, sizeBytes: photo.size, width: metadata.width, height: metadata.height, clientUploadId: randomUUID() }, { allowedMimeTypes: ACTION_MEDIA_ALLOWED_MIME_TYPES, maxSizeBytes: ACTION_MEDIA_MAX_SIZE_BYTES, createError: (message) => new Error(message) });
    await assertSpogomiTeamChallengeSubmissionAccess({ supabase, eventId, divisionId, teamId, actorClerkId: access.userId });
    const path = `${eventId}/${divisionId}/${teamId}/${access.userId}/${randomUUID()}.${extension(photo.type)}`;
    const upload = await supabase.storage.from(BUCKET).upload(path, bytes, { contentType: photo.type, upsert: false, metadata: buildStorageBusinessMetadata({ businessDomain: "pieces_jointes_photo", sourceTable: "spogomi_team_challenge_submissions", businessContext: "team_challenge" }) });
    if (upload.error) throw upload.error;
    try {
      const verified = await verifyMediaStorageObject(supabase, { bucket: BUCKET, storagePath: path, sizeBytes: photo.size, mimeType: photo.type });
      if (verified !== "valid") throw new Error("La photo stockée n’a pas pu être vérifiée.");
      const submission = await submitSpogomiTeamChallenge({ supabase, eventId, divisionId, teamId, actorClerkId: access.userId, photoStoragePath: path, comment, challengeVersion });
      return NextResponse.json({ submission }, { status: 201 });
    } catch (error) {
      await supabase.storage.from(BUCKET).remove([path]).catch(() => undefined);
      throw error;
    }
  } catch (error) { return failure(error); }
}

export async function PATCH(request: Request, context: { params: Promise<{ eventId: string; teamId: string }> }) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return unauthorizedJsonResponse();
  const limited = await enforceServerRateLimitForAuthenticatedUser(request, access.userId, { limit: 20, window: 60 });
  if (limited) return limited;
  const body = await request.json().catch(() => null) as { divisionId?: unknown; submissionId?: unknown; decision?: unknown; reason?: unknown; expectedDecisionRevision?: unknown } | null;
  if (!body || typeof body.divisionId !== "string" || !/^[0-9a-f-]{36}$/i.test(body.divisionId) || typeof body.submissionId !== "string" || !/^[0-9a-f-]{36}$/i.test(body.submissionId) || typeof body.reason !== "string" || !Number.isInteger(body.expectedDecisionRevision) || Number(body.expectedDecisionRevision) < 0 || body.reason.trim().length < 1 || body.reason.length > 1000 || (body.decision !== "approved" && body.decision !== "rejected")) return validationErrorResponse({ body: ["Décision du défi invalide."] });
  try {
    const { eventId, teamId } = await context.params;
    const { supabase, authorized } = await loadAuthorizedSpogomiEvent(eventId, access.userId);
    if ("response" in authorized) return authorized.response;
    const decision = await decideSpogomiTeamChallenge({ supabase, eventId, divisionId: body.divisionId, teamId, submissionId: body.submissionId, actorClerkId: access.userId, decision: body.decision, reason: body.reason, expectedDecisionRevision: Number(body.expectedDecisionRevision) });
    return NextResponse.json({ decision });
  } catch (error) { return failure(error); }
}
export async function GET(request: Request, context: { params: Promise<{ eventId: string; teamId: string }> }) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return unauthorizedJsonResponse();
  try {
    const { eventId, teamId } = await context.params;
    const { supabase, authorized } = await loadAuthorizedSpogomiEvent(eventId, access.userId);
    if ("response" in authorized) return authorized.response;
    const divisionId = new URL(request.url).searchParams.get("divisionId");
    if (!divisionId || !/^[0-9a-f-]{36}$/i.test(divisionId)) return validationErrorResponse({ query: ["Division invalide."] });
    const result = await supabase.from("spogomi_team_challenge_submissions").select("id, division_id, challenge_version, submission_revision, duration_minutes, photo_storage_path, photo_bucket_id, source_application_id, source_application_decision_id, comment, submitted_at").eq("event_id", eventId).eq("division_id", divisionId).eq("team_id", teamId).order("submission_revision", { ascending: false }).limit(1).maybeSingle();
    if (result.error) throw result.error;
    if (!result.data) return NextResponse.json({ submission: null });
    const decisions = result.data.source_application_decision_id
      ? await supabase.from("spogomi_team_application_decisions").select("id, application_id, decision_revision, team_challenge_decision, team_challenge_reason, actor_clerk_id, decided_at").eq("id", result.data.source_application_decision_id).limit(1)
      : await supabase.from("spogomi_team_challenge_decisions").select("id, submission_id, decision_revision, decision, reason, actor_clerk_id, decided_at").eq("event_id", eventId).eq("division_id", divisionId).eq("team_id", teamId).order("decision_revision", { ascending: true });
    if (decisions.error) throw decisions.error;
    const signed = await supabase.storage.from(String(result.data.photo_bucket_id ?? BUCKET)).createSignedUrl(String(result.data.photo_storage_path), 300);
    if ((signed.error || !signed.data?.signedUrl) && !result.data.source_application_id) return NextResponse.json({ error: "La preuve privée n’est pas disponible." }, { status: 404 });
    const decisionHistory = result.data.source_application_decision_id
      ? (decisions.data ?? []).map((decision) => {
        const applicationDecision = decision as { id: string; decision_revision: number; team_challenge_decision: string | null; team_challenge_reason: string | null; actor_clerk_id: string; decided_at: string };
        return { id: applicationDecision.id, submission_id: result.data!.id, decision_revision: applicationDecision.decision_revision, decision: applicationDecision.team_challenge_decision, reason: applicationDecision.team_challenge_reason, actor_clerk_id: applicationDecision.actor_clerk_id, decided_at: applicationDecision.decided_at };
      })
      : (decisions.data ?? []).map((decision) => decision as { id: string; submission_id: string; decision_revision: number; decision: string; reason: string; actor_clerk_id: string; decided_at: string });
    return NextResponse.json({ submission: { id: result.data.id, revision: result.data.submission_revision, divisionId, challengeVersion: result.data.challenge_version, durationMinutes: result.data.duration_minutes, comment: result.data.comment, submittedAt: result.data.submitted_at, photoUrl: signed.data?.signedUrl ?? null, reusedCollectiveApplication: Boolean(result.data.source_application_id), decisions: decisionHistory } });
  } catch (error) { return failure(error); }
}
