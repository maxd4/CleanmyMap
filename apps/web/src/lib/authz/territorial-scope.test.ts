import { beforeEach, describe, expect, it, vi } from "vitest";

const getSupabaseAdminClientMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/supabase/server", () => ({
  getSupabaseAdminClient: getSupabaseAdminClientMock,
}));

function createAssignmentQuery(rows: unknown[], error: unknown = null) {
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn(() => query),
    lte: vi.fn(() => query),
    is: vi.fn(() => query),
    or: vi.fn(async () => ({ data: rows, error })),
  };
  return query;
}

describe("territorial scope authorization", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
  });

  it("returns only active, non-revoked assignments for the authenticated Clerk account", async () => {
    const query = createAssignmentQuery([
      { territory_type: "paris_arrondissement", territory_code: "4" },
    ]);
    getSupabaseAdminClientMock.mockReturnValue({
      from: vi.fn(() => query),
    });
    const { listActiveTerritorialAssignments } = await import("./territorial-scope");

    await expect(
      listActiveTerritorialAssignments("user-a", new Date("2026-12-30T12:00:00.000Z")),
    ).resolves.toEqual([
      { territoryType: "paris_arrondissement", territoryCode: "4" },
    ]);
    expect(query.eq).toHaveBeenNthCalledWith(1, "clerk_user_id", "user-a");
    expect(query.eq).toHaveBeenNthCalledWith(2, "territory_type", "paris_arrondissement");
    expect(query.lte).toHaveBeenCalledWith("valid_from", "2026-12-30T12:00:00.000Z");
    expect(query.is).toHaveBeenCalledWith("revoked_at", null);
    expect(query.or).toHaveBeenCalledWith(
      "valid_until.is.null,valid_until.gt.2026-12-30T12:00:00.000Z",
    );
  });

  it("allows an elu only for an assigned arrondissement", async () => {
    getSupabaseAdminClientMock.mockReturnValue({
      from: vi.fn(() =>
        createAssignmentQuery([
          { territory_type: "paris_arrondissement", territory_code: "4" },
        ]),
      ),
    });
    const { resolveTerritorialScopeAccess } = await import("./territorial-scope");

    await expect(
      resolveTerritorialScopeAccess({
        clerkUserId: "user-a",
        activeRole: "elu",
        requestedScope: { kind: "arrondissement", value: "04" },
      }),
    ).resolves.toEqual({
      ok: true,
      scope: { kind: "arrondissement", value: "4" },
      privateResponse: true,
    });

    await expect(
      resolveTerritorialScopeAccess({
        clerkUserId: "user-a",
        activeRole: "elu",
        requestedScope: { kind: "arrondissement", value: "5" },
      }),
    ).resolves.toEqual({ ok: false, status: 403 });
  });

  it("preserves existing non-elu report scope behavior", async () => {
    const { resolveTerritorialScopeAccess } = await import("./territorial-scope");
    const requestedScope = { kind: "global" as const, value: null };

    await expect(
      resolveTerritorialScopeAccess({
        clerkUserId: "user-a",
        activeRole: "coordinateur",
        requestedScope,
      }),
    ).resolves.toEqual({
      ok: true,
      scope: requestedScope,
      privateResponse: false,
    });
    expect(getSupabaseAdminClientMock).not.toHaveBeenCalled();
  });

  it("fails closed when the user has no active or non-revoked assignment", async () => {
    getSupabaseAdminClientMock.mockReturnValue({
      from: vi.fn(() => createAssignmentQuery([])),
    });
    const { resolveTerritorialScopeAccess } = await import("./territorial-scope");

    await expect(
      resolveTerritorialScopeAccess({
        clerkUserId: "user-a",
        activeRole: "elu",
        requestedScope: { kind: "arrondissement", value: "4" },
      }),
    ).resolves.toEqual({ ok: false, status: 403 });
  });

  it("rejects global and malformed scopes and fails closed on lookup errors", async () => {
    getSupabaseAdminClientMock.mockReturnValue({
      from: vi.fn(() => createAssignmentQuery([
        { territory_type: "paris_arrondissement", territory_code: "4" },
      ])),
    });
    const { resolveTerritorialScopeAccess } = await import("./territorial-scope");

    await expect(
      resolveTerritorialScopeAccess({
        clerkUserId: "user-a",
        activeRole: "elu",
        requestedScope: { kind: "global", value: null },
      }),
    ).resolves.toEqual({ ok: false, status: 403 });
    await expect(
      resolveTerritorialScopeAccess({
        clerkUserId: "user-a",
        activeRole: "elu",
        requestedScope: { kind: "arrondissement", value: "21" },
      }),
    ).resolves.toEqual({ ok: false, status: 403 });
    await expect(
      resolveTerritorialScopeAccess({
        clerkUserId: "user-a",
        activeRole: "elu",
        requestedScope: { kind: "arrondissement", value: "4e0" },
      }),
    ).resolves.toEqual({ ok: false, status: 403 });

    getSupabaseAdminClientMock.mockReturnValue({
      from: vi.fn(() => createAssignmentQuery([], new Error("database unavailable"))),
    });
    await expect(
      resolveTerritorialScopeAccess({
        clerkUserId: "user-a",
        activeRole: "elu",
        requestedScope: { kind: "arrondissement", value: "4" },
      }),
    ).resolves.toEqual({ ok: false, status: 503 });
  });
});
