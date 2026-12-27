import { normalizeActionFieldRoleCodes } from "@/lib/actions/field-roles";
import { createActionAttendanceTeamForStructure, isAttendanceRegistryOperation, isAttendanceTeamOperation, listActionAttendanceTeams, mutateActionAttendanceDemographicBatch, mutateActionAttendanceEntry, mutateActionAttendanceTeam, mutateActionAttendanceTeamBatch, mutateActionAttendanceTeamComposition, setActionAttendanceTeamLeader } from "@/lib/actions/participation/attendance-registry";
import { privateJson, privateRegistryJson } from "./route.shared";
import type { AuthorizedAction, MutationInput } from "./route";

function validateEntryMutation(input: MutationInput) {
  if (isAttendanceTeamOperation(input.operation)) return null;
  if (input.operation === "add" && !input.displayLabel) return "Les paramètres de cette opération sont incomplets.";
  const entryOperations = ["rename", "link", "delete", "mark", "category_set", "assign_structure"];
  if (entryOperations.includes(input.operation) && (!input.entryId || !input.expectedRevision)) {
    return "Les paramètres de cette opération sont incomplets.";
  }
  return null;
}

function validateTeamDefinition(input: MutationInput) {
  if (input.operation === "team_create" && !input.teamName) return "Les paramètres de cette opération d’équipe sont incomplets.";
  if (input.operation === "team_rename" && !input.teamName) return "Les paramètres de cette opération d’équipe sont incomplets.";
  return null;
}

function validateTeamTarget(input: MutationInput) {
  const requiresTeam = ["team_rename", "team_delete", "leader_set"].includes(input.operation);
  if (requiresTeam && !input.teamId) return "Les paramètres de cette opération d’équipe sont incomplets.";
  if (input.operation === "leader_set" && (!input.entryId || input.isLeader === undefined)) return "Les paramètres de cette opération d’équipe sont incomplets.";
  return null;
}

function validateTeamAssignments(input: MutationInput) {
  if (input.operation === "member_assign" && (!input.entryId || input.targetTeamId === undefined)) return "Les paramètres de cette opération d’équipe sont incomplets.";
  if (input.operation === "member_assign_many" && !input.assignments?.length) return "Les paramètres de cette opération d’équipe sont incomplets.";
  if (input.operation === "member_add" && (!input.displayLabel || !input.structureKey)) return "Les paramètres de cette opération d’équipe sont incomplets.";
  if (input.operation === "auto_distribute" && input.teamCount === undefined) return "Les paramètres de cette opération d’équipe sont incomplets.";
  return null;
}

function validateTeamMutation(input: MutationInput) {
  if (!isAttendanceTeamOperation(input.operation)) return null;
  return validateTeamDefinition(input) ?? validateTeamTarget(input) ?? validateTeamAssignments(input);
}

function validateAttendanceDetails(input: MutationInput) {
  if (input.operation === "rename" && !input.displayLabel) return "Le libellé est requis.";
  if (input.operation === "mark" && !input.attendanceStatus) return "Le pointage est requis.";
  if (input.operation === "add" && input.attendanceStatus === "absent") return "Une entrée commence sans présence observée.";
  return null;
}

function validateDemographicDetails(input: MutationInput) {
  if (input.operation === "category_set" && !input.demographicCategory) return "La catégorie démographique est requise.";
  if (input.operation === "category_set_many" && !input.categoryAssignments?.length) return "Sélectionnez des personnes et une catégorie.";
  return null;
}

function validateResponsibilityDetails(input: MutationInput) {
  if (input.operation === "field_roles_set" && (!input.entryId || !input.expectedRevision || !input.roleCodes)) return "Les responsabilités et la personne sont requises.";
  if (input.operation === "organizer_set" && (!input.entryId || !input.expectedRevision || input.isOrganizer === undefined)) return "La responsabilité de coorganisation et la personne sont requises.";
  return null;
}

export function validateMutationInput(input: MutationInput) {
  if (input.operation === "link" || input.operation === "assign_structure" || input.clerkUserId !== undefined) {
    return privateJson({ error: "Le rattachement individuel est réservé à la réclamation du participant et aux corrections administratives." }, 403);
  }
  const error = validateEntryMutation(input)
    ?? validateTeamMutation(input)
    ?? validateAttendanceDetails(input)
    ?? validateDemographicDetails(input)
    ?? validateResponsibilityDetails(input);
  return error ? privateJson({ error }, 400) : null;
}

