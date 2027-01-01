import { beforeEach, describe, expect, it, vi } from "vitest";
import { organizationCommandSchema } from "./contracts";

const mocks = vi.hoisted(() => ({ rpc: vi.fn(), getUserList: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@clerk/nextjs/server", () => ({ clerkClient: async () => ({ users: { getUserList: mocks.getUserList } }) }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: () => ({ rpc: mocks.rpc }) }));

const organizationId = "00000000-0000-4000-8000-000000000001";
const requestId = "00000000-0000-4000-8000-000000000002";
const workspace = {
  id: organizationId, name: "Entreprise Alpha", role: "owner", site_id: null,
  members: [], sites: [], campaigns: [], actions: [], actions_has_more: false,
  link_candidates: [], candidates_has_more: false,
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.rpc.mockImplementation(async (name: string) => {
    if (name === "organization_action_detach_enabled") return { data: true, error: null };
    if (name === "list_my_organizations") return { data: [{ organization_id: organizationId, organization_name: "Entreprise Alpha", membership_id: "00000000-0000-4000-8000-000000000010", member_role: "owner", state: "active" }], error: null };
    if (name === "read_organization_workspace") return { data: workspace, error: null };
    if (name === "read_organization_team_members") return { data: [], error: null };
    if (name === "resolve_organization_action_ref") return { data: "verified-alpha-ref", error: null };
    return { data: null, error: null };
  });
  mocks.getUserList.mockResolvedValue({ data: [{
    id: "user_internal_clerk_id",
    emailAddresses: [{ emailAddress: "member@example.test", verification: { status: "verified" } }],
  }] });
});

describe("internal organization action access", () => {
  it("resolves the verified organizer identity from the authorized organization and validates its site", async () => {
    mocks.rpc.mockImplementation(async (name: string) => name === "read_organization_workspace"
      ? { data: { ...workspace, sites: [{ id: requestId, name: "Local", archived_at: null }] }, error: null }
      : name === "read_organization_team_members" ? { data: [], error: null }
        : name === "resolve_organization_action_ref" ? { data: "verified-alpha-ref", error: null }
        : { data: [{ organization_id: organizationId, organization_name: "Entreprise Alpha", membership_id: requestId, member_role: "owner", state: "active" }], error: null });
    const { resolveOrganizationActionIdentity } = await import("./service");
    await expect(resolveOrganizationActionIdentity("owner-session-id", organizationId, requestId))
      .resolves.toEqual({ organizerId: "verified-alpha-ref", organizerName: "Entreprise Alpha" });
    await expect(resolveOrganizationActionIdentity("owner-session-id", organizationId, "00000000-0000-4000-8000-000000000099"))
      .rejects.toMatchObject({ status: 403 });
    expect(mocks.rpc).toHaveBeenCalledWith("resolve_organization_action_ref", {
      p_org: organizationId,
      p_actor: "owner-session-id",
      p_site: requestId,
    });
  });

  it("uses the private authorization RPC and fails closed on denial or errors", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: true, error: null });
    const { canAccessOrganizationAction } = await import("./service");
    await expect(canAccessOrganizationAction("owner-session-id", requestId)).resolves.toBe(true);
    expect(mocks.rpc).toHaveBeenCalledWith("can_read_internal_organization_action", { p_action: requestId, p_actor: "owner-session-id" });
    mocks.rpc.mockResolvedValueOnce({ data: false, error: null });
    await expect(canAccessOrganizationAction("foreign-session-id", requestId)).resolves.toBe(false);
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "42501" } });
    await expect(canAccessOrganizationAction("revoked-session-id", requestId)).rejects.toMatchObject({ status: 403 });
  });
});

