import { beforeEach, describe, expect, it, vi } from "vitest";

const getSupabaseServerClientMock = vi.hoisted(() => vi.fn());
const verifyRateLimitMock = vi.hoisted(() => vi.fn());
const createServerRateLimitResponseMock = vi.hoisted(() => vi.fn());
const requireBotIdHumanMock = vi.hoisted(() => vi.fn());
const authMock = vi.hoisted(() => vi.fn());
const optionalTreatmentAllowedMock = vi.hoisted(() => vi.fn());

vi.mock("@clerk/nextjs/server", () => ({ auth: authMock }));

vi.mock("@/lib/supabase/server", () => ({
  getSupabaseServerClient: getSupabaseServerClientMock,
}));
vi.mock("@/lib/rate-limit/server", () => ({
  verifyRateLimit: verifyRateLimitMock,
  createServerRateLimitResponse: createServerRateLimitResponseMock,
}));
vi.mock("@/lib/botid/server", () => ({
  requireBotIdHuman: requireBotIdHumanMock,
}));
vi.mock("@/lib/minor-consent-server", () => ({
  isOptionalConsentTreatmentAllowedForUser: optionalTreatmentAllowedMock,
}));

function makeSupabase(options: {
  lookup?: { email: string; status: string } | null;
  lookupError?: { message: string } | null;
  upsertError?: { message: string } | null;
}) {
  const lookupQuery = {
    select: vi.fn(() => lookupQuery),
    eq: vi.fn(() => lookupQuery),
    maybeSingle: vi.fn().mockResolvedValue({
      data: options.lookup ?? null,
      error: options.lookupError ?? null,
    }),
  };
  const upsert = vi.fn().mockResolvedValue({ error: options.upsertError ?? null });
  const supabase = {
    from: vi.fn(() => ({
      ...lookupQuery,
      upsert,
    })),
  };
  return { supabase, upsert };
}

function request(overrides: Record<string, unknown> = {}, headers: HeadersInit = {}) {
  return new Request("http://localhost/api/newsletter/subscribe", {
    method: "POST",
    headers: { "content-type": "application/json", ...Object.fromEntries(new Headers(headers)) },
    body: JSON.stringify({
      email: "Person@Example.org",
      gdprConsent: true,
      ageBand: "15_or_over",
      source: "security-01-test",
      ...overrides,
    }),
  });
}

