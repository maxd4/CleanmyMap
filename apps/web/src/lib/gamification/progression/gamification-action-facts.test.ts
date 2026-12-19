import { describe, expect, it, vi } from "vitest";
import type { ActionRow } from "./progression-types";

const mocks = vi.hoisted(() => ({ organizers: vi.fn() }));

function setOrganizers(users: string[], onlyAction?: string) {
  mocks.organizers.mockImplementation((ids: string[]) => ids.flatMap((id) =>
    onlyAction && id !== onlyAction ? [] : users.map((user) => ({ id: `${id}:${user}`, action_id: id, organizer_clerk_id: user }))));
}

import { buildActionFacts } from "./gamification-action-facts";

function action(id: string, actionDate: string, overrides: Partial<ActionRow> = {}): ActionRow {
  return {
    id,
    created_at: `${actionDate}T10:00:00.000Z`,
    created_by_clerk_id: "user-1",
    actor_name: "Testeur",
    action_date: actionDate,
    location_label: "Parc de test",
    latitude: 48.85,
    longitude: 2.35,
    waste_kg: null,
    cigarette_butts: 0,
    volunteers_count: 1,
    duration_minutes: 30,
    status: "approved",
    notes: "Action vérifiée",
    action_phase: "post_action_complete",
    published_at: `${actionDate}T09:00:00.000Z`,
    ...overrides,
  };
}

function supabaseWithoutParticipants() {
  return {
    from(table: string) {
      let ids: string[] = [];
      const chain = {
        select() { return chain; },
        in(_column: string, values: string[]) { ids = values; return chain; },
        eq() { return chain; },
        order() { return chain; },
        async range() {
          const data = table === "action_organizers" ? await mocks.organizers(ids) : [];
          return { data, error: null, count: data.length };
        },
      };
      return chain;
    },
  };
}

