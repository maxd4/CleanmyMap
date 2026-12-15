import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

export class SpogomiTeamValidationError extends Error {
  constructor(message: string, public readonly kind: "forbidden" | "stale" | "validation" | "unavailable") { super(message); this.name = "SpogomiTeamValidationError"; }
}
function mapError(error: unknown): SpogomiTeamValidationError {
  const row = error && typeof error === "object" ? error as { code?: string; message?: string } : {};
  if (row.code === "42501") return new SpogomiTeamValidationError("Cette action exige une autorisation adaptée.", "forbidden");
  if ((row.code === "PT409" || row.code === "40001")) return new SpogomiTeamValidationError("La composition ou les preuves ont changé. Rechargez l’équipe.", "stale");
  if (row.code === "P0002") return new SpogomiTeamValidationError("Équipe SPOGOMI introuvable.", "unavailable");
  return new SpogomiTeamValidationError("Les preuves de validation de l’équipe sont incomplètes ou indisponibles.", "validation");
}
export async function assertSpogomiTeamChallengeSubmissionAccess(params: { supabase: SupabaseClient; eventId: string; divisionId: string; teamId: string; actorClerkId: string }) {
  const [event, member] = await Promise.all([
    params.supabase.from("spogomi_events").select("state").eq("id", params.eventId).maybeSingle(),
    params.supabase.from("spogomi_participants").select("id").eq("event_id", params.eventId).eq("division_id", params.divisionId).eq("team_id", params.teamId).eq("clerk_id", params.actorClerkId).eq("registration_status", "registered").limit(1).maybeSingle(),
  ]);
  if (event.error || member.error) throw new SpogomiTeamValidationError("L’accès au défi Team est indisponible.", "unavailable");
  if (!event.data || !["draft", "registration_open"].includes(String(event.data.state))) throw new SpogomiTeamValidationError("La période de soumission du défi Team est fermée.", "unavailable");
  if (!member.data) throw new SpogomiTeamValidationError("La soumission est réservée à un compétiteur de cette équipe.", "forbidden");
  const evidence = await params.supabase.rpc("spogomi_current_world_cup_team_evidence", { p_event_id: params.eventId, p_division_id: params.divisionId, p_team_id: params.teamId });
  if (evidence.error) throw mapError(evidence.error);
  return evidence.data;
}
export async function submitSpogomiTeamChallenge(params: { supabase: SupabaseClient; eventId: string; divisionId: string; teamId: string; actorClerkId: string; photoStoragePath: string; comment: string; challengeVersion: string }) {
  const result = await params.supabase.rpc("spogomi_submit_team_challenge", { p_event_id: params.eventId, p_division_id: params.divisionId, p_team_id: params.teamId, p_actor_clerk_id: params.actorClerkId, p_challenge_version: params.challengeVersion, p_duration_minutes: 30, p_photo_storage_path: params.photoStoragePath, p_comment: params.comment.trim() });
  if (result.error) throw mapError(result.error);
  const value = result.data as Record<string, unknown> | null;
  if (!value || typeof value.submissionId !== "string" || !Number.isInteger(value.submissionRevision) || typeof value.submittedAt !== "string" || value.status !== "pending") throw new SpogomiTeamValidationError("La preuve du défi n’a pas pu être confirmée.", "validation");
  return { submissionId: value.submissionId, submissionRevision: value.submissionRevision as number, submittedAt: value.submittedAt, status: "pending" as const };
}
export async function decideSpogomiTeamChallenge(params: { supabase: SupabaseClient; eventId: string; divisionId: string; teamId: string; submissionId: string; actorClerkId: string; decision: "approved" | "rejected"; reason: string; expectedDecisionRevision: number }) {
  const result = await params.supabase.rpc("spogomi_decide_team_challenge", { p_event_id: params.eventId, p_division_id: params.divisionId, p_team_id: params.teamId, p_submission_id: params.submissionId, p_actor_clerk_id: params.actorClerkId, p_decision: params.decision, p_reason: params.reason.trim(), p_expected_decision_revision: params.expectedDecisionRevision });
  if (result.error) throw mapError(result.error);
  const value = result.data as Record<string, unknown> | null;
  if (!value || typeof value.decisionId !== "string" || !Number.isInteger(value.revision) || value.decision !== params.decision || typeof value.decidedAt !== "string" || value.actorClerkId !== params.actorClerkId) throw new SpogomiTeamValidationError("La décision du défi n’a pas pu être vérifiée.", "validation");
  return { decisionId: value.decisionId, revision: value.revision as number, decision: params.decision, decidedAt: value.decidedAt, actorClerkId: params.actorClerkId };
}
export async function loadSpogomiWorldCupTeamValidation(params: { supabase: SupabaseClient; eventId: string; divisionId: string; teamId: string }) {
  const result = await params.supabase.rpc("spogomi_world_cup_team_validation", { p_event_id: params.eventId, p_division_id: params.divisionId, p_team_id: params.teamId });
  if (result.error) throw mapError(result.error);
  if (!result.data || typeof result.data !== "object") throw new SpogomiTeamValidationError("La projection de validation est indisponible.", "validation");
  const value = result.data as Record<string, unknown>;
  if (typeof value.valid !== "boolean" || typeof value.status !== "string" || !Number.isInteger(value.activeCompetitorCount) || !Number.isInteger(value.verifiedIdentityCount) || !Number.isInteger(value.quizProofCount) || typeof value.teamChallengeSubmitted !== "boolean" || typeof value.teamChallengeDecision !== "string" || typeof value.teamRefereeStatus !== "string" || typeof value.compositionRevision !== "string" || typeof value.regulationVersion !== "string") {
    throw new SpogomiTeamValidationError("La projection de validation est invalide.", "validation");
  }
  return value as { valid: boolean; status: string; activeCompetitorCount: number; verifiedIdentityCount: number; quizProofCount: number; teamChallengeSubmitted: boolean; teamChallengeDecision: string; teamChallengeSource?: string; teamRefereeStatus: string; compositionRevision: string; compositionSignature?: string; regulationVersion: string; quizVersion?: string };
}

