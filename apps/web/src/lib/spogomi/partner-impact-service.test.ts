import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const partnerMocks = vi.hoisted(() => ({ list: vi.fn().mockResolvedValue([]) }));
vi.mock("@/lib/partners/published-annuaire-entries-store", () => ({ listPublishedPartnerAnnuaireEntries: partnerMocks.list }));
import { listPublishedSpogomiPartnerImpacts, loadSpogomiOrganizerForAction, loadSpogomiPublicOrganizersForActions } from "./partner-impact-service";

function emptyPageSupabase(actionRows: unknown[] = []) {
  return { from: vi.fn(() => {
    const query = { select: vi.fn(() => query), eq: vi.fn(() => query), neq: vi.fn(() => query), in: vi.fn(() => query), order: vi.fn(() => query), range: vi.fn(async () => ({ data: [], count: 0, error: null })), maybeSingle: vi.fn(async () => ({ data: null, error: null })), then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: actionRows, error: null }).then(resolve) };
    return query;
  }) };
}

describe("SPOGOMI partner impact service", () => {
  it("returns no published impact when there are no public events and no organizer candidates", async () => {
    await expect(listPublishedSpogomiPartnerImpacts({ supabase: emptyPageSupabase() as never })).resolves.toEqual([]);
    await expect(loadSpogomiPublicOrganizersForActions({ supabase: emptyPageSupabase() as never, actionIds: [], eventTerritories: new Map() })).resolves.toEqual(new Map());
  });

  it("returns no organizer for an action without a public organizer identity", async () => {
    await expect(loadSpogomiOrganizerForAction({ supabase: emptyPageSupabase() as never, actionId: "action-1", eventTerritory: "Paris" })).resolves.toBeNull();
  });

  it("builds organizers from action data while keeping failed partner-directory reads optional", async () => {
    partnerMocks.list.mockResolvedValueOnce([{ id: "entry-1", publicationStatus: "accepted", verificationStatus: "verifie", organizerDirectoryId: "org-1", websiteUrl: "https://club.example" }]);
    const supabase = emptyPageSupabase([{ id: "action-1", organizer_id: "org-1", organizer_name: "Club", status: "approved", published_at: "2026-10-12T10:00:00Z", moderation_visibility: "visible" }]);
    const organizers = await loadSpogomiPublicOrganizersForActions({ supabase: supabase as never, actionIds: ["action-1", "action-1", "missing"], eventTerritories: new Map([["action-1", "Paris"]]) });
    expect(organizers.size).toBe(2);
    expect(organizers.get("action-1")).toMatchObject({ organizerId: "org-1", verifiedName: "Club" });
    expect(organizers.get("missing")).toBeNull();
    partnerMocks.list.mockRejectedValueOnce(new Error("directory unavailable"));
    const unavailable = await loadSpogomiPublicOrganizersForActions({ supabase: emptyPageSupabase([{ id: "action-2", organizer_id: "org-2", organizer_name: "Local club" }]) as never, actionIds: ["action-2"], eventTerritories: new Map() });
    expect(unavailable.get("action-2")).toBeNull();
  });
});
