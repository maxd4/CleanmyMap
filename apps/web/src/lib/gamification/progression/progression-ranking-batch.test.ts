import { appendActionMetadataToNotes } from "@/lib/actions/metadata";
import { describe, expect, it, vi } from "vitest";
import { buildEconomyProgressionFacts } from "./gamification-catalog-progression-facts";
import { loadActionRowsForUser } from "../progression-data";
import { buildIndividualLeaderboardCandidates } from "./progression-ranking";
import { loadLeaderboardBatchData } from "./progression-ranking-batch";

vi.mock("./gamification-catalog-progression-facts", async () => {
  const actual = await vi.importActual<typeof import("./gamification-catalog-progression-facts")>("./gamification-catalog-progression-facts");
  return {
    ...actual,
    buildEconomyProgressionFacts: vi.fn(actual.buildEconomyProgressionFacts),
  };
});

type FixtureRow = Record<string, unknown>;

type Fixture = {
  profiles: FixtureRow[];
  progression_profiles: FixtureRow[];
  actions: FixtureRow[];
  action_organizers: FixtureRow[];
  forms: FixtureRow[];
  progression_events: FixtureRow[];
  action_participants: FixtureRow[];
  action_geometry_contributions: FixtureRow[];
  user_visited_places: FixtureRow[];
  quiz_type_progress: FixtureRow[];
  trash_spotter_spots: FixtureRow[];
  community_bug_reports: FixtureRow[];
};

type QueryCall = {
  table: string;
  method: "range" | "limit";
  from?: number;
  to?: number;
  orders: string[];
  filters: Array<{ kind: "eq" | "in"; column: string; value: string | string[] }>;
};

function emptyFixture(): Fixture {
  return {
    profiles: [],
    progression_profiles: [],
    actions: [],
    action_organizers: [],
    forms: [],
    progression_events: [],
    action_participants: [],
    action_geometry_contributions: [],
    user_visited_places: [],
    quiz_type_progress: [],
    trash_spotter_spots: [],
    community_bug_reports: [],
  };
}

function buildBatchSupabase(fixture: Fixture) {
  const calls: QueryCall[] = [];
  const createChain = (table: string) => {
    const filters: QueryCall["filters"] = [];
    const orders: string[] = [];
    const rows = () => {
      let result = [...fixture[table as keyof Fixture]];
      for (const filter of filters) {
        if (filter.kind === "eq") {
          result = result.filter((row) => row[filter.column] === filter.value);
        } else {
          result = result.filter((row) => (filter.value as string[]).includes(String(row[filter.column])));
        }
      }
      for (const column of [...orders].reverse()) {
        result.sort((left, right) => String(left[column] ?? "").localeCompare(String(right[column] ?? "")));
      }
      return result;
    };
    const result = (method: QueryCall["method"], from?: number, to?: number) => {
      calls.push({ table, method, from, to, orders: [...orders], filters: [...filters] });
      const source = rows();
      return {
        data: method === "range" ? source.slice(from, (to ?? source.length - 1) + 1) : source,
        error: null,
      };
    };
    const chain = {
      select: vi.fn(() => chain),
      eq: vi.fn((column: string, value: string) => {
        filters.push({ kind: "eq", column, value });
        return chain;
      }),
      in: vi.fn((column: string, value: string[]) => {
        filters.push({ kind: "in", column, value });
        return chain;
      }),
      order: vi.fn((column: string) => {
        orders.push(column);
        return chain;
      }),
      range: vi.fn(async (from: number, to: number) => result("range", from, to)),
      limit: vi.fn(async () => result("limit")),
    } as const;
    return chain;
  };

  const supabase = {
    from: vi.fn((table: string) => createChain(table)),
  };
  return { supabase, calls };
}

function buildProfile(userId: string): FixtureRow {
  return {
    id: userId,
    display_name: userId,
    display_name_mode: "full_name",
    handle: null,
    leaderboard_public_opt_in: true,
  };
}

function buildAction(
  id: string,
  creator: string,
  date: string,
  associationName: string,
  organizerType: string,
): FixtureRow {
  return {
    id,
    created_at: `${date}T09:00:00.000Z`,
    created_by_clerk_id: creator,
    actor_name: "Terrain",
    organizer_type: organizerType,
    organizer_id: null,
    organizer_name: associationName,
    action_date: date,
    location_label: "Parc test",
    latitude: null,
    longitude: null,
    waste_kg: 2,
    cigarette_butts: 4,
    volunteers_count: 2,
    duration_minutes: 30,
    status: "approved",
    notes: appendActionMetadataToNotes("Action de test", { associationName }),
    action_phase: "post_action_complete",
    preparation_data: null,
    published_at: `${date}T10:00:00.000Z`,
  };
}

