import { clerkClient } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";
import { z } from "zod";
import { canManageAction } from "@/lib/actions/permissions";
import { loadActionById } from "@/lib/actions/store";
import { loadActionOrganizerRowsForAction, syncActionOrganizers } from "@/lib/actions/participation/organizers";
import { loadActionRegistrationProjectionForAction } from "@/lib/actions/participation/registration-records";
import { normalizeActionFieldRoleCodes } from "@/lib/actions/field-roles";
import { assignActionAttendanceStructure, createActionAttendanceTeamForStructure, isAttendanceRegistryOperation, isAttendanceTeamOperation, listActionAttendanceEntries, listActionAttendanceTeams, mutateActionAttendanceDemographicBatch, mutateActionAttendanceEntry, mutateActionAttendanceTeam, mutateActionAttendanceTeamBatch, mutateActionAttendanceTeamComposition, setActionAttendanceTeamLeader, setActionAttendanceEntryForecastCoorganizer } from "@/lib/actions/participation/attendance-registry";
import { deriveAttendanceDemographicSummary } from "@/lib/actions/participation/attendance-demographics";
import { normalizeActionOrganizationalRelations } from "@/lib/actions/preparation-contract";
import { requireActionRequestAccess } from "@/lib/auth/action-request-access";
import { getCurrentUserIdentity } from "@/lib/authz";
import { unauthorizedJsonResponse } from "@/lib/http/auth-responses";
import { handleApiError } from "@/lib/http/api-errors";
import { getSupabaseServerClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
// Justification force-dynamic: the authenticated action registry reflects current private attendance state.
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ actionId: string }> };
const mutationSchema = z.object({
  requestId: z.string().uuid(),
  operation: z.enum(["add", "rename", "delete", "link", "mark", "category_set", "category_set_many", "assign_structure", "team_create", "team_rename", "team_delete", "member_assign", "member_assign_many", "leader_set", "member_add", "auto_distribute", "field_roles_set", "organizer_set"]),
  entryId: z.string().uuid().nullable().optional(),
  expectedRevision: z.number().int().positive().nullable().optional(),
  displayLabel: z.string().max(320).optional(),
  clerkUserId: z.string().trim().min(1).max(255).optional(),
  attendanceStatus: z.enum(["unknown", "present", "absent"]).optional(),
  demographicCategory: z.enum(["child", "adult", "retired"]).optional(),
  categoryAssignments: z.array(z.object({ entryId: z.string().uuid(), expectedRevision: z.number().int().positive(), category: z.enum(["child", "adult", "retired"]) })).max(500).optional(),
  teamId: z.string().uuid().optional(),
  targetTeamId: z.string().uuid().nullable().optional(),
  expectedRevisions: z.array(z.object({ teamId: z.string().uuid(), revision: z.number().int().positive() })).max(1000).optional(),
  teamName: z.string().max(160).optional(),
  teamCount: z.number().int().min(0).max(10000).optional(),
  expectedTeamCount: z.number().int().min(0).max(10000).optional(),
  leaderEntryId: z.string().uuid().nullable().optional(),
  isLeader: z.boolean().optional(),
  isOrganizer: z.boolean().optional(),
  structureKey: z.string().uuid().nullable().optional(),
  sourceStructureKey: z.string().uuid().nullable().optional(),
  assignments: z.array(z.object({ entryId: z.string().uuid(), targetTeamId: z.string().uuid().nullable() })).max(500).optional(),
  roleCodes: z.array(z.string().trim().min(1)).max(12).optional(),
});

function privateJson(body: unknown, status = 200) {
  // Justification no-store: attendance entries and account links are private, mutable action data.
  return NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });
}

async function authorizeAction(actionId: string, userId: string) {
  const supabase = getSupabaseServerClient(true);
  const [action, identity, organizerRows] = await Promise.all([
    loadActionById(supabase, actionId),
    getCurrentUserIdentity({ userId }),
    loadActionOrganizerRowsForAction(supabase, actionId),
  ]);
  if (!action) return { ok: false as const, status: 404 as const };
  const allowed = canManageAction(
    { userId, role: identity?.role ?? null, activeRole: identity?.activeRole ?? null },
    { createdByClerkId: action.created_by_clerk_id, actionPhase: action.action_phase, status: action.status },
    organizerRows.map((row) => row.organizer_clerk_id),
  );
  return allowed ? { ok: true as const, supabase, action, identity } : { ok: false as const, status: 403 as const };
}