describe("organization invitation identity boundary", () => {
  it("resolves a verified email server-side and sends only its Clerk ID to SQL", async () => {
    const { mutateOrganization } = await import("./service");
    await mutateOrganization("owner-session-id", organizationCommandSchema.parse({
      organizationId, requestId, operation: "invite", targetEmail: " Member@Example.Test ", role: "member", siteId: null,
    }));

    expect(mocks.getUserList).toHaveBeenCalledWith({ emailAddress: ["member@example.test"], limit: 2 });
    expect(mocks.rpc).toHaveBeenCalledWith("mutate_organization_membership", expect.objectContaining({
      p_actor: "owner-session-id", p_target: "user_internal_clerk_id", p_role: "member",
    }));
  });

  it("fails closed for an unverified email without writing a membership", async () => {
    mocks.getUserList.mockResolvedValue({ data: [
      { id: "user-a", emailAddresses: [{ emailAddress: "member@example.test", verification: { status: "unverified" } }] },
    ] });
    const { mutateOrganization, OrganizationServiceError } = await import("./service");
    await expect(mutateOrganization("owner-session-id", organizationCommandSchema.parse({
      organizationId, requestId, operation: "invite", targetEmail: "member@example.test", role: "member", siteId: null,
    }))).rejects.toBeInstanceOf(OrganizationServiceError);
    expect(mocks.rpc).not.toHaveBeenCalledWith("mutate_organization_membership", expect.anything());
  });

  it("fails closed for an ambiguous email without writing a membership", async () => {
    mocks.getUserList.mockResolvedValue({ data: [
      { id: "user-a", emailAddresses: [{ emailAddress: "member@example.test", verification: { status: "verified" } }] },
      { id: "user-b", emailAddresses: [{ emailAddress: "member@example.test", verification: { status: "verified" } }] },
    ] });
    const { mutateOrganization, OrganizationServiceError } = await import("./service");
    await expect(mutateOrganization("owner-session-id", organizationCommandSchema.parse({
      organizationId, requestId, operation: "invite", targetEmail: "member@example.test", role: "member", siteId: null,
    }))).rejects.toBeInstanceOf(OrganizationServiceError);
    expect(mocks.rpc).not.toHaveBeenCalledWith("mutate_organization_membership", expect.anything());
  });

  it("does not query Clerk when the actor is not an organization owner", async () => {
    mocks.rpc.mockImplementation(async (name: string) => name === "read_organization_workspace"
      ? { data: { ...workspace, role: "member" }, error: null }
      : { data: [], error: null });
    const { mutateOrganization, OrganizationServiceError } = await import("./service");
    await expect(mutateOrganization("member-session-id", organizationCommandSchema.parse({
      organizationId, requestId, operation: "invite", targetEmail: "member@example.test", role: "member", siteId: null,
    }))).rejects.toBeInstanceOf(OrganizationServiceError);
    expect(mocks.getUserList).not.toHaveBeenCalled();
  });
});