async function applyTeamStructureMutation(access: AuthorizedAction, actorClerkId: string, input: MutationInput) {
  if (input.operation !== "team_structure_set") return null;
  const revision = input.expectedRevisions?.find(({ teamId }) => teamId === input.teamId)?.revision;
  if (!input.teamId || revision === undefined || input.structureKey === undefined) return privateJson({ error: "Paramètres incomplets." }, 400);
  const result = await access.supabase.rpc("set_action_attendance_team_structure", {
    p_action_id: access.action.id,
    p_actor: actorClerkId,
    p_request_id: input.requestId,
    p_team_id: input.teamId,
    p_revision: revision,
    p_key: input.structureKey,
  });
  if (result.error) throw Object.assign(new Error(result.error.message), { code: result.error.code });
  return privateRegistryJson(access.supabase, access.action.id, { teamMutation: result.data });
}

async function applyOrganizerMutation(access: AuthorizedAction, actorClerkId: string, input: MutationInput) {
  if (input.operation !== "organizer_set") return null;
  const { data: result, error } = await access.supabase.rpc("mutate_action_attendance_entry_coorganizer", {
    p_action_id: access.action.id,
    p_actor_clerk_id: actorClerkId,
    p_active_role: access.identity?.activeRole ?? null,
    p_request_id: input.requestId,
    p_entry_id: input.entryId,
    p_is_coorganizer: input.isOrganizer,
    p_expected_revision: input.expectedRevision,
  });
  if (error) throw Object.assign(new Error(error.message), { code: error.code });
  return privateRegistryJson(access.supabase, access.action.id, { roleMutation: result });
}

async function applyFieldRolesMutation(access: AuthorizedAction, actorClerkId: string, input: MutationInput) {
  if (input.operation !== "field_roles_set") return null;
  const requested = input.roleCodes ?? [];
  const normalized = normalizeActionFieldRoleCodes(requested);
  if (normalized.length !== new Set(requested).size || normalized.some((code) => code === "group_lead" || code === "coorganizer" || code === "organizer_primary" || code === "welcome_contact")) {
    return privateJson({ error: "Une responsabilité sélectionnée est invalide ou se gère depuis un parcours spécialisé." }, 400);
  }
  const result = await access.supabase.rpc("set_action_attendance_entry_field_roles", {
    p_action_id: access.action.id,
    p_entry_id: input.entryId,
    p_expected_revision: input.expectedRevision,
    p_role_codes: normalized,
    p_actor_clerk_id: actorClerkId,
    p_request_id: input.requestId,
  });
  if (result.error) throw Object.assign(new Error(result.error.message), { code: result.error.code });
  return privateRegistryJson(access.supabase, access.action.id, { fieldRoleMutation: result.data });
}

async function applyDemographicBatchMutation(access: AuthorizedAction, actorClerkId: string, input: MutationInput) {
  if (input.operation !== "category_set_many") return null;
  const assignments = input.categoryAssignments;
  if (!assignments?.length) return privateJson({ error: "Sélectionnez des personnes et une catégorie." }, 400);
  const demographicMutation = await mutateActionAttendanceDemographicBatch(access.supabase, {
    actionId: access.action.id,
    actorClerkId,
    requestId: input.requestId,
    assignments,
  });
  return privateRegistryJson(access.supabase, access.action.id, { demographicMutation });
}

async function applyTeamLeaderMutation(access: AuthorizedAction, actorClerkId: string, input: MutationInput) {
  if (!input.entryId || input.isLeader === undefined) return privateJson({ error: "Le responsable et son équipe sont requis." }, 400);
  const team = (await listActionAttendanceTeams(access.supabase, access.action.id)).find(({ id }) => id === input.teamId);
  const expectedRevision = input.expectedRevisions?.find(({ teamId }) => teamId === input.teamId)?.revision;
  if (!team || expectedRevision === undefined) return privateJson({ error: "L’équipe ou sa révision est introuvable." }, 409);
  const teamMutation = await setActionAttendanceTeamLeader(access.supabase, {
    actionId: access.action.id,
    actorClerkId,
    requestId: input.requestId,
    teamId: team.id,
    entryId: input.entryId,
    isLeader: input.isLeader,
    expectedRevision,
  });
  return privateRegistryJson(access.supabase, access.action.id, { teamMutation });
}

async function applyTeamBatchMutation(access: AuthorizedAction, actorClerkId: string, input: MutationInput) {
  const assignments = input.assignments;
  if (!assignments?.length) return privateJson({ error: "Sélectionnez au moins un membre." }, 400);
  const teamMutation = await mutateActionAttendanceTeamBatch(access.supabase, {
    actionId: access.action.id,
    actorClerkId,
    requestId: input.requestId,
    expectedRevisions: input.expectedRevisions,
    assignments,
  });
  return privateRegistryJson(access.supabase, access.action.id, { teamMutation });
}

async function applyTeamCreationMutation(access: AuthorizedAction, actorClerkId: string, input: MutationInput) {
  if (!input.teamName) return privateJson({ error: "Le nom de l’équipe est requis." }, 400);
  const teamMutation = await createActionAttendanceTeamForStructure(access.supabase, {
    actionId: access.action.id,
    actorClerkId,
    requestId: input.requestId,
    name: input.teamName,
    structureKey: input.structureKey ?? null,
  });
  return privateRegistryJson(access.supabase, access.action.id, { teamMutation });
}