function mutationStatus(error: unknown): number {
  const value = error as { code?: string };
  if (value.code === "40001" || value.code === "23505") return 409;
  if (value.code === "P0001") return 409;
  if (value.code === "22023") return 400;
  if (value.code === "P0002") return 404;
  return 500;
}

export async function GET(request: Request, context: Context) {
  const auth = await requireActionRequestAccess(request);
  if (!auth.ok) return unauthorizedJsonResponse();
  try {
    const { actionId } = await context.params;
    const access = await authorizeAction(actionId.trim(), auth.userId);
    if (!access.ok) return privateJson({ error: access.status === 404 ? "Action introuvable." : "Accès refusé." }, access.status);
    const [storedEntries, teams, registrations] = await Promise.all([
      listActionAttendanceEntries(access.supabase, access.action.id),
      listActionAttendanceTeams(access.supabase, access.action.id),
      loadActionRegistrationProjectionForAction(access.supabase, access.action.id),
    ]);
    const [fieldRoles, organizerRows] = await Promise.all([
      access.supabase.from("action_field_role_assignments")
        .select("attendance_entry_id,user_id,role_code")
        .eq("action_id", access.action.id).eq("assignment_status", "active"),
      loadActionOrganizerRowsForAction(access.supabase, access.action.id),
    ]);
    if (fieldRoles.error) throw fieldRoles.error;
    const rolesByEntry = new Map<string, Set<string>>();
    const rolesByUser = new Map<string, Set<string>>();
    for (const assignment of fieldRoles.data ?? []) {
      if (assignment.role_code === "group_lead" || assignment.role_code === "organizer_primary") continue;
      if (assignment.attendance_entry_id) {
        if (assignment.role_code === "coorganizer"
          && storedEntries.find(({ id }) => id === assignment.attendance_entry_id)?.clerk_user_id) continue;
        const codes = rolesByEntry.get(assignment.attendance_entry_id) ?? new Set<string>();
        codes.add(assignment.role_code); rolesByEntry.set(assignment.attendance_entry_id, codes);
      }
      if (assignment.role_code !== "coorganizer" && assignment.user_id && !assignment.attendance_entry_id) {
        const codes = rolesByUser.get(assignment.user_id) ?? new Set<string>();
        codes.add(assignment.role_code); rolesByUser.set(assignment.user_id, codes);
      }
    }
    const organizerRolesByUser = new Map(organizerRows.map((row) => [row.organizer_clerk_id, "coorganizer"] as const));
    const teamsByEntry = new Set(teams.flatMap((team) => team.leader_entry_ids ?? []));
    const roleEntries = storedEntries.map((entry) => {
      const codes = new Set(rolesByEntry.get(entry.id) ?? []);
      if (entry.clerk_user_id) for (const code of rolesByUser.get(entry.clerk_user_id) ?? []) codes.add(code);
      if (teamsByEntry.has(entry.id)) codes.add("group_lead");
      const organizerRole = entry.clerk_user_id ? organizerRolesByUser.get(entry.clerk_user_id) : undefined;
      if (organizerRole) codes.add(organizerRole);
      return { ...entry, field_role_codes: [...codes] };
    });
    const preferenceUserIds = [...new Set(storedEntries
      .filter((entry) => entry.demographic_category_source === "account_preference" && entry.clerk_user_id)
      .map((entry) => entry.clerk_user_id!))];
    let entries = roleEntries;
    if (preferenceUserIds.length) {
      const consentResult = await access.supabase.from("action_attendance_demographic_share_consents")
        .select("user_id").eq("action_id", access.action.id).in("user_id", preferenceUserIds)
        .not("consented_at", "is", null).is("revoked_at", null);
      if (consentResult.error) throw consentResult.error;
      const consentedUserIds = new Set((consentResult.data ?? []).map((row) => row.user_id));
      entries = roleEntries.map((entry) => entry.demographic_category_source === "account_preference"
        && entry.clerk_user_id && !consentedUserIds.has(entry.clerk_user_id)
        ? { ...entry, demographic_category: null, demographic_category_source: null }
        : entry);
    }
    const relations = normalizeActionOrganizationalRelations(access.action.preparation_data?.organizationalRelations);
    const structures = access.action.organizer_type === "spontaneous"
      ? [{ structureKey: "00000000-0000-4000-8000-000000000002", name: "À titre individuel", organizerType: null, organizerId: null, expectedParticipants: access.action.volunteers_count ?? 0, isPrimary: false, isIndependent: true }]
      : [
      { structureKey: "00000000-0000-4000-8000-000000000001", name: access.action.organizer_name ?? "Structure principale", organizerType: access.action.organizer_type ?? null, organizerId: access.action.organizer_id ?? null, expectedParticipants: relations?.primaryExpectedParticipants ?? 0, isPrimary: true, isIndependent: false },
      ...(relations?.coorganizers ?? []).map((structure) => ({ structureKey: structure.structureKey, name: structure.name, organizerType: structure.organizerType, organizerId: structure.organizerId, expectedParticipants: structure.expectedParticipants, isPrimary: false, isIndependent: false })),
      { structureKey: "00000000-0000-4000-8000-000000000002", name: "À titre individuel", organizerType: null, organizerId: null, expectedParticipants: relations?.independentExpectedParticipants ?? 0, isPrimary: false, isIndependent: true },
    ];
    return privateJson({
      actionId: access.action.id,
      entries,
      demographics: deriveAttendanceDemographicSummary(entries),
      teams,
      structures,
      registrations,
      declared: {
        total: access.action.volunteers_count ?? null,
        adults: access.action.adult_count ?? null,
        retired: access.action.retired_count ?? null,
        children: access.action.children_count ?? null,
      },
      canMarkPresent: Boolean(access.action.event_start_at && Date.now() >= Date.parse(access.action.event_start_at)),
    });
  } catch {
    return handleApiError(new Error("Private attendance registry read failed."), "GET /api/actions/[actionId]/attendance-registry");
  }
}

