import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { requireAuthenticatedAccess } from "@/lib/authz";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import { handleApiError, validationErrorResponse } from "@/lib/http/api-errors";
import { enforceServerRateLimitForAuthenticatedUser } from "@/lib/rate-limit/server";
import { getSupabaseServerClient } from "@/lib/supabase/server";
import { buildStorageBusinessMetadata } from "@/lib/supabase/storage-business-classification";
import { verifyMediaStorageObject } from "@/lib/actions/media/media-storage-verification";
import { readBoundedRequestFormData, RequestBodyTooLargeError } from "@/lib/http/bounded-request-body";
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

type TeamChallengePhoto = { bytes: Buffer; width: number; height: number };
type TeamChallengeForm = { divisionId: string };
type TeamChallengeDetails = { comment: string; challengeVersion: string; photo: File };
type TeamChallengeDecisionRequest = {
  divisionId: string;
  submissionId: string;
  decision: "approved" | "rejected";
  reason: string;
  expectedDecisionRevision: number;
};

function parseTeamChallengeDecisionRequest(value: unknown): TeamChallengeDecisionRequest | Response {
  if (!value || typeof value !== "object") {
    return validationErrorResponse({ body: ["Décision du défi invalide."] });
  }
  const body = value as Record<string, unknown>;
  const { divisionId, submissionId, decision, reason, expectedDecisionRevision } = body;
  if (typeof divisionId !== "string" || !/^[0-9a-f-]{36}$/i.test(divisionId)
    || typeof submissionId !== "string" || !/^[0-9a-f-]{36}$/i.test(submissionId)
    || (decision !== "approved" && decision !== "rejected")
    || typeof reason !== "string" || reason.trim().length === 0 || reason.length > 1000
    || !Number.isInteger(expectedDecisionRevision) || Number(expectedDecisionRevision) < 0) {
    return validationErrorResponse({ body: ["Décision du défi invalide."] });
  }
  return {
    divisionId,
    submissionId,
    decision,
    reason,
    expectedDecisionRevision: Number(expectedDecisionRevision),
  };
}

function parseTeamChallengeForm(eventId: string, teamId: string, form: FormData): TeamChallengeForm | Response {
  const divisionId = String(form.get("divisionId") ?? "");
  if (!/^[0-9a-f-]{36}$/i.test(eventId) || !/^[0-9a-f-]{36}$/i.test(teamId) || !/^[0-9a-f-]{36}$/i.test(divisionId)) {
    return validationErrorResponse({ body: ["Équipe ou division invalide."] });
  }
  return { divisionId };
}

function parseTeamChallengeDetails(form: FormData): TeamChallengeDetails | Response {
  const comment = String(form.get("comment") ?? "").trim();
  const challengeVersion = "spogomi-team-challenge-v1";
  const photo = form.get("photo");
  if (!comment || comment.length > 500 || !challengeVersion || challengeVersion.length > 100 || !(photo instanceof File)) {
    return validationErrorResponse({ body: ["Défi, commentaire ou photo invalide."] });
  }
  return { comment, challengeVersion, photo };
}

async function decodeTeamChallengePhoto(photo: File): Promise<TeamChallengePhoto | Response> {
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
  if (decodedMime !== photo.type || !metadata.width || !metadata.height) {
    return validationErrorResponse({ body: ["La photo n’est pas une image JPEG, PNG ou WebP valide."] });
  }
  return { bytes, width: metadata.width, height: metadata.height };
}

