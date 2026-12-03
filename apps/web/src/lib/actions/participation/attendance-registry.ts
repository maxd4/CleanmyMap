import type { SupabaseClient } from "@supabase/supabase-js";
import type { ActionAttendanceEntryRow, ActionAttendanceTeamRow, ActionAttendanceTeamSnapshot } from "@/types/database";

export type AttendanceRegistryOperation = "add" | "rename" | "delete" | "link" | "mark" | "category_set";
export type AttendanceTeamOperation = "team_create" | "team_rename" | "team_delete" | "member_assign" | "member_assign_many" | "leader_set" | "member_add" | "auto_distribute";
export type AttendanceTeamBatchAssignment = { entryId: string; targetTeamId: string | null };

function rpcError(error: { message: string; code?: string }, fallback: string): Error {
  const result = new Error(error.message || fallback);
  if (error.code) Object.assign(result, { code: error.code });
  return result;
}

export function isAttendanceRegistryOperation(operation: string): operation is AttendanceRegistryOperation {
  return operation === "add" || operation === "rename" || operation === "delete" || operation === "link" || operation === "mark" || operation === "category_set";
}

export function isAttendanceTeamOperation(operation: string): operation is AttendanceTeamOperation {
  return operation === "team_create" || operation === "team_rename" || operation === "team_delete" || operation === "member_assign" || operation === "member_assign_many" || operation === "leader_set" || operation === "member_add" || operation === "auto_distribute";
}

export type AttendanceRegistryMutation = {
  actionId: string;
  actorClerkId: string;
  requestId: string;
  operation: AttendanceRegistryOperation;
  entryId?: string | null;
  expectedRevision?: number | null;
  payload?: Record<string, string | null>;
};

export async function assignActionAttendanceStructure(
  supabase: SupabaseClient,
  params: { actionId: string; actorClerkId: string; requestId: string; entryId: string; expectedRevision: number; structureKey: string | null },
): Promise<ActionAttendanceEntryRow> {
  const result = await supabase.rpc("assign_action_attendance_structure_with_count_sync", {
    p_action_id: params.actionId,
    p_actor_clerk_id: params.actorClerkId,
    p_request_id: params.requestId,
    p_entry_id: params.entryId,
    p_expected_revision: params.expectedRevision,
    p_structure_key: params.structureKey,
  });
  if (result.error) {
    const error = new Error(result.error.message);
    if ("code" in result.error) Object.assign(error, { code: result.error.code });
    throw error;
  }
  if (!result.data || typeof result.data !== "object") throw new Error("Attendance structure assignment returned an invalid result.");
  return result.data as ActionAttendanceEntryRow;
}

export async function createActionAttendanceTeamForStructure(
  supabase: SupabaseClient,
  params: { actionId: string; actorClerkId: string; requestId: string; name: string; structureKey: string | null },
): Promise<Record<string, unknown>> {
  const result = await supabase.rpc("create_action_attendance_team_for_structure", {
    p_action_id: params.actionId,
    p_actor_clerk_id: params.actorClerkId,
    p_request_id: params.requestId,
    p_team_name: params.name,
    p_structure_key: params.structureKey,
  });
  if (result.error) throw rpcError(result.error, "Attendance team creation failed.");
  if (!result.data || typeof result.data !== "object") throw new Error("Attendance team creation returned an invalid result.");
  return result.data as Record<string, unknown>;
}

export async function mutateActionAttendanceTeamComposition(
  supabase: SupabaseClient,
  mutation: { actionId: string; actorClerkId: string; requestId: string; operation: "member_add" | "auto_distribute"; teamId?: string; expectedRevisions?: Array<{ teamId: string; revision: number }>; payload: Record<string, string | null> },
): Promise<Record<string, unknown>> {
  const result = await supabase.rpc("mutate_action_attendance_team_composition", {
    p_action_id: mutation.actionId,
    p_actor_clerk_id: mutation.actorClerkId,
    p_request_id: mutation.requestId,
    p_operation: mutation.operation,
    p_team_id: mutation.teamId ?? null,
    p_expected_revisions: mutation.expectedRevisions ?? [],
    p_payload: mutation.payload,
  });
  if (result.error) throw rpcError(result.error, "Attendance team composition update failed.");
  if (!result.data || typeof result.data !== "object") throw new Error("Attendance team composition returned an invalid result.");
  return result.data as Record<string, unknown>;
}

