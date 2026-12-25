import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadConfirmedReportActionIds } from "./report-action-participation";

function participationClient(pages: Array<{ data: Array<{ action_id: string }>; error: null | { message: string } }>) {
  let pageIndex = 0;
  const calls: Array<{ method: string; args: unknown[] }> = [];
  const chain: Record<string, unknown> = {};
  for (const method of ["select", "eq", "in", "order"]) {
    chain[method] = (...args: unknown[]) => {
      calls.push({ method, args });
      return chain;
    };
  }
  chain.range = (...args: unknown[]) => {
    calls.push({ method: "range", args });
    return Promise.resolve(pages[pageIndex++] ?? { data: [], error: null });
  };
  const from = vi.fn(() => chain);
  return { client: { from } as unknown as SupabaseClient, calls, from };
}

describe("confirmed report action participation", () => {
  it("reads only confirmed rows for the authenticated user and pages the complete eligible action set", async () => {
    const { client, calls, from } = participationClient([
      { data: Array.from({ length: 1000 }, (_, index) => ({ action_id: `action-${index}` })), error: null },
      { data: [{ action_id: "action-last" }], error: null },
    ]);
    const result = await loadConfirmedReportActionIds(client, {
      userId: "user-1",
      eligibleActionIds: ["action-0", "action-last", "action-last"],
    });

    expect(from).toHaveBeenCalledWith("action_participants");
    expect(calls).toContainEqual({ method: "eq", args: ["user_id", "user-1"] });
    expect(calls).toContainEqual({ method: "eq", args: ["participation_status", "confirmed"] });
    expect(calls).toContainEqual({ method: "in", args: ["action_id", ["action-0", "action-last"]] });
    expect(calls.filter(({ method }) => method === "range").map(({ args }) => args)).toEqual([[0, 999], [1000, 1999]]);
    expect(result).toEqual(new Set(["action-0", "action-last"]));
  });

  it("fails closed when participation is unavailable instead of treating it as absent", async () => {
    const { client } = participationClient([{ data: [], error: { message: "private source unavailable" } }]);
    await expect(loadConfirmedReportActionIds(client, { userId: "user-1", eligibleActionIds: ["action-1"] })).rejects.toThrow(
      "Confirmed report participation is unavailable.",
    );
  });
});
