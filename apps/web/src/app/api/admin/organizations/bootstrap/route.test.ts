import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireAdminAccess: vi.fn(), rateLimit: vi.fn(), resolveActionOrganizer: vi.fn(),
  from: vi.fn(), rpc: vi.fn(), getUser: vi.fn(), getUserList: vi.fn(),
}));
vi.mock("@/lib/authz", () => ({ requireAdminAccess: mocks.requireAdminAccess }));
vi.mock("@/lib/rate-limit/server", () => ({ enforceServerRateLimitForAuthenticatedUser: mocks.rateLimit }));
vi.mock("@/lib/actions/organizer-directory-registry", () => ({ resolveActionOrganizer: mocks.resolveActionOrganizer }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: () => ({ from: mocks.from, rpc: mocks.rpc }) }));
vi.mock("@clerk/nextjs/server", () => ({ clerkClient: async () => ({ users: { getUser: mocks.getUser, getUserList: mocks.getUserList } }) }));

const requestBody = { entryId: "entry-alpha", organizerRef: "alpha-ref", mandateVerified: true, requestId: "00000000-0000-4000-8000-000000000001" };
const entry = { source_request_id: "request-alpha", publication_status: "accepted" };
const source = { submitted_by_user_id: "submitter-a", status: "accepted", organization_type: "entreprise", legal_identity: "alpha-ref", organization_name: "Alpha Corp" };

function makeFromMock(overrides: { reportData?: unknown; reportError?: unknown; sourceData?: unknown; entryData?: unknown } = {}) {
  return (table: string) => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      limit: () => chain,
      maybeSingle: async () => {
        if (table === "partner_annuaire_entries") {
          return { data: overrides.entryData !== undefined ? overrides.entryData : entry, error: null };
        }
        if (table === "organization_environmental_reports") {
          return { data: overrides.reportData ?? null, error: overrides.reportError ?? null };
        }
        return { data: overrides.sourceData !== undefined ? overrides.sourceData : source, error: null };
      },
    };
    return chain;
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.requireAdminAccess.mockResolvedValue({ ok: true, userId: "admin-session" });
  mocks.rateLimit.mockResolvedValue(null);
  mocks.resolveActionOrganizer.mockResolvedValue({ organizerId: "alpha-ref" });
  mocks.getUser.mockResolvedValue({ id: "submitter-a" });
  mocks.getUserList.mockResolvedValue({ data: [] });
  mocks.from.mockImplementation(makeFromMock());
  mocks.rpc.mockResolvedValue({ data: "00000000-0000-4000-8000-000000000010", error: null });
});
afterEach(() => vi.clearAllMocks());

