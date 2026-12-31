import { beforeEach, describe, expect, it, vi } from "vitest";

const { authMock, clientMock, limitMock, unlockMock } = vi.hoisted(() => ({
  authMock: vi.fn(),
  clientMock: vi.fn(),
  limitMock: vi.fn(),
  unlockMock: vi.fn(),
}));

vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: authMock }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: clientMock }));
vi.mock("@/lib/rate-limit/server", () => ({
  enforceServerRateLimitForAuthenticatedUser: limitMock,
}));
vi.mock("@/lib/gamification/quest/quest-store", () => ({
  unlockQuestHintForUser: unlockMock,
}));

import { POST } from "./route";

const buildHintsRequest = (payload: unknown) =>
  new Request("http://localhost/api/gamification/quest/hints", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

describe("POST /api/gamification/quest/hints", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    limitMock.mockResolvedValue(null);
  });

  it("rejects unauthenticated requests before rate limit or DB access", async () => {
    authMock.mockResolvedValue({ ok: false });
    const response = await POST(buildHintsRequest({ scope: "location", itemCode: "slot-a", level: 1 }));
    expect(response.status).toBe(401);
    expect(clientMock).not.toHaveBeenCalled();
    expect(limitMock).not.toHaveBeenCalled();
  });

  it("returns rate-limit response when throttled", async () => {
    authMock.mockResolvedValue({ ok: true, userId: "user-1" });
    limitMock.mockResolvedValue(new Response(null, { status: 429 }));
    const response = await POST(buildHintsRequest({ scope: "location", itemCode: "slot-a", level: 1 }));
    expect(response.status).toBe(429);
    expect(clientMock).not.toHaveBeenCalled();
  });

  it("rejects malformed payloads with unknown keys", async () => {
    authMock.mockResolvedValue({ ok: true, userId: "user-1" });
    const response = await POST(
      buildHintsRequest({ scope: "location", itemCode: "slot-a", level: 1, extra: 1 }),
    );
    expect(response.status).toBe(422);
    expect(unlockMock).not.toHaveBeenCalled();
  });

  it("returns unlocked hint payload on valid request", async () => {
    authMock.mockResolvedValue({ ok: true, userId: "user-1" });
    clientMock.mockReturnValue({ fake: true });
    unlockMock.mockResolvedValue({
      scope: "location",
      itemCode: "slot-a",
      level: 1,
      alreadyUnlocked: false,
      keyCost: 0,
      keysBalance: 1,
      text: { fr: "Indice fictif", en: "Fictional hint" },
      noHintAvailable: false,
    });

    const response = await POST(buildHintsRequest({ scope: "location", itemCode: "slot-a", level: 1 }));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(clientMock).toHaveBeenCalledWith(true);
    expect(unlockMock).toHaveBeenCalledWith(expect.anything(), "user-1", {
      scope: "location",
      itemCode: "slot-a",
      level: 1,
    });
  });
});
