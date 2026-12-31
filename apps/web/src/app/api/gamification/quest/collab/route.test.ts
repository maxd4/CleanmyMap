import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  client: vi.fn(),
  rateLimit: vi.fn(),
  getStatus: vi.fn(),
  enroll: vi.fn(),
  leave: vi.fn(),
}));

vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: mocks.auth }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: mocks.client }));
vi.mock("@/lib/rate-limit/server", () => ({ enforceServerRateLimitForAuthenticatedUser: mocks.rateLimit }));
vi.mock("@/lib/gamification/quest/quest-collab", () => ({
  getQuestCollabStatus: mocks.getStatus,
  enrollQuestCollabMember: mocks.enroll,
  leaveQuestCollabMember: mocks.leave,
}));

import { DELETE, GET, POST } from "./route";

const endpoint = "http://localhost/api/gamification/quest/collab";
const status = { isActive: true, isPaired: false, optedInAt: "2026-12-31T10:00:00Z", entryProofVerifiedAt: "2026-12-31T10:00:00Z" };

describe("quest collaboration API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.auth.mockResolvedValue({ ok: true, userId: "synthetic-user" });
    mocks.rateLimit.mockResolvedValue(null);
    mocks.client.mockReturnValue({});
    mocks.getStatus.mockResolvedValue(status);
    mocks.enroll.mockResolvedValue(status);
    mocks.leave.mockResolvedValue({ alreadyLeft: false });
  });

  it("keeps status private and refuses anonymous or unknown query requests before client creation", async () => {
    mocks.auth.mockResolvedValueOnce({ ok: false });
    expect((await GET(new Request(endpoint))).status).toBe(401);
    expect((await GET(new Request(`${endpoint}?userId=other`))).status).toBe(400);
    expect(mocks.client).not.toHaveBeenCalled();
    mocks.auth.mockResolvedValue({ ok: true, userId: "synthetic-user" });
    const response = await GET(new Request(endpoint));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual(status);
  });

  it("accepts only the strict enrollment intent and derives identity from the session", async () => {
    const invalid = await POST(new Request(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "enroll", userId: "other" }) }));
    expect(invalid.status).toBe(422);
    expect(mocks.enroll).not.toHaveBeenCalled();
    const response = await POST(new Request(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action: "enroll" }) }));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(mocks.enroll).toHaveBeenCalledWith(expect.anything(), "synthetic-user");
  });

  it("requires an empty leave request and reports only the caller's own result", async () => {
    const invalid = await DELETE(new Request(`${endpoint}?userId=other`, { method: "DELETE" }));
    expect(invalid.status).toBe(400);
    expect(mocks.leave).not.toHaveBeenCalled();
    const response = await DELETE(new Request(endpoint, { method: "DELETE" }));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ isActive: false, isPaired: false, alreadyLeft: false });
  });
});