describe("admin organization bootstrap mandate boundary", () => {
  it("requires an admin before reading partner data", async () => {
    mocks.requireAdminAccess.mockResolvedValue({ ok: false, status: 403 });
    const { GET, POST } = await import("./route");
    const listResponse = await GET(new Request("https://example.test/api/admin/organizations/bootstrap"));
    const response = await POST(new Request("https://example.test/api/admin/organizations/bootstrap", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(requestBody),
    }));
    expect(listResponse.status).toBe(403);
    expect(response.status).toBe(403);
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it("lists only accepted company applications and omits Clerk account identifiers", async () => {
    mocks.rpc.mockResolvedValue({ data: [{
      entry_id: "entry-alpha", submitted_by_clerk_id: "submitter-a", organization_name: "Alpha",
      organization_type: "entreprise", legal_identity: "alpha-ref",
    }], error: null });
    mocks.getUserList.mockResolvedValue({ data: [{
      id: "submitter-a", primaryEmailAddressId: "email-a",
      emailAddresses: [{ id: "email-a", emailAddress: "owner@example.test" }],
    }] });

    const { GET } = await import("./route");
    const response = await GET(new Request("https://example.test/api/admin/organizations/bootstrap"));
    const body = await response.json();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(body.applications).toEqual([{
      entryId: "entry-alpha", organizationName: "Alpha", legalIdentity: "alpha-ref",
      organizationType: "entreprise", applicantEmail: "owner@example.test", applicantAccountAvailable: true,
    }]);
    expect(JSON.stringify(body)).not.toContain("submitter-a");
    expect(mocks.rpc).toHaveBeenCalledWith("list_organization_bootstrap_queue");
  });

  it("returns a safe unavailable response when the queue or applicant lookup fails", async () => {
    const { GET } = await import("./route");
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "XX000" } });
    const databaseFailure = await GET(new Request("https://example.test/api/admin/organizations/bootstrap"));
    expect(databaseFailure.status).toBe(503);
    expect(await databaseFailure.json()).toEqual({ error: "Demandes indisponibles." });

    mocks.rpc.mockResolvedValueOnce({ data: [{
      entry_id: "entry-alpha", submitted_by_clerk_id: "submitter-a", organization_name: "Alpha",
      organization_type: "entreprise", legal_identity: "alpha-ref",
    }], error: null });
    mocks.getUserList.mockRejectedValueOnce(new Error("provider detail must not escape"));
    const providerFailure = await GET(new Request("https://example.test/api/admin/organizations/bootstrap"));
    expect(providerFailure.status).toBe(503);
    expect(JSON.stringify(await providerFailure.json())).not.toContain("provider detail");
  });

  it("keeps the private queue no-store when rate limited", async () => {
    mocks.rateLimit.mockResolvedValueOnce(new Response("slow down", { status: 429 }));
    const { GET } = await import("./route");
    const response = await GET(new Request("https://example.test/api/admin/organizations/bootstrap"));
    expect(response.status).toBe(429);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("returns an empty queue when the RPC has no rows", async () => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: null });
    const { GET } = await import("./route");
    const response = await GET(new Request("https://example.test/api/admin/organizations/bootstrap"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ applications: [], hasMore: false });
    expect(mocks.getUserList).not.toHaveBeenCalled();
  });

  it("rejects a mismatch between the accepted application identity and actual organizer", async () => {
    mocks.from.mockImplementation((table: string) => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({
        data: table === "partner_annuaire_entries" ? entry : { ...source, legal_identity: "different-ref" }, error: null,
      }) }) }),
    }));
    const { POST } = await import("./route");
    const response = await POST(new Request("https://example.test/api/admin/organizations/bootstrap", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(requestBody),
    }));
    expect(response.status).toBe(409);
    expect(mocks.getUser).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("rejects an organizer directory result that differs from the reviewed reference", async () => {
    mocks.resolveActionOrganizer.mockResolvedValueOnce({ organizerId: "different-ref" });
    const { POST } = await import("./route");
    const response = await POST(new Request("https://example.test/api/admin/organizations/bootstrap", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(requestBody),
    }));
    expect(response.status).toBe(409);
    expect(mocks.from).toHaveBeenCalledWith("partner_annuaire_entries");
    expect(mocks.getUser).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("maps unexpected organizer resolution failures to a safe unavailable response", async () => {
    mocks.resolveActionOrganizer.mockRejectedValueOnce(new Error("private organizer lookup detail"));
    const { POST } = await import("./route");
    const response = await POST(new Request("https://example.test/api/admin/organizations/bootstrap", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(requestBody),
    }));
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: "Activation non aboutie." });
  });

  it("bootstraps only after exact mandate, organizer and submitting-account checks", async () => {
    const { POST } = await import("./route");
    const response = await POST(new Request("https://example.test/api/admin/organizations/bootstrap", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(requestBody),
    }));
    expect(response.status).toBe(200);
    expect(mocks.getUser).toHaveBeenCalledWith("submitter-a");
    expect(mocks.rpc).toHaveBeenCalledWith("bootstrap_organization_atomic", {
      p_entry: "entry-alpha", p_ref: "alpha-ref", p_actor: "admin-session", p_request: requestBody.requestId, p_founder: false,
    });
  });

  it("initializes CleanMyMap founder report atomically and rejects non-CleanMyMap founder flag", async () => {
    const { POST } = await import("./route");
    const nonCmm = await POST(new Request("https://example.test/api/admin/organizations/bootstrap", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...requestBody, cleanMyMapFounderVerified: true }),
    }));
    expect(nonCmm.status).toBe(409);
    expect(mocks.rpc).not.toHaveBeenCalled();

    mocks.from.mockImplementation(makeFromMock({
      sourceData: { ...source, organization_name: "CleanMyMap" },
      reportData: null,
    }));
    const cmmFalse = await POST(new Request("https://example.test/api/admin/organizations/bootstrap", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...requestBody, cleanMyMapFounderVerified: false }),
    }));
    expect(cmmFalse.status).toBe(200);
    expect(await cmmFalse.json()).toEqual({
      organizationId: "00000000-0000-4000-8000-000000000010",
      founderReportInitialized: false,
      pendingReportRecovery: true,
    });

    mocks.from.mockImplementation(makeFromMock({
      sourceData: { ...source, organization_name: "CleanMyMap" },
      reportData: { id: "report-2027" },
    }));
    const cmm = await POST(new Request("https://example.test/api/admin/organizations/bootstrap", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...requestBody, cleanMyMapFounderVerified: true }),
    }));
    expect(cmm.status).toBe(200);
    expect(await cmm.json()).toEqual({
      organizationId: "00000000-0000-4000-8000-000000000010",
      founderReportInitialized: true,
      pendingReportRecovery: false,
    });
    expect(mocks.rpc).toHaveBeenCalledWith("bootstrap_organization_atomic", {
      p_entry: "entry-alpha", p_ref: "alpha-ref", p_actor: "admin-session", p_request: requestBody.requestId, p_founder: true,
    });
    expect(mocks.rpc).toHaveBeenCalledTimes(2);

    // Idempotent replay with cleanMyMapFounderVerified=false reflects persisted 2027 report=true
    const idempotentReplay = await POST(new Request("https://example.test/api/admin/organizations/bootstrap", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...requestBody, cleanMyMapFounderVerified: false }),
    }));
    expect(idempotentReplay.status).toBe(200);
    expect(await idempotentReplay.json()).toEqual({
      organizationId: "00000000-0000-4000-8000-000000000010",
      founderReportInitialized: true,
      pendingReportRecovery: false,
    });

    // Persisted report query failure returns null state without masking organization activation
    mocks.from.mockImplementation(makeFromMock({
      sourceData: { ...source, organization_name: "CleanMyMap" },
      reportError: { message: "report lookup failed" },
    }));
    const unknownState = await POST(new Request("https://example.test/api/admin/organizations/bootstrap", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...requestBody, cleanMyMapFounderVerified: true }),
    }));
    expect(unknownState.status).toBe(200);
    expect(await unknownState.json()).toEqual({
      organizationId: "00000000-0000-4000-8000-000000000010",
      founderReportInitialized: null,
      pendingReportRecovery: null,
    });
  });

  it("blocks rate-limited and malformed activation requests before reading organization data", async () => {
    const { POST } = await import("./route");
    mocks.rateLimit.mockResolvedValueOnce(new Response("slow down", { status: 429 }));
    const limited = await POST(new Request("https://example.test/api/admin/organizations/bootstrap", { method: "POST", body: JSON.stringify(requestBody) }));
    expect(limited.status).toBe(429);
    expect(limited.headers.get("cache-control")).toBe("private, no-store");
    const malformed = await POST(new Request("https://example.test/api/admin/organizations/bootstrap", { method: "POST", body: "{" }));
    expect(malformed.status).toBe(400);
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it.each([["42501", 403], ["23505", 409], ["22023", 409], ["XX000", 503]] as const)("maps activation RPC error %s to HTTP %s", async (code, status) => {
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code } });
    const { POST } = await import("./route");
    const response = await POST(new Request("https://example.test/api/admin/organizations/bootstrap", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(requestBody),
    }));
    expect(response.status).toBe(status);
    expect(JSON.stringify(await response.json())).not.toContain(code);
  });

  it("enforces mandate, identity, founder, and error boundaries on directory claim review", async () => {
    const { POST } = await import("./route");
    const claimId = "00000000-0000-4000-8000-000000000099";
    const claimRow = {
      claim_id: claimId,
      claimant: "claimant-a",
      organization_type: "entreprise",
      organization_name: "Alpha Corp",
      legal_identity: "alpha-ref",
    };

    const unverifiedApproval = await POST(new Request("https://example.test/api/admin/organizations/bootstrap", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ claimId, approve: true, organizerRef: "alpha-ref", mandateVerified: false, requestId: requestBody.requestId }),
    }));
    expect(unverifiedApproval.status).toBe(400);
    expect(mocks.rpc).not.toHaveBeenCalled();

    mocks.rpc.mockResolvedValueOnce({ data: [claimRow], error: null });
    const nonFounderApproval = await POST(new Request("https://example.test/api/admin/organizations/bootstrap", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ claimId, approve: true, organizerRef: "alpha-ref", mandateVerified: true, founderVerified: true, requestId: requestBody.requestId }),
    }));
    expect(nonFounderApproval.status).toBe(409);
    expect(mocks.rpc).toHaveBeenCalledTimes(1);

    mocks.rpc.mockResolvedValueOnce({ data: [claimRow], error: null });
    const mismatchedIdentity = await POST(new Request("https://example.test/api/admin/organizations/bootstrap", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ claimId, approve: true, organizerRef: "other-ref", mandateVerified: true, requestId: requestBody.requestId }),
    }));
    expect(mismatchedIdentity.status).toBe(409);
    expect(mocks.getUser).not.toHaveBeenCalled();

    mocks.rpc.mockResolvedValueOnce({ data: [{ ...claimRow, organization_name: "CleanMyMap" }], error: null });
    mocks.rpc.mockResolvedValueOnce({ data: null, error: null });
    const approvedClaim = await POST(new Request("https://example.test/api/admin/organizations/bootstrap", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ claimId, approve: true, organizerRef: "alpha-ref", mandateVerified: true, founderVerified: true, requestId: requestBody.requestId }),
    }));
    expect(approvedClaim.status).toBe(200);
    expect(mocks.getUser).toHaveBeenCalledWith("claimant-a");
    expect(mocks.rpc).toHaveBeenLastCalledWith("review_organization_directory_claim", {
      p_claim: claimId,
      p_ref: "alpha-ref",
      p_admin: "admin-session",
      p_approve: true,
      p_request: requestBody.requestId,
      p_founder: true,
    });

    mocks.rpc.mockResolvedValueOnce({ data: [claimRow], error: null });
    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "42501" } });
    const forbiddenClaim = await POST(new Request("https://example.test/api/admin/organizations/bootstrap", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ claimId, approve: false, organizerRef: null, mandateVerified: false, requestId: requestBody.requestId }),
    }));
    expect(forbiddenClaim.status).toBe(403);
    expect(mocks.rpc).toHaveBeenLastCalledWith("review_organization_directory_claim", {
      p_claim: claimId,
      p_ref: null,
      p_admin: "admin-session",
      p_approve: false,
      p_request: requestBody.requestId,
      p_founder: false,
    });
  });

  it("lists directory claims for GET ?view=claims and handles RPC failure safely", async () => {
    const { GET } = await import("./route");
    mocks.rpc.mockResolvedValueOnce({
      data: [{
        claim_id: "00000000-0000-4000-8000-000000000099",
        entry_id: "entry-cmm",
        claimant: "claimant-1",
        organization_name: "CleanMyMap",
        organization_type: "association",
        legal_identity: "cmm-ref",
      }],
      error: null,
    });
    mocks.getUserList.mockResolvedValueOnce({
      data: [{
        id: "claimant-1",
        primaryEmailAddressId: "e1",
        emailAddresses: [{ id: "e1", emailAddress: "founder@example.test" }],
      }],
    });
    const okResponse = await GET(new Request("https://example.test/api/admin/organizations/bootstrap?view=claims"));
    expect(okResponse.status).toBe(200);
    expect(await okResponse.json()).toEqual({
      claims: [{
        claimId: "00000000-0000-4000-8000-000000000099",
        entryId: "entry-cmm",
        name: "CleanMyMap",
        type: "association",
        legalIdentity: "cmm-ref",
        email: "founder@example.test",
        accountAvailable: true,
      }],
      hasMore: false,
    });

    mocks.rpc.mockResolvedValueOnce({ data: null, error: { code: "XX000" } });
    const failResponse = await GET(new Request("https://example.test/api/admin/organizations/bootstrap?view=claims"));
    expect(failResponse.status).toBe(503);
  });
});
