import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const requireCreatorAccessMock = vi.hoisted(() => vi.fn());
const getCurrentUserIdentityMock = vi.hoisted(() => vi.fn());
const syncClerkUserToSupabaseMock = vi.hoisted(() => vi.fn());
const clerkClientMock = vi.hoisted(() => vi.fn());
const updateUserMock = vi.hoisted(() => vi.fn<(
  userId: string,
  params: { publicMetadata?: Record<string, unknown>; privateMetadata?: Record<string, unknown> },
) => Promise<unknown>>());
const listManagedRoleAccountsMock = vi.hoisted(() => vi.fn());
const searchManagedRoleAccountsMock = vi.hoisted(() => vi.fn());
const getManagedRoleAccountByIdMock = vi.hoisted(() => vi.fn());
const appendAdminOperationAuditMock = vi.hoisted(() => vi.fn());
const enforceServerRateLimitForAuthenticatedUserMock = vi.hoisted(() => vi.fn());

vi.mock("@clerk/nextjs/server", () => ({
  clerkClient: clerkClientMock,
}));
vi.mock("@/lib/env", () => ({
  env: { CLERK_IMU_OWNER_USER_ID: "owner-1" },
}));

vi.mock("@/lib/authz", async () => {
  const actual = await vi.importActual<typeof import("@/lib/authz")>(
    "@/lib/authz",
  );
  return {
    ...actual,
    requireCreatorAccess: requireCreatorAccessMock,
    getCurrentUserIdentity: getCurrentUserIdentityMock,
  };
});

vi.mock("@/lib/auth/sync", () => ({
  syncClerkUserToSupabase: syncClerkUserToSupabaseMock,
}));

vi.mock("@/lib/admin/role-management", () => ({
  listManagedRoleAccounts: listManagedRoleAccountsMock,
  searchManagedRoleAccounts: searchManagedRoleAccountsMock,
  getManagedRoleAccountById: getManagedRoleAccountByIdMock,
}));

vi.mock("@/lib/admin/audit/operation-audit", () => ({
  appendAdminOperationAudit: appendAdminOperationAuditMock,
}));
vi.mock("@/lib/rate-limit/server", () => ({
  enforceServerRateLimitForAuthenticatedUser: enforceServerRateLimitForAuthenticatedUserMock,
}));

