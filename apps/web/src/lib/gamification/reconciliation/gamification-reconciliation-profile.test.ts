import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { loadReconciliationProfile } from "./gamification-reconciliation-profile";

describe("reconciliation profile snapshot", () => {
  it("loads the XP and revision fields needed for an idempotent update", async () => {
    const profile = { xp_total: 1.5, xp_pending: 0, xp_validated: 1.5,
      current_level: 2, potential_level: 2, current_applied_rules_revision: 20, updated_at: "revision" };
    const maybeSingle = vi.fn(async () => ({ data: profile, error: null }));
    const eq = vi.fn(() => ({ maybeSingle }));
    const select = vi.fn(() => ({ eq }));
    const from = vi.fn(() => ({ select }));
    expect(await loadReconciliationProfile({ from } as unknown as SupabaseClient, "owner")).toEqual(profile);
    expect(from).toHaveBeenCalledWith("progression_profiles");
    expect(select).toHaveBeenCalledWith(expect.stringContaining("xp_validated"));
    expect(eq).toHaveBeenCalledWith("user_id", "owner");
  });

  it("propagates read failures and distinguishes an absent profile", async () => {
    const maybeSingle = vi.fn().mockResolvedValueOnce({ data: null, error: { message: "unavailable" } })
      .mockResolvedValueOnce({ data: null, error: null });
    const supabase = { from: () => ({ select: () => ({ eq: () => ({ maybeSingle }) }) }) } as unknown as SupabaseClient;
    await expect(loadReconciliationProfile(supabase, "owner")).rejects.toThrow("unavailable");
    await expect(loadReconciliationProfile(supabase, "owner")).resolves.toBeNull();
  });
});