export type AttendanceTeamMutation = {
  actionId: string;
  actorClerkId: string;
  requestId: string;
  operation: AttendanceTeamOperation;
  teamId?: string | null;
  entryId?: string | null;
  targetTeamId?: string | null;
  expectedRevisions?: Array<{ teamId: string; revision: number }>;
  payload?: Record<string, string | null>;
};

export async function listActionAttendanceEntries(
  supabase: SupabaseClient,
  actionId: string,
): Promise<ActionAttendanceEntryRow[]> {
  const result = await supabase
    .from("action_attendance_entries")
    .select("id, action_id, display_label, clerk_user_id, provenance, attendance_status, observed_at, created_by, created_at, updated_at, updated_by, revision, planning_structure_key, planning_slot_ordinal, is_planned_slot, demographic_category, demographic_category_source, deleted_at, deleted_by")
    .eq("action_id", actionId)
    .is("deleted_at", null)
    .order("created_at", { ascending: true })
    .order("id", { ascending: true });
  if (result.error) throw new Error(result.error.message);
  return (result.data ?? []) as ActionAttendanceEntryRow[];
}

export async function mutateActionAttendanceEntry(
  supabase: SupabaseClient,
  mutation: AttendanceRegistryMutation,
): Promise<ActionAttendanceEntryRow> {
  const result = await supabase.rpc("mutate_action_attendance_entry", {
    p_action_id: mutation.actionId,
    p_actor_clerk_id: mutation.actorClerkId,
    p_request_id: mutation.requestId,
    p_operation: mutation.operation,
    p_entry_id: mutation.entryId ?? null,
    p_expected_revision: mutation.expectedRevision ?? null,
    p_payload: mutation.payload ?? {},
  });
  if (result.error) {
    const error = new Error(result.error.message);
    if ("code" in result.error) Object.assign(error, { code: result.error.code });
    throw error;
  }
  if (!result.data || typeof result.data !== "object") throw new Error("Attendance registry returned an invalid result.");
  return result.data as ActionAttendanceEntryRow;
}

export async function mutateActionAttendanceDemographicBatch(
  supabase: SupabaseClient,
  mutation: { actionId: string; actorClerkId: string; requestId: string; assignments: Array<{ entryId: string; expectedRevision: number; category: "child" | "adult" | "retired" }> },
): Promise<Record<string, unknown>> {
  const result = await supabase.rpc("mutate_action_attendance_demographic_batch", {
    p_action_id: mutation.actionId,
    p_actor_clerk_id: mutation.actorClerkId,
    p_request_id: mutation.requestId,
    p_assignments: mutation.assignments,
  });
  if (result.error) {
    const error = new Error(result.error.message);
    if ("code" in result.error) Object.assign(error, { code: result.error.code });
    throw error;
  }
  if (!result.data || typeof result.data !== "object") throw new Error("Attendance demographic mutation returned an invalid result.");
  return result.data as Record<string, unknown>;
}

export async function listActionAttendanceTeams(
  supabase: SupabaseClient,
  actionId: string,
): Promise<ActionAttendanceTeamSnapshot[]> {
  const [teamsResult, membersResult] = await Promise.all([
    supabase.from("action_attendance_teams")
      .select("id, action_id, name, normalized_name, planning_structure_key, planning_team_ordinal, leader_entry_id, revision, created_by, created_at, updated_by, updated_at")
      .eq("action_id", actionId).order("created_at", { ascending: true }).order("id", { ascending: true }),
    supabase.from("action_attendance_team_members")
      .select("action_id, entry_id, team_id, is_leader")
      .eq("action_id", actionId),
  ]);
  if (teamsResult.error) throw new Error(teamsResult.error.message);
  if (membersResult.error) throw new Error(membersResult.error.message);
  const memberships = new Map<string, string[]>();
  const leaders = new Map<string, string[]>();
  for (const member of membersResult.data ?? []) {
    const current = memberships.get(member.team_id) ?? [];
    current.push(member.entry_id);
    memberships.set(member.team_id, current);
    if (member.is_leader) {
      const currentLeaders = leaders.get(member.team_id) ?? [];
      currentLeaders.push(member.entry_id);
      leaders.set(member.team_id, currentLeaders);
    }
  }
  return ((teamsResult.data ?? []) as ActionAttendanceTeamRow[]).map((team) => ({
    ...team,
    member_entry_ids: memberships.get(team.id) ?? [],
    leader_entry_ids: leaders.get(team.id) ?? [],
  }));
}

