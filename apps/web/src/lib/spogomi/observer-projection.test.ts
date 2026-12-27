import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ resolve: vi.fn(), hasCapability: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("./authorization", () => ({ resolveSpogomiEventAccess: mocks.resolve, hasSpogomiCapability: mocks.hasCapability }));
vi.mock("./team-referee-service", () => ({ loadSpogomiPublicTeamRefereeStatuses: vi.fn().mockResolvedValue(new Map()) }));
import { loadSpogomiObserverProjection } from "./observer-projection";

describe("SPOGOMI observer projection access boundary", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns null for an unavailable event and false without observer capability", async () => {
    const supabase = { from: vi.fn() };
    mocks.resolve.mockResolvedValueOnce(null);
    await expect(loadSpogomiObserverProjection({ supabase: supabase as never, eventId: "event-1", userId: "user-1" })).resolves.toBeNull();
    mocks.resolve.mockResolvedValueOnce({ event: { id: "event-1" } });
    mocks.hasCapability.mockReturnValueOnce(false);
    await expect(loadSpogomiObserverProjection({ supabase: supabase as never, eventId: "event-1", userId: "user-1" })).resolves.toBe(false);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it("returns empty public counts and event metadata for an authorized observer with no teams", async () => {
    mocks.resolve.mockResolvedValue({ event: { id: "event-1", name: "SPOGOMI", event_slug: null, mode: "casual", state: "upcoming", starts_at: "2026-10-12T09:00:00Z", ends_at: null, public_visibility: "published", public_results_visibility: "hidden" } });
    mocks.hasCapability.mockReturnValue(true);
    const from = vi.fn(() => {
      const query = { select: vi.fn(() => query), eq: vi.fn(() => query), order: vi.fn(() => query), range: vi.fn(() => query), then: (resolve: (value: unknown) => unknown) => Promise.resolve({ data: [], count: 0, error: null }).then(resolve) };
      return query;
    });
    const projection = await loadSpogomiObserverProjection({ supabase: { from } as never, eventId: "event-1", userId: "observer-1" });
    expect(projection).toMatchObject({ event: { eventSlug: null }, divisions: [], teams: [], participation: { registered: 0, present: 0 } });
  });
});
