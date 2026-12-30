import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { createPublicValidationModule, createServerRateLimitModule } from "@/app/api/test-route-setup";

type RateLimitResult = { allowed: boolean; retryAfter?: number };
type ContactRequestInput = {
  requestType: "erasure";
  pagePath: string;
  message: string;
};
type ContactRequestRecord = { submittedByUserId: string; input: ContactRequestInput };
type NotificationRecord = { actorUserId: string };

const mocks = vi.hoisted(() => ({
  access: vi.fn(),
  clerkClient: vi.fn(),
  requestErasure: vi.fn(),
  append: vi.fn<(record: ContactRequestRecord) => Promise<{ id: string; status: string }>>(),
  update: vi.fn<(record: { requestId: string; status: string }) => Promise<unknown>>(),
  email: vi.fn<(record: NotificationRecord) => Promise<boolean>>(),
  verifyRateLimit: vi.fn<(request: Request, options: { limit?: number; window?: number }) => Promise<RateLimitResult>>(),
  rateResponse: vi.fn<(allowed: boolean, retryAfter: number | null | undefined, result: unknown) => Response | null>(),
}));

const deletionResponseSchema = z.object({
  status: z.enum(["queued", "failed"]),
  requestId: z.string(),
  notificationStatus: z.enum(["sent", "failed"]),
  deletionProcessed: z.literal(false),
});

vi.mock("@/lib/auth/mobile-bearer", () => ({ requireMobileAuthenticatedAccess: mocks.access }));
vi.mock("@clerk/nextjs/server", () => ({ clerkClient: mocks.clerkClient }));
vi.mock("@/lib/contact/contact-requests-store", () => ({
  appendContactRequest: mocks.append,
  updateContactRequestStatus: mocks.update,
}));
vi.mock("@/lib/account-erasure/server", () => ({
  requestAccountErasure: mocks.requestErasure,
  AccountErasureUnavailableError: class extends Error {
    constructor() {
      super("Account erasure state is unavailable; profile writes are blocked.");
      this.name = "AccountErasureUnavailableError";
    }
  },
}));
vi.mock("@/lib/community/creator-inbox-email", () => ({ sendCreatorInboxEmail: mocks.email }));
vi.mock("@/lib/rate-limit/server", () => ({
  ...createServerRateLimitModule({ verifyRateLimit: mocks.verifyRateLimit, createServerRateLimitResponse: mocks.rateResponse }),
  enforceServerRateLimitForAuthenticatedUser: async (request: Request, _userId: string, options: { limit?: number; window?: number }) => {
    const result = await mocks.verifyRateLimit(request, options)
    return mocks.rateResponse(result.allowed, result.retryAfter, result)
  },
}));
vi.mock("@/lib/security/validation", () => createPublicValidationModule({
  createPublicRateLimitResponse: vi.fn(() => new Response("rate-limited", { status: 429 })),
  hasHoneypotSignal: vi.fn(() => false),
  hasRecentSubmission: vi.fn(() => false),
}));

