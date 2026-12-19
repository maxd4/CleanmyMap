import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import { loadCleanZoneFacts } from "./gamification-clean-zone-facts";

function client(rows: unknown[], error: { message: string } | null = null) {
  const query = {
    select: () => query, eq: () => query, in: () => query, not: () => query,
    or: () => query, order: () => query,
    range: async () => ({ data: rows, count: rows.length, error }),
  };
  return { from: () => query } as unknown as SupabaseClient;
}

describe("clean-zone economic sources", () => {
  it("uses validation or cleaning dates for distinct eligible places", async () => {
    const base = { status: "cleaned", notes: "verified", latitude: 48, longitude: 2 };
    const facts = await loadCleanZoneFacts(client([
      { ...base, id: "a", validated_at: "2020-01-01T10:00:00Z" },
      { ...base, id: "b", longitude: 3, validated_at: null, cleaned_at: "2020-02-01T10:00:00Z" },
    ]), "user");
    expect(facts).toHaveLength(2);
    expect(facts.map((fact) => fact.occurredOn)).toEqual(["2020-01-01", "2020-02-01"]);
  });

  it("rejects a failed evidence query rather than returning an empty inventory", async () => {
    const query = {
      select: vi.fn(), eq: vi.fn(), in: vi.fn(), not: vi.fn(), or: vi.fn(), order: vi.fn(), range: vi.fn(),
    };
    for (const method of [query.select, query.eq, query.in, query.not, query.or, query.order]) method.mockReturnValue(query);
    query.range.mockResolvedValue({ data: null, error: { message: "clean zones unavailable" }, count: null });
    await expect(loadCleanZoneFacts({ from: () => query } as never, "user-1"))
      .rejects.toThrow("clean zones unavailable");
  });
});
