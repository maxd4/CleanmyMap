import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import {
  loadActionParticipantImpactSnapshot,
  loadConfirmedParticipantImpactAttributions,
} from "./group-participation-read";
import { loadStrictParticipantImpactAttributions } from "./group-participation-impact-read";
import type { ActionPreviewRow } from "./group-participation.helpers";

const action = {
  id: "action-1",
  updated_at: "action-revision-1",
  action_date: "2026-09-20",
  status: "approved",
  action_phase: "post_action_complete",
  published_at: "2026-09-01T09:00:00.000Z",
  moderation_visibility: "visible",
  waste_kg: 10,
  cigarette_butts: 4,
};

function createQuery<T>(result: T) {
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn(() => query),
    in: vi.fn(() => query),
    limit: vi.fn(() => query),
    maybeSingle: vi.fn(async () => result),
    then: (
      resolve: (value: T) => unknown,
      reject: (reason: unknown) => unknown,
    ) => Promise.resolve(result).then(resolve, reject),
  };
  return query;
}

function createSupabaseMock(params: {
  participantResult: { data: unknown[] | null; count?: number | null; error: { message: string } | null };
  actionResult?: { data: typeof action | null; error: { message: string } | null };
}) {
  const actionQuery = createQuery(params.actionResult ?? { data: action, error: null });
  const participantQuery = createQuery({
    ...params.participantResult,
    count: params.participantResult.count ?? null,
  });
  return {
    from: vi.fn((table: string) => table === "actions" ? actionQuery : participantQuery),
  } as unknown as SupabaseClient;
}

const confirmedParticipant = {
  user_id: "user-1",
  action_id: "action-1",
  participation_status: "confirmed",
};