describe("GET/POST /api/admin/role-accounts", () => {
  const roleAccountsGetRequest = (query = "") =>
    new Request(`http://localhost/api/admin/role-accounts${query}`);
  const roleAccountsPostRequest = (body: unknown) =>
    new Request("http://localhost/api/admin/role-accounts", {
      method: "POST",
      body: JSON.stringify(body),
    });

  beforeEach(() => {
    enforceServerRateLimitForAuthenticatedUserMock.mockResolvedValue(null);
    requireCreatorAccessMock.mockResolvedValue({ ok: true, userId: "owner-1" });
    getCurrentUserIdentityMock.mockResolvedValue({
      userId: "owner-1",
      displayName: "Owner",
      role: "max",
      activeRole: "max",
      activeProfile: "max",
    });
    syncClerkUserToSupabaseMock.mockResolvedValue({ id: "user-2", role_label: "admin" });
    appendAdminOperationAuditMock.mockResolvedValue(null);
    clerkClientMock.mockResolvedValue({
      users: {
        getUser: vi.fn().mockResolvedValue({
          id: "user-2",
          publicMetadata: { role: "benevole" },
          privateMetadata: {},
        }),
        updateUser: updateUserMock.mockResolvedValue({
          id: "user-2",
          publicMetadata: { role: "admin", profile: "admin", activeRole: "admin" },
          privateMetadata: { role: "admin", profile: "admin" },
        }),
      },
    });
    listManagedRoleAccountsMock.mockResolvedValue([
      {
        userId: "user-2",
        displayName: "Alice",
        handle: "alice",
        avatarUrl: null,
        roleLabel: "admin",
        parisArrondissement: 12,
        updatedAt: null,
      },
    ]);
    searchManagedRoleAccountsMock.mockResolvedValue([
      {
        userId: "user-3",
        displayName: "Bob",
        handle: "bob",
        avatarUrl: null,
        roleLabel: "benevole",
        parisArrondissement: null,
        updatedAt: null,
      },
    ]);
    getManagedRoleAccountByIdMock.mockResolvedValue({
      userId: "user-2",
      displayName: "Alice",
      handle: "alice",
      avatarUrl: null,
      roleLabel: "admin",
      parisArrondissement: 12,
      updatedAt: null,
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("lists the managed admin/elected accounts", async () => {
    const { GET } = await import("./route");
    const response = await GET(roleAccountsGetRequest());
    const body = (await response.json()) as { count?: number; accounts?: unknown[] };

    expect(response.status).toBe(200);
    expect(body.count).toBe(1);
    expect(body.accounts).toHaveLength(1);
    expect(listManagedRoleAccountsMock).toHaveBeenCalledTimes(1);
  });

  it("rejects a non-IMU identity before reading managed accounts", async () => {
    getCurrentUserIdentityMock.mockResolvedValueOnce({
      userId: "user-2",
      displayName: "Admin",
      role: "admin",
      activeRole: "admin",
      activeProfile: "admin",
    });
    const { GET } = await import("./route");

    const response = await GET(roleAccountsGetRequest());

    expect(response.status).toBe(403);
    expect(listManagedRoleAccountsMock).not.toHaveBeenCalled();
    expect(searchManagedRoleAccountsMock).not.toHaveBeenCalled();
  });

  it("fails closed before listing when distributed abuse protection is unavailable", async () => {
    enforceServerRateLimitForAuthenticatedUserMock.mockResolvedValue(
      new Response(JSON.stringify({ code: "RATE_LIMIT_UNAVAILABLE" }), { status: 503 }),
    );
    const { GET } = await import("./route");

    const response = await GET(roleAccountsGetRequest());

    expect(response.status).toBe(503);
    expect(listManagedRoleAccountsMock).not.toHaveBeenCalled();
  });

  it("rejects an active admin from direct role management", async () => {
    requireCreatorAccessMock.mockResolvedValueOnce({
      ok: false,
      status: 403,
      error: "Forbidden",
    });
    const { POST } = await import("./route");
    const response = await POST(
      roleAccountsPostRequest({
          userId: "user-2",
          action: "assign",
          role: "admin",
          reason: "Admin manages an assigned role",
      }),
    );

    expect(response.status).toBe(403);
    expect(syncClerkUserToSupabaseMock).not.toHaveBeenCalled();
    expect(clerkClientMock).not.toHaveBeenCalled();
  });

  it("rejects an active elected role from direct role management", async () => {
    requireCreatorAccessMock.mockResolvedValueOnce({
      ok: false,
      status: 403,
      error: "Forbidden",
    });
    const { POST } = await import("./route");
    const response = await POST(
      roleAccountsPostRequest({
          userId: "user-2",
          action: "assign",
          role: "admin",
          reason: "Elected role denial",
      }),
    );

    expect(response.status).toBe(403);
    expect(syncClerkUserToSupabaseMock).not.toHaveBeenCalled();
    expect(clerkClientMock).not.toHaveBeenCalled();
  });

  it("allows only an active IMU to reach direct role management", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      roleAccountsPostRequest({
          userId: "user-2",
          action: "assign",
          role: "admin",
          reason: "IMU direct assignment",
      }),
    );

    expect(response.status).toBe(200);
    expect(syncClerkUserToSupabaseMock).toHaveBeenCalledTimes(1);
  });

  it("searches accounts by query", async () => {
    const { GET } = await import("./route");
    const response = await GET(
      roleAccountsGetRequest("?q=bob"),
    );
    const body = (await response.json()) as { count?: number; accounts?: unknown[] };

    expect(response.status).toBe(200);
    expect(body.count).toBe(1);
    expect(body.accounts).toHaveLength(1);
    expect(searchManagedRoleAccountsMock).toHaveBeenCalledWith("bob");
  });

  it("assigns a role and syncs Clerk and Supabase", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      roleAccountsPostRequest({
          userId: "user-2",
          action: "assign",
          role: "admin",
          reason: "Validated admin assignment",
      }),
    );
    const body = (await response.json()) as { status?: string; account?: Record<string, unknown> };

    expect(response.status).toBe(200);
    expect(body.status).toBe("ok");
    expect(body.account?.["roleLabel"]).toBe("admin");
    expect(updateUserMock).toHaveBeenCalledTimes(1);
    const update = updateUserMock.mock.calls[0]?.[1];
    expect(update?.publicMetadata).toMatchObject({
      role: "admin",
      profile: "admin",
      activeRole: "admin",
    });
    expect(update).not.toHaveProperty("privateMetadata");
    expect(syncClerkUserToSupabaseMock).toHaveBeenCalledTimes(1);
    expect(appendAdminOperationAuditMock).toHaveBeenCalledWith(
      expect.objectContaining({
        actorUserId: "owner-1",
        targetId: "user-2",
        operationType: "role_management",
        outcome: "success",
        details: expect.objectContaining({
          operation: "assign_role",
          reason: "Validated admin assignment",
          targetUserId: "user-2",
          previousValue: { role: "benevole" },
          newValue: { role: "admin" },
        }),
      }),
    );
    const successAudit = appendAdminOperationAuditMock.mock.calls[0]?.[0] as {
      details: Record<string, unknown>;
    };
    expect(Object.keys(successAudit.details).sort()).toEqual([
      "newValue",
      "operation",
      "previousValue",
      "reason",
      "targetUserId",
    ]);
    expect(getManagedRoleAccountByIdMock).toHaveBeenCalledWith("user-2");
  });

  it.each([
    ["assign", "admin"],
    ["assign", "elu"],
    ["revoke", undefined],
  ])("audits %s role changes with one success entry", async (action, role) => {
    const { POST } = await import("./route");
    const response = await POST(
      roleAccountsPostRequest({
          userId: "user-2",
          action,
          ...(role ? { role } : {}),
          reason: "Reviewed role change",
      }),
    );

    expect(response.status).toBe(200);
    expect(appendAdminOperationAuditMock).toHaveBeenCalledTimes(1);
    expect(appendAdminOperationAuditMock.mock.calls[0]?.[0]).toEqual(
      expect.objectContaining({
        outcome: "success",
        details: expect.objectContaining({
          operation: action === "assign" ? "assign_role" : "revoke_role",
          newValue: { role: action === "assign" ? role : "benevole" },
        }),
      }),
    );
  });

  it("rejects max as an assignable target", async () => {
    const { POST } = await import("./route");
    const response = await POST(
      new Request("http://localhost/api/admin/role-accounts", {
        method: "POST",
        body: JSON.stringify({
          userId: "user-2",
          action: "assign",
          role: "max",
          reason: "The owner role is never assigned here",
        }),
      }),
    );

    expect(response.status).toBe(400);
    expect(clerkClientMock).not.toHaveBeenCalled();
    expect(appendAdminOperationAuditMock).not.toHaveBeenCalled();
  });

  it("rejects self-role mutations before invoking Clerk or persistence", async () => {
    const { POST } = await import("./route");

    const response = await POST(
      roleAccountsPostRequest({
        userId: "owner-1",
        action: "assign",
        role: "admin",
        reason: "Self role mutation must fail",
      }),
    );

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "Vous ne pouvez pas modifier votre propre niveau ici.",
    });
    expect(clerkClientMock).not.toHaveBeenCalled();
    expect(syncClerkUserToSupabaseMock).not.toHaveBeenCalled();
    expect(appendAdminOperationAuditMock).not.toHaveBeenCalled();
  });

  it("rejects a max role without the canonical IMU identity before privileged access", async () => {
    requireCreatorAccessMock.mockResolvedValueOnce({ ok: true, userId: "owner-2" });
    getCurrentUserIdentityMock.mockResolvedValueOnce({
      userId: "owner-2",
      displayName: "Owner delegate",
      role: "max",
      activeRole: "max",
      activeProfile: "max",
    });
    const { POST } = await import("./route");

    const response = await POST(
      roleAccountsPostRequest({
        userId: "user-2",
        action: "assign",
        role: "admin",
        reason: "Protected owner target test",
      }),
    );

    expect(response.status).toBe(403);
    expect(syncClerkUserToSupabaseMock).not.toHaveBeenCalled();
    expect(clerkClientMock).not.toHaveBeenCalled();
    expect(appendAdminOperationAuditMock).not.toHaveBeenCalled();
  });

  it("rejects arbitrary metadata fields instead of treating them as role input", async () => {
    const { POST } = await import("./route");
    const response = await POST(roleAccountsPostRequest({
      userId: "user-2",
      action: "assign",
      role: "admin",
      reason: "Validated admin assignment",
      publicMetadata: { role: "max" },
      unsafeMetadata: { role: "max" },
    }));

    expect(response.status).toBe(400);
    expect(clerkClientMock).not.toHaveBeenCalled();
    expect(syncClerkUserToSupabaseMock).not.toHaveBeenCalled();
  });

  it.each([undefined, "nope"]) (
    "rejects an absent or short reason before any mutation (%s)",
    async (reason) => {
      const { POST } = await import("./route");
      const response = await POST(
        roleAccountsPostRequest({
            userId: "user-2",
            action: "assign",
            role: "admin",
            ...(reason === undefined ? {} : { reason }),
          }),
      );

      expect(response.status).toBe(400);
      expect(clerkClientMock).not.toHaveBeenCalled();
      expect(syncClerkUserToSupabaseMock).not.toHaveBeenCalled();
      expect(appendAdminOperationAuditMock).not.toHaveBeenCalled();
    },
  );

  it("audits a Clerk failure without syncing Supabase", async () => {
    clerkClientMock.mockResolvedValueOnce({
      users: {
        getUser: vi.fn().mockResolvedValue({
          id: "user-2",
          publicMetadata: { role: "benevole" },
          privateMetadata: {},
        }),
        updateUser: vi.fn().mockRejectedValue(new Error("Clerk unavailable")),
      },
    });
    const { POST } = await import("./route");

    const response = await POST(
      roleAccountsPostRequest({
          userId: "user-2",
          action: "assign",
          role: "admin",
          reason: "Clerk failure test",
      }),
    );

    expect(response.status).toBe(500);
    expect(syncClerkUserToSupabaseMock).not.toHaveBeenCalled();
    expect(appendAdminOperationAuditMock).toHaveBeenCalledTimes(1);
    expect(appendAdminOperationAuditMock).toHaveBeenCalledWith(
      expect.objectContaining({
        outcome: "error",
        details: expect.objectContaining({
          stage: "clerk_update",
          previousValue: { role: "benevole" },
          newValue: { role: "admin" },
        }),
      }),
    );
    expect(JSON.stringify(appendAdminOperationAuditMock.mock.calls[0]?.[0])).not.toContain(
      "Clerk unavailable",
    );
  });

  it("audits a Supabase synchronization failure", async () => {
    syncClerkUserToSupabaseMock.mockResolvedValueOnce(null);
    const { POST } = await import("./route");

    const response = await POST(
      roleAccountsPostRequest({
          userId: "user-2",
          action: "assign",
          role: "elu",
          reason: "Sync failure test",
      }),
    );

    expect(response.status).toBe(500);
    expect(syncClerkUserToSupabaseMock).toHaveBeenCalledTimes(1);
    expect(appendAdminOperationAuditMock).toHaveBeenCalledTimes(1);
    expect(appendAdminOperationAuditMock).toHaveBeenCalledWith(
      expect.objectContaining({
        outcome: "error",
        details: expect.objectContaining({
          stage: "supabase_sync",
          newValue: { role: "elu" },
        }),
      }),
    );
  });

  it("returns an explicit partial result when the successful role audit is unavailable", async () => {
    appendAdminOperationAuditMock.mockRejectedValueOnce(new Error("audit unavailable"));
    const { POST } = await import("./route");

    const response = await POST(
      roleAccountsPostRequest({
        userId: "user-2",
        action: "assign",
        role: "admin",
        reason: "Audit failure after role assignment",
      }),
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      error: "Le rôle a été modifié, mais son journal est indisponible.",
    });
    expect(syncClerkUserToSupabaseMock).toHaveBeenCalledTimes(1);
    expect(getManagedRoleAccountByIdMock).not.toHaveBeenCalled();
  });
});
