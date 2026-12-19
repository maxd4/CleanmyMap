import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";
import { loadUserProgressionStats } from "../progression-data";
import { buildVerifiedContributionSummary } from "./progression-contributions";

type QueryResult<T> = {
  data: T[];
  error: null;
};

type QueryChain<T> = {
  select: (columns: string) => QueryChain<T>;
  eq: (field: string, value: string) => QueryChain<T>;
  in: (field: string, values: string[]) => QueryChain<T>;
  neq: (field: string, value: string) => QueryChain<T>;
  is: (field: string, value: boolean | null) => QueryChain<T>;
  order: (field: string, options?: { ascending?: boolean }) => QueryChain<T>;
  limit: (value: number) => Promise<QueryResult<T>>;
  maybeSingle: () => Promise<{ data: null; error: null }>;
  then: (
    resolve: (value: QueryResult<T>) => void,
    reject: (reason: unknown) => void,
  ) => Promise<void>;
};

function createQueryChain<T>(result: T[]): QueryChain<T> {
  const chain = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    in: vi.fn(() => chain),
    neq: vi.fn(() => chain),
    is: vi.fn(() => chain),
    order: vi.fn(() => chain),
    limit: vi.fn(async () => ({ data: result, error: null })),
    maybeSingle: vi.fn(async () => ({ data: null, error: null })),
    then: (
      resolve: (value: QueryResult<T>) => void,
      reject: (reason: unknown) => void,
    ) => Promise.resolve({ data: result, error: null }).then(resolve, reject),
  } as QueryChain<T>;
  return chain;
}

function createProgressionStatsSupabase(
  progressionEvents: unknown[],
  participationCount: number,
  confirmedParticipantActionIds: string[] = [],
): SupabaseClient {
  return {
    from: vi.fn((table: string) => {
      if (table === "progression_events") {
        return createQueryChain(progressionEvents);
      }
      if (table === "action_participants") {
        return createQueryChain(
          confirmedParticipantActionIds.map((action_id) => ({ action_id })),
        );
      }
      if (["actions", "action_organizers", "forms"].includes(table)) {
        return createQueryChain([]);
      }
      throw new Error(`Unexpected table: ${table}`);
    }),
    rpc: vi.fn(async (name: string) => {
      if (name === "load_gamification_user_counters") {
        return {
          data: [{
            approved_actions_count: 0,
            complete_actions_count: 0,
            visited_places_count: 0,
            eligible_forms_count: 0,
            participation_count: participationCount,
          }],
          error: null,
        };
      }
      throw new Error(`Unexpected rpc: ${name}`);
    }),
  } as unknown as SupabaseClient;
}

describe("loadUserProgressionStats", () => {
  it("reuses supplied action rows and ledger events without querying the ledger again", async () => {
    const supabase = createProgressionStatsSupabase([], 0);
    const from = vi.spyOn(supabase, "from");
    const stats = await loadUserProgressionStats(supabase, "user-1", {
      actionRows: Promise.resolve([]),
      events: Promise.resolve([]),
    });

    expect(stats.verifiedContributions).toBe(0);
    expect(from.mock.calls.map(([table]) => table)).not.toContain("progression_events");
  });

  it("propagates ledger and participation query failures", async () => {
    for (const failedTable of ["progression_events", "action_participants"]) {
      const base = createProgressionStatsSupabase([], 0);
      const failedResult = { data: null, error: { message: `${failedTable} unavailable` } };
      const chain = {
        select: () => chain,
        eq: () => chain,
        limit: async () => failedResult,
      };
      const supabase = {
        ...base,
        from: (table: string) => table === failedTable ? chain : base.from(table),
      } as unknown as SupabaseClient;

      await expect(loadUserProgressionStats(supabase, "user-1", {
        actionRows: Promise.resolve([]),
      })).rejects.toThrow(`${failedTable} unavailable`);
    }
  });

  it("uses the Supabase aggregate for participation counts", async () => {
    const supabase = createProgressionStatsSupabase([], 3);

    const stats = await loadUserProgressionStats(supabase, "user-1");

    expect(stats.collectiveEvents).toBe(3);
  });

  it("keeps a confirmed post-action claim in Participation without adding badge XP", async () => {
    const supabase = createProgressionStatsSupabase([
      {
        event_type: "action_participation_recovered",
        status_phase: "validated",
        xp_awarded: 0,
      },
    ], 1);

    const stats = await loadUserProgressionStats(supabase, "user-1");

    expect(stats.collectiveEvents).toBe(1);
    expect(stats.diversityTypes).toBe(0);
  });

  it(
    "counts only CURRENT progression families with XP and ignores historical non-progression and technical rows",
    async () => {
      const progressionEvents = [
        // Historical XP must not create a CURRENT progression family.
        { event_type: "form_bonus", status_phase: "validated", xp_awarded: 2 },
        // CURRENT progression family: clean_zones.
        { event_type: "clean_zone_task", status_phase: "validated", xp_awarded: 1 },
        // Technical rows at zero XP do not contribute to diversity.
        {
          event_type: "technical_replay_marker",
          status_phase: "validated",
          xp_awarded: 0,
        },
      ];
      const supabase = createProgressionStatsSupabase(progressionEvents, 0);

      const stats = await loadUserProgressionStats(supabase, "user-1");

      expect(stats.diversityTypes).toBe(1);
    },
  );

  it("deduplicates an action shared by organization and confirmed participation", () => {
    const summary = buildVerifiedContributionSummary({
      validatedOrganizationActionIds: ["action-1", "action-2"],
      confirmedParticipantActionIds: ["action-1", "action-3"],
      events: [
        {
          event_type: "clean_zone_task",
          status_phase: "validated",
          source_table: "clean_zones",
          source_id: "zone-1",
          xp_awarded: 1,
        },
        {
          event_type: "clean_zone_task",
          status_phase: "validated",
          source_table: "clean_zones",
          source_id: "zone-1",
          xp_awarded: 1,
        },
        {
          event_type: "route_recommend_use",
          status_phase: "validated",
          source_table: "route_recommendations",
          source_id: "route-1",
          xp_awarded: 1,
        },
      ],
    });

    expect(summary.count).toBe(4);
    expect(summary.families).toEqual(["participation", "organisation", "clean_zones"]);
  });

  it("counts confirmed participation as a verified contribution without using XP events", async () => {
    const supabase = createProgressionStatsSupabase(
      [{
        event_type: "route_recommend_use",
        status_phase: "validated",
        source_table: "route_recommendations",
        source_id: "route-1",
        xp_awarded: 0,
      }],
      1,
      ["action-1", "action-2"],
    );

    const stats = await loadUserProgressionStats(supabase, "user-1");

    expect(stats.verifiedContributions).toBe(2);
    expect(stats.verifiedContributionFamilies).toEqual(["participation"]);
  });
});
