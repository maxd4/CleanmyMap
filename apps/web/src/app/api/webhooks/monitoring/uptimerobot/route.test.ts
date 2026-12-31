import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ secret: "uptime-secret" as string | undefined, send: vi.fn(), rateLimit: vi.fn() }));
vi.mock("@/lib/env", () => ({ env: { get UPTIMEROBOT_WEBHOOK_SECRET() { return state.secret; } } }));
vi.mock("@/lib/community/creator-inbox-email", () => ({ sendCreatorInboxEmail: state.send }));
vi.mock("@/lib/rate-limit/server", () => ({ enforceServerRateLimit: state.rateLimit }));

import { POST } from "./route";

describe("UptimeRobot monitoring webhook", () => {
  beforeEach(() => {
    state.secret = "uptime-secret";
    state.send.mockReset().mockResolvedValue(true);
    state.rateLimit.mockReset().mockResolvedValue(null);
  });

  it("accepts the shared secret and sends only the monitoring projection", async () => {
    const response = await POST(new Request("https://app.example.org/api/webhooks/monitoring/uptimerobot", {
      method: "POST",
      headers: { "x-uptimerobot-webhook-secret": state.secret ?? "", "content-type": "application/json" },
      body: JSON.stringify({ monitorID: 8, monitorFriendlyName: "API", alertType: 1,
        alertTypeFriendlyName: "Down", alertDetails: "Owner owner@example.org", monitorURL: "https://status.example.org" ,
        user: { email: "owner@example.org" }, cookies: "private" }),
    }));
    expect(response.status).toBe(202);
    expect(state.send).toHaveBeenCalledWith(expect.objectContaining({ category: "uptimerobot" }));
    expect(JSON.stringify(state.send.mock.calls[0])).not.toContain("owner@example.org");
    expect(JSON.stringify(state.send.mock.calls[0])).not.toContain("private");
  });

  it("accepts the configured shared secret through Bearer authorization", async () => {
    const response = await POST(new Request("https://app.example.org/api/webhooks/monitoring/uptimerobot", {
      method: "POST",
      headers: { authorization: `Bearer ${state.secret}`, "content-type": "application/json" },
      body: JSON.stringify({ monitorID: 8, monitorFriendlyName: "API", alertType: 1 }),
    }));
    expect(response.status).toBe(202);
    expect(state.send).toHaveBeenCalledWith(expect.objectContaining({ category: "uptimerobot" }));
  });

  it("rejects invalid credentials and reports an unconfigured endpoint", async () => {
    const invalid = await POST(new Request("https://app.example.org/api/webhooks/monitoring/uptimerobot", {
      method: "POST", headers: { "x-uptimerobot-webhook-secret": "wrong" }, body: "{}",
    }));
    expect(invalid.status).toBe(401);
    state.secret = undefined;
    const unavailable = await POST(new Request("https://app.example.org/api/webhooks/monitoring/uptimerobot", { method: "POST", body: "{}" }));
    expect(unavailable.status).toBe(503);
    expect(state.send).not.toHaveBeenCalled();
  });
});
