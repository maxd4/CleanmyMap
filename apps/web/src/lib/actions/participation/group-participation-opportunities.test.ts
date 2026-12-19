import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { appendActionMetadataToNotes } from "../metadata";
import { loadJoinableActions, loadPublicRegistrationOpportunityPage } from "./group-participation";
import type { ActionPreviewRow } from "./group-participation.helpers";

const NOW = new Date("2026-06-01T09:00:00.000Z");

function makeAction(index: number, eligible: boolean): ActionPreviewRow {
  return {
    id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
    created_at: `2026-01-01T00:00:${String(index % 60).padStart(2, "0")}.000Z`,
    updated_at: null,
    action_date: "2026-06-15",
    location_label: `Place ${index}`,
    volunteers_count: 0,
    collectors_count: 0,
    duration_minutes: 60,
    status: "approved",
    review_state: "approved",
    moderation_visibility: "visible",
    notes: appendActionMetadataToNotes("Fixture", { groupJoinEnabled: eligible }),
    action_phase: "pre_action",
    published_at: "2026-05-01T00:00:00.000Z",
    event_start_time: "10:00",
    action_timezone: "Europe/Paris",
    event_start_at: "2026-06-15T08:00:00.000Z",
    cancelled_at: null,
    cancelled_by_clerk_id: null,
    cancellation_reason: null,
    cancelled_from_status: null,
    access_mode: "public",
    preparation_data: { actionTitle: `Action ${index}` },
  } as unknown as ActionPreviewRow;
}

function createSupabase(rows: ActionPreviewRow[]) {
  const ranges: Array<[number, number]> = [];
  const chain = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    in: vi.fn(() => chain),
    not: vi.fn(() => chain),
    gte: vi.fn(() => chain),
    order: vi.fn(() => chain),
    limit: vi.fn(async () => ({ data: rows, error: null })),
    range: vi.fn(async (start: number, end: number) => {
      ranges.push([start, end]);
      return { data: rows.slice(start, end + 1), error: null };
    }),
  };
  return { client: { from: vi.fn(() => chain) } as unknown as SupabaseClient, ranges, chain };
}

describe("public registration opportunity projection", () => {
  it("filters by the canonical registration predicate before applying the page limit", async () => {
    const rows = [...Array.from({ length: 130 }, (_, index) => makeAction(index, false)),
      ...Array.from({ length: 4 }, (_, index) => makeAction(index + 130, true))];
    const { client, ranges } = createSupabase(rows);

    const page = await loadPublicRegistrationOpportunityPage(client, { limit: 2, now: NOW });

    expect(page.items.map(({ title }) => title)).toEqual(["Action 130", "Action 131"]);
    expect(page.hasMore).toBe(true);
    expect(page.nextCursor).toBe("100:2");
    expect(page.partialSource).toBe(false);
    expect(ranges).toEqual([[0, 99], [100, 199]]);
  });

  it("continues the same eligible page without dropping extra matches from its scanned batch", async () => {
    const rows = Array.from({ length: 24 }, (_, index) => makeAction(index, true));
    const { client } = createSupabase(rows);

    const first = await loadPublicRegistrationOpportunityPage(client, { limit: 10, now: NOW });
    const second = await loadPublicRegistrationOpportunityPage(client, { limit: 10, cursor: first.nextCursor, now: NOW });

    expect(first.items.map(({ id }) => id)).toEqual(rows.slice(0, 10).map(({ id }) => id));
    expect(second.items.map(({ id }) => id)).toEqual(rows.slice(10, 20).map(({ id }) => id));
    expect(second.nextCursor).toBe("0:20");
  });

  it("reports bounded incomplete source scans and provides the continuation cursor", async () => {
    const rows = [...Array.from({ length: 1000 }, (_, index) => makeAction(index, false)), makeAction(1000, true)];
    const { client, ranges } = createSupabase(rows);

    const partial = await loadPublicRegistrationOpportunityPage(client, { limit: 10, now: NOW });
    const resumed = await loadPublicRegistrationOpportunityPage(client, { limit: 10, cursor: partial.nextCursor, now: NOW });

    expect(partial).toMatchObject({ items: [], hasMore: true, partialSource: true, nextCursor: "1000:0" });
    expect(resumed.items.map(({ title }) => title)).toEqual(["Action 1000"]);
    expect(resumed).toMatchObject({ hasMore: false, partialSource: false, nextCursor: null });
    expect(ranges.at(-1)).toEqual([1000, 1099]);
  });

  it("rejects malformed or out-of-range pagination rather than returning a truncated success", async () => {
    const { client } = createSupabase([]);
    await expect(loadPublicRegistrationOpportunityPage(client, { limit: 0, now: NOW })).rejects.toThrow("pagination");
    await expect(loadPublicRegistrationOpportunityPage(client, { limit: 10, cursor: "not-a-cursor", now: NOW })).rejects.toThrow("pagination");
  });

  it("returns an empty terminal page when resuming beyond the source and surfaces query failures", async () => {
    const { client, chain } = createSupabase([makeAction(0, true)]);
    await expect(loadPublicRegistrationOpportunityPage(client, { limit: 1, cursor: "100:0", now: NOW }))
      .resolves.toEqual({ items: [], nextCursor: null, hasMore: false, partialSource: false });
    chain.range.mockResolvedValueOnce({ data: [], error: { message: "source unavailable" } } as never);
    await expect(loadPublicRegistrationOpportunityPage(client, { limit: 1, now: NOW })).rejects.toThrow("source unavailable");
    await expect(loadPublicRegistrationOpportunityPage(client, { limit: 1.5, now: NOW })).rejects.toThrow("pagination");
    await expect(loadPublicRegistrationOpportunityPage(client, { limit: 101, now: NOW })).rejects.toThrow("pagination");
  });

  it("queries an empty explicit action selection without widening the joinable scope", async () => {
    const { client, chain } = createSupabase([]);
    await expect(loadJoinableActions(client, { limit: 10, userId: null, actionIds: [], now: NOW })).resolves.toEqual([]);
    expect(chain.eq).toHaveBeenCalledWith("id", "00000000-0000-0000-0000-000000000000");
  });
});
