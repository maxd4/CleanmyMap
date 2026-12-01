import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  new URL(
    "../../../../supabase/migrations/20261201000001_use_admissible_snapshots_for_collection_reference_v2.sql",
    import.meta.url,
  ),
  "utf8",
);

describe("public collection reference v2 correction", () => {
  it("uses current admissible snapshots and preserves the collector formula", () => {
    expect(migration).toContain("add column if not exists collectors_count integer");
    expect(migration).toContain("v_current.collectors_count is not distinct from new.collectors_count");
    expect(migration).toContain("collectors_count, children_count, adult_count, retired_count");
    expect(migration).toContain("from public.action_statistical_versions v");
    expect(migration).toContain("join public.actions a on a.id = v.action_id");
    expect(migration).toContain("where v.is_current");
    expect(migration).toContain("public.is_current_public_action_statistical_eligible(");
    expect(migration).toContain("public.is_action_statistical_version_admissible(");
    expect(migration).toContain("v.collectors_count::numeric as collectors_count");
    expect(migration).toContain("avg(waste_kg / collectors_count)");
    expect(migration).toContain("avg(cigarette_butts::numeric / collectors_count)");
    expect(migration).toContain("'action-collection-reference-averages-v2'::text");
    expect(migration).not.toContain("a.volunteers_count");
  });

  it("preserves the published aggregate RPC permissions", () => {
    expect(migration).toContain(
      "grant execute on function public.action_collection_reference_averages_v2() to anon, authenticated;",
    );
    expect(migration).toContain(
      "grant execute on function public.action_collection_reference_averages_v2() to service_role;",
    );
  });
});
