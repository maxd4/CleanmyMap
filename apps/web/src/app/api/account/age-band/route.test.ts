import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const requireActionRequestAccessMock = vi.hoisted(() => vi.fn());
const getUserOptionalConsentEligibilityMock = vi.hoisted(() => vi.fn());
const clerkClientMock = vi.hoisted(() => vi.fn());
const getSupabaseServerClientMock = vi.hoisted(() => vi.fn());
const updateUserMetadataMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/auth/action-request-access", () => ({
  requireActionRequestAccess: requireActionRequestAccessMock,
}));
vi.mock("@/lib/minor-consent-server", () => ({
  getUserOptionalConsentEligibility: getUserOptionalConsentEligibilityMock,
}));
vi.mock("@clerk/nextjs/server", () => ({ clerkClient: clerkClientMock }));
vi.mock("@/lib/supabase/server", () => ({
  getSupabaseServerClient: getSupabaseServerClientMock,
}));

function request(body: unknown) {
  return new Request("http://localhost/api/account/age-band", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("/api/account/age-band", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    requireActionRequestAccessMock.mockResolvedValue({ ok: true, userId: "user-1" });
    getUserOptionalConsentEligibilityMock.mockResolvedValue({
      ageBand: "unknown",
      parentalConsentVerified: false,
    });
    clerkClientMock.mockResolvedValue({
      users: {
        getUser: vi.fn().mockResolvedValue({ privateMetadata: {} }),
        updateUserMetadata: updateUserMetadataMock.mockImplementation(async (_userId, update) => ({
          privateMetadata: update.privateMetadata,
        })),
      },
    });
  });

  it("returns unknown for an authenticated account without collecting exact birth data", async () => {
    const { GET } = await import("./route");
    const response = await GET(new Request("http://localhost/api/account/age-band"));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ageBand: "unknown", parentalConsentVerified: false });
    expect(response.headers.get("cache-control")).toBe("private, no-store");
  });

  it("sets Secure and SameSite=Lax on its cookie in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const { GET } = await import("./route");

    const response = await GET(new Request("http://localhost/api/account/age-band"));
    const cookie = response.headers.get("set-cookie") ?? "";

    expect(cookie).toContain("Secure");
    expect(cookie).toMatch(/SameSite=Lax/iu);
  });

  it("reads only the current account metadata and does not expose raw private data", async () => {
    const getUserMock = vi.fn().mockResolvedValue({
      privateMetadata: {
        cleanmymap_age_band: "under_15",
        cleanmymap_parental_consent_verified: true,
        email: "private@example.org",
        internalToken: "secret-value",
      },
    });
    clerkClientMock.mockResolvedValue({ users: { getUser: getUserMock } });
    const { GET } = await import("./route");

    const response = await GET(new Request("http://localhost/api/account/age-band"));

    expect(response.status).toBe(200);
    expect(getUserMock).toHaveBeenCalledWith("user-1");
    expect(getUserOptionalConsentEligibilityMock).not.toHaveBeenCalled();
    expect(await response.json()).toEqual({ ageBand: "under_15", parentalConsentVerified: true });
    expect(response.headers.get("set-cookie")).toContain("cleanmymap_age_band=under_15");
    expect(response.headers.get("set-cookie")).not.toContain("private@example.org");
    expect(response.headers.get("set-cookie")).not.toContain("secret-value");
  });

  it("fails closed when Clerk cannot resolve the current account", async () => {
    clerkClientMock.mockRejectedValue(new Error("Clerk unavailable"));
    const { GET } = await import("./route");

    const response = await GET(new Request("http://localhost/api/account/age-band"));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ageBand: "unknown", parentalConsentVerified: false });
  });

  it("rejects an unauthenticated GET before reading Clerk metadata", async () => {
    requireActionRequestAccessMock.mockResolvedValue({ ok: false, status: 401 });
    const { GET } = await import("./route");

    expect((await GET(new Request("http://localhost/api/account/age-band"))).status).toBe(401);
    expect(clerkClientMock).not.toHaveBeenCalled();
  });

  it("rejects anonymous access and does not mutate Clerk", async () => {
    requireActionRequestAccessMock.mockResolvedValue({ ok: false, status: 401 });
    const { PATCH } = await import("./route");

    expect((await PATCH(request({ ageBand: "15_or_over" }))).status).toBe(401);
    expect(clerkClientMock).not.toHaveBeenCalled();
  });

  it("stores only the under-15 age band and revokes the optional leaderboard treatment", async () => {
    const update = vi.fn(() => ({
      eq: vi.fn().mockResolvedValue({ error: null }),
    }));
    const rpc = vi.fn().mockResolvedValue({ error: null });
    getSupabaseServerClientMock.mockReturnValue({ from: vi.fn(() => ({ update })), rpc });
    const { PATCH } = await import("./route");

    const response = await PATCH(request({ ageBand: "under_15" }));

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ageBand: "under_15", parentalConsentVerified: false });
    expect(update).toHaveBeenCalledWith(expect.objectContaining({ leaderboard_public_opt_in: false }));
    expect(rpc).toHaveBeenCalledWith("revoke_all_action_participant_visibility_consents", { p_user_id: "user-1" });
    expect(updateUserMetadataMock).toHaveBeenCalledWith("user-1", {
      privateMetadata: { cleanmymap_age_band: "under_15" },
    });
  });

  it("does not allow the client to write parental verification or arbitrary age data", async () => {
    const { PATCH } = await import("./route");
    const response = await PATCH(request({ ageBand: "15_or_over", parentalConsentVerified: true }));

    expect(response.status).toBe(422);
    expect(clerkClientMock).not.toHaveBeenCalled();
  });

  it("does not revoke the optional treatment for an eligible 15-plus declaration", async () => {
    const { PATCH } = await import("./route");
    const response = await PATCH(request({ ageBand: "15_or_over" }));

    expect(response.status).toBe(200);
    expect(getSupabaseServerClientMock).not.toHaveBeenCalled();
  });
});