async function applyTeamCompositionMutation(
  access: AuthorizedAction,
  actorClerkId: string,
  input: MutationInput & { operation: "member_add" | "auto_distribute" },
) {
  if (input.operation === "member_add" && (!input.displayLabel || !input.structureKey)) {
    return privateJson({ error: "Le nom et la structure de la personne sont requis." }, 400);
  }
  const teamMutation = await mutateActionAttendanceTeamComposition(access.supabase, {
    actionId: access.action.id,
    actorClerkId,
    requestId: input.requestId,
    operation: input.operation,
    teamId: input.teamId,
    expectedRevisions: input.expectedRevisions,
    payload: input.operation === "member_add"
      ? { displayLabel: input.displayLabel ?? "", structureKey: input.structureKey ?? "", ...(input.demographicCategory ? { demographicCategory: input.demographicCategory } : {}) }
      : { teamCount: String(input.teamCount) },
  });
  return privateRegistryJson(access.supabase, access.action.id, { teamMutation });
}

async function applyTeamMutation(access: AuthorizedAction, actorClerkId: string, input: MutationInput) {
  if (input.operation === "leader_set") return applyTeamLeaderMutation(access, actorClerkId, input);
  if (input.operation === "member_assign_many") return applyTeamBatchMutation(access, actorClerkId, input);
  if (input.operation === "team_create") return applyTeamCreationMutation(access, actorClerkId, input);
  if (input.operation === "member_add") {
    return applyTeamCompositionMutation(access, actorClerkId, { ...input, operation: "member_add" });
  }
  if (input.operation === "auto_distribute") {
    return applyTeamCompositionMutation(access, actorClerkId, { ...input, operation: "auto_distribute" });
  }
  if (!isAttendanceTeamOperation(input.operation)) return privateJson({ error: "Cette opération d’équipe n’est pas reconnue." }, 400);
  const payload: Record<string, string | null> = {};
  if (input.teamName !== undefined) {
    payload.name = input.teamName;
    if (input.structureKey !== undefined) payload.structureKey = input.structureKey;
  } else if (input.leaderEntryId !== undefined) {
    payload.leaderEntryId = input.leaderEntryId;
  }
  const teamMutation = await mutateActionAttendanceTeam(access.supabase, {
    actionId: access.action.id,
    actorClerkId,
    requestId: input.requestId,
    operation: input.operation,
    teamId: input.teamId,
    entryId: input.entryId,
    targetTeamId: input.targetTeamId,
    expectedRevisions: input.expectedRevisions,
    payload,
  });
  return privateRegistryJson(access.supabase, access.action.id, { teamMutation });
}

async function applyEntryMutation(access: AuthorizedAction, actorClerkId: string, input: MutationInput) {
  if (!isAttendanceRegistryOperation(input.operation)) return privateJson({ error: "Cette opération du registre n’est pas reconnue." }, 400);
  const payload: Record<string, string | null> = {};
  if (input.displayLabel !== undefined) payload.display_label = input.displayLabel;
  if (input.attendanceStatus) payload.attendance_status = input.attendanceStatus;
  if (input.demographicCategory) payload.demographic_category = input.demographicCategory;
  const entry = await mutateActionAttendanceEntry(access.supabase, {
    actionId: access.action.id,
    actorClerkId,
    requestId: input.requestId,
    operation: input.operation,
    entryId: input.entryId,
    expectedRevision: input.expectedRevision,
    payload,
  });
  return privateRegistryJson(access.supabase, access.action.id, { entry });
}

export async function applyAuthorizedMutation(access: AuthorizedAction, actorClerkId: string, input: MutationInput) {
  const teamStructureResponse = await applyTeamStructureMutation(access, actorClerkId, input);
  if (teamStructureResponse) return teamStructureResponse;
  const requiresOperationalRole = input.operation === "mark" || input.operation === "field_roles_set"
    || (input.operation === "add" && input.attendanceStatus === "present");
  if (requiresOperationalRole && !access.canManage) {
    return privateJson({ error: "Cette opération nécessite une responsabilité opérationnelle sur l’action." }, 403);
  }
  const organizerResponse = await applyOrganizerMutation(access, actorClerkId, input);
  if (organizerResponse) return organizerResponse;
  const fieldRolesResponse = await applyFieldRolesMutation(access, actorClerkId, input);
  if (fieldRolesResponse) return fieldRolesResponse;
  const demographicResponse = await applyDemographicBatchMutation(access, actorClerkId, input);
  if (demographicResponse) return demographicResponse;
  return isAttendanceTeamOperation(input.operation)
    ? applyTeamMutation(access, actorClerkId, input)
    : applyEntryMutation(access, actorClerkId, input);
}