describe("member organization projection", () => {
  it("refuses an organization outside the authenticated actor's verified membership set", async () => {
    const foreignOrganizationId = "00000000-0000-4000-8000-000000000099";
    mocks.rpc.mockImplementation(async (name: string) => name === "list_my_organizations"
      ? { data: [{ organization_id: organizationId, organization_name: "Entreprise Alpha", membership_id: requestId, member_role: "owner", state: "active" }], error: null }
      : { data: null, error: null });
    const { readOrganization, readOrganizationCampaignCalendar } = await import("./service");

    await expect(readOrganization("role-entreprise-without-beta-membership", foreignOrganizationId, 0))
      .rejects.toMatchObject({ status: 403 });
    await expect(readOrganizationCampaignCalendar("role-entreprise-without-beta-membership", foreignOrganizationId))
      .rejects.toMatchObject({ status: 403 });
    expect(mocks.rpc).toHaveBeenCalledTimes(2);
    expect(mocks.rpc).toHaveBeenCalledWith("list_my_organizations", { p_actor: "role-entreprise-without-beta-membership" });
  });

  it("serves the scoped shared collection projection and team roster to an active member", async () => {
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "list_my_organizations") return { data: [{ organization_id: organizationId, organization_name: "Entreprise Alpha", membership_id: "00000000-0000-4000-8000-000000000010", member_role: "member", state: "active" }], error: null };
      if (name === "read_organization_member_collections") return { data: { ...workspace, role: "member", actions: [{ id: "00000000-0000-4000-8000-000000000051", action_date: "2026-04-03", title: "Collecte Alpha", status: "completed", action_phase: null, site_id: null, can_manage: false }], actions_has_more: false }, error: null };
      if (name === "read_organization_team_members") return { data: [{ membership_id: "00000000-0000-4000-8000-000000000011", member_role: "member", state: "active", site_id: null, is_self: true, label: "Alice", expires_at: null }], error: null };
      return { data: null, error: null };
    });
    const { readOrganization } = await import("./service");

    const result = await readOrganization("member-session-id", organizationId, 0);

    expect(result.members).toHaveLength(1);
    expect(result.role).toBe("member");
    expect(result.actions.map((action) => action.title)).toEqual(["Collecte Alpha"]);
    expect(mocks.rpc).toHaveBeenCalledWith("read_organization_team_members", { p_org: organizationId, p_actor: "member-session-id" });
    expect(mocks.rpc).toHaveBeenCalledWith("read_organization_member_collections", { p_org: organizationId, p_actor: "member-session-id", p_offset: 0 });
  });

  it("keeps the existing roster available while the additive member collection RPC is not yet deployed", async () => {
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "list_my_organizations") return { data: [{ organization_id: organizationId, organization_name: "Entreprise Alpha", membership_id: "00000000-0000-4000-8000-000000000010", member_role: "member", state: "active" }], error: null };
      if (name === "read_organization_member_collections") return { data: null, error: { code: "PGRST202", message: "Could not find the function public.read_organization_member_collections" } };
      if (name === "read_organization_team_members") return { data: [{ membership_id: "00000000-0000-4000-8000-000000000011", member_role: "member", state: "active", site_id: null, is_self: true, label: "Alice", expires_at: null }], error: null };
      return { data: null, error: null };
    });
    const { readOrganization } = await import("./service");
    const result = await readOrganization("member-session-id", organizationId, 0);
    expect(result.collections_available).toBe(false);
    expect(result.members.map((member) => member.label)).toEqual(["Alice"]);
    expect(result.actions).toEqual([]);
  });

  it("refuses a different organization before reading its team", async () => {
    const { readOrganization, OrganizationServiceError } = await import("./service");
    await expect(readOrganization("member-session-id", "00000000-0000-4000-8000-000000000099", 0)).rejects.toBeInstanceOf(OrganizationServiceError);
    expect(mocks.rpc).not.toHaveBeenCalledWith("read_organization_team_members", expect.anything());
  });

  it("returns the owner workspace together with the separately scoped team roster", async () => {
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "list_my_organizations") return { data: [{ organization_id: organizationId, organization_name: "Entreprise Alpha", membership_id: "00000000-0000-4000-8000-000000000010", member_role: "owner", state: "active" }], error: null };
      if (name === "read_organization_workspace") return { data: workspace, error: null };
      if (name === "read_organization_team_members") return { data: [{ id: "ignored", membership_id: "00000000-0000-4000-8000-000000000011", member_role: "owner", state: "active", site_id: null, is_self: true, label: "Alice", expires_at: null }], error: null };
      return { data: null, error: null };
    });
    const { readOrganization } = await import("./service");
    const result = await readOrganization("owner-session-id", organizationId, 100);
    expect(result.role).toBe("owner");
    expect(result.members.map((member) => member.label)).toEqual(["Alice"]);
    expect(mocks.rpc).toHaveBeenCalledWith("read_organization_workspace", { p_org: organizationId, p_actor: "owner-session-id", p_offset: 100 });
  });

  it("projects an active previous handle separately and omits expired or absent handles", async () => {
    const now = Date.now();
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "list_my_organizations") return { data: [{ organization_id: organizationId, organization_name: "Entreprise Alpha", membership_id: requestId, member_role: "owner", state: "active" }], error: null };
      if (name === "read_organization_workspace") return { data: workspace, error: null };
      if (name === "read_organization_team_members") return { data: [
        { membership_id: requestId, member_role: "member", state: "active", site_id: null, is_self: false, label: "Alice", previous_handle: "alice_old", previous_handle_expires_at: new Date(now + 60_000).toISOString(), expires_at: null },
        { membership_id: "00000000-0000-4000-8000-000000000003", member_role: "member", state: "active", site_id: null, is_self: false, label: "Bob", previous_handle: "bob_old", previous_handle_expires_at: new Date(now - 60_000).toISOString(), expires_at: null },
        { membership_id: "00000000-0000-4000-8000-000000000004", member_role: "member", state: "active", site_id: null, is_self: false, label: "Cam", previous_handle: null, previous_handle_expires_at: null, expires_at: null },
      ], error: null };
      return { data: null, error: null };
    });
    const { readOrganization } = await import("./service");

    const result = await readOrganization("owner-session-id", organizationId, 0);

    expect(result.members.map((member) => [member.label, member.previousHandle ?? null])).toEqual([
      ["Alice", "alice_old"], ["Bob", null], ["Cam", null],
    ]);
  });

  it("maps Supabase authorization and conflict errors to safe service statuses", async () => {
    const { listOrganizations, OrganizationServiceError } = await import("./service");
    for (const [code, status] of [["42501", 403], ["23514", 409], ["23503", 409], ["XX000", 503]] as const) {
      mocks.rpc.mockResolvedValueOnce({ data: null, error: { code } });
      await expect(listOrganizations("actor")).rejects.toMatchObject({ status });
    }
    expect(OrganizationServiceError).toBeDefined();
  });

  it("fails closed when roster access is unavailable or the active membership disappears", async () => {
    mocks.rpc.mockImplementation(async (name: string) => {
      if (name === "list_my_organizations") return { data: [{ organization_id: organizationId, organization_name: "Entreprise Alpha", membership_id: "00000000-0000-4000-8000-000000000010", member_role: "member", state: "pending" }], error: null };
      return { data: null, error: { code: "42501" } };
    });
    const { readOrganization, OrganizationServiceError } = await import("./service");
    await expect(readOrganization("member-session-id", organizationId, 0)).rejects.toBeInstanceOf(OrganizationServiceError);
    expect(mocks.rpc).not.toHaveBeenCalledWith("read_organization_team_members", expect.anything());

    mocks.rpc.mockImplementation(async (name: string) => name === "list_my_organizations"
      ? { data: [{ organization_id: organizationId, organization_name: "Entreprise Alpha", membership_id: "00000000-0000-4000-8000-000000000010", member_role: "member", state: "active" }], error: null }
      : { data: null, error: { code: "42501" } });
    await expect(readOrganization("member-session-id", organizationId, 0)).rejects.toMatchObject({ status: 403 });
  });
});

