import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migrationSql = readFileSync(
  new URL("../../../../supabase/migrations/20261231000011_quest_geo_date_targets.sql", import.meta.url),
  "utf8",
);

describe("quest geo target migration contract", () => {
  it("keeps target data optional and bounds complete server-only target tuples", () => {
    expect(migrationSql).toContain("ADD COLUMN geo_target_latitude double precision");
    expect(migrationSql).toContain("ADD COLUMN geo_target_longitude double precision");
    expect(migrationSql).toContain("ADD COLUMN geo_tolerance_meters double precision");
    expect(migrationSql).toContain("ADD COLUMN geo_max_zoom smallint");
    expect(migrationSql).toContain("quest_definitions_geo_target_complete");
    expect(migrationSql).toContain("geo_target_latitude BETWEEN -90 AND 90");
    expect(migrationSql).toContain("geo_target_longitude BETWEEN -180 AND 180");
    expect(migrationSql).toContain("geo_tolerance_meters BETWEEN 0 AND 10000");
    expect(migrationSql).toContain("geo_max_zoom BETWEEN 0 AND 30");
    expect(migrationSql).not.toMatch(/\bINSERT\s+INTO\s+public\.quest_definitions\b/i);
  });
});
