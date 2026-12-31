import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const getSupabaseAdminClientMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/rate-limit/api-wrapper", () => ({
  createRateLimitedHandler: (handlers: Record<string, unknown>) => Object.values(handlers)[0],
}));
vi.mock("@/lib/supabase/server", () => ({ getSupabaseAdminClient: getSupabaseAdminClientMock }));

import { GET } from "./route";

describe("GET /api/funding/checkout-status", () => {
  it("returns a non-cacheable 410 without reading the session id or Supabase", async () => {
    const response = await GET(new NextRequest(
      "http://localhost/api/funding/checkout-status?session_id=cs_test_123",
    ));

    expect(response.status).toBe(410);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ error: "Le financement en ligne est désactivé sur ce site." });
    expect(getSupabaseAdminClientMock).not.toHaveBeenCalled();
  });
});
