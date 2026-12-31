import { describe, expect, it, vi } from "vitest";
import { createQuestClient, type QuestFetch } from "./quest-client";

const response = (status: number, body: unknown = { status: "ok", quest: { discoveredCount: 0 } }) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

describe("quest HTTP client", () => {
  it("does not start any request without an authenticated session", async () => {
    const fetchImpl = vi.fn<QuestFetch>();
    const client = createQuestClient(false, fetchImpl);
    expect(await client.getSummary()).toEqual({ ok: false, kind: "unauthenticated", status: 401 });
    expect(await client.markIntroSeen()).toEqual({ ok: false, kind: "unauthenticated", status: 401 });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it.each([
    [401, "unauthenticated"],
    [429, "rate_limited"],
    [422, "invalid_payload"],
    [400, "rejected"],
    [503, "unavailable"],
  ] as const)("maps HTTP %s uniformly", async (status, kind) => {
    const fetchImpl = vi.fn<QuestFetch>().mockResolvedValue(response(status, {}));
    const result = await createQuestClient(true, fetchImpl).getSummary();
    expect(result).toEqual({ ok: false, kind, status });
  });

  it("uses typed paths and JSON payloads for mutations", async () => {
    const fetchImpl = vi.fn<QuestFetch>().mockResolvedValue(response(200, { status: "ok", intro: { already_seen: true } }));
    await createQuestClient(true, fetchImpl).markIntroSeen();
    expect(fetchImpl).toHaveBeenCalledWith("/api/gamification/quest/intro", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
  });

  it("returns network and invalid-response errors without leaking response bodies", async () => {
    const network = vi.fn<QuestFetch>().mockRejectedValue(new Error("offline"));
    expect(await createQuestClient(true, network).getSummary()).toEqual({
      ok: false,
      kind: "network_error",
      status: null,
    });
    const malformed = vi.fn<QuestFetch>().mockResolvedValue(response(200, { status: "error", detail: "synthetic private value" }));
    const result = await createQuestClient(true, malformed).getSummary();
    expect(result).toEqual({ ok: false, kind: "invalid_response", status: 200 });
    expect(JSON.stringify(result)).not.toContain("synthetic private value");
  });
});
