import { beforeEach, describe, expect, it, vi } from "vitest";

const authMock = vi.hoisted(() => vi.fn());
const adminClientMock = vi.hoisted(() => vi.fn());

vi.mock("@clerk/nextjs/server", () => ({ auth: authMock }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseAdminClient: adminClientMock }));

import { GET, PATCH } from "./route";

function request(handle: unknown) {
  return new Request("https://cleanmymap.test/api/users/profile/handle", {
    method: "PATCH",
    body: typeof handle === "string" ? handle : JSON.stringify(handle),
  });
}

describe("PATCH /api/users/profile/handle", () => {
  const rpcMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    authMock.mockResolvedValue({ userId: "user-1" });
    adminClientMock.mockReturnValue({ rpc: rpcMock });
    rpcMock.mockResolvedValue({
      data: [{
        status: "updated",
        current_handle: "safe_user",
        previous_handle: "old_user",
        previous_handle_expires_at: "2027-04-01T10:00:00.000Z",
        handle_changed_at: "2027-01-01T10:00:00.000Z",
        next_change_at: "2027-01-08T10:00:00.000Z",
      }],
      error: null,
    });
  });

  it("rejects anonymous requests before obtaining the privileged client", async () => {
    authMock.mockResolvedValueOnce({ userId: null });
    const response = await PATCH(request({ handle: "safe_user" }));
    expect(response.status).toBe(401);
    expect(adminClientMock).not.toHaveBeenCalled();
  });

  it.each([
    "not-json",
    {},
    { handle: "UPPER" },
    { handle: "ab" },
    { handle: "bad-handle" },
    { handle: "admin" },
    { handle: "safe_user", extra: true },
  ])("rejects invalid or reserved payloads before database mutation: %j", async (payload) => {
    const response = await PATCH(request(payload));
    expect(response.status).toBe(payload === "not-json" ? 400 : 422);
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it("calls the service-only transaction with the Clerk identity and returns canonical dates", async () => {
    const response = await PATCH(request({ handle: "safe_user" }));
    expect(response.status).toBe(200);
    expect(rpcMock).toHaveBeenCalledWith("change_profile_handle", {
      p_user_id: "user-1",
      p_handle: "safe_user",
    });
    expect(await response.json()).toEqual({
      status: "updated",
      handle: "safe_user",
      previousHandle: "old_user",
      previousHandleExpiresAt: "2027-04-01T10:00:00.000Z",
      handleChangedAt: "2027-01-01T10:00:00.000Z",
      nextChangeAt: "2027-01-08T10:00:00.000Z",
    });
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it.each([
    ["PTH01", 422, "HANDLE_INVALID"],
    ["PTH02", 409, "HANDLE_UNAVAILABLE"],
    ["PTH03", 409, "HANDLE_CHANGE_TOO_SOON"],
    ["PTH04", 409, "ACCOUNT_ERASURE_FROZEN"],
  ])("maps the database business error %s without hiding its distinct contract", async (code, status, expectedCode) => {
    rpcMock.mockResolvedValueOnce({ data: null, error: { code, message: expectedCode } });
    const response = await PATCH(request({ handle: "safe_user" }));
    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ code: expectedCode });
  });

  it("does not report success when the RPC is unavailable or malformed", async () => {
    rpcMock.mockResolvedValueOnce({ data: null, error: { code: "XX000", message: "private detail" } });
    const failed = await PATCH(request({ handle: "safe_user" }));
    expect(failed.status).toBe(503);
    expect(JSON.stringify(await failed.json())).not.toContain("private detail");

    rpcMock.mockResolvedValueOnce({ data: [{ status: "unexpected" }], error: null });
    expect((await PATCH(request({ handle: "safe_user" }))).status).toBe(503);
  });
});

describe("GET /api/users/profile/handle", () => {
  const maybeSingleMock = vi.fn();
  const eqMock = vi.fn();
  const selectMock = vi.fn();
  const fromMock = vi.fn();

  beforeEach(() => {
    vi.clearAllMocks();
    authMock.mockResolvedValue({ userId: "user-a" });
    maybeSingleMock.mockResolvedValue({
      data: {
        handle: "new_handle",
        previous_handle: "old_handle",
        previous_handle_expires_at: "2027-04-01T10:00:00.000Z",
        handle_changed_at: "2027-01-01T10:00:00.000Z",
      },
      error: null,
    });
    eqMock.mockReturnValue({ maybeSingle: maybeSingleMock });
    selectMock.mockReturnValue({ eq: eqMock });
    fromMock.mockReturnValue({ select: selectMock });
    adminClientMock.mockReturnValue({ from: fromMock });
  });

  it("returns only the authenticated profile's lifecycle state without caching", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    expect(fromMock).toHaveBeenCalledWith("profiles");
    expect(selectMock).toHaveBeenCalledWith("handle, previous_handle, previous_handle_expires_at, handle_changed_at");
    expect(eqMock).toHaveBeenCalledWith("id", "user-a");
    expect(await response.json()).toEqual({
      handle: "new_handle",
      previousHandle: "old_handle",
      previousHandleExpiresAt: "2027-04-01T10:00:00.000Z",
      handleChangedAt: "2027-01-01T10:00:00.000Z",
      nextChangeAt: "2027-01-08T10:00:00.000Z",
    });
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("keeps two Clerk identities isolated at the database predicate", async () => {
    authMock.mockResolvedValueOnce({ userId: "user-a" }).mockResolvedValueOnce({ userId: "user-b" });
    maybeSingleMock
      .mockResolvedValueOnce({ data: { handle: "first_user", previous_handle: null, previous_handle_expires_at: null, handle_changed_at: null }, error: null })
      .mockResolvedValueOnce({ data: { handle: "second_user", previous_handle: null, previous_handle_expires_at: null, handle_changed_at: null }, error: null });

    const first = await GET();
    const second = await GET();
    expect(eqMock).toHaveBeenNthCalledWith(1, "id", "user-a");
    expect(eqMock).toHaveBeenNthCalledWith(2, "id", "user-b");
    expect(await first.json()).toMatchObject({ handle: "first_user" });
    expect(await second.json()).toMatchObject({ handle: "second_user" });
  });

  it("rejects anonymous access before creating the privileged client", async () => {
    authMock.mockResolvedValueOnce({ userId: null });
    const response = await GET();
    expect(response.status).toBe(401);
    expect(adminClientMock).not.toHaveBeenCalled();
  });

  it("fails closed when the lifecycle dates are malformed or unavailable", async () => {
    maybeSingleMock.mockResolvedValueOnce({ data: { handle: "user_a", previous_handle: "old", previous_handle_expires_at: null, handle_changed_at: null }, error: null });
    expect((await GET()).status).toBe(503);
    maybeSingleMock.mockResolvedValueOnce({ data: null, error: { code: "42703" } });
    expect((await GET()).status).toBe(503);
  });
});
