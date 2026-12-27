import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ identity: vi.fn(), canManage: vi.fn(), supabase: vi.fn() }));
vi.mock("@/lib/authz", () => ({ getCurrentUserIdentity: mocks.identity }));
vi.mock("@/lib/actions/permissions", () => ({ canManageAction: mocks.canManage }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: mocks.supabase }));
import { canManageEvent, loadSpogomiEventBySlugForCurrentOrganizer, loadSpogomiEventBySlugForOrganizer, loadSpogomiEventForOrganizer } from "./preparation-event-access";

function client(eventResult: { data: unknown; error: unknown }, organizerResult: { data: unknown; error: unknown } = { data: [], error: null }) {
  const calls: string[] = [];
  const eventQuery: Record<string, unknown> = {};
  eventQuery.select = vi.fn(() => eventQuery);
  eventQuery.eq = vi.fn((column: string) => { calls.push(column); return eventQuery; });
  eventQuery.maybeSingle = vi.fn(async () => eventResult);
  const organizerQuery: Record<string, unknown> = {};
  organizerQuery.select = vi.fn(() => organizerQuery);
  organizerQuery.eq = vi.fn(() => organizerQuery);
  organizerQuery.then = (resolve: (value: typeof organizerResult) => unknown, reject?: (reason: unknown) => unknown) => Promise.resolve(organizerResult).then(resolve, reject);
  const database = { from: vi.fn((table: string) => table === "spogomi_events" ? eventQuery : organizerQuery) };
  return { database, calls, eventQuery, organizerQuery };
}

const event = { id: "event-1", action_id: "action-1", created_by_clerk_id: "creator-1", name: "SPOGOMI" };

describe("SPOGOMI preparation event access", () => {
  beforeEach(() => { vi.clearAllMocks(); mocks.canManage.mockReturnValue(true); });

  it("maps the current identity to the action ownership contract", () => {
    const identity = { userId: "user-1", role: "benevole", activeRole: "organizer" } as never;
    expect(canManageEvent(identity, { created_by_clerk_id: "creator-1" } as never, ["organizer-1"])).toBe(true);
    expect(mocks.canManage).toHaveBeenCalledWith({ userId: "user-1", role: "benevole", activeRole: "organizer" }, { createdByClerkId: "creator-1" }, ["organizer-1"]);
    canManageEvent(null as never, { created_by_clerk_id: null } as never, []);
    expect(mocks.canManage).toHaveBeenLastCalledWith({ userId: "", role: null, activeRole: null }, { createdByClerkId: null }, []);
  });

  it("loads by id or slug, returns absent events, and propagates each provider error", async () => {
    const absent = client({ data: null, error: null });
    await expect(loadSpogomiEventForOrganizer(absent.database as never, "event-1", "user-1")).resolves.toBeNull();
    expect(absent.calls).toEqual(["id"]);
    const bySlug = client({ data: event, error: null });
    mocks.identity.mockResolvedValue({ userId: "user-1", role: "admin", activeRole: null });
    await expect(loadSpogomiEventBySlugForOrganizer(bySlug.database as never, "paris", "user-1")).resolves.toEqual(event);
    expect(bySlug.calls).toEqual(["event_slug"]);
    const eventError = new Error("event provider");
    await expect(loadSpogomiEventForOrganizer(client({ data: null, error: eventError }).database as never, "event-1", "user-1")).rejects.toBe(eventError);
    const organizerError = new Error("organizer provider");
    const failedOrganizers = client({ data: event, error: null }, { data: null, error: organizerError });
    await expect(loadSpogomiEventForOrganizer(failedOrganizers.database as never, "event-1", "user-1")).rejects.toBe(organizerError);
  });

  it("fails closed for missing or mismatched identities and insufficient capabilities", async () => {
    const database = client({ data: event, error: null });
    mocks.identity.mockResolvedValueOnce(null);
    await expect(loadSpogomiEventForOrganizer(database.database as never, "event-1", "user-1")).resolves.toBe(false);
    mocks.identity.mockResolvedValueOnce({ userId: "someone-else", role: "admin", activeRole: null });
    await expect(loadSpogomiEventForOrganizer(database.database as never, "event-1", "user-1")).resolves.toBe(false);
    mocks.identity.mockResolvedValue({ userId: "user-1", role: "benevole", activeRole: null });
    mocks.canManage.mockReturnValue(false);
    await expect(loadSpogomiEventForOrganizer(database.database as never, "event-1", "user-1")).resolves.toBe(false);
  });

  it("uses the privileged server client for the current organizer wrapper", async () => {
    const database = client({ data: event, error: null });
    mocks.identity.mockResolvedValue({ userId: "user-1", role: "admin", activeRole: null });
    mocks.supabase.mockReturnValue(database.database);
    await expect(loadSpogomiEventBySlugForCurrentOrganizer("paris", "user-1")).resolves.toEqual(event);
    expect(mocks.supabase).toHaveBeenCalledWith(true);
  });
});
