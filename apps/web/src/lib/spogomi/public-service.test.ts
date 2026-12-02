import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

const serviceMocks = vi.hoisted(() => ({
  organizer: vi.fn(),
  organizers: vi.fn(),
  gallery: vi.fn(),
  projection: vi.fn(),
}));

vi.mock("./partner-impact-service", () => ({ loadSpogomiOrganizerForAction: serviceMocks.organizer, loadSpogomiPublicOrganizersForActions: serviceMocks.organizers }));
vi.mock("./photo-gallery-service", () => ({ loadPublishedSpogomiGalleryForAction: serviceMocks.gallery }));
vi.mock("./results/results-projection-service", () => ({ loadSpogomiResultsProjection: serviceMocks.projection }));

import {
  classifySpogomiPublicLifecycle,
  listPublishedSpogomiEvents,
  loadPublishedSpogomiEventBySlug,
  loadPublishedSpogomiEventForAction,
  loadPublishedSpogomiEventResultsBySlug,
  isReservedSpogomiEventSlug,
  normalizeSpogomiEventSlug,
} from "./public-service";

function makeSupabase(inputRows?: Array<Record<string, unknown>>, options: { divisions?: Array<Record<string, unknown>>; participants?: Array<Record<string, unknown>>; teams?: Array<Record<string, unknown>> } = {}) {
  const calls: string[] = [];
  const from = vi.fn((table: string) => {
    calls.push(table);
    let selectValue = "";
    const defaultRow = {
      id: "event-1",
      event_slug: "paris-2026",
      name: "SPOGOMI Paris",
      location_label: "Paris",
      mode: "casual",
      state: "certified",
      starts_at: "2026-10-01T08:00:00.000Z",
      ends_at: "2026-10-01T12:00:00.000Z",
      action_id: "action-1",
      public_results_visibility: "certified",
    };
    const rows = inputRows ?? [defaultRow];
    const excludedStates = new Set<string>();
    let requestedSlug: string | null = null;
    let requestedVisibility: string | null = null;
    const query = {
      select: vi.fn((value: string) => { selectValue = value; return query; }),
      eq: vi.fn((column: string, value: unknown) => {
        if (table === "spogomi_events" && column === "event_slug") requestedSlug = String(value);
        if (table === "spogomi_events" && column === "public_visibility") requestedVisibility = String(value);
        return query;
      }),
      neq: vi.fn((column: string, value: unknown) => { if (table === "spogomi_events" && column === "state") excludedStates.add(String(value)); return query; }),
      is: vi.fn(() => query),
      not: vi.fn(() => query),
      in: vi.fn(() => query),
      order: vi.fn(() => query),
      range: vi.fn(() => query),
      maybeSingle: vi.fn(async () => {
        if (table === "spogomi_event_routes") {
          return { data: { division_id: null, source: "official_reference", file_name: "route.gpx", point_count: 3, reference_distance_km: 2.5, inferred_topology: "loop", geometry_geojson: { coordinates: [[2.3, 48.8], [2.4, 48.9]] } }, error: null };
        }
        if (table === "spogomi_events") return { data: rows.find((candidate) => (!requestedSlug || candidate.event_slug === requestedSlug) && (!requestedVisibility || candidate.public_visibility === requestedVisibility || candidate.public_visibility === undefined) && !excludedStates.has(String(candidate.state))) ?? null, error: null };
        return { data: null, error: null };
      }),
      then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => {
        if (table === "spogomi_events") return Promise.resolve({ data: rows.filter((candidate) => (!requestedSlug || candidate.event_slug === requestedSlug) && (!requestedVisibility || candidate.public_visibility === requestedVisibility || candidate.public_visibility === undefined) && !excludedStates.has(String(candidate.state))), error: null }).then(resolve, reject);
        if (table === "actions") return Promise.resolve({ data: [{ id: "action-1", status: "approved", published_at: "2026-09-01", moderation_visibility: "public" }], error: null }).then(resolve, reject);
        if (table === "spogomi_divisions") return Promise.resolve({ data: options.divisions ?? [], error: null }).then(resolve, reject);
        if (table === "spogomi_participants") return Promise.resolve({ data: options.participants ?? [], count: options.participants?.length ?? 0, error: null }).then(resolve, reject);
        if (table === "spogomi_event_routes") return Promise.resolve({ data: [{ division_id: null, source: "official_reference", file_name: "route.gpx", point_count: 3, reference_distance_km: 2.5, inferred_topology: "loop", geometry_geojson: { coordinates: [[2.3, 48.8], [2.4, 48.9]] } }], error: null }).then(resolve, reject);
        if (table === "spogomi_teams") return Promise.resolve({ data: options.teams ?? [{ id: "team-1", division_id: "division-1", team_number: 1, public_name: "Alpha", composition_state: "locked" }], error: null }).then(resolve, reject);
        return Promise.resolve({ data: [], error: null }).then(resolve, reject);
      },
    };
    void selectValue;
    return query;
  });
  return { from, calls };
}

