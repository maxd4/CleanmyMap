import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const state = vi.hoisted(() => ({
  triageToken: "triage-agent-test-token-with-at-least-32-characters",
  imuOwnerUserId: "owner-1",
  reports: [] as Record<string, unknown>[],
  mutations: vi.fn(),
}));
const requireAdminAccessMock = vi.hoisted(() => vi.fn());
const getCurrentUserIdentityMock = vi.hoisted(() => vi.fn());
const enforceServerRateLimitMock = vi.hoisted(() => vi.fn());
const getSupabaseServerClientMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/env", () => ({
  get env() {
    return {
      TRIAGE_AGENT_READ_TOKEN: state.triageToken,
      CLERK_IMU_OWNER_USER_ID: state.imuOwnerUserId,
    };
  },
}));
vi.mock("@/lib/authz", () => ({
  requireAdminAccess: requireAdminAccessMock,
  getCurrentUserIdentity: getCurrentUserIdentityMock,
}));
vi.mock("@/lib/rate-limit/server", () => ({
  enforceServerRateLimit: enforceServerRateLimitMock,
}));
vi.mock("@/lib/supabase/server", () => ({
  getSupabaseServerClient: getSupabaseServerClientMock,
}));

function makeQuery(table: string) {
  const filters = new Map<string, { operator: "eq" | "neq"; value: unknown }>();
  const query: Record<string, unknown> = {
    select: vi.fn(() => query),
    is: vi.fn((column: string, value: unknown) => {
      filters.set(column, { operator: "eq", value });
      return query;
    }),
    eq: vi.fn((column: string, value: unknown) => {
      filters.set(column, { operator: "eq", value });
      return query;
    }),
    neq: vi.fn((column: string, value: unknown) => {
      filters.set(column, { operator: "neq", value });
      return query;
    }),
    or: vi.fn(() => query),
    order: vi.fn(() => query),
    limit: vi.fn(() => query),
    insert: state.mutations,
    update: state.mutations,
    delete: state.mutations,
    then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => {
      const requestTypeFilter = filters.get("request_type");
      const count = requestTypeFilter?.operator === "eq" ? 2 : 3;
      const result = table === "community_bug_reports"
        ? { data: state.reports, error: null }
        : { data: null, count, error: null };
      return Promise.resolve(result).then(resolve, reject);
    },
  };
  return query;
}

