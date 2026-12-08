import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { fetchPublicCompletedActionIds } from "./queries";

function createSupabaseQuery(result: { data: unknown; error: { message: string } | null }) {
  const calls: Array<[string, unknown[]]> = [];
  const query: Record<string, unknown> = {};
  for (const method of ["select", "order", "in", "eq", "or", "not", "gte", "limit"]) {
    query[method] = (...args: unknown[]) => {
      calls.push([method, args]);
      return query;
    };
  }
  query.then = (
    onFulfilled?: (value: unknown) => unknown,
    onRejected?: (reason: unknown) => unknown,
  ) => Promise.resolve(result).then(onFulfilled, onRejected);
  const from = vi.fn(() => query);
  return { client: { from } as unknown as SupabaseClient, calls, from };
}

describe("fetchPublicCompletedActionIds", () => {
  it("selects only IDs while applying the canonical public completed-action and observation filters", async () => {
    const supabase = createSupabaseQuery({ data: [{ id: "eligible" }], error: null });

    await expect(fetchPublicCompletedActionIds(supabase.client, {
      actionIds: ["eligible", "future", "private"],
      floorDate: "2026-01-01",
    })).resolves.toEqual(["eligible"]);

    expect(supabase.from).toHaveBeenCalledWith("actions");
    expect(supabase.calls.filter(([method]) => method === "select").map(([, args]) => args[0])).toEqual(["id"]);
    expect(supabase.calls).toContainEqual(["in", ["id", ["eligible", "future", "private"]]]);
    expect(supabase.calls).toContainEqual(["eq", ["status", "approved"]]);
    expect(supabase.calls).toContainEqual(["eq", ["action_phase", "post_action_complete"]]);
    expect(supabase.calls).toContainEqual(["not", ["published_at", "is", null]]);
    expect(supabase.calls).toContainEqual(["eq", ["moderation_visibility", "visible"]]);
    expect(supabase.calls).toContainEqual(["or", ["review_state.is.null,review_state.in.(not_required,approved)"]]);
    expect(supabase.calls).toContainEqual(["eq", ["access_mode", "public"]]);
    expect(supabase.calls).toContainEqual(["gte", ["action_date", "2026-01-01"]]);
  });

  it("returns an empty result without querying Supabase when there are no candidate IDs", async () => {
    const supabase = createSupabaseQuery({ data: [], error: null });

    await expect(fetchPublicCompletedActionIds(supabase.client, { actionIds: [] })).resolves.toEqual([]);
    expect(supabase.from).not.toHaveBeenCalled();
  });

  it("propagates Supabase errors instead of treating them as no eligible actions", async () => {
    const supabase = createSupabaseQuery({ data: null, error: { message: "permission denied" } });

    await expect(fetchPublicCompletedActionIds(supabase.client, { actionIds: ["candidate"] }))
      .rejects.toThrow("permission denied");
  });
});
