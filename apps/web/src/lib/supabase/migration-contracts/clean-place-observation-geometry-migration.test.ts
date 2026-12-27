import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const schemaMigration = readFileSync(new URL(
  "../../../../supabase/migrations/20261227000001_clean_place_observation_geometry.sql",
  import.meta.url,
), "utf8");
const mapMigration = readFileSync(new URL(
  "../../../../supabase/migrations/20261227000002_clean_place_public_map_projection.sql",
  import.meta.url,
), "utf8");

describe("clean place observation and geometry migrations", () => {
  it("keeps observation time nullable and retry identity owner-scoped", () => {
    expect(schemaMigration).toContain("add column if not exists observed_at date");
    expect(schemaMigration).toContain("add column if not exists creation_request_id text");
    expect(schemaMigration).toContain("on public.trash_spotter_spots (created_by_clerk_id, creation_request_id)");
    expect(schemaMigration).toContain("where spot_type = 'clean_place' and creation_request_id is not null");
    expect(schemaMigration).not.toMatch(/update\s+public\.trash_spotter_spots\s+set\s+observed_at\s*=\s*created_at/i);
  });

  it("preserves the current public map security boundary and projects nullable dates and geometry", () => {
    expect(mapMigration).toContain("create or replace function public.actions_map_feed(");
    expect(mapMigration).toContain("security definer");
    expect(mapMigration).toContain("set search_path = pg_catalog, public");
    expect(mapMigration).toContain("grant execute on function public.actions_map_feed");
    expect(mapMigration).toContain("s.observed_at as observed_at");
    expect(mapMigration).toContain("s.derived_geometry_geojson");
    expect(mapMigration).toContain("extensions.st_intersects(");
    expect(mapMigration).not.toContain("s.created_at::date as observed_at");
  });
});
