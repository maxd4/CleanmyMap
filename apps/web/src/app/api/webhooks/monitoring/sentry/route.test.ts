import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ secret: "sentry-secret", send: vi.fn(), rateLimit: vi.fn() }));
vi.mock("@/lib/env", () => ({ env: { get SENTRY_WEBHOOK_SECRET() { return state.secret; } } }));
vi.mock("@/lib/community/creator-inbox-email", () => ({ sendCreatorInboxEmail: state.send }));
vi.mock("@/lib/rate-limit/server", () => ({ enforceServerRateLimit: state.rateLimit }));

import { POST } from "./route";

describe("Sentry monitoring webhook", () => {
  beforeEach(() => {
    state.secret = "sentry-secret";
    state.send.mockReset().mockResolvedValue(true);
    state.rateLimit.mockReset().mockResolvedValue(null);
  });

  it("delivers a signed allowlisted event after redacting personal data", async () => {
    const body = JSON.stringify({ action: "created", data: { issue: {
      id: "42", title: "Issue for owner@example.org", level: "error", permalink: "https://sentry.io/issues/42",
      user: { email: "owner@example.org" }, request: { cookies: "secret" },
    } }, request: { headers: { authorization: "Bearer hidden" } } });
    const signature = createHmac("sha256", state.secret).update(body).digest("hex");
    const response = await POST(new Request("https://app.example.org/api/webhooks/monitoring/sentry", {
      method: "POST", headers: { "sentry-hook-signature": signature }, body,
    }));
    expect(response.status).toBe(202);
    expect(state.send).toHaveBeenCalledWith(expect.objectContaining({ category: "sentry" }));
    expect(JSON.stringify(state.send.mock.calls[0])).not.toContain("owner@example.org");
    expect(JSON.stringify(state.send.mock.calls[0])).not.toContain("hidden");
  });

  it("rejects an invalid signature and returns unavailable without a configured secret", async () => {
    const invalid = await POST(new Request("https://app.example.org/api/webhooks/monitoring/sentry", {
      method: "POST", headers: { "sentry-hook-signature": "bad" }, body: "{}",
    }));
    expect(invalid.status).toBe(401);
    state.secret = " ";
    const unavailable = await POST(new Request("https://app.example.org/api/webhooks/monitoring/sentry", { method: "POST", body: "{}" }));
    expect(unavailable.status).toBe(503);
    expect(state.send).not.toHaveBeenCalled();
  });
});
