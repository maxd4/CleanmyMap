import { beforeEach, describe, expect, it, vi } from "vitest";

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
const { getEligibility, isAllowed } = vi.hoisted(() => ({ getEligibility: vi.fn(), isAllowed: vi.fn() }));
const { loadCatalog, loadStats, listBadges } = vi.hoisted(() => ({ loadCatalog: vi.fn(), loadStats: vi.fn(), listBadges: vi.fn() }));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseAdminClient: () => ({ rpc }) }));
vi.mock("@/lib/minor-consent-server", () => ({ getUserOptionalConsentEligibility: getEligibility }));
vi.mock("@/lib/minor-consent", () => ({ isOptionalConsentTreatmentAllowed: isAllowed }));
vi.mock("@/lib/gamification/progression/gamification-catalog-loader", () => ({ loadGamificationCatalog: loadCatalog }));
vi.mock("@/lib/gamification/progression/leaderboard-badges", () => ({ listCurrentLeaderboardBadges: listBadges }));
vi.mock("@/lib/gamification/progression/progression-user-stats", () => ({ loadUserProgressionStats: loadStats }));

import { loadPublicMemberProfile } from "./profile-publication";

const activeRow = {
  profile_id: "user-canonical-1",
  display_name: " Camille ",
  handle: "camille_verte",
  previous_handle: "camille_old",
  avatar_url: "https://cdn.example.test/avatar.png",
  bio: "Profil public",
  share_gamification: true,
  gamification_level: 4,
  gamification_xp_validated: 120,
  share_activity: true,
  activity_confirmed_actions: 3,
  activity_actions: [{ date: "2026-12-30", type: "Nettoyage" }],
  activity_actions_has_more: true,
  territory_label: "Paris",
};

describe("loadPublicMemberProfile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rpc.mockResolvedValue({ data: [activeRow], error: null });
    loadCatalog.mockResolvedValue([]);
    listBadges.mockReturnValue([{ id: "current-public", title: "Action fiable", kind: "grade" }]);
    loadStats.mockResolvedValue({ verifiedContributionFamilies: ["participation", "moderation"] });
    getEligibility.mockResolvedValue({ status: "verified", ageBand: "15_or_over", parentalConsentVerified: false });
    isAllowed.mockReturnValue(true);
  });

  it("uses canonical handle and returns only the bounded projection for an eligible account", async () => {
    const result = await loadPublicMemberProfile(" Camille_Verte ", 3);

    expect(rpc).toHaveBeenCalledWith("read_public_member_profile_v2", { p_handle: "camille_verte", p_actions_page: 3 });
    expect(result).toEqual({
      profileId: "user-canonical-1", displayName: "Camille", handle: "camille_verte",
      previousHandle: "camille_old", avatarUrl: "https://cdn.example.test/avatar.png",
      bio: "Profil public", gamification: { level: 4, xpValidated: 120, badges: [{ id: "current-public", title: "Action fiable", kind: "grade" }] },
      activity: { confirmedActions: 3, actions: [{ date: "2026-12-30", type: "Nettoyage" }], page: 3, hasMore: true, contributions: ["participation"] }, territory: "Paris",
    });
    expect(loadCatalog).toHaveBeenCalledWith(expect.anything(), "user-canonical-1");
    expect(loadStats).toHaveBeenCalledWith(expect.anything(), "user-canonical-1");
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

  it("keeps independent consents off and does not read badge or contribution sources", async () => {
    rpc.mockResolvedValue({ data: [{ ...activeRow, share_gamification: false, share_activity: false, gamification_level: null, gamification_xp_validated: null, activity_confirmed_actions: null, activity_actions: [], activity_actions_has_more: false }], error: null });

    const result = await loadPublicMemberProfile("camille_verte");

    expect(result?.gamification).toBeNull();
    expect(result?.activity).toBeNull();
    expect(loadCatalog).not.toHaveBeenCalled();
    expect(loadStats).not.toHaveBeenCalled();
  });

  it("loads only the independently enabled gamification and activity source", async () => {
    rpc.mockResolvedValue({ data: [{ ...activeRow, share_gamification: true, share_activity: false, activity_confirmed_actions: null, activity_actions: [], activity_actions_has_more: false }], error: null });

    const result = await loadPublicMemberProfile("camille_verte");

    expect(result?.gamification?.badges).toHaveLength(1);
    expect(result?.activity).toBeNull();
    expect(loadCatalog).toHaveBeenCalledOnce();
    expect(loadStats).not.toHaveBeenCalled();
  });

  it("does not reveal action-derived contribution families without eligible public actions", async () => {
    rpc.mockResolvedValue({ data: [{ ...activeRow, activity_confirmed_actions: 0, activity_actions: [], activity_actions_has_more: false }], error: null });
    loadStats.mockResolvedValue({ verifiedContributionFamilies: ["participation", "organisation", "learning"] });

    const result = await loadPublicMemberProfile("camille_verte");

    expect(result?.activity?.contributions).toEqual(["learning"]);
  });

  it("normalizes RPC failures to an unavailable error without forwarding SQL details", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "private SQL detail" } });

    await expect(loadPublicMemberProfile("camille_verte")).rejects.toThrow("public_member_profile_unavailable");
    await expect(loadPublicMemberProfile("camille_verte")).rejects.not.toThrow("private SQL detail");
  });
});
