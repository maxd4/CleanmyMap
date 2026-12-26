import { normalizeActionOrganizationalRelations } from "@/lib/actions/preparation-contract";
import { loadActionById } from "@/lib/actions/store";
import { loadActionOrganizerRowsForAction } from "@/lib/actions/participation/organizers";
import { listActionAttendanceEntries, listActionAttendanceTeams } from "@/lib/actions/participation/attendance-registry";

type AttendanceEntry = Awaited<ReturnType<typeof listActionAttendanceEntries>>[number];
type AttendanceTeam = Awaited<ReturnType<typeof listActionAttendanceTeams>>[number];
type OrganizerRow = Awaited<ReturnType<typeof loadActionOrganizerRowsForAction>>[number];
type FieldRoleAssignment = { attendance_entry_id: string | null; user_id: string | null; role_code: string };
type AttendanceAction = NonNullable<Awaited<ReturnType<typeof loadActionById>>>;
type OrganizationalRelations = ReturnType<typeof normalizeActionOrganizationalRelations>;

export function buildAttendanceRoleEntries(
  storedEntries: AttendanceEntry[],
  teams: AttendanceTeam[],
  assignments: FieldRoleAssignment[],
  organizerRows: OrganizerRow[],
) {
  const rolesByEntry = new Map<string, Set<string>>();
  const rolesByUser = new Map<string, Set<string>>();
  for (const assignment of assignments) {
    if (assignment.role_code === "group_lead" || assignment.role_code === "organizer_primary") continue;
    if (assignment.attendance_entry_id) {
      const linkedEntry = storedEntries.find(({ id }) => id === assignment.attendance_entry_id);
      if (assignment.role_code === "coorganizer" && linkedEntry?.clerk_user_id) continue;
      const codes = rolesByEntry.get(assignment.attendance_entry_id) ?? new Set<string>();
      codes.add(assignment.role_code);
      rolesByEntry.set(assignment.attendance_entry_id, codes);
    }
    if (assignment.role_code !== "coorganizer" && assignment.user_id && !assignment.attendance_entry_id) {
      const codes = rolesByUser.get(assignment.user_id) ?? new Set<string>();
      codes.add(assignment.role_code);
      rolesByUser.set(assignment.user_id, codes);
    }
  }
  const organizerRolesByUser = new Map(organizerRows.map((row) => [row.organizer_clerk_id, "coorganizer"] as const));
  const teamsByEntry = new Set(teams.flatMap((team) => team.leader_entry_ids ?? []));
  return storedEntries.map((entry) => {
    const codes = new Set(rolesByEntry.get(entry.id) ?? []);
    if (entry.clerk_user_id) for (const code of rolesByUser.get(entry.clerk_user_id) ?? []) codes.add(code);
    if (teamsByEntry.has(entry.id)) codes.add("group_lead");
    const organizerRole = entry.clerk_user_id ? organizerRolesByUser.get(entry.clerk_user_id) : undefined;
    if (organizerRole) codes.add(organizerRole);
    return { ...entry, field_role_codes: [...codes] };
  });
}

export function buildAttendanceStructures(action: AttendanceAction, relations: OrganizationalRelations) {
  const individual = {
    structureKey: "00000000-0000-4000-8000-000000000002",
    name: "À titre individuel",
    organizerType: null,
    organizerId: null,
    expectedParticipants: action.organizer_type === "spontaneous"
      ? action.volunteers_count ?? 0
      : relations?.independentExpectedParticipants ?? 0,
    isPrimary: false,
    isIndependent: true,
  };
  if (action.organizer_type === "spontaneous") return [individual];
  return [
    {
      structureKey: "00000000-0000-4000-8000-000000000001",
      name: action.organizer_name ?? "Structure principale",
      organizerType: action.organizer_type ?? null,
      organizerId: action.organizer_id ?? null,
      expectedParticipants: relations?.primaryExpectedParticipants ?? 0,
      isPrimary: true,
      isIndependent: false,
    },
    ...(relations?.coorganizers ?? []).map((structure) => ({
      structureKey: structure.structureKey,
      name: structure.name,
      organizerType: structure.organizerType,
      organizerId: structure.organizerId,
      expectedParticipants: structure.expectedParticipants,
      isPrimary: false,
      isIndependent: false,
    })),
    individual,
  ];
}
