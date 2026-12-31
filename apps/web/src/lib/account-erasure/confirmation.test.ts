import { beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => vi.fn<(name: string, args: Record<string, string>) => Promise<unknown>>());
vi.mock("@/lib/supabase/server", () => ({ getSupabaseAdminClient: () => ({ rpc }) }));

import {
  AccountErasureConfirmationConflictError,
  AccountErasureConfirmationForbiddenError,
  cancelAccountErasureConfirmation,
  confirmAccountErasureConfirmation,
  prepareAccountErasureConfirmation,
} from "./confirmation";

const params = { userClerkId: "user-a", sessionId: "session-a" };

describe("account-erasure confirmation service", () => {
  beforeEach(() => {
    rpc.mockReset();
    rpc.mockResolvedValue({ data: [{ expires_at: "2027-01-01T00:10:00.000Z" }], error: null });
  });

  it("creates a high-entropy token and sends only its SHA-256 digest to the database", async () => {
    const prepared = await prepareAccountErasureConfirmation(params);
    expect(prepared.token).toMatch(/^[A-Za-z0-9_-]{43}$/u);
    const sentArguments = rpc.mock.calls[0]?.[1];
    expect(rpc.mock.calls[0]?.[0]).toBe("prepare_account_erasure_confirmation");
    expect(sentArguments?.["p_user_clerk_id"]).toBe("user-a");
    expect(sentArguments?.["p_session_id"]).toBe("session-a");
    expect(sentArguments?.["p_operation"]).toBe("account_erasure_request");
    expect(typeof sentArguments?.["p_token_hash"]).toBe("string");
    expect(sentArguments?.["p_token_hash"]).not.toBe(prepared.token);
  });

  it("rejects malformed or replay responses without issuing an RPC", async () => {
    await expect(confirmAccountErasureConfirmation({ ...params, token: "bad", source: "web" })).rejects.toThrow(TypeError);
    expect(rpc).not.toHaveBeenCalled();
    rpc.mockResolvedValueOnce({ data: null, error: { code: "PT409" } });
    await expect(confirmAccountErasureConfirmation({ ...params, token: "x".repeat(43), source: "web" })).rejects.toBeInstanceOf(AccountErasureConfirmationConflictError);
  });

  it("preserves the durable request result and maps wrong-session denial", async () => {
    rpc.mockResolvedValueOnce({ data: [{ request_id: "request-a", state: "requested", created: true }], error: null });
    await expect(confirmAccountErasureConfirmation({ ...params, token: "x".repeat(43), source: "web" })).resolves.toEqual({ requestId: "request-a", state: "requested", created: true });
    rpc.mockResolvedValueOnce({ data: null, error: { code: "42501" } });
    await expect(cancelAccountErasureConfirmation({ ...params, token: "x".repeat(43) })).rejects.toBeInstanceOf(AccountErasureConfirmationForbiddenError);
  });

  it("returns an explicit cancellation outcome", async () => {
    rpc.mockResolvedValueOnce({ data: [{ cancelled: true, request_id: "request-a" }], error: null });
    await expect(cancelAccountErasureConfirmation({ ...params, token: "x".repeat(43) })).resolves.toEqual({ cancelled: true, requestId: "request-a" });
  });

  it("cancels a prepared challenge before it creates a durable request", async () => {
    rpc.mockResolvedValueOnce({ data: [{ cancelled: true, request_id: null }], error: null });
    await expect(cancelAccountErasureConfirmation({ ...params, token: "x".repeat(43) })).resolves.toEqual({ cancelled: true, requestId: null });
  });
});