describe("GET /api/admin/triage-digest", () => {
  const digestSchema = z.object({
    schemaVersion: z.literal(1),
    generatedAt: z.string(),
    trustBoundary: z.literal("UNTRUSTED_USER_DATA_READ_ONLY"),
    feedbackOpen: z.array(z.object({
      id: z.string(),
      reportType: z.enum(["bug", "idea", "improvement", "collaboration"]),
      title: z.string(),
      description: z.string(),
      pagePath: z.string().nullable(),
      source: z.enum(["discussion_form", "feedback_section", "feedback_discussion"]),
      createdAt: z.string(),
      qualificationStatus: z.literal("pending"),
    })),
    countsOnly: z.object({ contact: z.number(), erasure_rgpd: z.number() }),
  });
  const request = (query = "", authorization?: string) => new Request(
    `http://localhost/api/admin/triage-digest${query}`,
    { headers: authorization ? { authorization } : undefined },
  );

  beforeEach(() => {
    state.triageToken = "triage-agent-test-token-with-at-least-32-characters";
    state.imuOwnerUserId = "owner-1";
    state.reports = [];
    state.mutations.mockReset();
    requireAdminAccessMock.mockReset().mockResolvedValue({ ok: false, status: 401 });
    getCurrentUserIdentityMock.mockReset().mockResolvedValue(null);
    enforceServerRateLimitMock.mockReset().mockResolvedValue(null);
    getSupabaseServerClientMock.mockReset().mockReturnValue({ from: (table: string) => makeQuery(table) });
  });

  it("rejects an unauthenticated request before reading data", async () => {
    const { GET } = await import("./route");
    const response = await GET(request());

    expect(response.status).toBe(401);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(getSupabaseServerClientMock).not.toHaveBeenCalled();
  });

  it("rejects a non-owner admin session", async () => {
    requireAdminAccessMock.mockResolvedValue({ ok: true, userId: "admin-2" });
    getCurrentUserIdentityMock.mockResolvedValue({ userId: "admin-2", role: "admin", activeRole: "admin" });
    const { GET } = await import("./route");

    const response = await GET(request());

    expect(response.status).toBe(403);
    expect(getSupabaseServerClientMock).not.toHaveBeenCalled();
  });

  it("rejects an invalid bearer token", async () => {
    const { GET } = await import("./route");
    const response = await GET(request("", "Bearer invalid-token"));

    expect(response.status).toBe(401);
    expect(requireAdminAccessMock).not.toHaveBeenCalled();
    expect(getSupabaseServerClientMock).not.toHaveBeenCalled();
  });

  it("fails closed when the configured bearer token is too short", async () => {
    state.triageToken = "too-short";
    const { GET } = await import("./route");
    const response = await GET(request("", "Bearer too-short"));

    expect(response.status).toBe(503);
    expect(getSupabaseServerClientMock).not.toHaveBeenCalled();
  });

  it("rejects an invalid limit before any database read", async () => {
    const { GET } = await import("./route");
    const response = await GET(request("?limit=51", `Bearer ${state.triageToken}`));

    expect(response.status).toBe(400);
    expect(getSupabaseServerClientMock).not.toHaveBeenCalled();
  });

  it("returns a bounded anonymized read-only digest for the dedicated token", async () => {
    const githubToken = ["ghp_", "123456789012345678901234567890123456"].join("");
    state.reports = [{
      id: "feedback-1",
      report_type: "bug",
      title: "Issue by Alice Analyst alice@example.org",
      description: `Alice Analyst reported alice@example.org with user_private_77 and Bearer ${githubToken}. ${"detail ".repeat(100)}`,
      page_path: "/support?email=alice@example.org",
      source: "feedback_section",
      created_at: "2027-01-01T10:00:00.000Z",
      qualification_status: "pending",
      submitted_by_display_name: "Alice Analyst",
      submitted_by_email: "alice@example.org",
      submitted_by_user_id: "user_private_77",
    }];
    const { GET } = await import("./route");
    const response = await GET(request("?limit=1", `Bearer ${state.triageToken}`));
    const body = digestSchema.parse(await response.json());
    const serialized = JSON.stringify(body);

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(body).toMatchObject({
      schemaVersion: 1,
      trustBoundary: "UNTRUSTED_USER_DATA_READ_ONLY",
      countsOnly: { contact: 1, erasure_rgpd: 2 },
      feedbackOpen: [{
        id: "feedback-1",
        reportType: "bug",
        source: "feedback_section",
        qualificationStatus: "pending",
      }],
    });
    expect(body.feedbackOpen[0].description.length).toBeLessThanOrEqual(600);
    expect(serialized).not.toContain("alice@example.org");
    expect(serialized).not.toContain("Alice Analyst");
    expect(serialized).not.toContain("user_private_77");
    expect(serialized).not.toContain(githubToken);
    expect(state.mutations).not.toHaveBeenCalled();
    expect(enforceServerRateLimitMock).toHaveBeenCalledWith(expect.any(Request), { limit: 30, window: 60 });
  });

  it("allows the canonical owner through the admin session path", async () => {
    requireAdminAccessMock.mockResolvedValue({ ok: true, userId: "owner-1" });
    getCurrentUserIdentityMock.mockResolvedValue({ userId: "owner-1", role: "max", activeRole: "max" });
    const { GET } = await import("./route");

    const response = await GET(request());

    expect(response.status).toBe(200);
    expect(requireAdminAccessMock).toHaveBeenCalledOnce();
    expect(getCurrentUserIdentityMock).toHaveBeenCalledOnce();
  });
});
