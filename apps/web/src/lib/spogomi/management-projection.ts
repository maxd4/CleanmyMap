import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import { isCachanTicketCompositionEligible } from "./ticket-reconciliation";
import type { EventRow } from "./preparation/preparation-service";
import { loadSpogomiRegistrationReadiness } from "./preparation/registration-readiness-service";
import { selectSpogomiRouteForDivision } from "./route-types";
import type { SpogomiRouteProjection } from "./route-types";
import { computeSpogomiTeamRefereeReadiness } from "./team-referees";
import { loadSpogomiTeamRefereeState } from "./team-referee-service";
import { loadSpogomiWorldCupDivisionTeamValidations } from "./team-validation-service";

function mapManagementParticipants(participants: Array<Record<string, unknown>>): Array<Record<string, unknown> & { composition_eligible: boolean }> {
  return participants.map((participant) => ({ ...participant, composition_eligible: isCachanTicketCompositionEligible({ sourceSystem: participant.source_system as string | null, ticketStatus: participant.ticket_status as string | null, ticketDeleted: Boolean(participant.ticket_deleted), registrationStatus: String(participant.registration_status) }) }));
}

type TeamProjectionRow = { id: string; division_id: string; team_number: number; public_name: string; composition_state: string; leader_participant_id?: string | null };

/**
 * Organizer-only projection. The caller must have already passed the canonical
 * event-management guard; this projection intentionally contains roster data.
 */