type SpogomiWorldCupTeamValidation = Awaited<ReturnType<typeof loadSpogomiWorldCupTeamValidation>>;

/** One database round trip for every persisted team in the active World Cup division. */
export async function loadSpogomiWorldCupDivisionTeamValidations(params: { supabase: SupabaseClient; eventId: string; divisionId: string }) {
  const result = await params.supabase.rpc("spogomi_world_cup_division_team_validations", { p_event_id: params.eventId, p_division_id: params.divisionId });
  if (result.error) throw mapError(result.error);
  if (!Array.isArray(result.data)) throw new SpogomiTeamValidationError("La projection de validation de la division est indisponible.", "unavailable");
  const validations = result.data.map((entry) => {
    if (!entry || typeof entry !== "object") throw new SpogomiTeamValidationError("La projection de validation de la division est invalide.", "unavailable");
    const row = entry as Record<string, unknown>;
    if (typeof row.teamId !== "string" || !row.validation || typeof row.validation !== "object") throw new SpogomiTeamValidationError("La projection de validation de la division est invalide.", "unavailable");
    const value = row.validation as Record<string, unknown>;
    if (typeof value.valid !== "boolean" || typeof value.status !== "string" || !Number.isInteger(value.activeCompetitorCount) || !Number.isInteger(value.verifiedIdentityCount) || !Number.isInteger(value.quizProofCount) || typeof value.teamChallengeSubmitted !== "boolean" || typeof value.teamChallengeDecision !== "string" || typeof value.teamRefereeStatus !== "string" || typeof value.compositionRevision !== "string" || typeof value.regulationVersion !== "string") throw new SpogomiTeamValidationError("La projection de validation de la division est invalide.", "unavailable");
    return { teamId: row.teamId, validation: value as SpogomiWorldCupTeamValidation };
  });
  return validations;
}