async function resolveExistingTeamChallenge(params: {
  supabase: Parameters<typeof assertSpogomiTeamChallengeSubmissionAccess>[0]["supabase"];
  eventId: string;
  divisionId: string;
  teamId: string;
  userId: string;
}): Promise<Response | null> {
  const [membership, applicationChallenge] = await Promise.all([
    params.supabase.from("spogomi_participants").select("id").eq("event_id", params.eventId).eq("division_id", params.divisionId).eq("team_id", params.teamId).eq("clerk_id", params.userId).eq("registration_status", "registered").limit(1).maybeSingle(),
    params.supabase.from("spogomi_team_challenge_submissions").select("id,submission_revision,source_application_id").eq("event_id", params.eventId).eq("division_id", params.divisionId).eq("team_id", params.teamId).not("source_application_id", "is", null).order("submission_revision", { ascending: false }).limit(1).maybeSingle(),
  ]);
  if (membership.error || applicationChallenge.error) throw membership.error ?? applicationChallenge.error;
  if (!membership.data) throw new SpogomiTeamValidationError("La soumission est réservée à un compétiteur de cette équipe.", "forbidden");
  if (!applicationChallenge.data) return null;
  return NextResponse.json({ submission: { submissionId: applicationChallenge.data.id, submissionRevision: applicationChallenge.data.submission_revision, status: "approved", reusedCollectiveApplication: true } });
}

async function storeTeamChallenge(params: {
  supabase: Parameters<typeof assertSpogomiTeamChallengeSubmissionAccess>[0]["supabase"];
  eventId: string;
  divisionId: string;
  teamId: string;
  userId: string;
  photo: File;
  challengePhoto: TeamChallengePhoto;
  comment: string;
  challengeVersion: string;
}): Promise<Response> {
  validateMediaUploadInput({ originalName: params.photo.name || "challenge", mimeType: params.photo.type, sizeBytes: params.photo.size, width: params.challengePhoto.width, height: params.challengePhoto.height, clientUploadId: randomUUID() }, { allowedMimeTypes: ACTION_MEDIA_ALLOWED_MIME_TYPES, maxSizeBytes: ACTION_MEDIA_MAX_SIZE_BYTES, createError: (message) => new Error(message) });
  await assertSpogomiTeamChallengeSubmissionAccess({ supabase: params.supabase, eventId: params.eventId, divisionId: params.divisionId, teamId: params.teamId, actorClerkId: params.userId });
  const path = `${params.eventId}/${params.divisionId}/${params.teamId}/${params.userId}/${randomUUID()}.${extension(params.photo.type)}`;
  const upload = await params.supabase.storage.from(BUCKET).upload(path, params.challengePhoto.bytes, { contentType: params.photo.type, upsert: false, metadata: buildStorageBusinessMetadata({ businessDomain: "pieces_jointes_photo", sourceTable: "spogomi_team_challenge_submissions", businessContext: "team_challenge" }) });
  if (upload.error) throw upload.error;
  try {
    const verified = await verifyMediaStorageObject(params.supabase, { bucket: BUCKET, storagePath: path, sizeBytes: params.photo.size, mimeType: params.photo.type, width: params.challengePhoto.width, height: params.challengePhoto.height });
    if (verified !== "valid") throw new Error("La photo stockée n’a pas pu être vérifiée.");
    const submission = await submitSpogomiTeamChallenge({ supabase: params.supabase, eventId: params.eventId, divisionId: params.divisionId, teamId: params.teamId, actorClerkId: params.userId, photoStoragePath: path, comment: params.comment, challengeVersion: params.challengeVersion });
    return NextResponse.json({ submission }, { status: 201 });
  } catch (error) {
    await params.supabase.storage.from(BUCKET).remove([path]).then(({ error: cleanupError }) => {
      if (cleanupError) console.error("SPOGOMI team challenge photo cleanup failed", { error: cleanupError });
    }).catch((cleanupError: unknown) => {
      console.error("SPOGOMI team challenge photo cleanup failed", { error: cleanupError });
    });
    throw error;
  }
}

