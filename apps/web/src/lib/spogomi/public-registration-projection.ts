import { classifySpogomiRegistrationStatus, type SpogomiRegistrationStatus } from "./lifecycle";
import type { SupabaseClient } from "@supabase/supabase-js";
import { normalizeSpogomiRegistrationCapacity, SPOGOMI_POSTGRES_INTEGER_MAX } from "./registration-readiness";
import { readAllSpogomiPages } from "./pagination";
import type { SpogomiEventState } from "./types";
import type { SpogomiTeamRefereeStatus } from "./team-referees";

type RegistrationEventInput = {
  state: SpogomiEventState;
  regulation_config: unknown;
  team_size_config?: unknown;
};
type RegistrationDivisionInput = {
  id: string;
  division_type: "casual" | "world_cup";
  regulation_config: unknown;
  team_size_config?: unknown;
  regulation_version?: string | null;
  regulation_status?: "incomplete" | "complete" | null;
  regulation_source_reference?: string | null;
};
type RegistrationParticipantInput = { division_id: string | null };
type RegistrationProjectionDivision = {
  id: string;
  type: "casual" | "world_cup";
  regulationVersion: string | null;
  regulationStatus: "incomplete" | "complete" | null;
  regulationSourceReference: string | null;
  registrationStatus: SpogomiRegistrationStatus;
  registeredCount: number;
  capacity: number | null;
  capacityState: "unlimited" | "bounded" | "invalid";
  directRegistrationAvailable: boolean;
  teamCapacityLimit: number | null;
  maximumTeamMembers: number | null;
};
type RegistrationProjection = {
  status: SpogomiRegistrationStatus;
  divisions: RegistrationProjectionDivision[];
};
type PublicTeamEventInput = Pick<RegistrationEventInput, "team_size_config">;
type PublicTeamRowInput = {
  id: string;
  division_id: string;
  team_number: number;
  public_name: string;
  composition_state: string;
};
type PublicTeamProjection = {
  id: string;
  divisionId: string;
  divisionType: "casual" | "world_cup";
  teamNumber: number;
  publicName: string;
  compositionState: string;
  refereeStatus: SpogomiTeamRefereeStatus;
  availablePlaces: number | null;
};

export function buildPublicRegistrationProjection(row: RegistrationEventInput, divisions: RegistrationDivisionInput[], participants: RegistrationParticipantInput[]): RegistrationProjection {
  const eventPolicy = registrationPolicy(row.regulation_config);
  const projectedDivisions = divisions.map((division) => buildDivisionRegistrationProjection(row, eventPolicy, division, participants));
  if (projectedDivisions.length)
    return {
      status: combineRegistrationStatuses(projectedDivisions.map((division) => division.registrationStatus)),
      divisions: projectedDivisions,
    };
  const registeredCount = participants.length;
  const capacityProjection = capacityFromPolicy(eventPolicy);
  return {
    status:
      capacityProjection.state === "invalid"
        ? "closed"
        : classifySpogomiRegistrationStatus({
            state: row.state,
            registeredCount,
            capacity: capacityProjection.value,
          }),
    divisions: [],
  };
}

export function mapPublicTeams(
  teams: PublicTeamRowInput[],
  divisions: RegistrationDivisionInput[],
  event: PublicTeamEventInput,
  refereeStatuses: Map<string, SpogomiTeamRefereeStatus>,
  activeTeamCounts: Map<string, number> | null,
): PublicTeamProjection[] {
  return teams.map((team) => {
    const division = divisions.find((item) => String(item.id) === String(team.division_id));
    const maxMembers = division ? publicMaximumTeamMembers(event, division) : null;
    const participantCount = activeTeamCounts?.get(`${team.division_id}:${team.id}`);
    return {
      id: String(team.id),
      divisionId: String(team.division_id),
      divisionType: division?.division_type === "world_cup" ? "world_cup" : "casual",
      teamNumber: Number(team.team_number),
      publicName: String(team.public_name),
      compositionState: String(team.composition_state),
      refereeStatus: refereeStatuses.get(String(team.id)) ?? "to_assign",
      availablePlaces: activeTeamCounts === null || maxMembers === null ? null : Math.max(0, maxMembers - (participantCount ?? 0)),
    };
  });
}

