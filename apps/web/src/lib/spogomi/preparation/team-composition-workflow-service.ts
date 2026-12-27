import type { SupabaseClient } from "@supabase/supabase-js";
import { buildDeterministicTeamFormation, validateProposedTeamFormation } from "./preparation";
import type { SpogomiTeamFormation } from "../types";
import { teamCompositionFingerprint } from "./team-composition";
import { isCachanTicketCompositionEligible, isCancelledCachanTicket } from "../ticket-reconciliation";
import type { EventRow, SpogomiDivisionContext } from "./preparation-service";

type CompositionParticipantRow = {
  id: string;
  group_preference: string | null;
  source_row_number: number | null;
  team_id: string | null;
  registration_status: string;
  source_system: string | null;
  ticket_status: string | null;
  ticket_deleted: boolean | null;
};

type CompositionTeamRow = {
  id: string;
  team_number: number;
  composition_state: string;
};

type CompositionParticipantRecord = Record<string, unknown> & {
  id: string;
  group_preference?: string | null;
  source_row_number?: number | null;
  team_id?: string | null;
  registration_status: string;
  source_system?: string | null;
  ticket_status?: string | null;
  ticket_deleted?: boolean | null;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isOptionalString(value: unknown): value is string | null | undefined {
  return value === null || value === undefined || typeof value === "string";
}

function isOptionalNumber(value: unknown): value is number | null | undefined {
  return value === null || value === undefined || typeof value === "number";
}

function isOptionalBoolean(value: unknown): value is boolean | null | undefined {
  return value === null || value === undefined || typeof value === "boolean";
}

function isCompositionParticipantRecord(
  value: Record<string, unknown>,
): value is CompositionParticipantRecord {
  return typeof value.id === "string" &&
    isOptionalString(value.group_preference) &&
    isOptionalNumber(value.source_row_number) &&
    isOptionalString(value.team_id) &&
    typeof value.registration_status === "string" &&
    isOptionalString(value.source_system) &&
    isOptionalString(value.ticket_status) &&
    isOptionalBoolean(value.ticket_deleted);
}

function parseCompositionParticipantRow(value: unknown): CompositionParticipantRow | null {
  if (!isRecord(value)) return null;
  if (!isCompositionParticipantRecord(value)) return null;
  return {
    id: value.id,
    group_preference: value.group_preference === undefined ? null : value.group_preference,
    source_row_number: value.source_row_number === undefined ? null : value.source_row_number,
    team_id: value.team_id === undefined ? null : value.team_id,
    registration_status: value.registration_status,
    source_system: value.source_system === undefined ? null : value.source_system,
    ticket_status: value.ticket_status === undefined ? null : value.ticket_status,
    ticket_deleted: value.ticket_deleted === undefined ? null : value.ticket_deleted,
  };
}

function parseCompositionTeamRow(value: unknown): CompositionTeamRow | null {
  if (!isRecord(value) || typeof value.id !== "string" || typeof value.team_number !== "number" || typeof value.composition_state !== "string") return null;
  return { id: value.id, team_number: value.team_number, composition_state: value.composition_state };
}

function conflict(message: string): Error {
  return new Error(`Conflict: ${message}`);
}

export type SpogomiTeamCompositionPreview = {
  formation: SpogomiTeamFormation;
  proposalFingerprint: string;
  expectedRevision: number;
  participantCount: number;
  assignedParticipantCount: number;
  preservedTeamIds: string[];
  explanation: string[];
};

async function loadCompositionParticipants(supabase: SupabaseClient, event: EventRow, division?: SpogomiDivisionContext) {
  let query = supabase.from("spogomi_participants").select("id, group_preference, source_row_number, team_id, registration_status, source_system, ticket_status, ticket_deleted").eq("event_id", event.id).eq("registration_status", "registered").order("source_row_number", { ascending: true });
  if (division) query = query.eq("division_id", division.id);
  const result = await query;
  if (result.error) throw result.error;
  const rawRows: unknown = result.data ?? [];
  if (!Array.isArray(rawRows)) throw new Error("La persistance a renvoyé une liste de participants invalide.");
  const rows = rawRows.map(parseCompositionParticipantRow);
  if (rows.some((row) => row === null)) throw new Error("La persistance a renvoyé un participant invalide.");
  const parsedRows = rows as CompositionParticipantRow[];
  if (parsedRows.some((row) => row.source_system === "cachan_ticketing" && isCancelledCachanTicket(row.ticket_status, Boolean(row.ticket_deleted)))) throw conflict("une place billetterie annulée ou supprimée reste enregistrée comme active ; une résolution organisateur est requise avant toute composition.");
  return parsedRows.filter((row) => isCachanTicketCompositionEligible({ sourceSystem: row.source_system, ticketStatus: row.ticket_status, ticketDeleted: Boolean(row.ticket_deleted), registrationStatus: row.registration_status })).map((row) => ({ id: row.id, sourceOrder: row.source_row_number ?? 0, groupPreference: row.group_preference, teamId: row.team_id, registrationStatus: row.registration_status }));
}

async function loadExistingCompositionTeams(supabase: SupabaseClient, event: EventRow, division?: SpogomiDivisionContext) {
  let query = supabase.from("spogomi_teams").select("id, team_number, composition_state").eq("event_id", event.id).order("team_number", { ascending: true });
  if (division) query = query.eq("division_id", division.id);
  const result = await query;
  if (result.error) throw result.error;
  const rawRows: unknown = result.data ?? [];
  if (!Array.isArray(rawRows)) throw new Error("La persistance a renvoyé une liste d’équipes invalide.");
  const rows = rawRows.map(parseCompositionTeamRow);
  if (rows.some((row) => row === null)) throw new Error("La persistance a renvoyé une équipe invalide.");
  const parsedRows = rows as CompositionTeamRow[];
  if (parsedRows.some((team) => team.composition_state === "locked" || team.composition_state === "verified")) throw new Error("Validation: une équipe possède déjà une composition verrouillée ou vérifiée.");
  return parsedRows.map((row) => ({ id: row.id, teamNumber: row.team_number, compositionState: row.composition_state }));
}

function compositionMode(event: EventRow, division?: SpogomiDivisionContext): "casual" | "world_cup" {
  if (division) return division.division_type;
  return event.mode === "world_cup" ? "world_cup" : "casual";
}

function compositionBounds(event: EventRow) {
  return {
    minMembers: event.team_size_config?.casual?.minMembers ?? null,
    maxMembers: event.team_size_config?.casual?.maxMembers ?? null,
  };
}

function buildCompositionFormation(event: EventRow, division: SpogomiDivisionContext | undefined, participantRows: Array<{ id: string; sourceOrder: number; groupPreference: string | null }>) {
  return buildDeterministicTeamFormation({
    mode: compositionMode(event, division),
    casualTeamSize: event.team_size_config?.casual?.maxMembers ?? null,
    casualTeamBounds: compositionBounds(event),
    participants: participantRows.map(({ id, sourceOrder, groupPreference }) => ({ id, sourceOrder, groupPreference })),
  });
}

function validateRequestedFormation(params: { event: EventRow; division?: SpogomiDivisionContext; formation: SpogomiTeamFormation; participantIds: string[] }): SpogomiTeamFormation {
  return validateProposedTeamFormation({
    formation: params.formation,
    participantIds: params.participantIds,
    mode: compositionMode(params.event, params.division),
    casualTeamBounds: compositionBounds(params.event),
  });
}

function buildCompositionAssignments(formation: SpogomiTeamFormation, division?: SpogomiDivisionContext) {
  return [
    ...formation.teams.flatMap((team) => team.participantIds.map((participantId) => ({ participantId, teamNumber: team.teamNumber, ...(division ? { divisionId: division.id } : {}) }))),
    ...formation.unassignedParticipantIds.map((participantId) => ({ participantId, teamNumber: null, ...(division ? { divisionId: division.id } : {}) })),
  ];
}

export async function previewSpogomiTeams(supabase: SupabaseClient, event: EventRow, division?: SpogomiDivisionContext): Promise<SpogomiTeamCompositionPreview> {
  if (event.mode === "mixed" && !division) throw new Error("Validation: une division explicite est requise pour composer un événement mixte.");
  if (event.state === "composition_locked") throw new Error("Validation: la composition est déjà verrouillée.");
  const participantRows = await loadCompositionParticipants(supabase, event, division);
  const teamRows = await loadExistingCompositionTeams(supabase, event, division);
  const formation = buildCompositionFormation(event, division, participantRows);
  const proposalFingerprint = teamCompositionFingerprint({ event, participants: participantRows, teams: teamRows, formation });
  return {
    formation,
    proposalFingerprint,
    expectedRevision: Number(event.composition_revision ?? 0),
    participantCount: participantRows.length,
    assignedParticipantCount: formation.teams.reduce((total, team) => total + team.participantIds.length, 0),
    preservedTeamIds: teamRows.map(({ id }) => id),
    explanation: formation.explanation,
  };
}

export async function confirmSpogomiTeams(params: {
  supabase: SupabaseClient;
  event: EventRow;
  expectedRevision: number;
  proposalFingerprint: string;
  actorClerkId: string;
  formation?: SpogomiTeamFormation;
  division?: SpogomiDivisionContext;
}) {
  const preview = await previewSpogomiTeams(params.supabase, params.event, params.division);
  if (preview.expectedRevision !== params.expectedRevision || preview.proposalFingerprint !== params.proposalFingerprint) {
    throw conflict("la composition a changé depuis l'aperçu ; rechargez la proposition avant confirmation.");
  }
  const formation = params.formation
    ? validateRequestedFormation({ event: params.event, division: params.division, formation: params.formation, participantIds: [...preview.formation.teams.flatMap((team) => team.participantIds), ...preview.formation.unassignedParticipantIds] })
    : preview.formation;
  const assignments = buildCompositionAssignments(formation, params.division);
  const rpcName = params.division ? "spogomi_confirm_team_composition_for_division" : "spogomi_confirm_team_composition";
  const result = await params.supabase.rpc(rpcName, {
    p_event_id: params.event.id,
    ...(params.division ? { p_division_id: params.division.id } : {}),
    p_expected_revision: params.expectedRevision,
    p_assignments: assignments,
    p_actor_clerk_id: params.actorClerkId,
  });
  if (result.error) throw result.error;
  const confirmation: unknown = result.data;
  if (!isRecord(confirmation)) throw new Error("La confirmation de composition SPOGOMI est invalide.");
  return { ...preview, formation, assignedParticipantCount: formation.teams.reduce((total, team) => total + team.participantIds.length, 0), explanation: formation.explanation, confirmed: true, confirmation };
}

export async function autoComposeTeams(
  supabase: SupabaseClient,
  event: EventRow,
  confirmation?: { expectedRevision: number; proposalFingerprint: string; actorClerkId: string; formation?: SpogomiTeamFormation; division?: SpogomiDivisionContext },
  division?: SpogomiDivisionContext,
) {
  if (!confirmation) return previewSpogomiTeams(supabase, event, division);
  return confirmSpogomiTeams({ supabase, event, ...confirmation, division: confirmation.division ?? division });
}