describe("strict collection snapshot", () => {
  it("keeps legacy reads compatible while requiring confirmed collector evidence for the balance", async () => {
    const historicalAction = { ...action, collectors_count: 2,
      notes: '[cmm-meta]{"collectorsCountProvenance":"user_confirmed"}' };
    const participants = [
      { ...confirmedParticipant, collection_status: "collected" },
      { ...confirmedParticipant, user_id: "user-2", collection_status: null },
    ];
    const supabase = createSupabaseMock({ actionResult: { data: historicalAction, error: null },
      participantResult: { data: participants, count: 2, error: null } });
    const legacy = await loadActionParticipantImpactSnapshot(supabase, "action-1", { strict: true });
    const balance = await loadActionParticipantImpactSnapshot(supabase, "action-1", { strict: true, collectionBalance: true });
    expect(legacy.attributions.get("user-2")).toMatchObject({ wasteKg: 5, wasteKind: "quote_part" });
    expect(balance.attributions.get("user-1")).toMatchObject({ wasteKg: null, wasteKind: "unavailable" });
    expect(balance.attributions.get("user-2")).toMatchObject({ wasteKg: null, wasteKind: "unavailable" });
  });

  it("uses confirmed counts and identified collectors for the balance while preserving individual measurements", async () => {
    const participants = [
      { ...confirmedParticipant, collection_status: "collected" },
      { ...confirmedParticipant, user_id: "user-2", collection_status: "collected" },
      { ...confirmedParticipant, user_id: "user-3", collection_status: "not_collected" },
      { ...confirmedParticipant, user_id: "user-4", collection_status: null },
    ];
    for (const provenance of ["user_confirmed", "participant_total_default", "historical_default_accepted", null]) {
      const historicalAction = { ...action, collectors_count: 2,
        notes: provenance ? `[cmm-meta]${JSON.stringify({ collectorsCountProvenance: provenance })}` : null };
      const supabase = createSupabaseMock({ actionResult: { data: historicalAction, error: null },
        participantResult: { data: participants, count: 4, error: null } });
      const balance = await loadActionParticipantImpactSnapshot(supabase, "action-1", { strict: true, collectionBalance: true });
      expect(balance.attributions.get("user-1")?.wasteKind).toBe(provenance === "user_confirmed" ? "quote_part" : "unavailable");
      expect(balance.attributions.get("user-3")?.wasteKg).toBeNull();
      expect(balance.attributions.get("user-4")).toMatchObject({ wasteKg: null, wasteKind: "unavailable" });
    }
  });

  it.each([null, "not_collected"] as const)("withholds effective quotes for a positive measurement with status %s", async (collectionStatus) => {
    const historicalAction = { ...action, collectors_count: 2,
      notes: '[cmm-meta]{"collectorsCountProvenance":"user_confirmed"}' };
    const participants = [
      { ...confirmedParticipant, collection_status: "collected" },
      { ...confirmedParticipant, user_id: "user-2", collection_status: "collected" },
      { ...confirmedParticipant, user_id: "private-user", collection_status: collectionStatus, individual_waste_kg: 2 },
    ];
    const supabase = createSupabaseMock({ actionResult: { data: historicalAction, error: null },
      participantResult: { data: participants, count: 3, error: null } });
    const balance = await loadActionParticipantImpactSnapshot(supabase, "action-1", { strict: true, collectionBalance: true });
    for (const id of ["user-1", "user-2"]) {
      expect(balance.attributions.get(id)).toMatchObject({ wasteKg: null, wasteKind: "unavailable",
        cigaretteButts: null, cigaretteButtsKind: "unavailable", wasteInconsistent: true,
        cigaretteButtsInconsistent: true });
    }
    expect(balance.attributions.get("private-user")).toMatchObject({ wasteKg: 2, wasteKind: "individual",
      wasteInconsistent: true, cigaretteButtsKind: "unavailable", cigaretteButtsInconsistent: true });
    const legacy = await loadActionParticipantImpactSnapshot(supabase, "action-1", { strict: true });
    expect(legacy.attributions.get("user-1")).toMatchObject({ wasteKind: "quote_part" });
    expect(legacy.attributions.get("private-user")).toMatchObject({ wasteKg: 2, wasteKind: "individual" });
  });

  it.each([null, 0] as const)("does not infer an extra collector from a %s measurement", async (quantity) => {
    const historicalAction = { ...action, collectors_count: 2,
      notes: '[cmm-meta]{"collectorsCountProvenance":"user_confirmed"}' };
    const supabase = createSupabaseMock({ actionResult: { data: historicalAction, error: null },
      participantResult: { data: [
        { ...confirmedParticipant, collection_status: "collected" },
        { ...confirmedParticipant, user_id: "user-2", collection_status: "collected" },
        { ...confirmedParticipant, user_id: "user-3", collection_status: null,
          individual_waste_kg: quantity, individual_cigarette_butts_count: quantity },
      ], count: 3, error: null } });
    const balance = await loadActionParticipantImpactSnapshot(supabase, "action-1", { strict: true, collectionBalance: true });
    expect(balance.attributions.get("user-1")).toMatchObject({ wasteKg: 5, wasteKind: "quote_part", wasteInconsistent: false });
    expect(balance.attributions.get("user-2")).toMatchObject({ wasteKg: 5, wasteKind: "quote_part" });
  });

  it.each([
    { count: null, provenance: "user_confirmed", statuses: ["collected", "collected"] },
    { count: 2, provenance: "participant_total_default", statuses: ["collected", "collected"] },
    { count: 2, provenance: "user_confirmed", statuses: ["collected", null] },
    { count: 1, provenance: "user_confirmed", statuses: ["collected", "collected"] },
  ])("withholds quotes for incomplete or incompatible collector evidence $count / $provenance / $statuses", async ({ count, provenance, statuses }) => {
    const historicalAction = { ...action, collectors_count: count,
      notes: `[cmm-meta]${JSON.stringify({ collectorsCountProvenance: provenance })}` };
    const supabase = createSupabaseMock({ actionResult: { data: historicalAction, error: null },
      participantResult: { data: statuses.map((status, index) => ({ ...confirmedParticipant,
        user_id: `user-${index + 1}`, collection_status: status })), count: 2, error: null } });
    const balance = await loadActionParticipantImpactSnapshot(supabase, "action-1", { strict: true, collectionBalance: true });
    expect([...balance.attributions.values()].every(value => value.wasteKind === "unavailable" && value.cigaretteButtsKind === "unavailable")).toBe(true);
  });

  it("withholds inconsistent quotes when a non-collector has a positive measurement", async () => {
    const historicalAction = { ...action, collectors_count: 1,
      notes: '[cmm-meta]{"collectorsCountProvenance":"user_confirmed"}' };
    const supabase = createSupabaseMock({ actionResult: { data: historicalAction, error: null },
      participantResult: { data: [
        { ...confirmedParticipant, collection_status: "collected" },
        { ...confirmedParticipant, user_id: "user-2", collection_status: "not_collected", individual_cigarette_butts_count: 2 },
      ], count: 2, error: null } });
    const balance = await loadActionParticipantImpactSnapshot(supabase, "action-1", { strict: true, collectionBalance: true });
    expect(balance.attributions.get("user-1")).toMatchObject({ wasteKg: null, wasteKind: "unavailable", wasteInconsistent: true,
      cigaretteButtsKind: "unavailable", cigaretteButtsInconsistent: true });
    expect(balance.attributions.get("user-2")).toMatchObject({ cigaretteButtsKind: "individual", cigaretteButts: 2,
      wasteInconsistent: true, cigaretteButtsInconsistent: true });
  });

  it("isolates a butt contradiction from waste quotes for metric-eligibility-v1", async () => {
    const supabase = createSupabaseMock({
      participantResult: { data: [
        { ...confirmedParticipant, collection_status: "not_collected",
          collection_eligibility_by_metric: { waste: "yes", butts: "no" }, individual_cigarette_butts_count: 2 },
        { ...confirmedParticipant, user_id: "user-2", collection_status: "collected",
          collection_eligibility_by_metric: { waste: "yes", butts: "yes" } },
      ], count: 2, error: null },
    });

    const result = await loadActionParticipantImpactSnapshot(supabase, "action-1", { strict: true });
    expect(result.attributions.get("user-1")).toMatchObject({
      wasteKg: 5, wasteKind: "quote_part", wasteInconsistent: false,
      cigaretteButts: 2, cigaretteButtsKind: "individual", cigaretteButtsInconsistent: true,
    });
    expect(result.attributions.get("user-2")).toMatchObject({
      wasteKg: 5, wasteKind: "quote_part", wasteInconsistent: false,
      cigaretteButts: null, cigaretteButtsKind: "unavailable", cigaretteButtsInconsistent: true,
    });
  });

  it("keeps butt quotes independent from a waste contradiction for metric-eligibility-v1", async () => {
    const supabase = createSupabaseMock({
      participantResult: { data: [
        { ...confirmedParticipant, collection_status: "collected",
          collection_eligibility_by_metric: { waste: "yes", butts: "yes" } },
        { ...confirmedParticipant, user_id: "private-user", collection_status: "not_collected",
          collection_eligibility_by_metric: { waste: "no", butts: "yes" }, individual_waste_kg: 2 },
      ], count: 2, error: null },
    });

    const result = await loadActionParticipantImpactSnapshot(supabase, "action-1", { strict: true });
    expect(result.attributions.get("user-1")).toMatchObject({
      wasteKg: null, wasteKind: "unavailable", wasteInconsistent: true,
      cigaretteButts: 2, cigaretteButtsKind: "quote_part", cigaretteButtsInconsistent: false,
    });
    expect(result.attributions.get("private-user")).toMatchObject({
      wasteKg: 2, wasteKind: "individual", wasteInconsistent: true,
      cigaretteButts: 2, cigaretteButtsKind: "quote_part", cigaretteButtsInconsistent: false,
    });
  });

  it("rejects an unverified participant count before exposing attribution totals", async () => {
    const supabase = createSupabaseMock({
      participantResult: { data: [confirmedParticipant], count: null, error: null },
    });
    await expect(loadActionParticipantImpactSnapshot(supabase, "action-1", { strict: true }))
      .rejects.toThrow("tronquée");
  });

  it("accepts a complete participant count", async () => {
    const supabase = createSupabaseMock({
      participantResult: { data: [confirmedParticipant], count: 1, error: null },
    });
    const snapshot = await loadActionParticipantImpactSnapshot(supabase, "action-1", { strict: true });
    expect(snapshot.available).toBe(true);
    expect(snapshot.attributions.has("user-1")).toBe(true);
  });
});

