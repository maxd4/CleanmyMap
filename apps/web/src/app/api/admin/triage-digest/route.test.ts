import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const state = vi.hoisted(() => ({
  triageToken: "triage-agent-test-token-with-at-least-32-characters",
  imuOwnerUserId: "owner-1",
  reports: [] as Record<string, unknown>[],
  feedbackSelectedColumns: "",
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
    select: vi.fn((columns: string) => {
      if (table === "community_bug_reports") state.feedbackSelectedColumns = columns;
      return query;
    }),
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
    schemaVersion: z.literal(2),
    generatedAt: z.string(),
    trustBoundary: z.literal("UNTRUSTED_USER_DATA_READ_ONLY"),
    feedbackOpen: z.array(z.object({
      reportType: z.enum(["bug", "idea", "improvement", "collaboration"]),
      source: z.enum(["discussion_form", "feedback_section", "feedback_discussion"]),
      createdOn: z.iso.date(),
      qualificationStatus: z.literal("pending"),
    }).strict()),
    countsOnly: z.object({ contact: z.number(), erasure_rgpd: z.number() }).strict(),
  }).strict();
  const request = (query = "", authorization?: string) => new Request(
    `http://localhost/api/admin/triage-digest${query}`,
    { headers: authorization ? { authorization } : undefined },
  );

  beforeEach(() => {
    state.triageToken = "triage-agent-test-token-with-at-least-32-characters";
    state.imuOwnerUserId = "owner-1";
    state.reports = [];
    state.feedbackSelectedColumns = "";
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

  it("returns the structured read-only digest for the dedicated token", async () => {
    state.reports = [{
      report_type: "bug",
      source: "feedback_section",
      created_at: "2027-01-01T10:00:00.000Z",
      qualification_status: "pending",
    }];
    const { GET } = await import("./route");
    const response = await GET(request("?limit=1", `Bearer ${state.triageToken}`));
    const rawBody: unknown = await response.json();
    const body = digestSchema.parse(rawBody);

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
    expect(body).toMatchObject({
      schemaVersion: 2,
      trustBoundary: "UNTRUSTED_USER_DATA_READ_ONLY",
      countsOnly: { contact: 1, erasure_rgpd: 2 },
      feedbackOpen: [{
        reportType: "bug",
        createdOn: "2027-01-01",
        source: "feedback_section",
        qualificationStatus: "pending",
      }],
    });
    expect(body.feedbackOpen).toEqual([{
      reportType: "bug",
      source: "feedback_section",
      createdOn: "2027-01-01",
      qualificationStatus: "pending",
    }]);
    expect(state.feedbackSelectedColumns).toBe("report_type, source, created_at, qualification_status");
    expect(state.mutations).not.toHaveBeenCalled();
    expect(enforceServerRateLimitMock).toHaveBeenCalledWith(expect.any(Request), { limit: 30, window: 60 });
  });

  it("does not return free-text PII or the report identifier", async () => {
    const githubToken = ["ghp_", "123456789012345678901234567890123456"].join("");
    const piiSamples = [
      "Alice Example",
      "alice.example@example.invalid",
      "+33 6 12 34 56 78",
      "12 rue des Lilas, 75011 Paris",
      "user_private_77",
      githubToken,
    ];
    state.reports = [{
      id: "feedback-1",
      report_type: "bug",
      title: `Issue by ${piiSamples.slice(0, 4).join("; ")}`,
      description: `Contact ${piiSamples.join("; ")}`,
      page_path: `/support?email=${encodeURIComponent(piiSamples[1])}`,
      source: "feedback_section",
      created_at: "2027-01-01T10:00:00.000Z",
      qualification_status: "pending",
      submitted_by_display_name: "Alice Example",
      submitted_by_email: "alice.example@example.invalid",
      submitted_by_user_id: "user_private_77",
    }];
    const { GET } = await import("./route");
    const response = await GET(request("?limit=1", `Bearer ${state.triageToken}`));
    const rawBody: unknown = await response.json();
    const body = digestSchema.parse(rawBody);
    const serialized = JSON.stringify(rawBody);

    expect(response.status).toBe(200);
    expect(body.feedbackOpen).toEqual([{
      reportType: "bug",
      source: "feedback_section",
      createdOn: "2027-01-01",
      qualificationStatus: "pending",
    }]);
    for (const pii of piiSamples) expect(serialized).not.toContain(pii);
    expect(serialized).not.toContain("feedback-1");
    expect(state.mutations).not.toHaveBeenCalled();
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
