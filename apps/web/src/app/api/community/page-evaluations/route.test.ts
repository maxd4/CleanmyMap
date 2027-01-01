import { beforeEach, describe, expect, it, vi } from "vitest";

const { auth, getSupabaseServerClient, query } = vi.hoisted(() => ({
  auth: vi.fn(),
  getSupabaseServerClient: vi.fn(),
  query: {
    select: vi.fn(),
    eq: vi.fn(),
    maybeSingle: vi.fn(),
    limit: vi.fn(),
    upsert: vi.fn(),
    single: vi.fn(),
    delete: vi.fn(),
    then: vi.fn(),
  },
}));

vi.mock("@clerk/nextjs/server", () => ({ auth }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient }));
vi.mock("@/lib/rate-limit/server", () => ({
  withServerRateLimit: (_request: Request, _config: unknown, handler: () => Promise<Response>) => handler(),
}));

import { DELETE, GET, PUT } from "./route";

function makeRequest(method: string, url = "https://cleanmymap.test/api/community/page-evaluations", body?: unknown) {
  return new Request(url, {
    method,
    ...(body === undefined ? {} : {
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
  });
}

describe("community page evaluation API", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getSupabaseServerClient.mockReturnValue({ from: () => query });
    query.select.mockReturnValue(query);
    query.eq.mockReturnValue(query);
    query.upsert.mockReturnValue(query);
    query.delete.mockReturnValue(query);
    query.maybeSingle.mockReturnValue(query);
    query.limit.mockReturnValue(query);
    query.single.mockReturnValue(query);
    query.then.mockImplementation((resolve: (value: unknown) => unknown) => resolve({ data: null, error: null }));
  });

  it("rejects an arbitrary URL or title as a target before reading the database", async () => {
    const response = await GET(makeRequest("GET", "https://cleanmymap.test/api/community/page-evaluations?pageId=%2Fadmin"));
    expect(response.status).toBe(422);
    expect(getSupabaseServerClient).not.toHaveBeenCalled();
  });

  it("returns only a masked public aggregate for fewer than five distinct accounts", async () => {
    query.then.mockImplementation((resolve: (value: unknown) => unknown) => resolve({
      data: [{ submitted_by_user_id: "private-user", utility_score: 9, requested_priority: "high", declared_frequency: "daily" }],
      error: null,
    }));
    const response = await GET(makeRequest("GET", "https://cleanmymap.test/api/community/page-evaluations?pageId=page-actions-new"));
    const body = await response.json() as {
      status: string;
      responseCount: number | null;
      utility: unknown;
      priority: unknown;
      frequency: unknown;
    };
    expect(response.status).toBe(200);
    expect(body).toEqual({ status: "insufficient", responseCount: null, utility: null, priority: null, frequency: null });
    expect(JSON.stringify(body)).not.toContain("private-user");
    expect(JSON.stringify(body)).not.toContain("submitted_by_user_id");
    expect(query.limit).toHaveBeenCalledWith(1000);
  });

  it("requires authentication for a personal evaluation read", async () => {
    auth.mockResolvedValue({ userId: null });
    const response = await GET(makeRequest("GET", "https://cleanmymap.test/api/community/page-evaluations?pageId=page-actions-new&mine=true"));
    expect(response.status).toBe(401);
    expect(getSupabaseServerClient).not.toHaveBeenCalled();
  });

  it("returns only the authenticated account's personal evaluation without shared caching", async () => {
    auth.mockResolvedValue({ userId: "clerk-owner" });
    query.then.mockImplementation((resolve: (value: unknown) => unknown) => resolve({ data: {
      submitted_by_user_id: "clerk-owner",
      utility_score: 8,
      requested_priority: "medium",
      declared_frequency: "weekly",
      created_at: "2027-01-01T00:00:00Z",
      updated_at: "2027-01-01T00:00:00Z",
    }, error: null }));

    const response = await GET(makeRequest("GET", "https://cleanmymap.test/api/community/page-evaluations?pageId=page-actions-new&mine=true"));

    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(query.eq).toHaveBeenNthCalledWith(2, "submitted_by_user_id", "clerk-owner");
    expect(await response.json()).toEqual({
      evaluation: {
        utilityScore: 8,
        requestedPriority: "medium",
        declaredFrequency: "weekly",
        createdAt: "2027-01-01T00:00:00Z",
        updatedAt: "2027-01-01T00:00:00Z",
      },
    });
  });

  it("rejects anonymous create and removal before accessing the database", async () => {
    auth.mockResolvedValue({ userId: null });
    const put = await PUT(makeRequest("PUT", undefined, {
      pageId: "page-actions-new",
      utilityScore: 5,
      requestedPriority: null,
      declaredFrequency: null,
    }));
    const remove = await DELETE(makeRequest("DELETE", undefined, { pageId: "page-actions-new" }));
    expect(put.status).toBe(401);
    expect(remove.status).toBe(401);
    expect(getSupabaseServerClient).not.toHaveBeenCalled();
  });

  it("rejects unexpected PUT fields before writing", async () => {
    auth.mockResolvedValue({ userId: "clerk-owner" });
    for (const unexpectedField of ["submittedByUserId", "submitted_by_user_id"]) {
      const response = await PUT(makeRequest("PUT", undefined, {
        pageId: "page-actions-new",
        utilityScore: 8,
        requestedPriority: "medium",
        declaredFrequency: "weekly",
        [unexpectedField]: "other-user",
      }));
      expect(response.status).toBe(400);
    }
    expect(getSupabaseServerClient).not.toHaveBeenCalled();
    expect(query.upsert).not.toHaveBeenCalled();
  });

  it("derives evaluation ownership from Clerk, caches privately, and returns the account evaluation", async () => {
    auth.mockResolvedValue({ userId: "clerk-owner" });
    query.then.mockImplementation((resolve: (value: unknown) => unknown) => resolve({ data: {
      submitted_by_user_id: "clerk-owner",
      utility_score: 8,
      requested_priority: "medium",
      declared_frequency: "weekly",
      created_at: "2027-01-01T00:00:00Z",
      updated_at: "2027-01-01T00:00:00Z",
    }, error: null }));
    const response = await PUT(makeRequest("PUT", undefined, {
      pageId: "page-actions-new",
      utilityScore: 8,
      requestedPriority: "medium",
      declaredFrequency: "weekly",
    }));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(query.upsert).toHaveBeenCalledWith(expect.objectContaining({ submitted_by_user_id: "clerk-owner" }), {
      onConflict: "page_id,submitted_by_user_id",
    });
    expect(await response.json()).toEqual({
      evaluation: {
        utilityScore: 8,
        requestedPriority: "medium",
        declaredFrequency: "weekly",
        createdAt: "2027-01-01T00:00:00Z",
        updatedAt: "2027-01-01T00:00:00Z",
      },
    });
  });

  it("rejects unexpected DELETE fields before writing", async () => {
    auth.mockResolvedValue({ userId: "clerk-owner" });
    const response = await DELETE(makeRequest("DELETE", undefined, {
      pageId: "page-actions-new",
      submitted_by_user_id: "other-user",
    }));
    expect(response.status).toBe(400);
    expect(getSupabaseServerClient).not.toHaveBeenCalled();
    expect(query.delete).not.toHaveBeenCalled();
  });

  it("scopes removal to the authenticated account and selected page", async () => {
    auth.mockResolvedValue({ userId: "clerk-owner" });
    query.then.mockImplementation((resolve: (value: unknown) => unknown) => resolve({ error: null }));
    const response = await DELETE(makeRequest("DELETE", undefined, { pageId: "page-actions-new" }));
    expect(response.status).toBe(200);
    expect(query.eq).toHaveBeenNthCalledWith(1, "page_id", "page-actions-new");
    expect(query.eq).toHaveBeenNthCalledWith(2, "submitted_by_user_id", "clerk-owner");
  });
});