function createConfirmedImpactReadMock(params: {
  first: { data: unknown[]; count: number | null };
  second: { data: unknown[]; count: number | null };
  actions?: (typeof action)[];
}) {
  const participantQueries = [
    createQuery({ ...params.first, error: null }),
    createQuery({ ...params.second, error: null }),
  ];
  const actionRows = params.actions ?? [action];
  const actionQuery = createQuery({ data: actionRows, count: actionRows.length, error: null });
  return {
    from: vi.fn((table: string) => table === "actions"
      ? actionQuery
      : participantQueries.shift() ?? createQuery({ data: [], count: 0, error: null })),
  } as unknown as SupabaseClient;
}

describe("action participant impact read status", () => {
  it("distinguishes a successful empty roster from an unavailable projection", async () => {
    const result = await loadActionParticipantImpactSnapshot(createSupabaseMock({
      participantResult: { data: [], error: null },
    }), "action-1");

    expect(result).toMatchObject({
      available: true,
      readStatus: "available",
      revision: "action-revision-1",
    });
    expect(result.attributions).toEqual(new Map());
  });

  it("marks a participant projection read error without fabricating an empty roster", async () => {
    const result = await loadActionParticipantImpactSnapshot(createSupabaseMock({
      participantResult: { data: null, error: { message: "projection unavailable" } },
    }), "action-1");

    expect(result).toMatchObject({
      available: false,
      readStatus: "error",
      revision: null,
    });
    expect(result.attributions).toEqual(new Map());
  });

  it("marks an action read error separately from a missing action", async () => {
    const result = await loadActionParticipantImpactSnapshot(createSupabaseMock({
      actionResult: { data: null, error: { message: "action unavailable" } },
      participantResult: { data: [], error: null },
    }), "action-1");

    expect(result).toMatchObject({
      available: false,
      readStatus: "error",
      revision: null,
    });
  });

  it("fails the strict projection read when the server reports truncated rows", async () => {
    const participantQuery = createQuery({
      data: [{ user_id: "user-1", action_id: "action-1" }],
      count: 2,
      error: null,
    });
    const supabase = {
      from: vi.fn(() => participantQuery),
    } as unknown as SupabaseClient;

    await expect(loadStrictParticipantImpactAttributions(
      supabase,
      new Map([[action.id, action as ActionPreviewRow]]),
      [action.id],
    )).rejects.toThrow("tronquée");
  });

  it("fails closed when confirmed participation rows exceed the requested boundary", async () => {
    const participantQuery = createQuery({
      data: Array.from({ length: 2 }, (_, index) => ({
        user_id: "user-1",
        action_id: `action-${index + 1}`,
      })),
      count: 2,
      error: null,
    });
    const supabase = {
      from: vi.fn(() => participantQuery),
    } as unknown as SupabaseClient;

    await expect(loadConfirmedParticipantImpactAttributions(
      supabase,
      "user-1",
      1,
    )).rejects.toThrow("tronquée");
  });

  it("rejects a missing second-read attribution instead of treating it as absent", async () => {
    await expect(loadConfirmedParticipantImpactAttributions(
      createConfirmedImpactReadMock({
        first: { data: [confirmedParticipant], count: 1 },
        second: { data: [], count: 0 },
      }),
      "user-1",
    )).rejects.toThrow("correspond");
  });

  it("rejects an unexpected user even when the second-read count is exact", async () => {
    await expect(loadConfirmedParticipantImpactAttributions(
      createConfirmedImpactReadMock({
        first: { data: [confirmedParticipant], count: 1 },
        second: {
          data: [{ ...confirmedParticipant, user_id: "user-2" }],
          count: 1,
        },
      }),
      "user-1",
    )).rejects.toThrow("correspond");
  });

  it("requires an exact non-null count for the first scientific read", async () => {
    await expect(loadConfirmedParticipantImpactAttributions(
      createConfirmedImpactReadMock({
        first: { data: [confirmedParticipant], count: null },
        second: { data: [confirmedParticipant], count: 1 },
      }),
      "user-1",
    )).rejects.toThrow("tronquée");
  });

  it("requires an exact non-null count for the strict second read", async () => {
    await expect(loadStrictParticipantImpactAttributions(
      createSupabaseMock({
        participantResult: { data: [], count: null, error: null },
      }),
      new Map([[action.id, action as ActionPreviewRow]]),
      [action.id],
    )).rejects.toThrow("tronquée");
  });

  it.each([
    ["an empty user identifier", { ...confirmedParticipant, user_id: " " }],
    ["an unexpected action identifier", { ...confirmedParticipant, action_id: "action-2" }],
    ["an incoherent status", { ...confirmedParticipant, participation_status: "cancelled" }],
  ])("rejects %s in the strict second read", async (_label, row) => {
    await expect(loadStrictParticipantImpactAttributions(
      createSupabaseMock({
        participantResult: { data: [row], count: 1, error: null },
      }),
      new Map([[action.id, action as ActionPreviewRow]]),
      [action.id],
    )).rejects.toThrow("incohérente");
  });

  it("keeps a genuinely empty, complete first read as a valid empty result", async () => {
    const supabase = createConfirmedImpactReadMock({
      first: { data: [], count: 0 },
      second: { data: [], count: 0 },
    });

    await expect(loadConfirmedParticipantImpactAttributions(supabase, "user-1"))
      .resolves.toEqual([]);
    expect(supabase.from).toHaveBeenCalledTimes(1);
  });

  it("keeps a complete coherent second read unchanged", async () => {
    const result = await loadConfirmedParticipantImpactAttributions(
      createConfirmedImpactReadMock({
        first: { data: [confirmedParticipant], count: 1 },
        second: { data: [confirmedParticipant], count: 1 },
      }),
      "user-1",
    );

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      actionId: "action-1",
      userId: "user-1",
    });
  });
});