describe("POST /api/newsletter/subscribe", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requireBotIdHumanMock.mockResolvedValue(null);
    verifyRateLimitMock.mockResolvedValue({ allowed: true, retryAfter: 0 });
    createServerRateLimitResponseMock.mockReturnValue(null);
    authMock.mockResolvedValue({ userId: null });
    optionalTreatmentAllowedMock.mockResolvedValue(true);
  });

  it("reactivates an inactive subscription through the service upsert conflict path", async () => {
    const { supabase, upsert } = makeSupabase({
      lookup: { email: "person@example.org", status: "inactive" },
    });
    getSupabaseServerClientMock.mockReturnValue(supabase);

    const { POST } = await import("./route");
    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(getSupabaseServerClientMock).toHaveBeenCalledWith(true);
    expect(upsert).toHaveBeenCalledWith(
      {
        email: "person@example.org",
        gdpr_consent: true,
        source: "security-01-test",
        status: "active",
      },
      { onConflict: "email" },
    );
  });

  it("returns a safe server error when the subscription upsert fails", async () => {
    const { supabase } = makeSupabase({
      lookup: { email: "person@example.org", status: "inactive" },
      upsertError: { message: "permission denied for table newsletter_subscriptions" },
    });
    getSupabaseServerClientMock.mockReturnValue(supabase);

    const { POST } = await import("./route");
    const response = await POST(request());

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ error: "Impossible de s'abonner pour le moment" });
  });

  it("keeps an active subscription idempotent without another write", async () => {
    const { supabase, upsert } = makeSupabase({
      lookup: { email: "person@example.org", status: "active" },
    });
    getSupabaseServerClientMock.mockReturnValue(supabase);

    const { POST } = await import("./route");
    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: "ok",
      message: "Votre demande a bien été prise en compte.",
    });
    expect(upsert).not.toHaveBeenCalled();
  });

  it("returns the same acknowledgement for a new subscription", async () => {
    const { supabase } = makeSupabase({});
    getSupabaseServerClientMock.mockReturnValue(supabase);
    const { POST } = await import("./route");

    const response = await POST(request());

    expect(await response.json()).toEqual({
      status: "ok",
      message: "Votre demande a bien été prise en compte.",
    });
  });

  it.each([
    ["an invalid email", { email: "not-an-email" }],
    ["missing consent", { gdprConsent: false }],
  ])("does not reach Supabase for %s", async (_label, overrides) => {
    const { POST } = await import("./route");
    const response = await POST(request(overrides));

    expect(response.status).toBe(400);
    expect(getSupabaseServerClientMock).not.toHaveBeenCalled();
  });

  it.each([
    ["a client-supplied honeypot value", { honeypot: "filled" }],
    ["a client-supplied timestamp", { submittedAt: Date.now() }],
  ])("does not let %s bypass server-side abuse controls", async (_label, overrides) => {
    const { supabase, upsert } = makeSupabase({});
    getSupabaseServerClientMock.mockReturnValue(supabase);
    const { POST } = await import("./route");
    const response = await POST(request(overrides));

    expect(response.status).toBe(200);
    expect(verifyRateLimitMock).toHaveBeenCalledTimes(1);
    expect(requireBotIdHumanMock).toHaveBeenCalledTimes(1);
    expect(upsert).toHaveBeenCalledTimes(1);
  });

  it("does not write when the server rate limit rejects the request", async () => {
    verifyRateLimitMock.mockResolvedValue({ allowed: false, retryAfter: 30 });
    createServerRateLimitResponseMock.mockReturnValue(new Response(null, { status: 429 }));

    const { POST } = await import("./route");
    const response = await POST(request());

    expect(response.status).toBe(429);
    expect(getSupabaseServerClientMock).not.toHaveBeenCalled();
  });

  it("does not write when BotID rejects the request", async () => {
    requireBotIdHumanMock.mockResolvedValue(new Response(null, { status: 403 }));

    const { POST } = await import("./route");
    const response = await POST(request());

    expect(response.status).toBe(403);
    expect(getSupabaseServerClientMock).not.toHaveBeenCalled();
  });

  it.each(["under_15", "unknown"] as const)("rejects the public treatment for age band %s", async (ageBand) => {
    optionalTreatmentAllowedMock.mockResolvedValue(false);
    const { POST } = await import("./route");
    const response = await POST(request({ ageBand }));

    expect(response.status).toBe(403);
    expect(getSupabaseServerClientMock).not.toHaveBeenCalled();
  });

  it("reads the Clerk identity for a signed-in minor before the consent decision", async () => {
    authMock.mockResolvedValue({ userId: "clerk-minor" });
    optionalTreatmentAllowedMock.mockResolvedValue(false);
    const { POST } = await import("./route");

    const response = await POST(request({ ageBand: "under_15" }, { cookie: "__session=session-signal" }));

    expect(authMock).toHaveBeenCalledTimes(1);
    expect(optionalTreatmentAllowedMock).toHaveBeenCalledWith("clerk-minor", "under_15");
    expect(response.status).toBe(403);
    expect(getSupabaseServerClientMock).not.toHaveBeenCalled();
  });

  it("fails closed when Clerk is unavailable for a request carrying a session signal", async () => {
    authMock.mockRejectedValue(new Error("Clerk unavailable"));
    const { POST } = await import("./route");

    const response = await POST(request({}, { cookie: "__session=session-signal" }));

    expect(response.status).toBe(503);
    expect(optionalTreatmentAllowedMock).not.toHaveBeenCalled();
    expect(getSupabaseServerClientMock).not.toHaveBeenCalled();
  });
});
