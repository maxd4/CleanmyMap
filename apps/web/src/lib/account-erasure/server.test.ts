import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  admin: vi.fn(),
  rpc: vi.fn(),
  select: vi.fn(),
  update: vi.fn(),
  eq: vi.fn(),
  in: vi.fn(),
  limit: vi.fn(),
  maybeSingle: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseAdminClient: mocks.admin }));

function configureQuery(result: { data?: unknown; error?: unknown }) {
  mocks.maybeSingle.mockResolvedValue({ data: result.data ?? null, error: result.error ?? null });
  mocks.limit.mockReturnValue({ maybeSingle: mocks.maybeSingle });
  mocks.in.mockReturnValue({ limit: mocks.limit });
  mocks.eq.mockReturnValue({ eq: mocks.eq, in: mocks.in, select: mocks.select, maybeSingle: mocks.maybeSingle });
  mocks.update.mockReturnValue({ eq: mocks.eq });
  mocks.select.mockReturnValue({ eq: mocks.eq });
  mocks.admin.mockReturnValue({
    rpc: mocks.rpc,
    from: vi.fn(() => ({ select: mocks.select, update: mocks.update })),
  });
}

describe("account erasure server state", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    configureQuery({});
  });

  it("creates or reuses one durable request through the atomic server RPC", async () => {
    mocks.rpc.mockResolvedValue({
      data: [{ request_id: "erasure-1", state: "requested", created: false }],
      error: null,
    });
    const { requestAccountErasure } = await import("./server");
    await expect(requestAccountErasure({ userClerkId: " user_a ", source: "mobile" })).resolves.toEqual({
      requestId: "erasure-1",
      state: "requested",
      created: false,
    });
    expect(mocks.rpc).toHaveBeenCalledWith("request_account_erasure", {
      p_user_clerk_id: "user_a",
      p_request_source: "mobile",
    });
  });

  it("blocks profile writes when any active erasure state is found", async () => {
    configureQuery({ data: { id: "erasure-1" } });
    const { assertAccountNotFrozen, AccountFrozenError } = await import("./server");
    await expect(assertAccountNotFrozen("user_a")).rejects.toBeInstanceOf(AccountFrozenError);
    expect(mocks.in).toHaveBeenCalledWith("state", expect.arrayContaining(["requested", "verifying"]));
  });

  it("fails closed when the durable state store cannot be read", async () => {
    configureQuery({ error: new Error("database unavailable") });
    const { assertAccountNotFrozen, AccountErasureUnavailableError } = await import("./server");
    await expect(assertAccountNotFrozen("user_a")).rejects.toBeInstanceOf(AccountErasureUnavailableError);
  });

  it("rejects an invalid transition before issuing a database update", async () => {
    const { transitionAccountErasure, AccountErasureConflictError } = await import("./server");
    await expect(transitionAccountErasure({
      requestId: "erasure-1",
      expectedState: "requested",
      nextState: "closed",
    })).rejects.toBeInstanceOf(AccountErasureConflictError);
    expect(mocks.update).not.toHaveBeenCalled();
  });

  it("keeps destructive handlers disabled", async () => {
    const { assertDestructiveExecutionDisabled } = await import("./server");
    expect(assertDestructiveExecutionDisabled).toThrow(/disabled/);
  });
});
