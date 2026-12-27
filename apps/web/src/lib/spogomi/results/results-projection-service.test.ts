import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { buildProjection } = vi.hoisted(() => ({ buildProjection: vi.fn((source: unknown) => source) }));

vi.mock("./results-projection", async () => {
  const actual = await vi.importActual<typeof import("./results-projection")>("./results-projection");
  return { ...actual, buildSpogomiResultsProjection: buildProjection };
});

import { loadSpogomiResultsProjection } from "./results-projection-service";

function fakeSupabase(overrides: Record<string, unknown> = {}) {
  const rows: Record<string, unknown> = {
    spogomi_events: {
      id: "event-1", action_id: "action-1", name: "SPOGOMI", location_label: "Paris", mode: "casual", state: "certified",
      starts_at: "2026-10-12T09:00:00Z", ends_at: null, official_timezone: null, regulation_version: "rules-v1", regulation_status: "complete",
      regulation_source_reference: "reglement:test", regulation_config: { tiebreakers: ["mass_grams"] }, team_size_config: { minMembers: 1, maxMembers: 5 },
      public_visibility: "published", public_results_visibility: "hidden", updated_at: "2026-10-12T10:00:00Z",
    },
    actions: { status: "approved", published_at: "2026-10-12T10:00:00Z", moderation_visibility: "visible" },
    spogomi_category_rules: [{
      id: "category-1", event_id: "event-1", regulation_version: "rules-v1", code: "waste", label: "Déchets", measurement_kind: "mass", unit: "kg",
      coefficient: 1, coefficient_status: "confirmed", environmental_category_slug: "plastic", display_order: 1, is_complete: true, updated_at: "2026-10-12T10:00:00Z",
    }],
    spogomi_teams: [{ id: "team-1", team_number: 1, public_name: "Équipe 1", composition_state: "verified", certified_submission_id: null, updated_at: "2026-10-12T10:01:00Z" }],
    spogomi_result_submissions: [],
    spogomi_result_items: [],
    spogomi_participants: [],
    spogomi_official_rankings: [],
    spogomi_action_consolidations: null,
    ...overrides,
  };

  return {
    from: vi.fn((table: string) => {
      const query: Record<string, unknown> = {};
      query.select = vi.fn(() => query);
      query.eq = vi.fn(() => query);
      query.order = vi.fn(() => query);
      query.range = vi.fn(() => query);
      query.maybeSingle = vi.fn(async () => ({ data: rows[table] ?? null, error: null }));
      query.then = (resolve: (value: unknown) => unknown) => Promise.resolve({ data: rows[table] ?? [], error: null }).then(resolve);
      return query;
    }),
  };
}

describe("SPOGOMI results projection loader", () => {
  it("passes the selected team version and eligibility fields into the source", async () => {
    buildProjection.mockClear();
    await loadSpogomiResultsProjection({ supabase: fakeSupabase() as never, eventId: "event-1" });

    const source = buildProjection.mock.calls[0]?.[0] as { teams: Array<Record<string, unknown>> };
    expect(source.teams[0]).toMatchObject({
      id: "team-1",
      composition_state: "verified",
      certified_submission_id: null,
      updated_at: "2026-10-12T10:01:00Z",
    });
  });

  it("returns null for absent or non-public event rows and rejects malformed event contracts", async () => {
    await expect(loadSpogomiResultsProjection({ supabase: fakeSupabase({ spogomi_events: null }) as never, eventId: "missing" })).resolves.toBeNull();
    await expect(loadSpogomiResultsProjection({ supabase: fakeSupabase({ spogomi_events: { id: "event-1" } }) as never, eventId: "event-1" })).rejects.toThrow(/projection de l’événement.*invalide/i);
    const privateEvent = { id: "event-1", action_id: "action-1", name: "SPOGOMI", location_label: "Paris", mode: "casual", state: "upcoming", starts_at: "2026-10-12T09:00:00Z", ends_at: null, official_timezone: null, regulation_version: "rules-v1", regulation_status: "complete", regulation_source_reference: null, regulation_config: {}, team_size_config: {}, public_visibility: "private", public_results_visibility: "hidden", updated_at: "2026-10-12T10:00:00Z" };
    await expect(loadSpogomiResultsProjection({ supabase: fakeSupabase({ spogomi_events: privateEvent }) as never, eventId: "event-1", publicOnly: true })).resolves.toBeNull();
    const cancelled = { ...privateEvent, public_visibility: "published", state: "cancelled" };
    await expect(loadSpogomiResultsProjection({ supabase: fakeSupabase({ spogomi_events: cancelled }) as never, eventId: "event-1", publicOnly: true })).resolves.toBeNull();
    for (const invalid of [
      { ...privateEvent, mode: "other" },
      { ...privateEvent, regulation_status: "unknown" },
      { ...privateEvent, public_visibility: "unlisted" },
      { ...privateEvent, public_results_visibility: "draft" },
      { ...privateEvent, ends_at: 4 },
    ]) await expect(loadSpogomiResultsProjection({ supabase: fakeSupabase({ spogomi_events: invalid }) as never, eventId: "event-1" })).rejects.toThrow(/projection de l’événement.*invalide/i);
  });

  it("includes a versioned published consolidation only when the persisted payload is valid", async () => {
    await loadSpogomiResultsProjection({ supabase: fakeSupabase({ spogomi_action_consolidations: { projection: { version: 1 }, published_at: "2026-10-12T10:00:00Z" } }) as never, eventId: "event-1", visibilityOverride: "certified" });
    const source = buildProjection.mock.calls.at(-1)?.[0] as { consolidation: unknown; event: { publicResultsVisibility: string } };
    expect(source.consolidation).toEqual({ projection: { version: 1 }, published_at: "2026-10-12T10:00:00Z" });
    expect(source.event.publicResultsVisibility).toBe("certified");
    await expect(loadSpogomiResultsProjection({ supabase: fakeSupabase({ spogomi_action_consolidations: { projection: null, published_at: "2026-10-12T10:00:00Z" } }) as never, eventId: "event-1" })).rejects.toThrow(/projection de consolidation.*invalide/i);
  });
});