export async function POST(request: Request, context: { params: Promise<{ eventId: string; teamId: string }> }) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return unauthorizedJsonResponse();
  const limited = await enforceServerRateLimitForAuthenticatedUser(request, access.userId, { limit: 5, window: 60 });
  if (limited) return limited;
  try {
    const form = await readBoundedRequestFormData(request, ACTION_MEDIA_MAX_SIZE_BYTES + 64 * 1024);
    const { eventId, teamId } = await context.params;
    const challenge = parseTeamChallengeForm(eventId, teamId, form);
    if (challenge instanceof Response) return challenge;
    const supabase = getSupabaseServerClient(true);
    const reused = await resolveExistingTeamChallenge({ supabase, eventId, divisionId: challenge.divisionId, teamId, userId: access.userId });
    if (reused) return reused;
    const details = parseTeamChallengeDetails(form);
    if (details instanceof Response) return details;
    const challengePhoto = await decodeTeamChallengePhoto(details.photo);
    if (challengePhoto instanceof Response) return challengePhoto;
    return await storeTeamChallenge({ supabase, eventId, divisionId: challenge.divisionId, teamId, userId: access.userId, photo: details.photo, challengePhoto, comment: details.comment, challengeVersion: details.challengeVersion });
  } catch (error) {
    if (error instanceof RequestBodyTooLargeError) return NextResponse.json({ error: "La photo dépasse la taille autorisée." }, { status: 413 });
    return failure(error);
  }
}

export async function PATCH(request: Request, context: { params: Promise<{ eventId: string; teamId: string }> }) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return unauthorizedJsonResponse();
  const limited = await enforceServerRateLimitForAuthenticatedUser(request, access.userId, { limit: 20, window: 60 });
  if (limited) return limited;
  // Invalid JSON is an expected client input failure and maps to the existing validation response.
  const parsedBody = parseTeamChallengeDecisionRequest(await request.json().catch(() => null));
  if (parsedBody instanceof Response) return parsedBody;
  try {
    const { eventId, teamId } = await context.params;
    const { supabase, authorized } = await loadAuthorizedSpogomiEvent(eventId, access.userId);
    if ("response" in authorized) return authorized.response;
    const decision = await decideSpogomiTeamChallenge({ supabase, eventId, divisionId: parsedBody.divisionId, teamId, submissionId: parsedBody.submissionId, actorClerkId: access.userId, decision: parsedBody.decision, reason: parsedBody.reason, expectedDecisionRevision: parsedBody.expectedDecisionRevision });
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
    const submission = result.data;
    const decisions = result.data.source_application_decision_id
      ? await supabase.from("spogomi_team_application_decisions").select("id, application_id, decision_revision, team_challenge_decision, team_challenge_reason, actor_clerk_id, decided_at").eq("id", result.data.source_application_decision_id).limit(1)
      : await supabase.from("spogomi_team_challenge_decisions").select("id, submission_id, decision_revision, decision, reason, actor_clerk_id, decided_at").eq("event_id", eventId).eq("division_id", divisionId).eq("team_id", teamId).order("decision_revision", { ascending: true });
    if (decisions.error) throw decisions.error;
    const signed = await supabase.storage.from(String(result.data.photo_bucket_id ?? BUCKET)).createSignedUrl(String(result.data.photo_storage_path), 300);
    if ((signed.error || !signed.data?.signedUrl) && !result.data.source_application_id) return NextResponse.json({ error: "La preuve privée n’est pas disponible." }, { status: 404 });
    const decisionHistory = result.data.source_application_decision_id
      ? (decisions.data ?? []).map((decision) => {
        const applicationDecision = decision as { id: string; decision_revision: number; team_challenge_decision: string | null; team_challenge_reason: string | null; actor_clerk_id: string; decided_at: string };
        return { id: applicationDecision.id, submission_id: submission.id, decision_revision: applicationDecision.decision_revision, decision: applicationDecision.team_challenge_decision, reason: applicationDecision.team_challenge_reason, actor_clerk_id: applicationDecision.actor_clerk_id, decided_at: applicationDecision.decided_at };
      })
      : (decisions.data ?? []).map((decision) => decision as { id: string; submission_id: string; decision_revision: number; decision: string; reason: string; actor_clerk_id: string; decided_at: string });
    return NextResponse.json({ submission: { id: result.data.id, revision: result.data.submission_revision, divisionId, challengeVersion: result.data.challenge_version, durationMinutes: result.data.duration_minutes, comment: result.data.comment, submittedAt: result.data.submitted_at, photoUrl: signed.data?.signedUrl ?? null, reusedCollectiveApplication: Boolean(result.data.source_application_id), decisions: decisionHistory } });
  } catch (error) { return failure(error); }
}
