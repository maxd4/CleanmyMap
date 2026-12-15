import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export type SpogomiTeamSelectionQuestion = { id: string; prompt: string; required: boolean; critical: boolean; kind?: "text" };
export type SpogomiTeamSelectionConfig = { enabled: boolean; maximumSelectedTeams: number | null; questions: SpogomiTeamSelectionQuestion[]; revision: number };
export class SpogomiTeamSelectionError extends Error {
  constructor(message: string, public readonly kind: "forbidden" | "conflict" | "validation" | "unavailable") { super(message); this.name = "SpogomiTeamSelectionError"; }
}
function mapped(error: unknown): SpogomiTeamSelectionError {
  const row = error && typeof error === "object" ? error as { code?: string; message?: string } : {};
  if (row.code === "42501") return new SpogomiTeamSelectionError("Le parcours collectif n’est pas autorisé dans cet état ou pour ce compte.", "forbidden");
  if ((row.code === "PT409" || row.code === "40001")) return new SpogomiTeamSelectionError("Le dossier ou la décision a changé. Rechargez la file.", "conflict");
  if (row.code === "23505") return new SpogomiTeamSelectionError("Une candidature active ou une identité existe déjà pour cette édition.", "conflict");
  if (row.code === "P0002") return new SpogomiTeamSelectionError("La candidature est introuvable.", "unavailable");
  if (row.code === "23514" || row.code === "22023") return new SpogomiTeamSelectionError(row.message ?? "Les informations de candidature sont invalides.", "validation");
  return new SpogomiTeamSelectionError("Le parcours de candidature collective est indisponible.", "unavailable");
}
function requiredResult<T>(result: { data: unknown; error: unknown }, map: (data: unknown) => T): T {
  if (result.error) throw mapped(result.error);
  if (result.data === null || result.data === undefined) throw new SpogomiTeamSelectionError("Le parcours collectif est indisponible.", "unavailable");
  try { return map(result.data); } catch (error) { if (error instanceof SpogomiTeamSelectionError) throw error; throw new SpogomiTeamSelectionError("La réponse du parcours collectif est invalide.", "unavailable"); }
}
function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("invalid");
  return value as Record<string, unknown>;
}
function config(value: unknown): SpogomiTeamSelectionConfig {
  const row = object(value);
  if (typeof row.enabled !== "boolean" || !Number.isInteger(row.revision) || !Array.isArray(row.questions)) throw new Error("invalid");
  const questions = row.questions.map((item) => {
    const q = object(item);
    if (typeof q.id !== "string" || typeof q.prompt !== "string" || typeof q.required !== "boolean" || typeof q.critical !== "boolean") throw new Error("invalid");
    return { id: q.id, prompt: q.prompt, required: q.required, critical: q.critical, kind: "text" as const };
  });
  return { enabled: row.enabled, maximumSelectedTeams: typeof row.maximumSelectedTeams === "number" ? row.maximumSelectedTeams : null, questions, revision: row.revision as number };
}
export async function loadSpogomiTeamSelectionConfig(supabase: SupabaseClient, eventId: string): Promise<SpogomiTeamSelectionConfig> {
  const result = await supabase.from("spogomi_team_selection_config").select("enabled,maximum_selected_teams,questions,revision").eq("event_id", eventId).maybeSingle();
  if (result.error) throw mapped(result.error);
  if (!result.data) return { enabled: false, maximumSelectedTeams: 35, questions: [], revision: 0 };
  try { return config({ enabled: result.data.enabled, maximumSelectedTeams: result.data.maximum_selected_teams, questions: result.data.questions, revision: result.data.revision }); }
  catch { throw new SpogomiTeamSelectionError("La configuration de candidature est invalide.", "unavailable"); }
}
export async function loadPublicSpogomiTeamSelectionConfig(eventId: string): Promise<SpogomiTeamSelectionConfig> {
  return loadSpogomiTeamSelectionConfig(getSupabaseServerClient(true), eventId);
}
export async function updateSpogomiTeamSelectionConfig(params: { supabase: SupabaseClient; eventId: string; actorClerkId: string; expectedRevision: number; enabled: boolean; maximumSelectedTeams: number | null; questions: SpogomiTeamSelectionQuestion[] }) {
  return requiredResult(await params.supabase.rpc("spogomi_update_team_selection_config", { p_event_id: params.eventId, p_actor_clerk_id: params.actorClerkId, p_expected_revision: params.expectedRevision, p_enabled: params.enabled, p_maximum_selected_teams: params.maximumSelectedTeams, p_questions: params.questions }), (value) => {
    const row = object(value);
    if (!Number.isInteger(row.revision) || row.enabled !== params.enabled) throw new Error("invalid");
    return { enabled: params.enabled, maximumSelectedTeams: params.maximumSelectedTeams, questions: params.questions, revision: row.revision as number };
  });
}
export async function submitSpogomiTeamApplication(params: { supabase: SupabaseClient; eventId: string; divisionId: string; actorClerkId: string; teamName: string; members: { memberId: string; name: string }[]; answers: Record<string, string>; challengePhotoStoragePath: string; challengeComment: string; membersConsent: boolean }) {
  return requiredResult(await params.supabase.rpc("spogomi_submit_team_application", { p_event_id: params.eventId, p_division_id: params.divisionId, p_actor_clerk_id: params.actorClerkId, p_team_name: params.teamName, p_members: params.members, p_answers: params.answers, p_challenge_photo_storage_path: params.challengePhotoStoragePath, p_challenge_comment: params.challengeComment, p_members_consent: params.membersConsent }), (value) => {
    const row = object(value);
    if (typeof row.applicationId !== "string" || row.status !== "submitted") throw new Error("invalid");
    return { applicationId: row.applicationId, status: "submitted" as const };
  });
}
export async function decideSpogomiTeamApplication(params: { supabase: SupabaseClient; eventId: string; applicationId: string; actorClerkId: string; decision: "selected" | "waitlisted" | "rejected"; reason: string; expectedRevision: number; teamChallengeDecision: "pending" | "approved" | "rejected"; teamChallengeReason: string | null }) {
  return requiredResult(await params.supabase.rpc("spogomi_decide_team_application", { p_event_id: params.eventId, p_application_id: params.applicationId, p_actor_clerk_id: params.actorClerkId, p_decision: params.decision, p_reason: params.reason, p_expected_revision: params.expectedRevision, p_team_challenge_decision: params.teamChallengeDecision, p_team_challenge_reason: params.teamChallengeReason }), (value) => {
    const row = object(value);
    if (row.applicationId !== params.applicationId || row.status !== params.decision || row.actorClerkId !== params.actorClerkId || !Number.isInteger(row.revision)) throw new Error("invalid");
    return { applicationId: params.applicationId, status: params.decision, revision: row.revision as number, decidedAt: String(row.decidedAt) };
  });
}
export async function convertSpogomiTeamApplication(params: { supabase: SupabaseClient; eventId: string; applicationId: string; actorClerkId: string; expectedCompositionRevision: number }) {
  const conversion = requiredResult(await params.supabase.rpc("spogomi_convert_team_application", { p_event_id: params.eventId, p_application_id: params.applicationId, p_actor_clerk_id: params.actorClerkId, p_expected_composition_revision: params.expectedCompositionRevision }), (value) => {
    const row = object(value);
    if (typeof row.teamId !== "string" || typeof row.alreadyConverted !== "boolean") throw new Error("invalid");
    return { teamId: row.teamId, alreadyConverted: row.alreadyConverted, compositionRevision: Number.isInteger(row.compositionRevision) ? row.compositionRevision as number : null };
  });
  if (conversion.compositionRevision !== null) return conversion;
  const revision = await params.supabase.from("spogomi_events").select("composition_revision").eq("id", params.eventId).maybeSingle();
  if (revision.error || !revision.data || !Number.isInteger(Number(revision.data.composition_revision))) throw new SpogomiTeamSelectionError("La révision de composition après conversion est indisponible.", "unavailable");
  return { ...conversion, compositionRevision: Number(revision.data.composition_revision) };
}
export async function withdrawSpogomiTeamApplication(params: { supabase: SupabaseClient; eventId: string; applicationId: string; actorClerkId: string }) {
  return requiredResult(await params.supabase.rpc("spogomi_withdraw_team_application", { p_event_id: params.eventId, p_application_id: params.applicationId, p_actor_clerk_id: params.actorClerkId }), (value) => {
    if (value !== true) throw new SpogomiTeamSelectionError("Cette candidature ne peut plus être retirée.", "conflict");
    return { withdrawn: true as const };
  });
}