describe("canonical action source facts", () => {
  it("selects one-shot proof from the earliest action regardless of import order", async () => {
    setOrganizers(["user-1"]);
    const later = action("action-later", "2026-10-02");
    const earlier = action("action-earlier", "2026-10-01");

    const forward = await buildActionFacts(
      supabaseWithoutParticipants() as never,
      "user-1",
      [later, earlier],
      new Set([later.id, earlier.id]),
    );
    const reversed = await buildActionFacts(
      supabaseWithoutParticipants() as never,
      "user-1",
      [earlier, later],
      new Set([later.id, earlier.id]),
    );

    const oneShot = (facts: typeof forward.facts) => facts
      .filter((fact) => fact.mechanicId === "premiere_trace_utile" || fact.mechanicId === "boucle_bouclee")
      .map((fact) => ({ mechanicId: fact.mechanicId, sourceId: fact.sourceId, occurredOn: fact.occurredOn }));
    expect(oneShot(forward.facts)).toEqual(oneShot(reversed.facts));
    expect(oneShot(forward.facts)).toEqual([
      { mechanicId: "premiere_trace_utile", sourceId: "action-earlier", occurredOn: "2026-10-01" },
      { mechanicId: "boucle_bouclee", sourceId: "action-milestone:boucle_bouclee", occurredOn: "2026-10-01" },
    ]);
  });

  it("does not create validation or milestone facts for an unverified action", async () => {
    setOrganizers(["user-1"]);
    const pending = action("action-pending", "2026-10-01", { status: "pending" });
    const result = await buildActionFacts(
      supabaseWithoutParticipants() as never,
      "user-1",
      [pending],
      new Set(),
    );

    expect(result.facts).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ eventType: "action_declare_validation" }),
      expect.objectContaining({ eventType: "action_loop_completed" }),
    ]));
  });

  it("keeps ownership fail-closed and deduplicates participant evidence", async () => {
    setOrganizers(["user-1"], "action-owned");
    const participantQuery = {
      select: vi.fn(),
      in: vi.fn(),
      eq: vi.fn(),
      order: vi.fn(),
      range: vi.fn(),
    };
    participantQuery.select.mockReturnValue(participantQuery);
    participantQuery.in.mockReturnValue(participantQuery);
    participantQuery.eq.mockReturnValue(participantQuery);
    participantQuery.order.mockReturnValue(participantQuery);
    participantQuery.range.mockResolvedValue({
      data: [
        { id: "p-1", action_id: "action-owned", user_id: "user-2" },
        { id: "p-2", action_id: "action-owned", user_id: "user-2" },
        { id: "p-3", action_id: null, user_id: "ignored" },
      ],
      error: null,
      count: 3,
    });
    const supabase = { from: vi.fn((table: string) => table === "action_participants" ? participantQuery : supabaseWithoutParticipants().from(table)) };
    const owned = action("action-owned", "2026-10-01");
    const unowned = action("action-unowned", "2026-10-02");

    const result = await buildActionFacts(
      supabase as never,
      "user-1",
      [owned, unowned],
      new Set([owned.id, unowned.id]),
    );
    expect(result.validatedActions.map((row) => row.id)).toEqual(["action-owned", "action-unowned"]);
    expect(result.facts).toEqual(expect.arrayContaining([
      expect.objectContaining({ mechanicId: "organisation", sourceId: "action-owned" }),
      expect.objectContaining({ mechanicId: "premiere_trace_utile", sourceId: "action-owned" }),
    ]));
    expect(result.facts).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ sourceId: "action-unowned" }),
    ]));
  });

  it("carries the canonical co-organizer count with the owned organization proof", async () => {
    setOrganizers(["user-1", "user-2", "user-3"]);
    const row = action("shared-action", "2026-10-01", { data_provenance: "real" });
    const result = await buildActionFacts(
      supabaseWithoutParticipants() as never,
      "user-1",
      [row],
      new Set([row.id]),
    );

    expect(result.engagementProofs).toContainEqual(expect.objectContaining({
      ownerId: "user-1",
      kind: "organization",
      actionId: "shared-action",
      organizerCount: 3,
      occurredOn: "2026-10-01",
    }));
  });

  it("loads organizers in batches and deduplicates persisted accounts", async () => {
    mocks.organizers.mockClear();
    mocks.organizers.mockImplementation((ids: string[]) => ids.flatMap((id) => [
      { id: `${id}:1`, action_id: id, organizer_clerk_id: " user-1 " },
      { id: `${id}:2`, action_id: id, organizer_clerk_id: "user-1" },
      { id: `${id}:3`, action_id: id, organizer_clerk_id: "user-2" },
    ]));
    const rows = [action("a", "2026-01-01", { data_provenance: "real" }), action("b", "2026-02-01", { data_provenance: "real" })];
    const result = await buildActionFacts(supabaseWithoutParticipants() as never, "user-1", rows, new Set(["a", "b"]));
    expect(mocks.organizers).toHaveBeenCalledTimes(1);
    expect(mocks.organizers).toHaveBeenCalledWith(["a", "b"]);
    expect(result.engagementProofs.filter((proof) => proof.kind === "organization")).toHaveLength(2);
    expect(result.engagementProofs.filter((proof) => proof.kind === "organization").every((proof) => proof.organizerCount === 2)).toBe(true);
  });

  it("rejects missing organizer and participant evidence instead of returning partial facts", async () => {
    const row = action("action-1", "2026-10-01");
    mocks.organizers.mockRejectedValueOnce(new Error("organizer unavailable"));
    await expect(buildActionFacts(supabaseWithoutParticipants() as never, "user-1", [row], new Set([row.id])))
      .rejects.toThrow("organizer unavailable");
    setOrganizers(["user-1"]);
    const chain = {
      select: () => chain,
      in: () => chain,
      eq: () => chain,
      order: () => chain,
      range: () => Promise.resolve({ data: null, error: { message: "participants unavailable" }, count: null }),
    };
    await expect(buildActionFacts({ from: (table: string) => table === "action_participants" ? chain : supabaseWithoutParticipants().from(table) } as never, "user-1", [row], new Set([row.id])))
      .rejects.toThrow("participants unavailable");
  });

  it("returns a zero-source result for an empty action inventory", async () => {
    setOrganizers([]);
    const result = await buildActionFacts(supabaseWithoutParticipants() as never, "user-1", [], new Set());
    expect(result).toMatchObject({ facts: [], validatedActions: [], regularityCount: 0 });
    expect(result.balance.awards).toEqual([]);
  });
});
