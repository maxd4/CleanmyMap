import { appendActionMetadataToNotes } from "@/lib/actions/metadata";
import { describe, expect, it, vi } from "vitest";
import { buildEconomyProgressionFacts } from "./gamification-catalog-progression-facts";
import { buildEconomyFacts, ECONOMY_GLOBAL_FAMILIES, type EconomyProof } from "./economy-facts";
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
  public_profiles: FixtureRow[];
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
    public_profiles: [],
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
    data_provenance: "real",
    moderation_visibility: "visible",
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
  it("projects qualified terrain union, deduplicating roles and months across shared actions", async () => {
    const fixture = emptyFixture();
    fixture.profiles = [buildProfile("user-1"), buildProfile("user-2")];
    fixture.actions = [
      buildAction("shared", "user-2", "2026-01-10", "Terrain", "association"),
      buildAction("january", "other", "2026-01-20", "Terrain", "association"),
      buildAction("february", "other", "2026-02-10", "Terrain", "association"),
      { ...buildAction("hidden", "other", "2026-03-10", "Terrain", "association"), moderation_visibility: "hidden" },
      { ...buildAction("unfinished", "other", "2026-04-10", "Terrain", "association"), action_phase: "pre_action" },
      { ...buildAction("demo", "other", "2026-05-10", "Terrain", "association"), data_provenance: "demo" },
      { ...buildAction("pending", "other", "2026-06-10", "Terrain", "association"), status: "pending" },
    ];
    fixture.action_organizers = [
      { id: "org-1", action_id: "shared", organizer_clerk_id: "user-1" },
      { id: "org-2", action_id: "shared", organizer_clerk_id: "user-2" },
    ];
    fixture.action_participants = ["shared", "january", "february", "hidden", "unfinished", "demo", "pending"].map((action_id, index) => ({
      id: `p-${index}`, user_id: "user-1", action_id, participation_status: "confirmed",
    }));
    fixture.action_geometry_contributions = ["shared", "january", "hidden", "unfinished", "demo", "pending"].flatMap((action_id) => [
      { contributor_clerk_id: "user-1", action_id, validation_state: "accepted" },
      { contributor_clerk_id: "user-1", action_id, validation_state: "accepted" },
    ]);
    const { supabase, calls } = buildBatchSupabase(fixture);
    const project = vi.mocked(buildEconomyProgressionFacts);
    project.mockClear();
    await loadLeaderboardBatchData(supabase as never);
    const projections = project.mock.calls.map(([projection]) => Object.fromEntries(projection.progressions.map((row) => [row.family, row.count])));
    expect(projections[0]).toMatchObject({ participation: 3, organisation: 1, cartography: 2, regularity: 2 });
    expect(projections[1]).toMatchObject({ participation: 0, organisation: 1, cartography: 0, regularity: 1 });
    const terrainProof = (family: EconomyProof["family"], actionId: string, occurredOn: string): EconomyProof => ({
      ownerId: "user-1", family, sourceId: `${family}:${actionId}`, actionId, occurredOn,
      ...(family === "organisation" ? { organizerCount: 2 } : {}),
    });
    const canonical = buildEconomyFacts("user-1", {
      ownerId: "user-1", completeFamilies: ECONOMY_GLOBAL_FAMILIES.filter((family) => family !== "learning" && family !== "moderation"),
      disabledFamilies: ["learning", "moderation"], proofs: [
        terrainProof("participation", "shared", "2026-01-10"), terrainProof("organisation", "shared", "2026-01-10"),
        terrainProof("participation", "january", "2026-01-20"), terrainProof("participation", "february", "2026-02-10"),
        terrainProof("cartography", "shared", "2026-01-10"), terrainProof("cartography", "january", "2026-01-20"),
      ],
    });
    const projected = project.mock.calls[0]?.[0];
    const families = ["participation", "organisation", "cartography", "regularity"];
    expect(projected?.progressions.filter((row) => families.includes(row.family)))
      .toEqual(canonical.progressions.filter((row) => families.includes(row.family))
        .map(({ family, count, reached, next }) => ({ family, count, reached, next })));
    const catalogFacts = buildEconomyProgressionFacts(canonical);
    const rankingFacts = projected ? buildEconomyProgressionFacts(projected) : {};
    for (const family of ["participation", "organisation", "cartography", "regularity"] as const) {
      expect(rankingFacts[family]).toEqual(catalogFacts[family]);
    }
    expect(calls.filter((call) => call.table === "actions").length).toBeLessThanOrEqual(3);
    expect(calls.some((call) => call.table === "forms")).toBe(false);
  });

  it("keeps projection work bounded for a large deterministic batch", async () => {
    const fixture = emptyFixture();
    fixture.profiles = Array.from({ length: 1001 }, (_, index) => buildProfile(`user-${index}`));
    fixture.actions = fixture.profiles.map((profile, index) =>
      buildAction(`action-${index}`, String(profile.id), "2026-01-10", "Terrain", "spontaneous"));
    fixture.action_organizers = fixture.actions.map((action) => ({ id: `org-${action.id}`, action_id: action.id, organizer_clerk_id: action.created_by_clerk_id }));
    const { supabase, calls } = buildBatchSupabase(fixture);
    const project = vi.mocked(buildEconomyProgressionFacts);
    project.mockClear();
    await loadLeaderboardBatchData(supabase as never);
    expect(project).toHaveBeenCalledTimes(1001);
    expect(project.mock.calls.every(([p]) => p.progressions.find((row) => row.family === "organisation")?.count === 1)).toBe(true);
    expect(calls.filter((call) => call.table === "action_organizers")).toHaveLength(3);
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

  it("keeps the active public previous handle separate from the leaderboard label", async () => {
    const fixture = emptyFixture();
    fixture.profiles = [buildProfile("user-1")];
    fixture.public_profiles = [{ id: "user-1", previous_handle: "ancien-pseudo" }];
    const { supabase } = buildBatchSupabase(fixture);
    const batch = await loadLeaderboardBatchData(supabase as never);
    expect(batch.profiles[0]).toMatchObject({
      display_name: "user-1",
      previous_handle: "ancien-pseudo",
    });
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
    expect(batch.badgeCounts.get("user-1")).toEqual({ badgeTotal: 5, gradeCount: 3, oneShotCount: 2 });
    expect(calls.slice(callCountBeforeBatch).filter((call) => call.table === "actions").map((call) => call.orders)).toEqual([
      ["created_by_clerk_id", "id"],
      ["id"],
    ]);
    expect(calls.slice(callCountBeforeBatch).some((call) => call.table === "forms")).toBe(false);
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
    fixture.actions = [buildAction("action-1", "other", "2026-01-10", "Terrain", "association")];
    fixture.action_participants = [{
      id: "participant-1",
      user_id: "user-1",
      action_id: "action-1",
      participation_status: "confirmed",
    }];
    const { supabase, calls } = buildBatchSupabase(fixture);

    const batch = await loadLeaderboardBatchData(supabase as never);

    expect(batch.profiles).toHaveLength(1001);
    expect(batch.badgeCounts.get("user-1")).toEqual({ badgeTotal: 2, gradeCount: 2, oneShotCount: 0 });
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
