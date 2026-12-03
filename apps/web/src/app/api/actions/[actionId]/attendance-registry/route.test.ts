import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  access: vi.fn(),
  loadAction: vi.fn(),
  identity: vi.fn(),
  organizers: vi.fn(),
  canManage: vi.fn(),
  client: vi.fn(),
  list: vi.fn(),
  listTeams: vi.fn(),
  mutate: vi.fn(),
  mutateTeam: vi.fn(),
  createTeam: vi.fn(),
  mutateTeamBatch: vi.fn(),
  mutateDemographicBatch: vi.fn(),
  setTeamLeader: vi.fn(),
  forecastCoorganizer: vi.fn(),
  syncOrganizers: vi.fn(),
  assignStructure: vi.fn(),
  registrations: vi.fn(),
  clerk: vi.fn(),
  roleRpc: vi.fn(),
  roleAssignments: vi.fn(),
}));

vi.mock("@/lib/auth/action-request-access", () => ({ requireActionRequestAccess: mocks.access }));
vi.mock("@/lib/actions/store", () => ({ loadActionById: mocks.loadAction }));
vi.mock("@/lib/authz", () => ({ getCurrentUserIdentity: mocks.identity }));
vi.mock("@/lib/actions/participation/organizers", () => ({ loadActionOrganizerRowsForAction: mocks.organizers }));
vi.mock("@/lib/actions/participation/organizer-sync", () => ({ syncActionOrganizers: mocks.syncOrganizers }));
vi.mock("@/lib/actions/permissions", () => ({ canManageAction: mocks.canManage }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: mocks.client }));
vi.mock("@/lib/actions/participation/attendance-registry", () => ({
  listActionAttendanceEntries: mocks.list,
  listActionAttendanceTeams: mocks.listTeams,
  createActionAttendanceTeamForStructure: mocks.createTeam,
  mutateActionAttendanceEntry: mocks.mutate,
  mutateActionAttendanceTeam: mocks.mutateTeam,
  mutateActionAttendanceTeamBatch: mocks.mutateTeamBatch,
  mutateActionAttendanceDemographicBatch: mocks.mutateDemographicBatch,
  assignActionAttendanceStructure: mocks.assignStructure,
  setActionAttendanceTeamLeader: mocks.setTeamLeader,
  setActionAttendanceEntryForecastCoorganizer: mocks.forecastCoorganizer,
  isAttendanceRegistryOperation: (operation: string) => new Set(["add", "rename", "delete", "link", "mark", "category_set"]).has(operation),
  isAttendanceTeamOperation: (operation: string) => new Set(["team_create", "team_rename", "team_delete", "member_assign", "member_assign_many", "leader_set", "member_add", "auto_distribute"]).has(operation),
}));
vi.mock("@/lib/actions/participation/registration-records", () => ({ loadActionRegistrationProjectionForAction: mocks.registrations }));
vi.mock("@clerk/nextjs/server", () => ({ clerkClient: mocks.clerk }));

import { GET, POST } from "./route";

const context = { params: Promise.resolve({ actionId: "action-1" }) };

