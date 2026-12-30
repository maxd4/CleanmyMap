import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ checkAdminAccess: vi.fn(), getSupabaseServerClient: vi.fn() }));
vi.mock("@/lib/admin/access", () => ({ checkAdminAccess: mocks.checkAdminAccess }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: mocks.getSupabaseServerClient }));

import XpAuditPage from "./page";

describe("XP audit admin route", () => {
  beforeEach(() => vi.clearAllMocks());

  it("checks administrator access before opening Supabase", async () => {
    mocks.checkAdminAccess.mockRejectedValue(new Error("access denied"));
    await expect(XpAuditPage({})).rejects.toThrow("access denied");
    expect(mocks.getSupabaseServerClient).not.toHaveBeenCalled();
  });
});
