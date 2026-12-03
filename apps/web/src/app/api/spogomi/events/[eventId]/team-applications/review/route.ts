import { NextResponse } from "next/server";
import { requireAuthenticatedAccess } from "@/lib/authz";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import { handleApiError, validationErrorResponse } from "@/lib/http/api-errors";
import { enforceServerRateLimitForAuthenticatedUser } from "@/lib/rate-limit/server";
import { loadAuthorizedSpogomiEvent } from "@/lib/spogomi/route-auth";
import { SpogomiTeamSelectionError, convertSpogomiTeamApplication, decideSpogomiTeamApplication, loadSpogomiTeamSelectionConfig, updateSpogomiTeamSelectionConfig, type SpogomiTeamSelectionQuestion } from "@/lib/spogomi/team-selection-service";

// Justification force-dynamic: authenticated review decisions and application state are mutable and event-scoped.
export const dynamic = "force-dynamic";
const BUCKET = "spogomi-team-applications";
function failure(error: unknown) {
  if (error instanceof SpogomiTeamSelectionError) return NextResponse.json({ error: error.message }, { status: error.kind === "forbidden" ? 403 : error.kind === "conflict" ? 409 : error.kind === "unavailable" ? 404 : 422 });
  return handleApiError(error, "spogomi.team-applications.review");
}
async function authorized(eventId: string, userId: string) {
  const result = await loadAuthorizedSpogomiEvent(eventId, userId);
  if ("response" in result.authorized) return { response: result.authorized.response } as const;
  return { supabase: result.supabase } as const;
}

export async function GET(_request: Request, context: { params: Promise<{ eventId: string }> }) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return unauthorizedJsonResponse();
  try {
    const { eventId } = await context.params;
    const gate = await authorized(eventId, access.userId);
    if ("response" in gate) return gate.response;
    const { supabase } = gate;
    const config = await loadSpogomiTeamSelectionConfig(supabase, eventId);
    const submissions = await supabase.from("spogomi_team_applications").select("id,event_id,division_id,team_name,referrer_clerk_id,members,answers,questionnaire_version,questionnaire_snapshot,challenge_version,challenge_duration_minutes,challenge_photo_storage_path,challenge_comment,status,decision_revision,selected_team_id,submitted_at,challenge_photo_deleted_at").eq("event_id", eventId).order("submitted_at", { ascending: true });
    if (submissions.error) throw submissions.error;
    const applications = await Promise.all((submissions.data ?? []).map(async (row) => {
      const [decisions, signed, rosterMembers] = await Promise.all([
        supabase.from("spogomi_team_application_decisions").select("decision_revision,decision,team_challenge_decision,team_challenge_reason,reason,actor_clerk_id,decided_at").eq("application_id", row.id).order("decision_revision", { ascending: true }),
        row.challenge_photo_deleted_at ? Promise.resolve({ data: null, error: new Error("expired") }) : supabase.storage.from(BUCKET).createSignedUrl(String(row.challenge_photo_storage_path), 300),
        supabase.from("spogomi_team_application_roster_members").select("member_ordinal,declared_member_id,declared_name,participant_id,team_id").eq("application_id", row.id).order("member_ordinal", { ascending: true }),
      ]);
      if (decisions.error) throw decisions.error;
      if (rosterMembers.error) throw rosterMembers.error;
      return { id: row.id, divisionId: row.division_id, teamName: row.team_name, referrerClerkId: row.referrer_clerk_id, members: row.members, answers: row.answers, questionnaireVersion: row.questionnaire_version, questionnaireSnapshot: row.questionnaire_snapshot, challengeVersion: row.challenge_version, challengeDurationMinutes: row.challenge_duration_minutes, challengeComment: row.challenge_comment, challengePhotoUrl: signed.error ? null : signed.data?.signedUrl ?? null, challengePhotoDeleted: Boolean(row.challenge_photo_deleted_at), status: row.status, revision: row.decision_revision, selectedTeamId: row.selected_team_id, rosterMembers: rosterMembers.data ?? [], submittedAt: row.submitted_at, decisions: decisions.data ?? [] };
    }));
    return NextResponse.json({ config, applications });
  } catch (error) { return failure(error); }
}

export async function PATCH(request: Request, context: { params: Promise<{ eventId: string }> }) {
  const access = await requireAuthenticatedAccess();
  if (!access.ok) return unauthorizedJsonResponse();
  const limited = await enforceServerRateLimitForAuthenticatedUser(request, access.userId, { limit: 30, window: 60 });
  if (limited) return limited;
  try {
    const { eventId } = await context.params;
    const gate = await authorized(eventId, access.userId);
    if ("response" in gate) return gate.response;
    const body = await request.json() as Record<string, unknown>;
    if (body.operation === "configure") {
      if (typeof body.enabled !== "boolean" || !(body.maximumSelectedTeams === null || Number.isInteger(body.maximumSelectedTeams) && Number(body.maximumSelectedTeams) > 0) || !Array.isArray(body.questions) || !Number.isInteger(body.expectedRevision)) return validationErrorResponse({ body: ["Configuration de sélection invalide."] });
      const questions = body.questions as SpogomiTeamSelectionQuestion[];
      if (questions.some((question) => !question || typeof question.id !== "string" || typeof question.prompt !== "string" || typeof question.required !== "boolean" || typeof question.critical !== "boolean")) return validationErrorResponse({ body: ["Questionnaire invalide."] });
      const config = await updateSpogomiTeamSelectionConfig({ supabase: gate.supabase, eventId, actorClerkId: access.userId, expectedRevision: Number(body.expectedRevision), enabled: body.enabled, maximumSelectedTeams: body.maximumSelectedTeams as number | null, questions });
      return NextResponse.json({ config });
    }
    if (body.operation === "decision") {
      if (typeof body.applicationId !== "string" || !["selected", "waitlisted", "rejected"].includes(String(body.decision)) || typeof body.reason !== "string" || !Number.isInteger(body.expectedRevision)) return validationErrorResponse({ body: ["Décision invalide."] });
      if (!(body.teamChallengeDecision === "pending" || body.teamChallengeDecision === "approved" || body.teamChallengeDecision === "rejected") || !(body.teamChallengeReason === null || typeof body.teamChallengeReason === "string")) return validationErrorResponse({ body: ["Décision du défi Team invalide."] });
      const decision = await decideSpogomiTeamApplication({ supabase: gate.supabase, eventId, applicationId: body.applicationId, actorClerkId: access.userId, decision: body.decision as "selected" | "waitlisted" | "rejected", reason: body.reason, expectedRevision: Number(body.expectedRevision), teamChallengeDecision: body.teamChallengeDecision, teamChallengeReason: body.teamChallengeReason as string | null });
      return NextResponse.json({ decision });
    }
    if (body.operation === "convert") {
      if (typeof body.applicationId !== "string" || !Number.isInteger(body.expectedCompositionRevision)) return validationErrorResponse({ body: ["Conversion invalide."] });
      const conversion = await convertSpogomiTeamApplication({ supabase: gate.supabase, eventId, applicationId: body.applicationId, actorClerkId: access.userId, expectedCompositionRevision: Number(body.expectedCompositionRevision) });
      return NextResponse.json({ conversion });
    }
    return validationErrorResponse({ body: ["Opération inconnue."] });
  } catch (error) { return failure(error); }
}