function buildValidatedForm(actionId: string): FixtureRow {
  return {
    id: `form-${actionId}`,
    action_id: actionId,
    status: "validated",
    validated_by_admin: true,
    is_duplicate: false,
    is_deleted: false,
    is_test: false,
  };
}

describe("batch user leaderboard source", () => {
  it("counts only eligible forms when one action has mixed form states", async () => {
    const fixture = emptyFixture();
    fixture.profiles = [buildProfile("user-1")];
    fixture.actions = [buildAction("action-mixed", "user-1", "2026-01-10", "Action spontanée", "association")];
    fixture.forms = [
      buildValidatedForm("action-mixed"),
      { ...buildValidatedForm("action-mixed"), id: "form-mixed-draft", status: "draft" },
      { ...buildValidatedForm("action-mixed"), id: "form-mixed-duplicate", is_duplicate: true },
      { ...buildValidatedForm("action-mixed"), id: "form-mixed-deleted", is_deleted: true },
      { ...buildValidatedForm("action-mixed"), id: "form-mixed-test", is_test: true },
    ];
    const { supabase } = buildBatchSupabase(fixture);
    const economyFactsMock = vi.mocked(buildEconomyProgressionFacts);

    economyFactsMock.mockClear();
    const batch = await loadLeaderboardBatchData(supabase as never);

    expect(economyFactsMock.mock.calls).toHaveLength(1);
    expect(economyFactsMock.mock.calls[0]?.[0].progressions.find((p) => p.family === "organisation")?.count).toBe(1);
    expect(batch.badgeCounts.has("user-1")).toBe(true);
  });

  it("indexes eligible forms once while preserving per-form cardinality and shared ownership", async () => {
    const fixture = emptyFixture();
    fixture.profiles = [buildProfile("user-1"), buildProfile("user-2"), buildProfile("user-3")];
    fixture.actions = [
      buildAction("action-shared", "user-1", "2026-01-10", "Action spontanée", "association"),
      buildAction("action-invalid", "user-1", "2026-02-10", "Action spontanée", "association"),
      buildAction("action-none", "user-3", "2026-03-10", "Action spontanée", "association"),
    ];
    fixture.action_organizers = [{ id: "organizer-shared", action_id: "action-shared", organizer_clerk_id: "user-2" }];
    fixture.forms = [
      buildValidatedForm("action-shared"),
      { ...buildValidatedForm("action-shared"), id: "form-shared-2" },
      { ...buildValidatedForm("action-invalid"), id: "form-draft", status: "draft" },
      { ...buildValidatedForm("action-invalid"), id: "form-deleted-status", status: "deleted" },
      { ...buildValidatedForm("action-invalid"), id: "form-incomplete", status: "incomplete" },
      { ...buildValidatedForm("action-invalid"), id: "form-unvalidated", validated_by_admin: false },
      { ...buildValidatedForm("action-invalid"), id: "form-duplicate", is_duplicate: true },
      { ...buildValidatedForm("action-invalid"), id: "form-deleted-flag", is_deleted: true },
      { ...buildValidatedForm("action-invalid"), id: "form-test", is_test: true },
      { ...buildValidatedForm("action-none"), id: "form-none-draft", status: "draft" },
    ];
    const { supabase } = buildBatchSupabase(fixture);
    const economyFactsMock = vi.mocked(buildEconomyProgressionFacts);

    economyFactsMock.mockClear();
    await loadLeaderboardBatchData(supabase as never);

    expect(economyFactsMock.mock.calls.map(([projection]) => projection.progressions.find((p) => p.family === "organisation")?.count)).toEqual([1, 1, 0]);
  });

  it("keeps the indexed form count bounded for a large deterministic batch", async () => {
    const fixture = emptyFixture();
    fixture.profiles = Array.from({ length: 1001 }, (_, index) => buildProfile(`user-${index}`));
    fixture.actions = fixture.profiles.map((profile, index) =>
      buildAction(`action-${index}`, String(profile.id), "2026-01-10", "Action spontanée", "spontaneous"),
    );
    fixture.forms = fixture.actions.flatMap((action) => [
      buildValidatedForm(String(action.id)),
      { ...buildValidatedForm(String(action.id)), id: `form-${action.id}-2` },
    ]);
    const { supabase } = buildBatchSupabase(fixture);
    const economyFactsMock = vi.mocked(buildEconomyProgressionFacts);

    economyFactsMock.mockClear();
    await loadLeaderboardBatchData(supabase as never);

    expect(economyFactsMock).toHaveBeenCalledTimes(1001);
    expect(economyFactsMock.mock.calls.every(([projection]) => projection.progressions.find((p) => p.family === "organisation")?.count === 1)).toBe(true);
  });

  it("keeps database reads paged and never loads a catalog per user", async () => {
    const fixture = emptyFixture();
    fixture.profiles = Array.from({ length: 32 }, (_, index) => buildProfile(`user-${index}`));
    const { supabase, calls } = buildBatchSupabase(fixture);

    const rows = await buildIndividualLeaderboardCandidates(supabase as never, "level");

    expect(rows).toHaveLength(32);
    expect(calls.filter((call) => call.table === "progression_profiles" && call.method === "range")).toHaveLength(1);
    expect(calls.filter((call) => call.table === "progression_events" && call.method === "range")).toHaveLength(1);
    expect(calls.find((call) => call.table === "progression_profiles")?.orders).toEqual(["user_id"]);
    expect(calls.find((call) => call.table === "progression_profiles")?.orders).not.toContain("id");
    expect(calls.find((call) => call.table === "progression_events")?.orders).toEqual(["user_id", "id"]);
    expect(calls.find((call) => call.table === "profiles")?.orders).toEqual(["id"]);
    expect(calls.find((call) => call.table === "actions")?.orders).toEqual(["created_by_clerk_id", "id"]);
    expect(calls.find((call) => call.table === "action_organizers")?.orders).toEqual(["organizer_clerk_id", "id"]);
    expect(calls.find((call) => call.table === "action_participants")?.orders).toEqual(["user_id", "id"]);
    expect(calls.find((call) => call.table === "user_visited_places")?.orders).toEqual(["user_id", "id"]);
    expect(calls.find((call) => call.table === "quiz_type_progress")?.orders).toEqual(["user_id", "id"]);
    expect(calls.find((call) => call.table === "trash_spotter_spots")?.orders).toEqual(["user_id", "id"]);
    expect(calls.some((call) => call.table === "gamification_catalog")).toBe(false);
  });

  it("matches CURRENT ownership: spontaneous ownership plus action_organizers only", async () => {
    const fixture = emptyFixture();
    fixture.profiles = [buildProfile("user-1")];
    fixture.actions = [
      buildAction("spontaneous-owned", "user-1", "2026-01-10", "Action spontanée", "spontaneous"),
      buildAction("organized", "user-2", "2026-02-10", "Entreprise test", "company"),
      buildAction("structured-unorganized", "user-1", "2026-03-10", "Association test", "association"),
    ];
    fixture.action_organizers = [{ id: "organizer-1", action_id: "organized", organizer_clerk_id: "user-1" }];
    fixture.action_geometry_contributions = [
      { contributor_clerk_id: "user-1", action_id: "spontaneous-owned", validation_state: "accepted" },
      { contributor_clerk_id: "user-1", action_id: "organized", validation_state: "rejected" },
    ];
    fixture.progression_events = [
      { user_id: "user-1", event_type: "action_loop_completed", source_table: "action_milestones", source_id: "action-milestone:boucle_bouclee", status_phase: "validated", xp_awarded: 0.5, occurred_on: "2026-01-10", metadata: { actionId: "spontaneous-owned" } },
    ];
    fixture.forms = fixture.actions.map((action) => buildValidatedForm(String(action.id)));
    const { supabase, calls } = buildBatchSupabase(fixture);

    const currentRows = await loadActionRowsForUser(supabase as never, "user-1");
    expect(new Set(currentRows.map((row) => row.id))).toEqual(new Set(["spontaneous-owned", "organized"]));

    const callCountBeforeBatch = calls.length;
    const batch = await loadLeaderboardBatchData(supabase as never);
    expect(batch.badgeCounts.get("user-1")).toEqual({ badgeTotal: 7, gradeCount: 5, oneShotCount: 2 });
    expect(calls.slice(callCountBeforeBatch).filter((call) => call.table === "actions").map((call) => call.orders)).toEqual([
      ["created_by_clerk_id", "id"],
      ["id"],
    ]);
    expect(calls.slice(callCountBeforeBatch).find((call) => call.table === "forms")?.orders).toEqual(["action_id", "id"]);
  });

  it.each([
    ["pending", "rejected", "requested"],
    ["pending", "rejected", null],
  ])("does not turn %s/%s/%s participation into Participation", async (...statuses) => {
    const fixture = emptyFixture();
    fixture.profiles = [buildProfile("user-1")];
    fixture.action_participants = statuses.map((participation_status, index) => ({
      id: `participant-${index}`,
      user_id: "user-1",
      action_id: `action-${index}`,
      participation_status,
    }));
    const { supabase } = buildBatchSupabase(fixture);

    const batch = await loadLeaderboardBatchData(supabase as never);
    expect(batch.badgeCounts.get("user-1")).toEqual({ badgeTotal: 0, gradeCount: 0, oneShotCount: 0 });
  });

  it("counts a confirmed participation and exhausts paged profile reads", async () => {
    const fixture = emptyFixture();
    fixture.profiles = Array.from({ length: 1001 }, (_, index) => buildProfile(`user-${index}`));
    fixture.action_participants = [{
      id: "participant-1",
      user_id: "user-1",
      action_id: "action-1",
      participation_status: "confirmed",
    }];
    const { supabase, calls } = buildBatchSupabase(fixture);

    const batch = await loadLeaderboardBatchData(supabase as never);

    expect(batch.profiles).toHaveLength(1001);
    expect(batch.badgeCounts.get("user-1")).toEqual({ badgeTotal: 1, gradeCount: 1, oneShotCount: 0 });
    expect(calls.filter((call) => call.table === "profiles" && call.method === "range")).toHaveLength(2);
    expect(calls.filter((call) => call.table === "action_participants" && call.method === "range").every((call) =>
      call.filters.some((filter) => filter.kind === "eq" && filter.column === "participation_status" && filter.value === "confirmed"),
    )).toBe(true);
  });

  it("returns an empty batch for profiles without usable ids and ignores malformed related rows", async () => {
    const empty = emptyFixture();
    empty.profiles = [{
      id: "",
      display_name: null,
      display_name_mode: null,
      handle: null,
      leaderboard_public_opt_in: true,
    }];
    const emptyResult = await loadLeaderboardBatchData(buildBatchSupabase(empty).supabase as never);
    expect(emptyResult.profiles).toEqual([]);
    expect(emptyResult.progressions.size).toBe(0);

    const fixture = emptyFixture();
    fixture.profiles = [buildProfile("user-1")];
    fixture.actions = [
      { ...buildAction("not-spontaneous", "user-1", "2026-01-01", "Association", "association"), notes: "notes structurées" },
    ];
    fixture.action_organizers = [
      { id: "missing-organizer", action_id: "missing-action", organizer_clerk_id: "user-1" },
      { id: "blank-organizer", action_id: null, organizer_clerk_id: null },
    ];
    fixture.forms = [{ action_id: null, status: "validated", validated_by_admin: true, is_duplicate: false, is_deleted: false, is_test: false }];
    fixture.progression_events = [
      { user_id: "user-1", event_type: null, source_table: "x", source_id: "x", status_phase: "validated" },
      { user_id: "user-1", event_type: "action_declare_validation", source_table: "x", source_id: "x", status_phase: "validated" },
    ];
    fixture.action_participants = [{ user_id: null, action_id: "x", participation_status: "confirmed" }];
    fixture.user_visited_places = [{ user_id: null, place_label: "x" }];
    fixture.quiz_type_progress = [{ user_id: null, question_type: "x", correct_count: 1 }];
    fixture.trash_spotter_spots = [
      { user_id: "user-1", id: "spot-1", spot_type: "other", status: "validated" },
      { user_id: null, id: "spot-2", spot_type: "clean_place", status: "validated" },
    ];
    fixture.action_geometry_contributions = [
      { contributor_clerk_id: null, action_id: "x", validation_state: "accepted" },
    ];
    fixture.community_bug_reports = [
      { submitted_by_user_id: null, id: "feedback-1", qualification_status: "accepted" },
    ];
    const batch = await loadLeaderboardBatchData(buildBatchSupabase(fixture).supabase as never);
    expect(batch.badgeCounts.get("user-1")).toEqual({ badgeTotal: 0, gradeCount: 0, oneShotCount: 0 });
  });
});
