import { describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const getStripeClientMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/rate-limit/api-wrapper", () => ({
  createRateLimitedHandler: (handlers: Record<string, unknown>) => Object.values(handlers)[0],
}));
vi.mock("@/lib/services/stripe", () => ({ getStripeClient: getStripeClientMock }));

import { POST } from "./route";

describe("POST /api/funding/checkout", () => {
  it("returns a non-cacheable 410 without parsing input or creating a Stripe session", async () => {
    const response = await POST(new NextRequest("http://localhost/api/funding/checkout", {
      method: "POST",
      body: "{ invalid JSON",
    }));

    expect(response.status).toBe(410);
    expect(response.headers.get("Cache-Control")).toBe("private, no-store");
    expect(await response.json()).toEqual({ error: "Le financement en ligne est désactivé sur ce site." });
    expect(getStripeClientMock).not.toHaveBeenCalled();
  });
});