function buildDivisionRegistrationProjection(
  row: RegistrationEventInput,
  eventPolicy: Record<string, unknown>,
  division: RegistrationDivisionInput,
  participants: RegistrationParticipantInput[],
): RegistrationProjectionDivision {
  // Keep the same precedence as spogomi_registration_policy_for_division:
  // the edition supplies defaults and the division overrides matching keys.
  const policy = { ...eventPolicy, ...registrationPolicy(division.regulation_config) };
  const registeredCount = participants.filter((participant) => String(participant.division_id) === String(division.id)).length;
  const capacityProjection = capacityFromPolicy(policy);
  const registrationStatus = capacityProjection.state === "invalid"
    ? "closed"
    : classifySpogomiRegistrationStatus({ state: row.state, registeredCount, capacity: capacityProjection.value });
  const directRegistrationAvailable = row.state === "registration_open"
    && capacityProjection.state !== "invalid"
    && policy.directRegistrationOpen === true
    && policy.externalTicketingRequired !== true
    && (division.division_type !== "world_cup" || policy.worldCupDirectRegistrationAllowed === true)
    && registrationStatus === "open";
  return {
    id: String(division.id),
    type: division.division_type,
    regulationVersion: typeof division.regulation_version === "string" ? division.regulation_version : null,
    regulationStatus: division.regulation_status === "complete" || division.regulation_status === "incomplete" ? division.regulation_status : null,
    regulationSourceReference: typeof division.regulation_source_reference === "string" ? division.regulation_source_reference : null,
    registrationStatus,
    registeredCount,
    capacity: capacityProjection.value,
    capacityState: capacityProjection.state,
    directRegistrationAvailable,
    teamCapacityLimit: publicTeamCapacityLimit(division.division_type, division.regulation_config),
    maximumTeamMembers: publicMaximumTeamMembers(row, division),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object") return false;
  if (value === null) return false;
  return !Array.isArray(value);
}

export function publicTeamCapacityLimit(divisionType: "casual" | "world_cup", regulationConfig: unknown): number | null {
  if (divisionType !== "world_cup") return null;
  const capacity = isRecord(regulationConfig) && isRecord(regulationConfig.teamCapacity) ? regulationConfig.teamCapacity.maximumTeams : null;
  return typeof capacity === "number" && Number.isSafeInteger(capacity) && capacity > 0 ? capacity : 35;
}

function publicMaximumTeamMembers(event: Pick<RegistrationEventInput, "team_size_config">, division: Pick<RegistrationDivisionInput, "division_type" | "team_size_config">): number | null {
  if (division.division_type === "world_cup") return 3;
  const eventTeamSize = isRecord(event.team_size_config) && isRecord(event.team_size_config.casual) ? event.team_size_config.casual : {};
  const divisionTeamSize = isRecord(division.team_size_config) && isRecord(division.team_size_config.casual) ? division.team_size_config.casual : {};
  const maximum = divisionTeamSize.maxMembers ?? eventTeamSize.maxMembers;
  return typeof maximum === "number" && Number.isSafeInteger(maximum) && maximum > 0 ? maximum : null;
}

type PublicActiveTeamParticipant = {
  id: string;
  division_id: string | null;
  team_id: string | null;
};

export async function loadPublicActiveTeamCounts(supabase: SupabaseClient, eventId: string): Promise<Map<string, number> | null> {
  try {
    const participants = await readAllSpogomiPages<PublicActiveTeamParticipant>("public SPOGOMI team slot counts", (from, to) =>
      supabase.from("spogomi_participants").select("id, division_id, team_id", { count: "exact" }).eq("event_id", eventId).eq("registration_status", "registered").order("id", { ascending: true }).range(from, to),
    );
    const counts = new Map<string, number>();
    for (const participant of participants) {
      if (!participant.team_id || !participant.division_id) continue;
      const key = `${participant.division_id}:${participant.team_id}`;
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  } catch {
    // Keep the public roster available without claiming slot counts we could not verify.
    return null;
  }
}

function registrationPolicy(config: unknown): Record<string, unknown> {
  if (!isRecord(config) || !isRecord(config.registrationPolicy)) return {};
  return config.registrationPolicy;
}

function capacityFromPolicy(policy: Record<string, unknown>): {
  value: number | null;
  state: "unlimited" | "bounded" | "invalid";
} {
  if (!Object.prototype.hasOwnProperty.call(policy, "capacity") || policy.capacity === null || policy.capacity === undefined) {
    return { value: null, state: "unlimited" };
  }
  const value = policy.capacity;
  if (typeof value !== "number" && typeof value !== "string") return { value: null, state: "invalid" };
  try {
    const normalized = normalizeSpogomiRegistrationCapacity(value);
    return normalized !== null && normalized !== undefined && normalized <= SPOGOMI_POSTGRES_INTEGER_MAX ? { value: normalized, state: "bounded" } : { value: null, state: "unlimited" };
  } catch {
    return { value: null, state: "invalid" };
  }
}

function combineRegistrationStatuses(statuses: readonly SpogomiRegistrationStatus[]): SpogomiRegistrationStatus {
  if (!statuses.length || statuses.every((status) => status === "not_open")) return "not_open";
  if (statuses.some((status) => status === "open")) return "open";
  if (statuses.every((status) => status === "capacity_reached")) return "capacity_reached";
  return "closed";
}
