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
  const query = { eq: mocks.eq, in: mocks.in, select: mocks.select, maybeSingle: mocks.maybeSingle };
  mocks.eq.mockReturnValue(query);
  mocks.update.mockReturnValue({ eq: mocks.eq });
  mocks.select.mockReturnValue(query);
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

  it.each(["", "x".repeat(256)])("rejects an invalid Clerk id before calling the RPC", async (userClerkId) => {
    const { requestAccountErasure } = await import("./server");
    await expect(requestAccountErasure({ userClerkId, source: "mobile" })).rejects.toBeInstanceOf(TypeError);
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["RPC error", { data: null, error: new Error("database unavailable") }],
    ["malformed payload", { data: { unexpected: true }, error: null }],
    ["unknown state", { data: [{ request_id: "erasure-1", state: "unknown", created: true }], error: null }],
    ["non-boolean created flag", { data: [{ request_id: "erasure-1", state: "requested", created: "true" }], error: null }],
  ])("fails closed when the RPC returns %s", async (_label, result) => {
    mocks.rpc.mockResolvedValue(result);
    const { requestAccountErasure, AccountErasureUnavailableError } = await import("./server");
    await expect(requestAccountErasure({ userClerkId: "user_a", source: "mobile" })).rejects.toBeInstanceOf(AccountErasureUnavailableError);
  });

  it("blocks profile writes when any active erasure state is found", async () => {
    configureQuery({ data: { id: "erasure-1" } });
    const { assertAccountNotFrozen, AccountFrozenError } = await import("./server");
    await expect(assertAccountNotFrozen("user_a")).rejects.toBeInstanceOf(AccountFrozenError);
    expect(mocks.in).toHaveBeenCalledWith("state", expect.arrayContaining(["requested", "verifying"]));
  });

  it("allows profile writes when no active erasure request exists", async () => {
    configureQuery({ data: null, error: null });
    const { assertAccountNotFrozen } = await import("./server");
    await expect(assertAccountNotFrozen("user_a")).resolves.toBeUndefined();
  });

  it("rejects an empty Clerk id before reading the erasure store", async () => {
    const { assertAccountNotFrozen } = await import("./server");
    await expect(assertAccountNotFrozen(" ")).rejects.toBeInstanceOf(TypeError);
    expect(mocks.select).not.toHaveBeenCalled();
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

  it("returns the requested next state after a successful database transition", async () => {
    configureQuery({ data: { state: "frozen" }, error: null });
    const { transitionAccountErasure } = await import("./server");
    await expect(transitionAccountErasure({
      requestId: "erasure-1",
      expectedState: "requested",
      nextState: "frozen",
    })).resolves.toBe("frozen");
  });

  it("maps database transition errors to AccountErasureUnavailableError", async () => {
    configureQuery({ error: new Error("database unavailable") });
    const { transitionAccountErasure, AccountErasureUnavailableError } = await import("./server");
    await expect(transitionAccountErasure({
      requestId: "erasure-1",
      expectedState: "requested",
      nextState: "frozen",
    })).rejects.toBeInstanceOf(AccountErasureUnavailableError);
  });

  it.each([
    ["missing row", null],
    ["unexpected state", { state: "inventoried" }],
  ])("reports a conflict when the transition returns an %s", async (_label, data) => {
    configureQuery({ data, error: null });
    const { transitionAccountErasure, AccountErasureConflictError } = await import("./server");
    await expect(transitionAccountErasure({
      requestId: "erasure-1",
      expectedState: "requested",
      nextState: "frozen",
    })).rejects.toMatchObject({ name: AccountErasureConflictError.name, status: 409 });
  });

  it("keeps destructive handlers disabled", async () => {
    const { assertDestructiveExecutionDisabled } = await import("./server");
    expect(assertDestructiveExecutionDisabled).toThrow(/disabled/);
  });
});
