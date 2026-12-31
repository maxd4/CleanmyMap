import { beforeEach, describe, expect, it, vi } from "vitest";

const supabaseFactory = vi.hoisted(() => vi.fn());
const rateLimit = vi.hoisted(() => vi.fn());
const rateLimitResponse = vi.hoisted(() => vi.fn());
const botId = vi.hoisted(() => vi.fn());
const sendEmail = vi.hoisted(() => vi.fn<(
  payload: {
    to: string;
    subject: string;
    html: string;
    quotaPolicy: "none";
    idempotencyKey: string;
  },
) => Promise<{ status: "sent" }>>());
const fromAddress = vi.hoisted(() => vi.fn());
const envMock = vi.hoisted(() => ({
  NEWSLETTER_UNSUBSCRIBE_SECRET: "test-secret-with-at-least-thirty-two-characters",
  NEXT_PUBLIC_APP_URL: "https://cleanmymap.test",
  RESEND_API_KEY: "re_test_key",
}));

vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: supabaseFactory }));
vi.mock("@/lib/rate-limit/server", () => ({
  verifyRateLimit: rateLimit,
  createServerRateLimitResponse: rateLimitResponse,
}));
vi.mock("@/lib/botid/server", () => ({ requireBotIdHuman: botId }));
vi.mock("@/lib/services/email", () => ({ sendEmail }));
vi.mock("@/lib/email-config", () => ({ resolveEmailFrom: fromAddress }));
vi.mock("@/lib/env", () => ({ env: envMock }));

function makeSupabase(status: string | null = null) {
  const maybeSingle = vi.fn().mockResolvedValue({
    data: status ? { email: "person@example.org", status } : null,
    error: null,
  });
  const selectEq = vi.fn(() => ({ maybeSingle }));
  const updateEqStatus = vi.fn().mockResolvedValue({ error: null });
  const updateEqEmail = vi.fn(() => ({ eq: updateEqStatus }));
  const supabase = {
    from: vi.fn(() => ({
      select: vi.fn(() => ({ eq: selectEq })),
      update: vi.fn(() => ({ eq: updateEqEmail })),
    })),
  };
  return { supabase, maybeSingle, updateEqEmail, updateEqStatus };
}

function request(body: unknown, headers: HeadersInit = {}): Request {
  return new Request("https://cleanmymap.test/api/newsletter/unsubscribe", {
    method: "POST",
    headers: { "content-type": "application/json", ...Object.fromEntries(new Headers(headers)) },
    body: JSON.stringify(body),
  });
}

describe("POST /api/newsletter/unsubscribe", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    rateLimit.mockResolvedValue({ allowed: true, retryAfter: 0 });
    rateLimitResponse.mockReturnValue(null);
    botId.mockResolvedValue(null);
    sendEmail.mockResolvedValue({ status: "sent" });
    fromAddress.mockReturnValue("configured-sender");
  });

  it("sends a signed confirmation to an active subscriber and keeps the response neutral", async () => {
    const { supabase } = makeSupabase("active");
    supabaseFactory.mockReturnValue(supabase);
    const { POST } = await import("./route");
    const response = await POST(request({ email: "Person@Example.org" }));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: "ok",
      message: "Si une inscription correspond à cette adresse, un lien de confirmation a été envoyé.",
    });
    expect(botId).toHaveBeenCalledOnce();
    const sentEmail = sendEmail.mock.calls[0]?.[0];
    expect(sentEmail?.to).toBe("person@example.org");
    expect(sentEmail?.html).toContain("/api/newsletter/unsubscribe?token=");
    expect(sentEmail?.html).not.toContain("person@example.org");
  });

  it("returns the same response for an unknown address without sending email", async () => {
    const { supabase } = makeSupabase();
    supabaseFactory.mockReturnValue(supabase);
    const { POST } = await import("./route");
    const response = await POST(request({ email: "unknown@example.org" }));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      status: "ok",
      message: "Si une inscription correspond à cette adresse, un lien de confirmation a été envoyé.",
    });
    expect(sendEmail).not.toHaveBeenCalled();
  });

  it("rejects an invalid email before looking up a subscription", async () => {
    const { POST } = await import("./route");
    const response = await POST(request({ email: "not-an-email" }));

    expect(response.status).toBe(400);
    expect(supabaseFactory).not.toHaveBeenCalled();
  });

  it("stops a request at the rate limit", async () => {
    rateLimit.mockResolvedValue({ allowed: false, retryAfter: 30 });
    rateLimitResponse.mockReturnValue(new Response(null, { status: 429 }));
    const { POST } = await import("./route");
    const response = await POST(request({ email: "person@example.org" }));

    expect(response.status).toBe(429);
    expect(supabaseFactory).not.toHaveBeenCalled();
  });

  it("updates only the matching active subscription after signed confirmation", async () => {
    const { createNewsletterUnsubscribeToken } = await import("@/lib/newsletter/unsubscribe-token");
    const token = createNewsletterUnsubscribeToken(
      "person@example.org",
      envMock.NEWSLETTER_UNSUBSCRIBE_SECRET,
    );
    const { supabase, updateEqEmail, updateEqStatus } = makeSupabase();
    supabaseFactory.mockReturnValue(supabase);
    const { POST } = await import("./route");
    const response = await POST(request({ email: "Person@Example.org", token }));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok", message: "Votre demande a bien été prise en compte." });
    expect(updateEqEmail).toHaveBeenCalledWith("email", "person@example.org");
    expect(updateEqStatus).toHaveBeenCalledWith("status", "active");
    expect(botId).toHaveBeenCalledOnce();
  });

  it("shows a confirmation form for a valid link without mutating on GET", async () => {
    const { createNewsletterUnsubscribeToken } = await import("@/lib/newsletter/unsubscribe-token");
    const token = createNewsletterUnsubscribeToken(
      "person@example.org",
      envMock.NEWSLETTER_UNSUBSCRIBE_SECRET,
    );
    const { GET } = await import("./route");
    const url = new URL("/api/newsletter/unsubscribe", "https://unsubscribe.example.org");
    url.searchParams.set("token", token);
    const response = await GET(new Request(url));

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(response.headers.get("content-security-policy")).toBe(
      "default-src 'none'; style-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    );
    expect(await response.text()).toContain('name="token"');
    expect(supabaseFactory).not.toHaveBeenCalled();
  });

  it("rejects an unsigned HTML token without reflecting it in the confirmation page", async () => {
    const maliciousToken = `<img src=x onerror="alert('x')">`;
    const { GET } = await import("./route");
    const url = new URL("/api/newsletter/unsubscribe", "https://unsubscribe.example.org");
    url.searchParams.set("token", maliciousToken);
    const response = await GET(new Request(url));
    const html = await response.text();

    expect(response.status).toBe(400);
    expect(response.headers.get("content-security-policy")).toBe(
      "default-src 'none'; style-src 'none'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
    );
    expect(html).not.toContain(maliciousToken);
    expect(html).not.toContain("onerror=");
    expect(supabaseFactory).not.toHaveBeenCalled();
  });

  it("rejects a signed token paired with another email", async () => {
    const { createNewsletterUnsubscribeToken } = await import("@/lib/newsletter/unsubscribe-token");
    const token = createNewsletterUnsubscribeToken(
      "person@example.org",
      envMock.NEWSLETTER_UNSUBSCRIBE_SECRET,
    );
    const { POST } = await import("./route");
    const response = await POST(request({ email: "other@example.org", token }));

    expect(response.status).toBe(422);
    expect(supabaseFactory).not.toHaveBeenCalled();
  });
});
