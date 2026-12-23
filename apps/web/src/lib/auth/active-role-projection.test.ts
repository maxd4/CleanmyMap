import { afterEach, describe, expect, it, vi } from "vitest";

const { getSupabaseAdminClientMock } = vi.hoisted(() => ({
  getSupabaseAdminClientMock: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  getSupabaseAdminClient: getSupabaseAdminClientMock,
}));
vi.mock("@/lib/env", () => ({
  env: { CLERK_IMU_OWNER_USER_ID: "user_active_max" },
}));

import { syncActiveRoleProjectionToSupabase } from "./active-role-projection";

function createSupabaseMock(activeRole: string | null) {
  const update = vi.fn(() => chain);
  const maybeSingle = vi.fn(async () => ({
    data: { active_role_label: activeRole },
    error: null,
  }));
  const eq = vi.fn(() => chain);
  const select = vi.fn(() => chain);
  const chain = { select, eq, maybeSingle, update };
  return { supabase: { from: vi.fn(() => chain) }, eq, select, update };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("syncActiveRoleProjectionToSupabase", () => {
  it("projects ACTIVE_ROLE from Clerk and never writes role_label", async () => {
    const { supabase, eq, select, update } = createSupabaseMock(null);
    getSupabaseAdminClientMock.mockReturnValue(supabase);

    await expect(
      syncActiveRoleProjectionToSupabase({
        id: "user_active_admin",
        username: "active_admin",
        emailAddresses: [],
        publicMetadata: { role: "admin", activeRole: "admin" },
        privateMetadata: {},
        firstName: "Active",
        lastName: "Admin",
      } as never),
    ).resolves.toBe("admin");

    expect(update).toHaveBeenCalledWith({ active_role_label: "admin" });
    expect(supabase.from).toHaveBeenCalledWith("profiles");
    expect(select).toHaveBeenCalledWith("active_role_label");
    expect(eq).toHaveBeenCalledTimes(2);
    expect(eq).toHaveBeenNthCalledWith(1, "id", "user_active_admin");
    expect(eq).toHaveBeenNthCalledWith(2, "id", "user_active_admin");
    expect(update).not.toHaveBeenCalledWith(
      expect.objectContaining({ role_label: expect.anything() }),
    );
  });

  it("does not write an already-correct projection", async () => {
    const { supabase, update } = createSupabaseMock("max");
    getSupabaseAdminClientMock.mockReturnValue(supabase);

    await expect(
      syncActiveRoleProjectionToSupabase({
        id: "user_active_max",
        username: "active_max",
        emailAddresses: [],
        publicMetadata: { role: "max", activeRole: "max" },
        privateMetadata: {},
        firstName: "Active",
        lastName: "Max",
      } as never),
    ).resolves.toBe("max");

    expect(update).not.toHaveBeenCalled();
  });

  it("fails closed when Clerk cannot resolve a user", async () => {
    getSupabaseAdminClientMock.mockClear();
    await expect(syncActiveRoleProjectionToSupabase(null)).resolves.toBeNull();
    expect(getSupabaseAdminClientMock).not.toHaveBeenCalled();
  });
});
