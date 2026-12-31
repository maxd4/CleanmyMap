import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPublicValidationModule } from "@/app/api/test-route-setup";

const mocks = vi.hoisted(() => ({
  actor: vi.fn(),
  prepare: vi.fn(),
  confirm: vi.fn(),
  cancel: vi.fn(),
  clerkClient: vi.fn(),
  reverificationResponse: vi.fn(),
  append: vi.fn(),
  update: vi.fn(),
  email: vi.fn(),
}));

vi.mock("@/lib/account-erasure/request-access", () => ({ resolveAccountErasureActor: mocks.actor }));
vi.mock("@/lib/account-erasure/confirmation", () => ({
  prepareAccountErasureConfirmation: mocks.prepare,
  confirmAccountErasureConfirmation: mocks.confirm,
  cancelAccountErasureConfirmation: mocks.cancel,
}));
vi.mock("@clerk/nextjs/server", () => ({ clerkClient: mocks.clerkClient, reverificationErrorResponse: mocks.reverificationResponse }));
vi.mock("@/lib/contact/contact-requests-store", () => ({ appendContactRequest: mocks.append, updateContactRequestStatus: mocks.update }));
vi.mock("@/lib/community/creator-inbox-email", () => ({ sendCreatorInboxEmail: mocks.email }));
vi.mock("@/lib/logging/failure-log", () => ({ logWarning: vi.fn() }));
vi.mock("@/lib/rate-limit/server", () => ({ enforceServerRateLimitForAuthenticatedUser: async () => null }));
vi.mock("@/lib/security/validation", () => createPublicValidationModule({
  createPublicRateLimitResponse: vi.fn(() => new Response("rate-limited", { status: 429 })),
  hasHoneypotSignal: vi.fn(() => false),
  hasRecentSubmission: vi.fn(() => false),
}));

const actor = { userId: "user-a", sessionId: "sess-a", source: "web", recentlyReverified: true } as const;
const token = "x".repeat(43);
type ConfirmationResponse = { requestId: string; deletionProcessed: boolean; notificationStatus: string };
const preparedRequest = () => new Request("https://cleanmymap.test/api/account/deletion-request/prepare", {
  method: "POST", body: JSON.stringify({ operation: "account_erasure_request" }),
});
const confirmedRequest = (confirmation = "SUPPRIMER MON COMPTE") => new Request("https://cleanmymap.test/api/account/deletion-request/confirm", {
  method: "POST", body: JSON.stringify({ confirmation, token }),
});

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  mocks.actor.mockResolvedValue({ ok: true, actor });
  mocks.prepare.mockResolvedValue({ token, expiresAt: "2027-01-01T00:10:00.000Z" });
  mocks.confirm.mockResolvedValue({ requestId: "request-a", state: "requested", created: true });
  mocks.cancel.mockResolvedValue({ cancelled: true, requestId: "request-a" });
  mocks.reverificationResponse.mockReturnValue(new Response("reverification-required", { status: 403 }));
  mocks.clerkClient.mockResolvedValue({ users: { getUser: vi.fn().mockResolvedValue({
    primaryEmailAddressId: "email-a",
    emailAddresses: [{ id: "email-a", emailAddress: "a@example.com", verification: { status: "verified" } }],
  }) } });
  mocks.append.mockResolvedValue({ id: "contact-a", status: "queued" });
  mocks.update.mockResolvedValue({ id: "contact-a", status: "sent" });
  mocks.email.mockResolvedValue(true);
});

describe("account-erasure request flow API", () => {
  it("requires authenticated access before preparing a session-bound challenge", async () => {
    mocks.actor.mockResolvedValue({ ok: false, response: new Response("unauthorized", { status: 401 }) });
    const { POST } = await import("./prepare/route");
    const response = await POST(preparedRequest());
    expect(response.status).toBe(401);
    expect(mocks.prepare).not.toHaveBeenCalled();
  });

  it("binds preparation to the authenticated user and session", async () => {
    const { POST } = await import("./prepare/route");
    const response = await POST(preparedRequest());
    expect(response.status).toBe(201);
    expect(mocks.prepare).toHaveBeenCalledWith({ userClerkId: "user-a", sessionId: "sess-a" });
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("requires strict recent reverification before consuming a challenge", async () => {
    mocks.actor.mockResolvedValue({ ok: true, actor: { ...actor, recentlyReverified: false } });
    const { POST } = await import("./confirm/route");
    const response = await POST(confirmedRequest());
    expect(response.status).toBe(403);
    expect(mocks.reverificationResponse).toHaveBeenCalledWith("strict");
    expect(mocks.confirm).not.toHaveBeenCalled();
  });

  it("rejects an incorrect phrase without consuming the challenge", async () => {
    const { POST } = await import("./confirm/route");
    const response = await POST(confirmedRequest("SUPPRIMER"));
    expect(response.status).toBe(422);
    expect(mocks.confirm).not.toHaveBeenCalled();
  });

  it("records a confirmed request and never reports deletion as completed", async () => {
    const { POST } = await import("./confirm/route");
    const response = await POST(confirmedRequest());
    const body = await response.json() as ConfirmationResponse;
    expect(response.status).toBe(201);
    expect(body).toMatchObject({
      requestId: "request-a",
      deletionProcessed: false,
      notificationStatus: "sent",
    });
    expect(mocks.confirm).toHaveBeenCalledWith({
      userClerkId: "user-a",
      sessionId: "sess-a",
      token,
      source: "web",
    });
    expect(mocks.append).toHaveBeenCalledOnce();
    expect(mocks.email).toHaveBeenCalledWith(expect.objectContaining({ category: "erasure_rgpd" }));
  });

  it("accepts the exact English confirmation phrase on the shared server contract", async () => {
    const { POST } = await import("./confirm/route");
    const response = await POST(confirmedRequest("DELETE MY ACCOUNT"));
    expect(response.status).toBe(201);
    expect(mocks.confirm).toHaveBeenCalledWith({
      userClerkId: "user-a",
      sessionId: "sess-a",
      token,
      source: "web",
    });
  });

  it("does not repeat notification effects when a consumed challenge returns its existing request", async () => {
    mocks.confirm.mockResolvedValue({ requestId: "request-a", state: "requested", created: false });
    const { POST } = await import("./confirm/route");
    const response = await POST(confirmedRequest());
    const body = await response.json() as ConfirmationResponse;
    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      requestId: "request-a",
      deletionProcessed: false,
      notificationStatus: "not_retried",
    });
    expect(mocks.append).not.toHaveBeenCalled();
    expect(mocks.email).not.toHaveBeenCalled();
  });

  it("allows owner-session cancellation only through the confirmation service", async () => {
    const { POST } = await import("./cancel/route");
    const response = await POST(new Request("https://cleanmymap.test/api/account/deletion-request/cancel", {
      method: "POST",
      body: JSON.stringify({ token }),
    }));
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ cancelled: true, requestId: "request-a", deletionProcessed: false });
    expect(mocks.cancel).toHaveBeenCalledWith({ userClerkId: "user-a", sessionId: "sess-a", token });
  });

  it("rejects the legacy one-step mobile endpoint", async () => {
    const { POST } = await import("@/app/api/mobile/account/deletion-request/route");
    const response = await POST();
    expect(response.status).toBe(410);
    expect(await response.json()).toMatchObject({ confirmationRequired: true });
    expect(mocks.confirm).not.toHaveBeenCalled();
  });
});
