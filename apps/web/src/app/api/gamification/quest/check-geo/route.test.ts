import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  requireAuth: vi.fn(),
  getClient: vi.fn(),
  rateLimit: vi.fn(),
  from: vi.fn(),
  rpc: vi.fn(),
  eq: vi.fn(),
  maybeSingle: vi.fn(),
}));

vi.mock("@/lib/authz", () => ({ requireAuthenticatedAccess: mocks.requireAuth }));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseServerClient: mocks.getClient }));
vi.mock("@/lib/rate-limit/server", () => ({
  enforceServerRateLimitForAuthenticatedUser: mocks.rateLimit,
}));
vi.mock("server-only", () => ({}));

import { POST } from "./route";

const syntheticTarget = {
  item_code: "synthetic-map-slot",
  geo_target_latitude: 12.3456,
  geo_target_longitude: 78.9012,
  geo_tolerance_meters: 30,
  geo_max_zoom: 18,
};

function geoRequest(body: unknown) {
  return new Request("http://localhost/api/gamification/quest/check-geo", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function validBody(overrides: Record<string, unknown> = {}) {
  return {
    itemCode: "synthetic-map-slot",
    lat: 12.3456,
    lng: 78.9012,
    zoom: 18,
    maxZoom: 18,
    ...overrides,
  };
}

function configureDefinition(data: unknown = syntheticTarget) {
  mocks.maybeSingle.mockResolvedValue({ data, error: null });
  mocks.eq.mockImplementation(() => ({ eq: mocks.eq, maybeSingle: mocks.maybeSingle }));
  mocks.from.mockReturnValue({
    select: vi.fn(() => ({ eq: mocks.eq })),
  });
  mocks.getClient.mockReturnValue({ from: mocks.from, rpc: mocks.rpc });
}

describe("POST /api/gamification/quest/check-geo", () => {
  const originalSalt = process.env.QUEST_VERIFICATION_SALT;

  beforeEach(() => {
    vi.clearAllMocks();
    process.env.QUEST_VERIFICATION_SALT = "synthetic-geo-verification-salt";
    mocks.requireAuth.mockResolvedValue({ ok: true, userId: "synthetic-user" });
    mocks.rateLimit.mockResolvedValue(null);
    mocks.rpc.mockResolvedValue({ data: [{ already_discovered: false }], error: null });
    configureDefinition();
  });

  afterEach(() => {
    if (originalSalt === undefined) delete process.env.QUEST_VERIFICATION_SALT;
    else process.env.QUEST_VERIFICATION_SALT = originalSalt;
  });

  it("refuses a below-maximum zoom without creating a privileged client or writing", async () => {
    const response = await POST(geoRequest(validBody({ zoom: 17.99 })));
    expect(response.status).toBe(400);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(mocks.getClient).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("records a matching maximum-zoom target only through the idempotent RPC", async () => {
    const response = await POST(geoRequest(validBody()));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(mocks.rpc).toHaveBeenCalledExactlyOnceWith("quest_record_discovery", {
      p_user_id: "synthetic-user",
      p_item_code: "synthetic-map-slot",
    });
    expect(JSON.stringify(await response.json())).not.toContain("12.3456");
  });

  it("does not write for an out-of-tolerance point or client-supplied zoom mismatch", async () => {
    for (const body of [
      validBody({ lat: 12.35 }),
      validBody({ maxZoom: 17 }),
    ]) {
      const response = await POST(geoRequest(body));
      expect(response.status).toBe(400);
      expect(mocks.rpc).not.toHaveBeenCalled();
    }
  });

  it("returns 401 to anonymous requests without creating a client", async () => {
    mocks.requireAuth.mockResolvedValue({ ok: false });
    const response = await POST(geoRequest(validBody()));
    expect(response.status).toBe(401);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(mocks.getClient).not.toHaveBeenCalled();
  });

  it("returns 429 before a privileged client is created", async () => {
    mocks.rateLimit.mockResolvedValue(new Response(null, { status: 429 }));
    const response = await POST(geoRequest(validBody()));
    expect(response.status).toBe(429);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(mocks.getClient).not.toHaveBeenCalled();
  });

  it("returns 422 for unknown keys without writing", async () => {
    configureDefinition(null);
    const response = await POST(geoRequest(validBody()));
    expect(response.status).toBe(422);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(mocks.rpc).not.toHaveBeenCalled();
  });

  it("fails closed when the server salt is missing without creating a client", async () => {
    delete process.env.QUEST_VERIFICATION_SALT;
    const response = await POST(geoRequest(validBody()));
    expect(response.status).toBe(503);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(mocks.getClient).not.toHaveBeenCalled();
  });

  it("rejects extra request properties through the strict schema", async () => {
    const response = await POST(geoRequest(validBody({ target: "synthetic-secret" })));
    expect(response.status).toBe(422);
    expect(mocks.getClient).not.toHaveBeenCalled();
  });
});