export async function setActionAttendanceTeamLeader(
  supabase: SupabaseClient,
  params: { actionId: string; actorClerkId: string; requestId: string; teamId: string; entryId: string; isLeader: boolean; expectedRevision: number },
): Promise<Record<string, unknown>> {
  const result = await supabase.rpc("set_action_attendance_team_member_leader", {
    p_action_id: params.actionId,
    p_actor_clerk_id: params.actorClerkId,
    p_request_id: params.requestId,
    p_team_id: params.teamId,
    p_entry_id: params.entryId,
    p_is_leader: params.isLeader,
    p_expected_revision: params.expectedRevision,
  });
  if (result.error) throw rpcError(result.error, "Attendance team leader update failed.");
  if (!result.data || typeof result.data !== "object") throw new Error("Attendance team leader update returned an invalid result.");
  return result.data as Record<string, unknown>;
}

export async function setActionAttendanceEntryForecastCoorganizer(
  supabase: SupabaseClient,
  params: { actionId: string; actorClerkId: string; activeRole: string | null; requestId: string; entryId: string; isOrganizer: boolean; expectedRevision: number },
): Promise<Record<string, unknown>> {
  const result = await supabase.rpc("set_action_attendance_entry_forecast_coorganizer", {
    p_action_id: params.actionId,
    p_actor_clerk_id: params.actorClerkId,
    p_active_role: params.activeRole,
    p_request_id: params.requestId,
    p_entry_id: params.entryId,
    p_is_coorganizer: params.isOrganizer,
    p_expected_revision: params.expectedRevision,
  });
  if (result.error) throw rpcError(result.error, "Forecast coorganizer update failed.");
  if (!result.data || typeof result.data !== "object") throw new Error("Forecast coorganizer update returned an invalid result.");
  return result.data as Record<string, unknown>;
}

export async function mutateActionAttendanceTeam(
  supabase: SupabaseClient,
  mutation: AttendanceTeamMutation,
): Promise<Record<string, unknown>> {
  const result = await supabase.rpc("mutate_action_attendance_team", {
    p_action_id: mutation.actionId,
    p_actor_clerk_id: mutation.actorClerkId,
    p_request_id: mutation.requestId,
    p_operation: mutation.operation,
    p_team_id: mutation.teamId ?? null,
    p_entry_id: mutation.entryId ?? null,
    p_target_team_id: mutation.targetTeamId ?? null,
    p_expected_revisions: mutation.expectedRevisions ?? [],
    p_payload: mutation.payload ?? {},
  });
  if (result.error) {
    const error = new Error(result.error.message);
    if ("code" in result.error) Object.assign(error, { code: result.error.code });
    throw error;
  }
  if (!result.data || typeof result.data !== "object") throw new Error("Attendance team mutation returned an invalid result.");
  return result.data as Record<string, unknown>;
}

export async function mutateActionAttendanceTeamBatch(
  supabase: SupabaseClient,
  mutation: { actionId: string; actorClerkId: string; requestId: string; expectedRevisions?: Array<{ teamId: string; revision: number }>; assignments: AttendanceTeamBatchAssignment[] },
): Promise<Record<string, unknown>> {
  const result = await supabase.rpc("mutate_action_attendance_team_batch", {
    p_action_id: mutation.actionId,
    p_actor_clerk_id: mutation.actorClerkId,
    p_request_id: mutation.requestId,
    p_assignments: mutation.assignments ?? [],
    p_expected_revisions: mutation.expectedRevisions ?? [],
  });
  if (result.error) {
    const error = new Error(result.error.message);
    if ("code" in result.error) Object.assign(error, { code: result.error.code });
    throw error;
  }
  if (!result.data || typeof result.data !== "object") throw new Error("Attendance team batch returned an invalid result.");
  return result.data as Record<string, unknown>;
}
