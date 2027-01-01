import { beforeEach, describe, expect, it, vi } from "vitest";

const requireAdminAccessMock = vi.hoisted(() => vi.fn());
const getSupabaseAdminClientMock = vi.hoisted(() => vi.fn());
const loadRecordsMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/authz", () => ({ requireAdminAccess: requireAdminAccessMock }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseAdminClient: getSupabaseAdminClientMock }));
vi.mock("@/lib/admin/moderation/action-pollution-reference-records", () => ({ loadActionPollutionReferenceRecords: loadRecordsMock }));

describe("GET /api/admin/moderation/pollution-records", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    requireAdminAccessMock.mockResolvedValue({ ok: true, userId: "admin-1" });
    getSupabaseAdminClientMock.mockReturnValue({ rpc: vi.fn() });
    loadRecordsMock.mockResolvedValue({ items: [], hasMore: false, nextCursor: null });
  });

  it("checks admin access before reading service data", async () => {
    requireAdminAccessMock.mockResolvedValueOnce({ ok: false, status: 403, code: "forbidden" });
    const { GET } = await import("./route");
    const response = await GET(new Request("http://localhost/api/admin/moderation/pollution-records"));
    expect(response.status).toBe(403);
    expect(loadRecordsMock).not.toHaveBeenCalled();
  });

  it("bounds the cursor and uses one server-side records call", async () => {
    const { GET } = await import("./route");
    const invalid = await GET(new Request("http://localhost/api/admin/moderation/pollution-records?cursor=not-a-uuid"));
    expect(invalid.status).toBe(400);
    expect(loadRecordsMock).not.toHaveBeenCalled();
    const response = await GET(new Request("http://localhost/api/admin/moderation/pollution-records?limit=25"));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(loadRecordsMock).toHaveBeenCalledTimes(1);
    expect(loadRecordsMock).toHaveBeenCalledWith(getSupabaseAdminClientMock.mock.results[0]?.value, { afterActionId: null, limit: 25 });
  });
});
