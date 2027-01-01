import { beforeEach, describe, expect, it, vi } from "vitest";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
const { getEligibility, isAllowed } = vi.hoisted(() => ({ getEligibility: vi.fn(), isAllowed: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseAdminClient: () => ({ rpc }) }));
vi.mock("@/lib/minor-consent-server", () => ({ getUserOptionalConsentEligibility: getEligibility }));
vi.mock("@/lib/minor-consent", () => ({ isOptionalConsentTreatmentAllowed: isAllowed }));

import { loadPublicMemberProfile } from "./profile-publication";

const activeRow = {
  profile_id: "user-canonical-1",
  display_name: " Camille ",
  handle: "camille_verte",
  previous_handle: "camille_old",
  avatar_url: "https://cdn.example.test/avatar.png",
  bio: "Profil public",
  gamification_level: 4,
  gamification_xp_validated: 120,
  activity_confirmed_actions: 3,
  territory_label: "Paris",
};

describe("loadPublicMemberProfile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rpc.mockResolvedValue({ data: [activeRow], error: null });
    getEligibility.mockResolvedValue({ status: "verified", ageBand: "15_or_over", parentalConsentVerified: false });
    isAllowed.mockReturnValue(true);
  });

  it("uses canonical handle and returns only the bounded projection for an eligible account", async () => {
    const result = await loadPublicMemberProfile(" Camille_Verte ");

    expect(rpc).toHaveBeenCalledWith("read_public_member_profile", { p_handle: "camille_verte" });
    expect(result).toEqual({
      profileId: "user-canonical-1", displayName: "Camille", handle: "camille_verte",
      previousHandle: "camille_old", avatarUrl: "https://cdn.example.test/avatar.png",
      bio: "Profil public", gamification: { level: 4, xpValidated: 120 },
      activity: { confirmedActions: 3 }, territory: "Paris",
    });
  });

  it("fails closed for ineligible age or a forged handle", async () => {
    isAllowed.mockReturnValue(false);
    await expect(loadPublicMemberProfile("camille_verte")).resolves.toBeNull();
    expect(getEligibility).toHaveBeenCalledWith("user-canonical-1");
    expect(rpc).not.toHaveBeenCalledWith("read_public_member_profile", { p_handle: "camille_verte!!" });
    await expect(loadPublicMemberProfile("camille_verte!!")).resolves.toBeNull();
  });

  it("does not return a profile when the canonical projection is absent", async () => {
    rpc.mockResolvedValue({ data: [], error: null });

    await expect(loadPublicMemberProfile("camille_verte")).resolves.toBeNull();
    expect(getEligibility).not.toHaveBeenCalled();
  });
});
