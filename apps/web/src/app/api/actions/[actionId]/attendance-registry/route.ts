import { applyAuthorizedMutation, validateMutationInput } from "./route.mutations";
import { buildAttendanceRoleEntries, buildAttendanceStructures } from "./route.projection";
import { privateJson } from "./route.shared";
import { z } from "zod";
import { canManageAction, canManageActionFormEditors } from "@/lib/actions/permissions";
import { loadActionById } from "@/lib/actions/store";
import { loadActionOrganizerRowsForAction } from "@/lib/actions/participation/organizers";
import { loadActionRegistrationProjectionForAction } from "@/lib/actions/participation/registration-records";
import { listActionAttendanceEntries, listActionAttendanceTeams } from "@/lib/actions/participation/attendance-registry";
import { projectAttendanceAccountDemographics } from "@/lib/actions/participation/attendance-demographic-projection";
import { deriveAttendanceDemographicSummary } from "@/lib/actions/participation/attendance-demographics";
import { normalizeActionOrganizationalRelations } from "@/lib/actions/preparation-contract";
import { collectionOrganizerIds, collectionStructureOptions } from "@/lib/actions/participation/collection-structures";
import { resolveCollectionDirectoryIdentities } from "@/lib/actions/participation/collection-directory.server";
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
  operation: z.enum(["add", "rename", "delete", "link", "mark", "category_set", "category_set_many", "assign_structure", "team_create", "team_rename", "team_delete", "team_structure_set", "member_assign", "member_assign_many", "leader_set", "member_add", "auto_distribute", "field_roles_set", "organizer_set"]),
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
export type MutationInput = z.infer<typeof mutationSchema>;

async function authorizeAction(actionId: string, userId: string) {
  const supabase = getSupabaseServerClient(true);
  const [action, identity, organizerRows] = await Promise.all([
    loadActionById(supabase, actionId),
    getCurrentUserIdentity({ userId }),
    loadActionOrganizerRowsForAction(supabase, actionId),
  ]);
  if (!action) return { ok: false as const, status: 404 as const };
  const permissionIdentity = { userId, role: identity?.role ?? null, activeRole: identity?.activeRole ?? null };
  const permissionTarget = { createdByClerkId: action.created_by_clerk_id, actionPhase: action.action_phase, status: action.status };
  const organizerIds = organizerRows.map((row) => row.organizer_clerk_id);
  const canManage = canManageAction(permissionIdentity, permissionTarget, organizerIds);
  const canManagePreparation = canManageActionFormEditors(permissionIdentity, permissionTarget, organizerIds);
  return canManagePreparation
    ? { ok: true as const, supabase, action, identity, canManage }
    : { ok: false as const, status: 403 as const };
}
export type AuthorizedAction = Extract<Awaited<ReturnType<typeof authorizeAction>>, { ok: true }>;

function mutationStatus(error: unknown): number {
  const value = error as { code?: string };
  if ((value.code === "PT409" || value.code === "40001") || value.code === "23505") return 409;
  if (value.code === "P0001") return 409;
  if (value.code === "22023") return 400;
  if (value.code === "P0002") return 404;
  if (value.code === "42501") return 403;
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
    const roleEntries = buildAttendanceRoleEntries(storedEntries, teams, fieldRoles.data ?? [], organizerRows);
    const relations = normalizeActionOrganizationalRelations(access.action.preparation_data?.organizationalRelations);
    const structures = buildAttendanceStructures(access.action, relations);
    const selected = new Set(relations?.collectionContributorKeys ?? []);
    const identities = await resolveCollectionDirectoryIdentities(collectionOrganizerIds(access.action.organizer_id, relations));
    const directoryStructures = collectionStructureOptions(access.action.organizer_name, access.action.organizer_type === "spontaneous", relations, { primaryOrganizerId: access.action.organizer_id, resolvedDirectoryEntryIdsByOrganizerId: identities })
      .filter(({ key }) => !structures.some((structure) => structure.structureKey === key))
      .map(({ key, name }) => ({ structureKey: key, name, organizerType: null, organizerId: null, expectedParticipants: 0, isPrimary: false, isIndependent: false }));
    const projection = await projectAttendanceAccountDemographics(access.supabase, access.action.id, {
      actionId: access.action.id,
      entries: roleEntries,
      teams,
      structures: [...structures, ...directoryStructures].map((structure) => ({ ...structure, isCollectionContributor: selected.has(structure.structureKey) })),
      registrations,
      declared: {
        total: access.action.volunteers_count ?? null,
        adults: access.action.adult_count ?? null,
        retired: access.action.retired_count ?? null,
        children: access.action.children_count ?? null,
      },
      canMarkPresent: Boolean(access.action.event_start_at && Date.now() >= Date.parse(access.action.event_start_at)),
    });
    return privateJson({ ...projection, demographics: deriveAttendanceDemographicSummary(projection.entries) });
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
  const validationResponse = validateMutationInput(input);
  if (validationResponse) return validationResponse;
  try {
    const { actionId } = await context.params;
    const access = await authorizeAction(actionId.trim(), auth.userId);
    if (!access.ok) return privateJson({ error: access.status === 404 ? "Action introuvable." : "Accès refusé." }, access.status);
    const response = await applyAuthorizedMutation(access, auth.userId, input);
    return response;
  } catch (error) {
    const value = error as { code?: string };
    const status = mutationStatus(error);
    if (status !== 500) return privateJson({ error: value.code === "23505" ? "Une équipe porte déjà ce nom dans cette action." : status === 409 ? "Cette entrée a changé. Rechargez le registre." : "La mutation du registre n’est pas applicable." }, status);
    return handleApiError(new Error("Private attendance registry mutation failed."), "POST /api/actions/[actionId]/attendance-registry");
  }
}