export async function POST(request: Request, context: Context) {
  const auth = await requireActionRequestAccess(request);
  if (!auth.ok) return unauthorizedJsonResponse();
  const parsed = mutationSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return privateJson({ error: "Paramètres invalides.", details: parsed.error.flatten().fieldErrors }, 400);
  const input = parsed.data;
  const teamOperation = isAttendanceTeamOperation(input.operation);
  if (!teamOperation && ((input.operation === "add" && !input.displayLabel) || (["rename", "link", "delete", "mark", "category_set", "assign_structure"].includes(input.operation) && (!input.entryId || !input.expectedRevision)))) {
    return privateJson({ error: "Les paramètres de cette opération sont incomplets." }, 400);
  }
  if (teamOperation && ((input.operation === "team_create" && !input.teamName)
    || (["team_rename", "team_delete", "leader_set"].includes(input.operation) && !input.teamId)
    || (input.operation === "leader_set" && (!input.entryId || input.isLeader === undefined))
    || (input.operation === "team_rename" && !input.teamName)
    || (input.operation === "member_assign" && (!input.entryId || input.targetTeamId === undefined))
    || (input.operation === "member_assign_many" && !input.assignments?.length)
    || (input.operation === "member_add" && (!input.displayLabel || !input.structureKey))
    || (input.operation === "auto_distribute" && input.teamCount === undefined))) {
    return privateJson({ error: "Les paramètres de cette opération d’équipe sont incomplets." }, 400);
  }
  if (input.operation === "rename" && !input.displayLabel) return privateJson({ error: "Le libellé est requis." }, 400);
  if (input.operation === "link" && !input.clerkUserId) return privateJson({ error: "Le compte Clerk est requis." }, 400);
  if (input.operation === "mark" && !input.attendanceStatus) return privateJson({ error: "Le pointage est requis." }, 400);
  if (input.operation === "category_set" && !input.demographicCategory) return privateJson({ error: "La catégorie démographique est requise." }, 400);
  if (input.operation === "category_set_many" && !input.categoryAssignments?.length) return privateJson({ error: "Sélectionnez des personnes et une catégorie." }, 400);
  if (input.operation === "field_roles_set" && (!input.entryId || !input.expectedRevision || !input.roleCodes)) return privateJson({ error: "Les responsabilités et la personne sont requises." }, 400);
  if (input.operation === "organizer_set" && (!input.entryId || !input.expectedRevision || input.isOrganizer === undefined)) return privateJson({ error: "La responsabilité de coorganisation et la personne sont requises." }, 400);
  if (input.operation === "add" && input.attendanceStatus === "absent") return privateJson({ error: "Une entrée commence sans présence observée." }, 400);
  try {
    const { actionId } = await context.params;
    const access = await authorizeAction(actionId.trim(), auth.userId);
    if (!access.ok) return privateJson({ error: access.status === 404 ? "Action introuvable." : "Accès refusé." }, access.status);
    if (input.operation === "organizer_set") {
      const entries = await listActionAttendanceEntries(access.supabase, access.action.id);
      const entry = entries.find(({ id }) => id === input.entryId);
      if (!entry || entry.revision !== input.expectedRevision) return privateJson({ error: "Cette entrée a changé. Rechargez le registre." }, 409);
      if (!entry.clerk_user_id) {
        const roleMutation = await setActionAttendanceEntryForecastCoorganizer(access.supabase, {
          actionId: access.action.id,
          actorClerkId: auth.userId,
          requestId: input.requestId,
          entryId: entry.id,
          isOrganizer: input.isOrganizer!,
          expectedRevision: entry.revision,
        });
        return privateJson({ roleMutation });
      }
      const currentRows = await loadActionOrganizerRowsForAction(access.supabase, access.action.id);
      const organizerIds = new Set(currentRows.map(({ organizer_clerk_id }) => organizer_clerk_id));
      if (input.isOrganizer) organizerIds.add(entry.clerk_user_id);
      else organizerIds.delete(entry.clerk_user_id);
      const actor = access.identity;
      const result = await syncActionOrganizers({
        supabase: access.supabase,
        actionId: access.action.id,
        creator: {
          userId: auth.userId,
          displayName: actor?.displayName?.trim() || auth.userId,
          handle: actor?.handle ?? null,
          username: actor?.username ?? null,
          email: actor?.email ?? null,
        },
        organizerAccounts: [...organizerIds],
      });
      if (result.unresolvedTokens.length) return privateJson({ error: "Le compte participant n’a pas pu être vérifié." }, 409);
      return privateJson({ organizerMutation: { actionId: access.action.id, organizerIds: result.organizers.map(({ userId }) => userId) } });
    }
    if (input.operation === "field_roles_set") {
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
        p_actor_clerk_id: auth.userId,
        p_request_id: input.requestId,
      });
      if (result.error) throw Object.assign(new Error(result.error.message), { code: result.error.code });
      return privateJson({ fieldRoleMutation: result.data });
    }
    const clerkUserId = input.clerkUserId?.trim();
    if (input.operation === "category_set_many") {
      const assignments = input.categoryAssignments;
      if (!assignments?.length) return privateJson({ error: "Sélectionnez des personnes et une catégorie." }, 400);
      const demographicMutation = await mutateActionAttendanceDemographicBatch(access.supabase, {
        actionId: access.action.id,
        actorClerkId: auth.userId,
        requestId: input.requestId,
        assignments,
      });
      return privateJson({ demographicMutation });
    }
    if (input.operation === "assign_structure") {
      const entryId = input.entryId;
      const expectedRevision = input.expectedRevision;
      if (input.structureKey === undefined || !entryId || expectedRevision == null) return privateJson({ error: "La structure et l’entrée de destination sont requises." }, 400);
      const entry = await assignActionAttendanceStructure(access.supabase, {
        actionId: access.action.id,
        actorClerkId: auth.userId,
        requestId: input.requestId,
        entryId,
        expectedRevision,
        structureKey: input.structureKey,
      });
      return privateJson({ entry });
    }
    if (((input.operation === "add" || input.operation === "member_add") && clerkUserId) || input.operation === "link") {
      if (!clerkUserId?.startsWith("user_")) return privateJson({ error: "Le compte Clerk est invalide." }, 400);
      try {
        await (await clerkClient()).users.getUser(clerkUserId);
      } catch {
        return privateJson({ error: "Le compte Clerk n’existe pas." }, 400);
      }
    }
    const payload: Record<string, string | null> = {};
    if (input.displayLabel !== undefined) payload.display_label = input.displayLabel;
    if (clerkUserId) payload.clerk_user_id = clerkUserId;
    if (input.attendanceStatus) payload.attendance_status = input.attendanceStatus;
    if (input.demographicCategory) payload.demographic_category = input.demographicCategory;
    if (isAttendanceTeamOperation(input.operation)) {
      if (input.operation === "leader_set") {
        const team = (await listActionAttendanceTeams(access.supabase, access.action.id)).find(({ id }) => id === input.teamId);
        const expectedRevision = input.expectedRevisions?.find(({ teamId }) => teamId === input.teamId)?.revision;
        if (!team || expectedRevision === undefined) return privateJson({ error: "L’équipe ou sa révision est introuvable." }, 409);
        const teamMutation = await setActionAttendanceTeamLeader(access.supabase, {
          actionId: access.action.id,
          actorClerkId: auth.userId,
          requestId: input.requestId,
          teamId: team.id,
          entryId: input.entryId!,
          isLeader: input.isLeader!,
          expectedRevision,
        });
        return privateJson({ teamMutation });
      }
      if (input.operation === "member_assign_many") {
        const assignments = input.assignments;
        if (!assignments?.length) return privateJson({ error: "Sélectionnez au moins un membre." }, 400);
        const teamMutation = await mutateActionAttendanceTeamBatch(access.supabase, {
          actionId: access.action.id,
          actorClerkId: auth.userId,
          requestId: input.requestId,
          expectedRevisions: input.expectedRevisions,
          assignments,
        });
        return privateJson({ teamMutation });
      }
      if (input.operation === "team_create") {
        const teamMutation = await createActionAttendanceTeamForStructure(access.supabase, {
          actionId: access.action.id,
          actorClerkId: auth.userId,
          requestId: input.requestId,
          name: input.teamName!,
          structureKey: input.structureKey ?? null,
        });
        return privateJson({ teamMutation });
      }
      if (input.operation === "member_add" || input.operation === "auto_distribute") {
        const teamMutation = await mutateActionAttendanceTeamComposition(access.supabase, {
          actionId: access.action.id,
          actorClerkId: auth.userId,
          requestId: input.requestId,
          operation: input.operation,
          teamId: input.teamId,
          expectedRevisions: input.expectedRevisions,
          payload: input.operation === "member_add"
            ? { displayLabel: input.displayLabel!, structureKey: input.structureKey!, clerkUserId: clerkUserId ?? null, ...(input.demographicCategory ? { demographicCategory: input.demographicCategory } : {}) }
            : { teamCount: String(input.teamCount) },
        });
        return privateJson({ teamMutation });
      }
      const teamMutation = await mutateActionAttendanceTeam(access.supabase, {
        actionId: access.action.id,
        actorClerkId: auth.userId,
        requestId: input.requestId,
        operation: input.operation,
        teamId: input.teamId,
        entryId: input.entryId,
        targetTeamId: input.targetTeamId,
        expectedRevisions: input.expectedRevisions,
        payload: input.teamName !== undefined ? { name: input.teamName, ...(input.structureKey !== undefined ? { structureKey: input.structureKey } : {}) }
          : input.operation === "member_add" ? { displayLabel: input.displayLabel!, structureKey: input.structureKey! }
            : input.operation === "auto_distribute" ? { structureKey: input.structureKey!, teamCount: String(input.teamCount) }
              : input.leaderEntryId !== undefined ? { leaderEntryId: input.leaderEntryId } : {},
      });
      return privateJson({ teamMutation });
    }
    if (!isAttendanceRegistryOperation(input.operation)) return privateJson({ error: "Cette opération du registre n’est pas reconnue." }, 400);
    const entry = await mutateActionAttendanceEntry(access.supabase, {
      actionId: access.action.id,
      actorClerkId: auth.userId,
      requestId: input.requestId,
      operation: input.operation,
      entryId: input.entryId,
      expectedRevision: input.expectedRevision,
      payload,
    });
    let organizerMutation: { actionId: string; organizerIds: string[] } | undefined;
    if (input.operation === "link" && entry.clerk_user_id) {
      const forecastRole = await access.supabase.from("action_field_role_assignments")
        .select("id").eq("action_id", access.action.id).eq("attendance_entry_id", entry.id)
        .eq("role_code", "coorganizer").eq("assignment_status", "active").maybeSingle();
      if (forecastRole.error) throw forecastRole.error;
      if (forecastRole.data) {
        const currentRows = await loadActionOrganizerRowsForAction(access.supabase, access.action.id);
        const organizerIds = new Set(currentRows.map(({ organizer_clerk_id }) => organizer_clerk_id));
        organizerIds.add(entry.clerk_user_id);
        const actor = access.identity;
        const synchronized = await syncActionOrganizers({
          supabase: access.supabase,
          actionId: access.action.id,
          creator: {
            userId: auth.userId,
            displayName: actor?.displayName?.trim() || auth.userId,
            handle: actor?.handle ?? null,
            username: actor?.username ?? null,
            email: actor?.email ?? null,
          },
          organizerAccounts: [...organizerIds],
        });
        if (synchronized.unresolvedTokens.length) throw new Error("Linked coorganizer account could not be verified.");
        organizerMutation = { actionId: access.action.id, organizerIds: synchronized.organizers.map(({ userId }) => userId) };
      }
    }
    return privateJson({ entry, ...(organizerMutation ? { organizerMutation } : {}) });
  } catch (error) {
    const value = error as { code?: string };
    const status = mutationStatus(error);
    if (status !== 500) return privateJson({ error: value.code === "23505" ? "Une équipe porte déjà ce nom dans cette action." : status === 409 ? "Cette entrée a changé. Rechargez le registre." : "La mutation du registre n’est pas applicable." }, status);
    return handleApiError(new Error("Private attendance registry mutation failed."), "POST /api/actions/[actionId]/attendance-registry");
  }
}