describe("private action attendance registry routes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.access.mockResolvedValue({ ok: true, userId: "clerk-manager" });
    mocks.roleAssignments.mockReturnValue([]);
    mocks.client.mockReturnValue({ from: vi.fn((table: string) => {
      const query = { select: vi.fn(), eq: vi.fn(), order: vi.fn(), in: vi.fn(), not: vi.fn(), is: vi.fn(),
        then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => Promise.resolve({ data: table === "action_field_role_assignments" ? mocks.roleAssignments() : [], error: null }).then(resolve, reject) };
      for (const method of [query.select, query.eq, query.order, query.in, query.not, query.is]) method.mockReturnValue(query);
      return query;
    }), rpc: mocks.roleRpc });
    mocks.roleRpc.mockResolvedValue({ data: { entryId: "entry-1", revision: 2, roleCodes: ["equipment_lead"] }, error: null });
    mocks.loadAction.mockResolvedValue({ id: "action-1", created_by_clerk_id: "clerk-owner", action_phase: "pre_action", status: "approved" });
    mocks.identity.mockResolvedValue({ role: "benevole", activeRole: "benevole" });
    mocks.organizers.mockResolvedValue([{ organizer_clerk_id: "clerk-manager" }]);
    mocks.canManage.mockReturnValue(true);
    mocks.list.mockResolvedValue([]);
    mocks.listTeams.mockResolvedValue([]);
    mocks.setTeamLeader.mockResolvedValue({ actionId: "action-1", teams: [] });
    mocks.createTeam.mockResolvedValue({ alreadyProcessed: false, teams: [] });
    mocks.forecastCoorganizer.mockResolvedValue({ entryId: "entry-1", forecastOnly: true });
    mocks.syncOrganizers.mockResolvedValue({ unresolvedTokens: [], organizers: [{ userId: "user_123" }] });
    mocks.registrations.mockResolvedValue([]);
    mocks.clerk.mockResolvedValue({ users: { getUser: vi.fn().mockResolvedValue({ id: "user_123" }) } });
  });

  it("rejects anonymous reads before constructing a privileged client", async () => {
    mocks.access.mockResolvedValue({ ok: false });
    const response = await GET(new Request("https://example.test"), context);
    expect(response.status).toBe(401);
    expect(mocks.client).not.toHaveBeenCalled();
    expect(mocks.list).not.toHaveBeenCalled();
  });

  it("rejects a non-organizer before reading nominative entries", async () => {
    mocks.canManage.mockReturnValue(false);
    const response = await GET(new Request("https://example.test"), context);
    expect(response.status).toBe(403);
    expect(mocks.list).not.toHaveBeenCalled();
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("maps optimistic revision conflicts to HTTP 409", async () => {
    mocks.mutate.mockRejectedValue(Object.assign(new Error("revision_conflict"), { code: "40001" }));
    const response = await POST(new Request("https://example.test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ requestId: "b8ea39b4-30bb-44b8-a827-a59371b10031", operation: "rename", entryId: "fb144215-e3a8-4537-a0eb-895c42763ac3", expectedRevision: 2, displayLabel: "Nom" }),
    }), context);
    expect(response.status).toBe(409);
  });

  it("maps duplicate Clerk links to HTTP 409 without retrying a merge", async () => {
    mocks.mutate.mockRejectedValue(Object.assign(new Error("duplicate key"), { code: "23505" }));
    const response = await POST(new Request("https://example.test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ requestId: "b8ea39b4-30bb-44b8-a827-a59371b10031", operation: "link", entryId: "fb144215-e3a8-4537-a0eb-895c42763ac3", expectedRevision: 2, clerkUserId: "user_123" }),
    }), context);
    expect(response.status).toBe(409);
    expect(mocks.mutate).toHaveBeenCalledTimes(1);
  });

  it("returns declared counts only after organizer authorization", async () => {
    mocks.loadAction.mockResolvedValue({ id: "action-1", created_by_clerk_id: "clerk-owner", action_phase: "post_action", status: "approved", volunteers_count: 7, adult_count: 4, retired_count: 1, children_count: 2, event_start_at: "2026-10-21T09:00:00.000Z" });
    const response = await GET(new Request("https://example.test"), context);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ declared: { total: 7, adults: 4, retired: 1, children: 2 }, canMarkPresent: true });
    expect(mocks.list).toHaveBeenCalledWith(expect.anything(), "action-1");
  });

  it("returns verified structure keys separately from organizer account relations", async () => {
    mocks.loadAction.mockResolvedValue({
      id: "action-1", created_by_clerk_id: "clerk-owner", action_phase: "pre_action", status: "approved",
      organizer_type: "association", organizer_id: "primary-ref", organizer_name: "Structure principale", volunteers_count: 7,
      preparation_data: { organizationalRelations: {
        primaryExpectedParticipants: 3,
        independentExpectedParticipants: 1,
        coorganizers: [{ structureKey: "71c7013e-ace8-4a82-bf27-108f9b1d995e", organizerType: "company", organizerId: "coorganizer-ref", name: "Structure associée", expectedParticipants: 3 }],
      } },
    });
    const response = await GET(new Request("https://example.test"), context);
    expect(await response.json()).toMatchObject({ structures: [
      { structureKey: "00000000-0000-4000-8000-000000000001", name: "Structure principale", isPrimary: true, expectedParticipants: 3 },
      { structureKey: "71c7013e-ace8-4a82-bf27-108f9b1d995e", name: "Structure associée", isPrimary: false, expectedParticipants: 3 },
      { structureKey: "00000000-0000-4000-8000-000000000002", name: "À titre individuel", isIndependent: true, expectedParticipants: 1 },
    ] });
  });

  it("gates pointage on the scheduled event start timestamp", async () => {
    mocks.loadAction.mockResolvedValue({ id: "action-1", created_by_clerk_id: "clerk-owner", action_phase: "pre_action", status: "approved", event_start_at: "2030-10-21T09:00:00.000Z" });
    const response = await GET(new Request("https://example.test"), context);
    expect(await response.json()).toMatchObject({ canMarkPresent: false });
  });

  it("accepts an atomic add-as-present request through the authorized route", async () => {
    mocks.mutate.mockResolvedValue({ id: "entry-1", attendance_status: "present" });
    const response = await POST(new Request("https://example.test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ requestId: "b8ea39b4-30bb-44b8-a827-a59371b10031", operation: "add", displayLabel: "Sam", attendanceStatus: "present" }),
    }), context);
    expect(response.status).toBe(200);
    expect(mocks.mutate).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ actionId: "action-1", payload: { display_label: "Sam", attendance_status: "present" } }));
  });

  it("routes individual and grouped category changes through the private registry owners", async () => {
    mocks.mutate.mockResolvedValue({ id: "entry-1", demographic_category: "child" });
    const individual = await POST(new Request("https://example.test", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ requestId: "b8ea39b4-30bb-44b8-a827-a59371b10034", operation: "category_set", entryId: "ca16f48d-e2ea-45a1-8596-19fa0fdd25cf", expectedRevision: 3, demographicCategory: "child" }),
    }), context);
    expect(individual.status).toBe(200);
    expect(mocks.mutate).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ actionId: "action-1", operation: "category_set", payload: { demographic_category: "child" } }));

    const categoryAssignments = [{ entryId: "ca16f48d-e2ea-45a1-8596-19fa0fdd25cf", expectedRevision: 3, category: "retired" as const }];
    const grouped = await POST(new Request("https://example.test", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ requestId: "b8ea39b4-30bb-44b8-a827-a59371b10035", operation: "category_set_many", categoryAssignments }),
    }), context);
    expect(grouped.status).toBe(200);
    expect(mocks.mutateDemographicBatch).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ actionId: "action-1", actorClerkId: "clerk-manager", requestId: "b8ea39b4-30bb-44b8-a827-a59371b10035", assignments: categoryAssignments }));
  });

  it("rejects missing assignment arrays before invoking either batch RPC", async () => {
    const teamResponse = await POST(new Request("https://example.test", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ requestId: "b8ea39b4-30bb-44b8-a827-a59371b10036", operation: "member_assign_many" }),
    }), context);
    const demographicResponse = await POST(new Request("https://example.test", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ requestId: "b8ea39b4-30bb-44b8-a827-a59371b10037", operation: "category_set_many" }),
    }), context);
    expect(teamResponse.status).toBe(400);
    expect(demographicResponse.status).toBe(400);
    expect(mocks.mutateTeamBatch).not.toHaveBeenCalled();
    expect(mocks.mutateDemographicBatch).not.toHaveBeenCalled();
  });

  it("returns teams in the same authorized, private registry snapshot", async () => {
    mocks.listTeams.mockResolvedValue([{ id: "team-1", action_id: "action-1", name: "Équipe A", normalized_name: "équipe a", leader_entry_id: null, leader_entry_ids: [], revision: 1, member_entry_ids: [] }]);
    const response = await GET(new Request("https://example.test"), context);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ teams: [{ id: "team-1", name: "Équipe A", member_entry_ids: [] }] });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("sets one team member as an additional leader using the current team revision", async () => {
    mocks.listTeams.mockResolvedValue([{ id: "00000000-0000-4000-8000-000000000001", action_id: "action-1", revision: 6, leader_entry_ids: ["entry-a"] }]);
    const response = await POST(new Request("https://example.test", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ requestId: "b8ea39b4-30bb-44b8-a827-a59371b10042", operation: "leader_set", teamId: "00000000-0000-4000-8000-000000000001", entryId: "00000000-0000-4000-8000-000000000002", isLeader: true, expectedRevisions: [{ teamId: "00000000-0000-4000-8000-000000000001", revision: 6 }] }),
    }), context);
    expect(response.status).toBe(200);
    expect(mocks.setTeamLeader).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ actionId: "action-1", actorClerkId: "clerk-manager", teamId: "00000000-0000-4000-8000-000000000001", entryId: "00000000-0000-4000-8000-000000000002", isLeader: true, expectedRevision: 6 }));
    expect(mocks.mutateTeam).not.toHaveBeenCalled();
  });

  it("keeps anonymous coorganization forecast-only", async () => {
    mocks.list.mockResolvedValue([{ id: "00000000-0000-4000-8000-000000000003", revision: 4, clerk_user_id: null }]);
    const response = await POST(new Request("https://example.test", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ requestId: "b8ea39b4-30bb-44b8-a827-a59371b10043", operation: "organizer_set", entryId: "00000000-0000-4000-8000-000000000003", expectedRevision: 4, isOrganizer: true }),
    }), context);
    expect(response.status).toBe(200);
    expect(mocks.forecastCoorganizer).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ entryId: "00000000-0000-4000-8000-000000000003", isOrganizer: true, expectedRevision: 4 }));
    expect(mocks.syncOrganizers).not.toHaveBeenCalled();
  });

  it("uses the canonical account organizer relation for linked coorganizers", async () => {
    mocks.list.mockResolvedValue([{ id: "00000000-0000-4000-8000-000000000003", revision: 4, clerk_user_id: "user_123" }]);
    mocks.organizers.mockResolvedValue([]);
    mocks.identity.mockResolvedValue({ displayName: "Manager", handle: "manager", username: "manager", email: null, role: "benevole", activeRole: "benevole" });
    const response = await POST(new Request("https://example.test", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ requestId: "b8ea39b4-30bb-44b8-a827-a59371b10044", operation: "organizer_set", entryId: "00000000-0000-4000-8000-000000000003", expectedRevision: 4, isOrganizer: true }),
    }), context);
    expect(response.status).toBe(200);
    expect(mocks.syncOrganizers).toHaveBeenCalledWith(expect.objectContaining({ actionId: "action-1", organizerAccounts: ["user_123"] }));
  });

  it("does not return or log raw nominative database errors", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);
    mocks.list.mockRejectedValue(new Error("duplicate key detail: Identité confidentielle; équipe privée"));
    const response = await GET(new Request("https://example.test"), context);
    const body = await response.text();
    expect(body).not.toContain("Identité confidentielle");
    expect(body).not.toContain("équipe privée");
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain("Identité confidentielle");
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain("équipe privée");
    expect(JSON.stringify(consoleError.mock.calls)).toContain("Private attendance registry read failed.");
  });

  it("routes team creation through the authorized idempotent RPC owner", async () => {
    mocks.mutateTeamBatch.mockResolvedValue({ alreadyProcessed: false, teams: [] });
    mocks.assignStructure.mockResolvedValue({ id: "entry-1" });
    const response = await POST(new Request("https://example.test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ requestId: "b8ea39b4-30bb-44b8-a827-a59371b10031", operation: "team_create", teamName: "Équipe A" }),
    }), context);
    expect(response.status).toBe(200);
    expect(mocks.createTeam).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      actionId: "action-1", actorClerkId: "clerk-manager", name: "Équipe A", structureKey: null,
    }));
    expect(mocks.mutate).not.toHaveBeenCalled();
  });

  it("routes structure moves and batch team assignments through server-only RPC owners", async () => {
    const structureKey = "00000000-0000-4000-8000-000000000002";
    const assignResponse = await POST(new Request("https://example.test", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ requestId: "b8ea39b4-30bb-44b8-a827-a59371b10032", operation: "assign_structure", entryId: "ca16f48d-e2ea-45a1-8596-19fa0fdd25cf", expectedRevision: 2, structureKey }),
    }), context);
    expect(assignResponse.status).toBe(200);
    expect(mocks.assignStructure).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ entryId: "ca16f48d-e2ea-45a1-8596-19fa0fdd25cf", expectedRevision: 2, structureKey }));

    const assignments = [{ entryId: "ca16f48d-e2ea-45a1-8596-19fa0fdd25cf", targetTeamId: "92d2e402-cb35-41ef-9aa4-a7466fabdc7b" }];
    const batchResponse = await POST(new Request("https://example.test", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ requestId: "b8ea39b4-30bb-44b8-a827-a59371b10033", operation: "member_assign_many", assignments, expectedRevisions: [{ teamId: "92d2e402-cb35-41ef-9aa4-a7466fabdc7b", revision: 1 }] }),
    }), context);
    expect(batchResponse.status).toBe(200);
    expect(mocks.mutateTeamBatch).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ assignments, expectedRevisions: [{ teamId: "92d2e402-cb35-41ef-9aa4-a7466fabdc7b", revision: 1 }] }));
  });

  it("routes anonymous entry role changes through the revisioned field-role RPC", async () => {
    const response = await POST(new Request("https://example.test", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ requestId: "b8ea39b4-30bb-44b8-a827-a59371b10040", operation: "field_roles_set", entryId: "ca16f48d-e2ea-45a1-8596-19fa0fdd25cf", expectedRevision: 4, roleCodes: ["equipment_lead", "weighing_lead"] }),
    }), context);
    expect(response.status).toBe(200);
    expect(mocks.roleRpc).toHaveBeenCalledWith("set_action_attendance_entry_field_roles", expect.objectContaining({
      p_action_id: "action-1", p_entry_id: "ca16f48d-e2ea-45a1-8596-19fa0fdd25cf", p_expected_revision: 4,
      p_role_codes: ["equipment_lead", "weighing_lead"], p_actor_clerk_id: "clerk-manager",
    }));
  });

  it("derives team leader and organizer badges only from their canonical relations", async () => {
    mocks.list.mockResolvedValue([{ id: "entry-1", action_id: "action-1", display_label: "Participant", clerk_user_id: "user_1", deleted_at: null, demographic_category_source: null }]);
    mocks.listTeams.mockResolvedValue([{ id: "team-1", action_id: "action-1", name: "Team", leader_entry_id: "entry-1", leader_entry_ids: ["entry-1"], member_entry_ids: ["entry-1"] }]);
    mocks.roleAssignments.mockReturnValue([
      { attendance_entry_id: "entry-1", user_id: "user_1", role_code: "equipment_lead" },
      { attendance_entry_id: "entry-1", user_id: "user_1", role_code: "group_lead" },
      { attendance_entry_id: "entry-1", user_id: "user_1", role_code: "organizer_primary" },
    ]);
    mocks.organizers.mockResolvedValue([{ organizer_clerk_id: "user_1", is_primary: true }]);
    const response = await GET(new Request("https://example.test"), context);
    expect(response.status).toBe(200);
    expect((await response.json()).entries[0].field_role_codes).toEqual(["equipment_lead", "group_lead", "coorganizer"]);
  });

  it.each(["group_lead", "coorganizer", "organizer_primary", "welcome_contact"])("does not route %s through ordinary field assignments", async (roleCode) => {
    const response = await POST(new Request("https://example.test", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ requestId: "b8ea39b4-30bb-44b8-a827-a59371b10041", operation: "field_roles_set", entryId: "ca16f48d-e2ea-45a1-8596-19fa0fdd25cf", expectedRevision: 4, roleCodes: [roleCode] }),
    }), context);
    expect(response.status).toBe(400);
    expect(mocks.roleRpc).not.toHaveBeenCalled();
  });

  it("keeps team mutations behind the existing organizer AuthZ and maps duplicate team names", async () => {
    mocks.canManage.mockReturnValue(false);
    const denied = await POST(new Request("https://example.test", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ requestId: "b8ea39b4-30bb-44b8-a827-a59371b10032", operation: "team_create", teamName: "Équipe A" }),
    }), context);
    expect(denied.status).toBe(403);
    expect(mocks.createTeam).not.toHaveBeenCalled();

    mocks.canManage.mockReturnValue(true);
    mocks.createTeam.mockRejectedValue(Object.assign(new Error("duplicate key"), { code: "23505" }));
    const conflict = await POST(new Request("https://example.test", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ requestId: "b8ea39b4-30bb-44b8-a827-a59371b10033", operation: "team_create", teamName: "Équipe A" }),
    }), context);
    expect(conflict.status).toBe(409);
    expect(await conflict.json()).toMatchObject({ error: "Une équipe porte déjà ce nom dans cette action." });
  });
});
