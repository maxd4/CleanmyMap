import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync(new URL("../../../../supabase/migrations/20261226000041_version_report_generation_civil_periods.sql", import.meta.url), "utf8");
const periodIds = [
  "'thirty_days'",
  "'three_months'",
  "'six_months'",
  "'twelve_months'",
  "'current_year'",
  "'full_history'",
  "'custom_range'",
  "'calendar_week_v2'",
  "'calendar_month_v2'",
  "'first_half_year_v2'",
  "'calendar_year_v2'",
  "'all_time_v2'",
  "'custom_range_v2'",
];

describe("Reports civil period v2 migration [STATIC_CONTRACT]", () => {
  it("preserves historical ids and accepts versioned periods for private generations and publications", () => {
    expect(migration).toContain("drop constraint if exists report_generations_period_id_check");
    expect(migration).toContain("drop constraint if exists report_generation_publications_period_id_check");
    for (const id of periodIds) {
      expect(migration.match(new RegExp(id, "g"))).toHaveLength(2);
    }
  });
});