describe("organization mutation RPC routing", () => {
  const commands = [
    { operation: "accept", membershipId: "00000000-0000-4000-8000-000000000010" },
    { operation: "decline", membershipId: "00000000-0000-4000-8000-000000000010" },
    { operation: "revoke", membershipId: "00000000-0000-4000-8000-000000000010" },
    { operation: "promote_owner", membershipId: "00000000-0000-4000-8000-000000000010" },
    { operation: "transfer_owner", membershipId: "00000000-0000-4000-8000-000000000010" },
    { operation: "leave" },
    { operation: "site", siteId: null, name: "Siège", archive: false },
    { operation: "membership_assignment", membershipId: "00000000-0000-4000-8000-000000000041", role: "site_manager", siteId: "00000000-0000-4000-8000-000000000032" },
    { operation: "link_action", actionId: "00000000-0000-4000-8000-000000000030", siteId: null },
    { operation: "move_action", actionId: "00000000-0000-4000-8000-000000000030", siteId: "00000000-0000-4000-8000-000000000032" },
    { operation: "detach_action", actionId: "00000000-0000-4000-8000-000000000031", siteId: "00000000-0000-4000-8000-000000000032" },
    { operation: "campaign", campaignId: null, title: "Campagne", startsOn: "2026-01-01", endsOn: "2026-12-31", targetActions: null, state: "draft" },
    { operation: "campaign_action", campaignId: "00000000-0000-4000-8000-000000000040", actionId: "00000000-0000-4000-8000-000000000030", remove: true },
  ] as const;

  it.each(commands)("routes $operation through its canonical RPC", async (specific) => {
    const { mutateOrganization } = await import("./service");
    await mutateOrganization("owner-session-id", organizationCommandSchema.parse({ organizationId, requestId, ...specific }));
    const rpcName = specific.operation === "leave" ? "leave_organization"
      : specific.operation === "site" ? "mutate_organization_site"
        : specific.operation === "membership_assignment" ? "assign_organization_membership_site"
        : specific.operation === "link_action" ? "link_organization_action"
          : specific.operation === "move_action" ? "move_organization_action_site"
        : specific.operation === "detach_action" ? "unlink_organization_action"
          : specific.operation === "campaign" ? "mutate_organization_campaign"
            : specific.operation === "campaign_action" ? "link_organization_campaign_action"
              : "mutate_organization_membership";
    expect(mocks.rpc).toHaveBeenCalledWith(rpcName, expect.objectContaining({ p_org: organizationId, p_actor: "owner-session-id", p_request: requestId }));
  });

  it("loads campaign calendar only for active organization owners and managers", async () => {
    mocks.rpc.mockImplementation(async (name: string) => name === "list_my_organizations"
      ? { data: [{ organization_id: organizationId, organization_name: "Entreprise Alpha", membership_id: "00000000-0000-4000-8000-000000000010", member_role: "manager", state: "active" }], error: null }
      : { data: [{ campaign_id: "00000000-0000-4000-8000-000000000040", actions: [], actions_has_more: false }], error: null });
    const { readOrganizationCampaignCalendar } = await import("./service");
    const result = await readOrganizationCampaignCalendar("manager-session-id", organizationId);
    expect(result[0]?.campaign_id).toBe("00000000-0000-4000-8000-000000000040");
    expect(mocks.rpc).toHaveBeenCalledWith("read_organization_campaign_calendar", { p_org: organizationId, p_actor: "manager-session-id" });

    mocks.rpc.mockImplementation(async (name: string) => name === "list_my_organizations"
      ? { data: [{ organization_id: organizationId, organization_name: "Entreprise Alpha", membership_id: "00000000-0000-4000-8000-000000000010", member_role: "site_manager", state: "active" }], error: null }
      : { data: [], error: null });
    await expect(readOrganizationCampaignCalendar("site-session-id", organizationId)).rejects.toMatchObject({ status: 403 });
    expect(mocks.rpc).not.toHaveBeenCalledWith("read_organization_campaign_calendar", { p_org: organizationId, p_actor: "site-session-id" });
  });

  it("preserves authorization and conflict statuses for mutations", async () => {
    const { mutateOrganization } = await import("./service");
    for (const [code, status] of [["42501", 403], ["23505", 409], ["22023", 409], ["XX000", 503]] as const) {
      mocks.rpc.mockResolvedValueOnce({ data: null, error: { code } });
      await expect(mutateOrganization("owner-session-id", organizationCommandSchema.parse({ organizationId, requestId, operation: "accept", membershipId: "00000000-0000-4000-8000-000000000010" }))).rejects.toMatchObject({ status });
    }
  });

  it("fails closed before detach when its migration capability is unavailable", async () => {
    mocks.rpc.mockImplementation(async (name: string) => name === "organization_action_detach_enabled"
      ? { data: null, error: { code: "42883" } }
      : { data: null, error: null });
    const { mutateOrganization } = await import("./service");
    await expect(mutateOrganization("owner-session-id", organizationCommandSchema.parse({
      organizationId, requestId, operation: "detach_action", actionId: "00000000-0000-4000-8000-000000000031", siteId: null,
    }))).rejects.toMatchObject({ status: 503 });
    expect(mocks.rpc).not.toHaveBeenCalledWith("unlink_organization_action", expect.anything());
  });
});