describe("SPOGOMI public identity and lifecycle", () => {
  it("normalizes a stable URL slug without accents or unsafe separators", () => {
    expect(normalizeSpogomiEventSlug("Coupe d'été — Paris 2026")).toBe("coupe-d-ete-paris-2026");
    expect(normalizeSpogomiEventSlug("***")).toBe("evenement-spogomi");
    expect(normalizeSpogomiEventSlug("")).toBe("evenement-spogomi");
    expect(normalizeSpogomiEventSlug(`${"!".repeat(10_000)}Été---Paris${"!".repeat(10_000)}`)).toBe("ete-paris");
    expect(normalizeSpogomiEventSlug(`${"a".repeat(71)}--b`)).toBe("a".repeat(71));
    expect(normalizeSpogomiEventSlug("a".repeat(72))).toBe("a".repeat(72));
    expect(normalizeSpogomiEventSlug("Été___---Paris")).toBe("ete-paris");
    expect(isReservedSpogomiEventSlug("nouveau")).toBe(true);
    expect(isReservedSpogomiEventSlug("mes-evenements")).toBe(true);
    expect(isReservedSpogomiEventSlug("paris-2026")).toBe(false);
  });

  it("classifies only from event dates and terminal states", () => {
    const now = new Date("2026-10-12T12:00:00.000Z");
    expect(classifySpogomiPublicLifecycle("2026-10-13T12:00:00.000Z", null, "draft", now)).toBe("upcoming");
    expect(classifySpogomiPublicLifecycle("2026-10-12T10:00:00.000Z", "2026-10-12T14:00:00.000Z", "in_progress", now)).toBe("in_progress");
    expect(classifySpogomiPublicLifecycle("2026-10-11T10:00:00.000Z", "2026-10-11T14:00:00.000Z", "in_progress", now)).toBe("finished");
    expect(classifySpogomiPublicLifecycle("2026-10-13T10:00:00.000Z", null, "certified", now)).toBe("upcoming");
  });

  it("loads the published event projections without exposing unpublished actions", async () => {
    const supabase = makeSupabase();
    serviceMocks.organizer.mockResolvedValue({ name: "Association Clean" });
    serviceMocks.organizers.mockResolvedValue(new Map([["action-1", { name: "Association Clean" }]]));
    serviceMocks.gallery.mockResolvedValue([{ id: "photo-1" }]);
    serviceMocks.projection.mockResolvedValue({ results: { visibility: "certified" } });

    await expect(listPublishedSpogomiEvents(supabase as never)).resolves.toMatchObject([{
      slug: "paris-2026",
      actionHref: "/actions/map?actionId=action-1",
      organizer: { name: "Association Clean" },
    }]);

    await expect(loadPublishedSpogomiEventBySlug("paris-2026", supabase as never)).resolves.toMatchObject({
      route: { fileName: "route.gpx", pointCount: 3 },
      teams: [{ teamNumber: 1, publicName: "Alpha" }],
      gallery: [{ id: "photo-1" }],
      results: { visibility: "certified" },
    });
    await expect(loadPublishedSpogomiEventResultsBySlug("paris-2026", supabase as never)).resolves.toEqual({ visibility: "certified" });
    await expect(loadPublishedSpogomiEventForAction("action-1", supabase as never)).resolves.toEqual({ slug: "paris-2026", name: "SPOGOMI Paris" });
  });

  it("reports only reliable open places from registered participants by division", async () => {
    serviceMocks.organizer.mockResolvedValue(null);
    const event = await loadPublishedSpogomiEventBySlug("paris-2026", makeSupabase([{
      id: "event-1", event_slug: "paris-2026", name: "SPOGOMI Paris", location_label: "Paris", mode: "mixed", state: "registration_open",
      starts_at: "2026-10-01T08:00:00.000Z", ends_at: null, action_id: "action-1", public_visibility: "published", public_results_visibility: "hidden",
      team_size_config: { casual: { maxMembers: 5 } },
    }], {
      divisions: [
        { id: "world", event_id: "event-1", division_type: "world_cup", regulation_config: { teamCapacity: { maximumTeams: 35 } } },
        { id: "casual", event_id: "event-1", division_type: "casual", regulation_config: {}, team_size_config: { casual: { maxMembers: 5 } } },
      ],
      teams: [
        { id: "wc-team", division_id: "world", team_number: 1, public_name: "World", composition_state: "locked" },
        { id: "casual-team", division_id: "casual", team_number: 1, public_name: "Casual", composition_state: "open" },
      ],
      participants: [
        { id: "wc-1", event_id: "event-1", division_id: "world", team_id: "wc-team", registration_status: "registered" },
        { id: "wc-2", event_id: "event-1", division_id: "world", team_id: "wc-team", registration_status: "registered" },
        { id: "casual-1", event_id: "event-1", division_id: "casual", team_id: "casual-team", registration_status: "registered" },
        { id: "casual-2", event_id: "event-1", division_id: "casual", team_id: "casual-team", registration_status: "registered" },
      ],
    }) as never);
    expect(event?.teams.map((team) => ({ id: team.id, availablePlaces: team.availablePlaces }))).toEqual([
      { id: "wc-team", availablePlaces: 1 },
      { id: "casual-team", availablePlaces: 3 },
    ]);
    expect(event?.teams[0]).not.toHaveProperty("participants");
  });

  it("keeps active editions first, sorts finished editions newest-first, and excludes cancellations from the catalogue", async () => {
    vi.useFakeTimers({ now: new Date("2026-11-09T12:00:00.000Z") });
    const rows = [
      { id: "in-progress", event_slug: "in-progress", name: "En cours", location_label: "Paris", mode: "casual", state: "active", starts_at: "2026-11-08T08:00:00.000Z", ends_at: "2026-11-10T12:00:00.000Z", action_id: "action-1", public_results_visibility: "hidden" },
      { id: "upcoming", event_slug: "upcoming", name: "À venir", location_label: "Lyon", mode: "world_cup", state: "draft", starts_at: "2026-12-01T08:00:00.000Z", ends_at: null, action_id: "action-1", public_results_visibility: "hidden" },
      { id: "finished-new", event_slug: "finished-new", name: "Terminée récente", location_label: "Nice", mode: "casual", state: "active", starts_at: "2026-10-10T08:00:00.000Z", ends_at: "2026-10-10T12:00:00.000Z", action_id: "action-1", public_results_visibility: "hidden" },
      { id: "finished-old", event_slug: "finished-old", name: "Terminée ancienne", location_label: "Bordeaux", mode: "casual", state: "active", starts_at: "2026-09-10T08:00:00.000Z", ends_at: "2026-09-10T12:00:00.000Z", action_id: "action-1", public_results_visibility: "hidden" },
      { id: "cancelled", event_slug: "cancelled", name: "Annulée", location_label: "Lille", mode: "casual", state: "cancelled", starts_at: "2026-12-20T08:00:00.000Z", ends_at: null, action_id: "action-1", public_results_visibility: "hidden" },
    ];
    serviceMocks.organizer.mockResolvedValue(null);
    serviceMocks.organizers.mockResolvedValue(new Map([["action-1", null]]));
    serviceMocks.projection.mockClear();
    serviceMocks.projection.mockResolvedValue({ results: { lifecycleStatus: "unavailable" } });

    try {
      const events = await listPublishedSpogomiEvents(makeSupabase(rows) as never);
      expect(events.map((event) => event.slug)).toEqual(["in-progress", "upcoming", "finished-new", "finished-old"]);
      expect(events.map(({ slug, lifecycle }) => ({ slug, lifecycle }))).toEqual([
        { slug: "in-progress", lifecycle: "in_progress" },
        { slug: "upcoming", lifecycle: "upcoming" },
        { slug: "finished-new", lifecycle: "finished" },
        { slug: "finished-old", lifecycle: "finished" },
      ]);
      expect(events.every((event) => event.state !== "cancelled")).toBe(true);
      expect(serviceMocks.projection).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps a published cancelled edition directly addressable without exposing its roster", async () => {
    serviceMocks.organizer.mockResolvedValue(null);
    serviceMocks.projection.mockResolvedValue({ results: { lifecycleStatus: "unavailable" } });
    const event = await loadPublishedSpogomiEventBySlug("cancelled", makeSupabase([{
      id: "cancelled", event_slug: "cancelled", name: "Annulée", location_label: "Lille", mode: "casual", state: "cancelled",
      starts_at: "2026-12-20T08:00:00.000Z", ends_at: null, action_id: "action-1", public_visibility: "published", public_results_visibility: "hidden",
    }]) as never);
    expect(event).toMatchObject({ slug: "cancelled", lifecycle: "cancelled", state: "cancelled", teams: [], actionHref: null });
  });

  it("does not expose a private edition through either catalogue or direct slug lookup", async () => {
    const supabase = makeSupabase([{
      id: "private", event_slug: "private", name: "Privée", location_label: "Lille", mode: "casual", state: "draft",
      starts_at: "2026-12-20T08:00:00.000Z", ends_at: null, action_id: "action-1", public_visibility: "private", public_results_visibility: "hidden",
    }]);
    await expect(listPublishedSpogomiEvents(supabase as never)).resolves.toEqual([]);
    await expect(loadPublishedSpogomiEventBySlug("private", supabase as never)).resolves.toBeNull();
  });

  it("uses the same bounded capacity parser for inherited and division-specific public policies", async () => {
    serviceMocks.organizers.mockResolvedValue(new Map([["action-1", null]]));
    const event = await listPublishedSpogomiEvents(makeSupabase([{
      id: "capacity", event_slug: "capacity", name: "Capacité", location_label: "Paris", mode: "mixed", state: "registration_open",
      starts_at: "2026-12-20T08:00:00.000Z", ends_at: null, action_id: "action-1", public_results_visibility: "hidden",
      regulation_config: { registrationPolicy: { capacity: "2" } }, public_visibility: "published",
    }], {
      divisions: [
        { id: "casual", event_id: "capacity", division_type: "casual", regulation_config: {} },
        { id: "world", event_id: "capacity", division_type: "world_cup", regulation_config: { registrationPolicy: { capacity: "01" } } },
      ],
    }) as never);
    expect(event[0]?.divisions.map((division) => division.capacity)).toEqual([2, null]);
    expect(event[0]?.divisions.map((division) => division.capacityState)).toEqual(["bounded", "invalid"]);
    expect(event[0]?.divisions.map((division) => division.directRegistrationAvailable)).toEqual([false, false]);
    expect(event[0]?.divisions.map((division) => division.registrationStatus)).toEqual(["open", "closed"]);
  });

  it("lets division policy override edition policy for every direct-registration capability", async () => {
    serviceMocks.organizers.mockResolvedValue(new Map([["action-1", null]]));
    const event = await listPublishedSpogomiEvents(makeSupabase([{
      id: "policy", event_slug: "policy", name: "Politique", location_label: "Paris", mode: "mixed", state: "registration_open",
      starts_at: "2026-12-20T08:00:00.000Z", ends_at: null, action_id: "action-1", public_results_visibility: "hidden", public_visibility: "published",
      regulation_config: { registrationPolicy: { directRegistrationOpen: true, externalTicketingRequired: false, worldCupDirectRegistrationAllowed: true } },
    }], { divisions: [
      { id: "casual", event_id: "policy", division_type: "casual", regulation_config: { registrationPolicy: { directRegistrationOpen: false, externalTicketingRequired: true, capacity: "3" } } },
      { id: "world", event_id: "policy", division_type: "world_cup", regulation_config: { registrationPolicy: { worldCupDirectRegistrationAllowed: false, capacity: "4" } } },
    ] }) as never);
    expect(event[0]?.divisions.map((division) => division.directRegistrationAvailable)).toEqual([false, false]);
    expect(event[0]?.divisions.map((division) => division.capacity)).toEqual([3, 4]);
    expect(event[0]?.divisions.map((division) => division.capacityState)).toEqual(["bounded", "bounded"]);
  });

  it.each([
    [1, "bounded", "open"],
    ["1", "bounded", "open"],
    ["01", "invalid", "closed"],
    ["0", "invalid", "closed"],
    [2_147_483_647, "bounded", "open"],
    [2_147_483_648, "invalid", "closed"],
    [null, "unlimited", "open"],
  ] as const)("distinguishes capacity %s in the public projection", async (capacity, capacityState, registrationStatus) => {
    serviceMocks.organizers.mockResolvedValue(new Map([["action-1", null]]));
    const event = await listPublishedSpogomiEvents(makeSupabase([{
      id: `capacity-${String(capacity)}`, event_slug: `capacity-${String(capacity)}`, name: "Capacité", location_label: "Paris", mode: "casual", state: "registration_open",
      starts_at: "2026-12-20T08:00:00.000Z", ends_at: null, action_id: "action-1", public_results_visibility: "hidden", public_visibility: "published",
      regulation_config: { registrationPolicy: { capacity } },
    }], { divisions: [{ id: "casual", event_id: `capacity-${String(capacity)}`, division_type: "casual", regulation_config: {} }] }) as never);
    expect(event[0]?.divisions[0]).toMatchObject({ capacity: capacityState === "bounded" ? Number(capacity) : null, capacityState, registrationStatus });
    expect(event[0]?.divisions[0]?.directRegistrationAvailable).toBe(false);
  });

  it("batches public registration and organizer reads across catalog editions", async () => {
    serviceMocks.organizers.mockClear();
    const supabase = makeSupabase([
      { id: "event-1", event_slug: "paris", name: "Paris", location_label: "Paris", mode: "casual", state: "active", starts_at: "2026-11-08T08:00:00.000Z", ends_at: null, action_id: "action-1", public_results_visibility: "hidden" },
      { id: "event-2", event_slug: "lyon", name: "Lyon", location_label: "Lyon", mode: "casual", state: "active", starts_at: "2026-12-08T08:00:00.000Z", ends_at: null, action_id: "action-2", public_results_visibility: "hidden" },
    ]);
    serviceMocks.organizers.mockResolvedValue(new Map([["action-1", null], ["action-2", null]]));
    serviceMocks.projection.mockResolvedValue({ results: { lifecycleStatus: "unavailable" } });

    await listPublishedSpogomiEvents(supabase as never);

    expect(supabase.calls.filter((table) => table === "spogomi_divisions")).toHaveLength(1);
    expect(supabase.calls.filter((table) => table === "spogomi_participants")).toHaveLength(1);
    expect(serviceMocks.organizers).toHaveBeenCalledTimes(1);
    expect(serviceMocks.organizers.mock.calls[0]?.[0]).toMatchObject({ actionIds: ["action-1", "action-2"] });
  });

  it("selects regulation_version on spogomi_divisions in loadPublishedSpogomiEventBySlug so qualified referees appear assigned", async () => {
    serviceMocks.organizer.mockResolvedValue({ name: "Association Clean" });
    serviceMocks.gallery.mockResolvedValue([]);
    serviceMocks.projection.mockResolvedValue({ results: { visibility: "hidden" } });

    const pickSelectedColumns = (row: Record<string, unknown>, selectClause: string) => {
      const cols = selectClause.split(",").map((c) => c.trim()).filter(Boolean);
      const out: Record<string, unknown> = {};
      for (const col of cols) {
        if (col in row) out[col] = row[col];
      }
      return out;
    };

    const divisionRow = {
      id: "division-1",
      event_id: "event-1",
      division_type: "casual",
      regulation_version: "reg-v1",
      regulation_status: "complete",
      regulation_source_reference: "https://rules.example.test/reg-v1",
      regulation_config: {},
    };
    const supabase = {
      from: vi.fn((table: string) => {
        let selectClause = "*";
        const query = {
          select: vi.fn((cols: string) => { selectClause = cols; return query; }),
          eq: vi.fn(() => query),
          neq: vi.fn(() => query),
          is: vi.fn(() => query),
          not: vi.fn(() => query),
          in: vi.fn(() => query),
          order: vi.fn(() => query),
          range: vi.fn(() => query),
          maybeSingle: vi.fn(async () => ({ data: null, error: null })),
          then: (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => {
            let data: unknown[] = [];
            if (table === "spogomi_events") {
              data = [{ id: "event-1", event_slug: "paris-2026", name: "SPOGOMI Paris", location_label: "Paris", mode: "casual", state: "active", starts_at: "2026-10-10T08:00:00.000Z", ends_at: "2026-10-10T12:00:00.000Z", action_id: "action-1", public_results_visibility: "hidden" }];
            } else if (table === "actions") {
              data = [{ id: "action-1", status: "approved", published_at: "2026-09-01", moderation_visibility: "public" }];
            } else if (table === "spogomi_divisions") {
              data = [pickSelectedColumns(divisionRow, selectClause)];
            } else if (table === "spogomi_teams") {
              data = [{ id: "team-1", division_id: "division-1", team_number: 1, public_name: "Alpha", composition_state: "locked" }];
            } else if (table === "spogomi_team_referee_assignments") {
              data = [{ team_id: "team-1", division_id: "division-1", referee_clerk_id: "ref-1", assigned_at: "2026-10-01T08:00:00Z", revoked_at: null }];
            } else if (table === "spogomi_event_reviewers") {
              data = [{ clerk_id: "ref-1", role: "referee", revoked_at: null }];
            } else if (table === "spogomi_referee_applications") {
              data = [{ clerk_id: "ref-1", division_id: "division-1", status: "habilitated", regulation_version: "reg-v1", quiz_version: "quiz-v1", theory_proof_id: "proof-1", practical_confirmed_at: "2026-10-01T09:00:00Z" }];
            }
            return Promise.resolve({ data, error: null }).then(resolve, reject);
          },
        };
        return query;
      }),
      rpc: vi.fn(async (fn: string) => {
        if (fn === "spogomi_referee_quiz_definition_internal") {
          return { data: { available: true, quizVersion: "quiz-v1" }, error: null };
        }
        return { data: null, error: null };
      }),
    };

    const event = await loadPublishedSpogomiEventBySlug("paris-2026", supabase as never);
    expect(event?.teams[0]?.refereeStatus).toBe("assigned");
    expect(event?.divisions[0]).toMatchObject({ regulationVersion: "reg-v1", regulationStatus: "complete", regulationSourceReference: "https://rules.example.test/reg-v1" });
  });
});
