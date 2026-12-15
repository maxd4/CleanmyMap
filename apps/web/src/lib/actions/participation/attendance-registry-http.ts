import type { ActionAttendanceEntryRow, ActionAttendanceTeamSnapshot } from "@/types/database";
import type { ActionRegistrationProjectionRecord } from "./registration-records";
import type { AttendanceDemographicCategory, AttendanceDemographicSummary } from "./attendance-demographics";

export type AttendanceRegistrySnapshot = {
  actionId: string;
  entries: ActionAttendanceEntryRow[];
  teams: ActionAttendanceTeamSnapshot[];
  structures: ActionAttendanceStructureSnapshot[];
  registrations: ActionRegistrationProjectionRecord[];
  demographics: AttendanceDemographicSummary;
  declared: {
    total: number | null;
    adults: number | null;
    retired: number | null;
    children: number | null;
  };
  canMarkPresent: boolean;
};

export type ActionAttendanceStructureSnapshot = {
  structureKey: string;
  name: string;
  organizerType: string | null;
  organizerId: string | null;
  expectedParticipants: number;
  isPrimary: boolean;
  isIndependent: boolean;
  isCollectionContributor?: boolean;
};

export type AttendanceRegistryMutationRequest = {
  requestId: string;
  operation: "add" | "rename" | "delete" | "link" | "mark" | "category_set" | "category_set_many" | "assign_structure" | "team_create" | "team_rename" | "team_delete" | "team_structure_set" | "member_assign" | "leader_set" | "member_assign_many" | "member_add" | "auto_distribute" | "field_roles_set" | "organizer_set";
  entryId?: string;
  expectedRevision?: number;
  displayLabel?: string;
  clerkUserId?: string;
  attendanceStatus?: "unknown" | "present" | "absent";
  demographicCategory?: AttendanceDemographicCategory;
  categoryAssignments?: Array<{ entryId: string; expectedRevision: number; category: AttendanceDemographicCategory }>;
  teamId?: string;
  targetTeamId?: string | null;
  expectedRevisions?: Array<{ teamId: string; revision: number }>;
  teamName?: string;
  teamCount?: number;
  leaderEntryId?: string | null;
  isLeader?: boolean;
  structureKey?: string | null;
  sourceStructureKey?: string | null;
  assignments?: Array<{ entryId: string; targetTeamId: string | null }>;
  roleCodes?: string[];
  isOrganizer?: boolean;
};

export class AttendanceRegistryHttpError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = "AttendanceRegistryHttpError";
  }
}

async function readResponse<T>(response: Response): Promise<T> {
  const body = await response.json().catch(() => null) as { error?: string } | T | null;
  if (!response.ok) {
    const message = body && typeof body === "object" && "error" in body && typeof body.error === "string"
      ? body.error
      : "Le registre de présence n’a pas pu être mis à jour.";
    throw new AttendanceRegistryHttpError(message, response.status);
  }
  if (!body) throw new AttendanceRegistryHttpError("La réponse du registre est incomplète.", 500);
  return body as T;
}

export function fetchAttendanceRegistry(actionId: string): Promise<AttendanceRegistrySnapshot> {
  return fetch(`/api/actions/${encodeURIComponent(actionId)}/attendance-registry`, { cache: "no-store" })
    .then((response) => readResponse<AttendanceRegistrySnapshot>(response));
}

export function mutateAttendanceRegistry(
  actionId: string,
  mutation: AttendanceRegistryMutationRequest,
): Promise<{ entry?: ActionAttendanceEntryRow; teamMutation?: Record<string, unknown>; demographicMutation?: Record<string, unknown> }> {
  return fetch(`/api/actions/${encodeURIComponent(actionId)}/attendance-registry`, {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(mutation),
  }).then((response) => readResponse<{ entry?: ActionAttendanceEntryRow; teamMutation?: Record<string, unknown>; demographicMutation?: Record<string, unknown> }>(response));
}