export async function loadSpogomiManagementProjection(params: {
  supabase: SupabaseClient;
  event: EventRow;
  divisionId?: string | null;
}) {
  const { supabase, event, divisionId } = params;
  const divisions = await supabase
    .from("spogomi_divisions")
    .select("id, event_id, division_type, division_key, regulation_version, regulation_status, regulation_source_reference, regulation_config, team_size_config")
    .eq("event_id", event.id)
    .order("division_type");
  if (divisions.error) throw divisions.error;
  const effectiveDivisionId = divisionId ?? (divisions.data?.[0]?.id ? String(divisions.data[0].id) : null);

  let participantsQuery = supabase
    .from("spogomi_participants")
    .select("id, division_id, display_name, external_reference, order_reference, identity_status, group_preference, source_row_number, team_id, attendance_status, registration_status, account_link_status, source_system, ticket_status, ticket_deleted, clerk_id")
    .eq("event_id", event.id)
    .order("source_row_number");
  let teamsQuery = supabase
    .from("spogomi_teams")
    .select("id, division_id, team_number, public_name, composition_state, leader_participant_id")
    .eq("event_id", event.id)
    .order("team_number");
  if (effectiveDivisionId) {
    participantsQuery = participantsQuery.eq("division_id", effectiveDivisionId);
    teamsQuery = teamsQuery.eq("division_id", effectiveDivisionId);
  }

  const [participants, teamsWithLeader, routes, eventAccess, categoryRules, environmentMappings, registrationReadiness] = await Promise.all([
    participantsQuery,
    teamsQuery,
    supabase
      .from("spogomi_event_routes")
      .select("id, event_id, action_id, division_id, source, file_name, point_count, reference_distance_km, inferred_topology, geometry_geojson, route_version, last_change_reason, reference_media_id, updated_at, created_at")
      .eq("event_id", event.id)
      .order("division_id", { ascending: true, nullsFirst: true }),
    supabase
      .from("spogomi_event_reviewers")
      .select("role, revoked_at")
      .eq("event_id", event.id),
    supabase
      .from("spogomi_category_rules")
      .select("id, event_id, division_id, regulation_version, code, label, measurement_kind, unit, coefficient, coefficient_status, environmental_category_slug, display_order, is_complete")
      .eq("event_id", event.id)
      .order("display_order", { ascending: true }),
    supabase
      .from("spogomi_environment_category_mappings")
      .select("id, event_id, division_id, mapping_version, category_rule_id, category_code, environmental_category_slug, source_field, source_unit, target_unit, unit_factor_to_target, counts_toward_total, is_megots, mapping_status, exclusion_reason")
      .eq("event_id", event.id),
    loadSpogomiRegistrationReadiness({ supabase, eventId: event.id }),
  ]);
  if (participants.error) throw participants.error;
  const persistedParticipantRows = (participants.data ?? []) as Array<Record<string, unknown>>;
  let collectiveCompositionProtectionAvailable = true;
  const collectiveApplicationIdsByParticipant = new Map<string, string[]>();
  const persistedParticipantIds = persistedParticipantRows.map((participant) => String(participant.id)).filter(Boolean);
  if (persistedParticipantIds.length) {
    const collectiveRoster = await supabase
      .from("spogomi_team_application_roster_members")
      .select("participant_id, application_id")
      .in("participant_id", persistedParticipantIds);
    if (collectiveRoster.error) {
      collectiveCompositionProtectionAvailable = false;
    } else {
      for (const row of collectiveRoster.data ?? []) {
        const participantId = String(row.participant_id);
        const applications = collectiveApplicationIdsByParticipant.get(participantId) ?? [];
        applications.push(String(row.application_id));
        collectiveApplicationIdsByParticipant.set(participantId, applications);
      }
    }
  }
  let teamRowsData: TeamProjectionRow[] = (teamsWithLeader.data ?? []) as TeamProjectionRow[];
  let teamLeaderAvailable = true;
  if (teamsWithLeader.error && /leader_participant_id|column .* does not exist/i.test(teamsWithLeader.error.message)) {
    teamLeaderAvailable = false;
    let fallbackTeamsQuery = supabase.from("spogomi_teams").select("id, division_id, team_number, public_name, composition_state").eq("event_id", event.id).order("team_number");
    if (effectiveDivisionId) fallbackTeamsQuery = fallbackTeamsQuery.eq("division_id", effectiveDivisionId);
    const fallbackTeams = await fallbackTeamsQuery;
    if (fallbackTeams.error) throw fallbackTeams.error;
    teamRowsData = (fallbackTeams.data ?? []) as TeamProjectionRow[];
  }
  if (teamsWithLeader.error && teamLeaderAvailable) throw teamsWithLeader.error;
  if (routes.error) throw routes.error;
  if (eventAccess.error) throw eventAccess.error;
  if (categoryRules.error) throw categoryRules.error;
  if (environmentMappings.error) throw environmentMappings.error;

  const teamRows = teamRowsData;
  const { teamReferees, refereeCandidates } = await loadSpogomiTeamRefereeState({
    supabase,
    eventId: event.id,
    divisions: (divisions.data ?? []).map((division) => ({
      id: String(division.id),
      regulation_version:
        typeof division.regulation_version === "string" ? division.regulation_version : null,
    })),
    teams: teamRows,
    includeIdentityNames: true,
  });
  const teamRefereeReadiness = computeSpogomiTeamRefereeReadiness({
    teams: teamRows,
    assignments: teamReferees,
  });
  const activeDivision = (divisions.data ?? []).find((division) => String(division.id) === String(effectiveDivisionId));
  let teamValidationAvailable: boolean | null = null;
  let teamValidationById = new Map<string, Awaited<ReturnType<typeof loadSpogomiWorldCupDivisionTeamValidations>>[number]["validation"]>();
  if (activeDivision?.division_type === "world_cup" && effectiveDivisionId) {
    try {
      const validations = await loadSpogomiWorldCupDivisionTeamValidations({ supabase, eventId: event.id, divisionId: effectiveDivisionId });
      teamValidationById = new Map(validations.map((item) => [item.teamId, item.validation]));
      teamValidationAvailable = true;
    } catch {
      // Validation evidence may be unavailable while a forward migration is pending.
      // Keep the roster projection usable and make the unavailable state explicit.
      teamValidationAvailable = false;
    }
  }
  const persistedParticipants = (participants.data ?? []) as Array<Record<string, unknown>>;
  const activeCompetitorIdsByTeam = new Map<string, string[]>();
  for (const participant of persistedParticipants) {
    if (participant.registration_status !== "registered" || typeof participant.team_id !== "string") continue;
    const ids = activeCompetitorIdsByTeam.get(participant.team_id) ?? [];
    ids.push(String(participant.id));
    activeCompetitorIdsByTeam.set(participant.team_id, ids);
  }
  const teamReadiness = teamRows.map((team) => ({
    teamId: team.id,
    divisionId: team.division_id,
    activeCompetitorIds: activeCompetitorIdsByTeam.get(team.id) ?? [],
    activeCompetitorCount: (activeCompetitorIdsByTeam.get(team.id) ?? []).length,
    validation: teamValidationAvailable === true ? teamValidationById.get(team.id) ?? null : null,
  }));

  return {
    event,
    divisions: divisions.data ?? [],
    participants: mapManagementParticipants(persistedParticipantRows).map((participant) => ({
      ...participant,
      ...(collectiveCompositionProtectionAvailable ? { collectiveApplicationIds: collectiveApplicationIdsByParticipant.get(String(participant.id)) ?? [] } : {}),
    })),
    collectiveCompositionProtectionAvailable,
    teams: teamRowsData,
    teamLeaderAvailable,
    teamReferees,
    refereeCandidates,
    teamRefereeReadiness,
    teamReadiness: activeDivision ? { divisionId: String(activeDivision.id), divisionType: activeDivision.division_type, available: teamValidationAvailable !== false, teams: teamReadiness } : null,
    routes: (routes.data ?? []) as SpogomiRouteProjection[],
    route: selectSpogomiRouteForDivision((routes.data ?? []) as SpogomiRouteProjection[], effectiveDivisionId),
    eventAccess: eventAccess.data ?? [],
    categoryRules: categoryRules.data ?? [],
    environmentMappings: environmentMappings.data ?? [],
    registrationReadiness,
  };
}
