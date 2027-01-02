import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const state = vi.hoisted(() => ({
  triageToken: "triage-agent-test-token-with-at-least-32-characters",
  imuOwnerUserId: "owner-1",
  reports: [] as Record<string, unknown>[],
  feedbackSelectedColumns: "",
  feedbackLimit: null as number | null,
  contactCount: 3 as number | null,
  erasureCount: 2 as number | null,
  failQuery: null as string | null,
  holdQueries: false,
  querySignals: [] as AbortSignal[],
  queryCalls: [] as {
    table: string;
    filters: { operator: "eq" | "neq" | "is"; column: string; value: unknown }[];
    signal: AbortSignal | null;
    limit: number | null;
  }[],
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
  const call = {
    table,
    filters: [] as { operator: "eq" | "neq" | "is"; column: string; value: unknown }[],
    signal: null as AbortSignal | null,
    limit: null as number | null,
  };
  state.queryCalls.push(call);
  const query: Record<string, unknown> = {
    select: vi.fn((columns: string) => {
      if (table === "community_bug_reports") state.feedbackSelectedColumns = columns;
      return query;
    }),
    is: vi.fn((column: string, value: unknown) => {
      call.filters.push({ operator: "is", column, value });
      return query;
    }),
    eq: vi.fn((column: string, value: unknown) => {
      call.filters.push({ operator: "eq", column, value });
      return query;
    }),
    neq: vi.fn((column: string, value: unknown) => {
      call.filters.push({ operator: "neq", column, value });
      return query;
    }),
    or: vi.fn(() => query),
    order: vi.fn(() => query),
    limit: vi.fn((limit: number) => { call.limit = limit; state.feedbackLimit = limit; return query; }),
    abortSignal: vi.fn((signal: AbortSignal) => { call.signal = signal; state.querySignals.push(signal); return query; }),
    insert: state.mutations,
    update: state.mutations,
    delete: state.mutations,
    then: (resolve: (value: unknown) => unknown, reject: (reason: unknown) => unknown) => {
      const requestTypeFilter = call.filters.find((filter) => filter.column === "request_type");
      const queryKey = table === "community_bug_reports" ? table : `contact_requests:${requestTypeFilter?.operator}`;
      const count = requestTypeFilter?.operator === "eq" ? state.erasureCount : state.contactCount;
      const result = state.failQuery === queryKey
        ? { data: null, count: null, error: { code: "fixture_error" } }
        : table === "community_bug_reports"
          ? { data: state.reports, error: null }
          : { data: null, count, error: null };
      const pending = state.holdQueries
        ? new Promise((_, abort) => {
          if (call.signal?.aborted) abort(call.signal.reason);
          else call.signal?.addEventListener("abort", () => abort(call.signal?.reason), { once: true });
        })
        : Promise.resolve(result);
      return pending.then(resolve, reject);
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
    state.feedbackLimit = null;
    state.contactCount = 3;
    state.erasureCount = 2;
    state.failQuery = null;
    state.holdQueries = false;
    state.querySignals = [];
    state.queryCalls = [];
    state.mutations.mockReset();
    requireAdminAccessMock.mockReset().mockResolvedValue({ ok: false, status: 401 });
    getCurrentUserIdentityMock.mockReset().mockResolvedValue(null);
    enforceServerRateLimitMock.mockReset().mockResolvedValue(null);
    getSupabaseServerClientMock.mockReset().mockReturnValue({ from: (table: string) => makeQuery(table) });
  });

  afterEach(() => vi.restoreAllMocks());

  it("rejects an unauthenticated request before reading data", async () => {
    const { GET } = await import("./route");
    const response = await GET(request());

    expect(response.status).toBe(401);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(getSupabaseServerClientMock).not.toHaveBeenCalled();
  });

  it("rejects a non-owner admin session", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    requireAdminAccessMock.mockResolvedValue({ ok: true, userId: "admin-2" });
    getCurrentUserIdentityMock.mockResolvedValue({ userId: "admin-2", role: "admin", activeRole: "admin" });
    const { GET } = await import("./route");

    const response = await GET(request());

    expect(response.status).toBe(403);
    expect(getSupabaseServerClientMock).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith(expect.stringContaining("imu_owner_authz_rejected"));
  });

  it("rejects an invalid bearer token", async () => {
    const { GET } = await import("./route");
    const response = await GET(request("", "Bearer invalid-token"));

    expect(response.status).toBe(401);
    expect(response.headers.get("WWW-Authenticate")).toBe("Bearer");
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

  it.each(["0", "01", "-1", "abc", "51"]) ("rejects limit %s", async (limit) => {
    const { GET } = await import("./route");
    const response = await GET(request(`?limit=${limit}`, `Bearer ${state.triageToken}`));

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
      countsOnly: { contact: 3, erasure_rgpd: 2 },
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
    expect(state.feedbackLimit).toBe(1);
    const contactCountQueries = state.queryCalls.filter((call) => call.table === "contact_requests");
    expect(contactCountQueries.map((call) => call.filters.find((filter) => filter.column === "request_type"))).toEqual([
      { operator: "neq", column: "request_type", value: "erasure" },
      { operator: "eq", column: "request_type", value: "erasure" },
    ]);
    expect(state.querySignals).toHaveLength(3);
    expect(state.querySignals.every((signal) => signal instanceof AbortSignal)).toBe(true);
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

  it("uses the default limit of 25", async () => {
    const { GET } = await import("./route");
    const response = await GET(request("", `Bearer ${state.triageToken}`));

    expect(response.status).toBe(200);
    expect(state.feedbackLimit).toBe(25);
  });

  it.each(["contact", "erasure"] as const) ("returns 503 when the %s count is null", async (category) => {
    if (category === "contact") state.contactCount = null;
    else state.erasureCount = null;
    const { GET } = await import("./route");
    const response = await GET(request("", `Bearer ${state.triageToken}`));

    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
  });

  it.each(["community_bug_reports", "contact_requests:neq", "contact_requests:eq"]) ("returns 503 when %s fails", async (queryKey) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    state.failQuery = queryKey;
    const { GET } = await import("./route");
    const response = await GET(request("", `Bearer ${state.triageToken}`));

    expect(response.status).toBe(503);
    const logs = log.mock.calls.map(([value]) => String(value)).join("\n");
    expect(logs).toContain("supabase_query_failed");
    expect(logs).not.toContain(state.triageToken);
  });

  it("does not infer an error by comparing disjoint contact and erasure counts", async () => {
    state.contactCount = 1;
    state.erasureCount = 4;
    const { GET } = await import("./route");
    const response = await GET(request("", `Bearer ${state.triageToken}`));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ countsOnly: { contact: 1, erasure_rgpd: 4 } });
  });

  it.each([-1, 1.5]) ("rejects invalid %s contact count", async (count) => {
    state.contactCount = count;
    const { GET } = await import("./route");
    const response = await GET(request("", `Bearer ${state.triageToken}`));

    expect(response.status).toBe(503);
  });

  it.each([
    { report_type: "unknown", source: "feedback_section", created_at: "2027-01-01T10:00:00.000Z", qualification_status: "pending" },
    { report_type: "bug", source: "feedback_section", created_at: "not-a-date", qualification_status: "pending" },
    { report_type: "bug", source: "feedback_section", created_at: "2027-01-01T10:00:00.000Z", qualification_status: "accepted" },
  ])("fails closed on malformed feedback rows", async (row) => {
    state.reports = [row];
    const { GET } = await import("./route");
    const response = await GET(request("", `Bearer ${state.triageToken}`));

    expect(response.status).toBe(503);
  });

  it("normalizes a null qualification status to pending", async () => {
    state.reports = [{ report_type: "bug", source: "feedback_section", created_at: "2027-01-01T10:00:00.000Z", qualification_status: null }];
    const { GET } = await import("./route");
    const response = await GET(request("", `Bearer ${state.triageToken}`));

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ feedbackOpen: [{ qualificationStatus: "pending" }] });
  });

  it("adds the Bearer challenge for Authorization: Basic and invalid bearer values", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { GET } = await import("./route");
    const basic = await GET(request("", "Basic not-a-bearer"));
    const invalidBearer = await GET(request("", "Bearer invalid-token"));

    expect(basic.status).toBe(401);
    expect(invalidBearer.status).toBe(401);
    expect(basic.headers.get("WWW-Authenticate")).toBe("Bearer");
    expect(invalidBearer.headers.get("WWW-Authenticate")).toBe("Bearer");
    const logs = log.mock.calls.map(([value]) => String(value)).join("\n");
    expect(logs).toContain("bearer_auth_rejected");
    expect(logs).not.toContain(state.triageToken);
  });

  it("preserves private response headers on rate limiting", async () => {
    const limited = new Response(JSON.stringify({ error: "Too many requests" }), { status: 429 });
    enforceServerRateLimitMock.mockResolvedValue(limited);
    const { GET } = await import("./route");
    const response = await GET(request());

    expect(response.status).toBe(429);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(response.headers.get("X-Content-Type-Options")).toBe("nosniff");
  });

  it("logs rate limiter and authorization exceptions without request data", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    enforceServerRateLimitMock.mockRejectedValueOnce(new Error("private detail"));
    const { GET } = await import("./route");
    const rateLimitFailure = await GET(request("", `Bearer ${state.triageToken}`));

    enforceServerRateLimitMock.mockResolvedValue(null);
    requireAdminAccessMock.mockRejectedValueOnce(new Error("private detail"));
    const authorizationFailure = await GET(request());
    const logs = log.mock.calls.map(([value]) => String(value)).join("\n");

    expect(rateLimitFailure.status).toBe(503);
    expect(authorizationFailure.status).toBe(503);
    expect(logs).toContain("triage_digest_failure");
    expect(logs).not.toContain("private detail");
    expect(logs).not.toContain(state.triageToken);
  });

  it("aborts timed out Supabase requests and returns 503", async () => {
    const controller = new AbortController();
    vi.spyOn(AbortSignal, "timeout").mockReturnValue(controller.signal);
    state.holdQueries = true;
    const { GET } = await import("./route");
    const responsePromise = GET(request("", `Bearer ${state.triageToken}`));
    await vi.waitFor(() => expect(state.querySignals).toHaveLength(3));
    controller.abort(new Error("timeout"));
    const response = await responsePromise;

    expect(response.status).toBe(503);
    expect(state.querySignals.every((signal) => signal.aborted)).toBe(true);
  });
});