describe("POST /api/mobile/account/deletion-request", () => {
  const authenticatedDeletionRequest = () => new Request("http://localhost/api/mobile/account/deletion-request", {
    method: "POST",
    headers: { Authorization: "Bearer clerk" },
    body: JSON.stringify({ confirmation: "SUPPRIMER MON COMPTE" }),
  });

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    mocks.access.mockResolvedValue({ ok: true, userId: "user_a" });
    mocks.verifyRateLimit.mockResolvedValue({ allowed: true });
    mocks.rateResponse.mockReturnValue(null);
    mocks.clerkClient.mockResolvedValue({ users: { getUser: vi.fn().mockResolvedValue({
      primaryEmailAddress: { emailAddress: "a@example.com" },
      emailAddresses: [{ emailAddress: "a@example.com" }],
    }) } });
    mocks.append.mockResolvedValue({ id: "request-1", status: "queued" });
    mocks.requestErasure.mockResolvedValue({ requestId: "erasure-1", state: "requested", created: true });
    mocks.update.mockResolvedValue({ id: "request-1", status: "sent" });
    mocks.email.mockResolvedValue(true);
  });

  it("refuses an unauthenticated native request before persistence", async () => {
    mocks.access.mockResolvedValue({ ok: false, status: 401, error: "Unauthorized" });
    const { POST } = await import("./route");
    const response = await POST(new Request("http://localhost/api/mobile/account/deletion-request", { method: "POST" }));
    expect(response.status).toBe(401);
    expect(mocks.append).not.toHaveBeenCalled();
  });

  it("validates the explicit confirmation and records a non-destructive request", async () => {
    const { POST } = await import("./route");
    const response = await POST(new Request("http://localhost/api/mobile/account/deletion-request", {
      method: "POST",
      headers: { Authorization: "Bearer clerk" },
      body: JSON.stringify({ confirmation: "SUPPRIMER" }),
    }));
    expect(response.status).toBe(422);
    expect(mocks.append).not.toHaveBeenCalled();
  });

  it("applies the authenticated abuse limit before persistence", async () => {
    mocks.rateResponse.mockReturnValue(new Response("rate-limited", { status: 429 }));
    const { POST } = await import("./route");
    const response = await POST(authenticatedDeletionRequest());
    expect(response.status).toBe(429);
    expect(mocks.append).not.toHaveBeenCalled();
  });

  it("rejects a missing email before creating an erasure request or notification", async () => {
    mocks.clerkClient.mockResolvedValue({ users: { getUser: vi.fn().mockResolvedValue({ emailAddresses: [] }) } });
    const { POST } = await import("./route");
    const response = await POST(authenticatedDeletionRequest());

    expect(response.status).toBe(422);
    expect(mocks.requestErasure).not.toHaveBeenCalled();
    expect(mocks.append).not.toHaveBeenCalled();
    expect(mocks.email).not.toHaveBeenCalled();
  });

  it("returns 500 when the durable erasure request cannot be stored", async () => {
    const { AccountErasureUnavailableError } = await import("@/lib/account-erasure/server");
    mocks.requestErasure.mockRejectedValue(new AccountErasureUnavailableError());
    const { POST } = await import("./route");
    const response = await POST(authenticatedDeletionRequest());

    expect(response.status).toBe(500);
    expect(mocks.append).not.toHaveBeenCalled();
    expect(mocks.email).not.toHaveBeenCalled();
  });

  it("returns the request id and keeps deletion explicitly unprocessed", async () => {
    const { POST } = await import("./route");
    const response = await POST(authenticatedDeletionRequest());
    const body = deletionResponseSchema.parse(await response.json());
    expect(response.status).toBe(201);
    expect(body).toMatchObject({ status: "queued", requestId: "erasure-1", notificationStatus: "sent", deletionProcessed: false });
    expect(mocks.requestErasure).toHaveBeenCalledWith({ userClerkId: "user_a", source: "mobile" });
    const request = mocks.append.mock.calls.at(-1)?.[0];
    expect(request?.submittedByUserId).toBe("user_a");
    expect(request?.input.requestType).toBe("erasure");
    expect(request?.input.pagePath).toBe("/compte/suppression");
    expect(request?.input.message).toContain("erasure-1");
    expect(request?.input.message).not.toContain("user_a");
    expect(mocks.email.mock.calls.at(-1)?.[0]).toMatchObject({ actorUserId: "user_a" });
  });

  it("reports notification failure without presenting a fake deletion success", async () => {
    mocks.email.mockRejectedValueOnce(new Error("Resend unavailable"));
    const { POST } = await import("./route");
    const response = await POST(authenticatedDeletionRequest());
    const body = deletionResponseSchema.parse(await response.json());
    expect(response.status).toBe(201);
    expect(body).toMatchObject({ requestId: "erasure-1", notificationStatus: "failed", deletionProcessed: false });
    expect(mocks.update.mock.calls.at(-1)?.[0]).toMatchObject({ requestId: "request-1", status: "failed" });
  });
});
