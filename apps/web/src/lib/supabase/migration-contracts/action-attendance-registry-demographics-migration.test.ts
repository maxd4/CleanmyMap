import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  new URL("../../../../supabase/migrations/20261203000003_action_attendance_demographic_categories.sql", import.meta.url),
  "utf8",
);

describe("action attendance demographic categories migration", () => {
  it("keeps new forecast defaults separate from historical and explicit categories", () => {
    expect(migration).toContain("add column demographic_category text");
    expect(migration).toContain("if new.provenance = 'planned_slot' and new.demographic_category is null");
    expect(migration).toContain("new.demographic_category := 'adult'");
    expect(migration).toContain("new.demographic_category_source := 'forecast_default'");
    expect(migration.split("create or replace function")[0]).not.toMatch(/update\s+public\.action_attendance_entries\s+set\s+demographic_category/i);
    expect(migration).toContain("demographic_category_source = 'organizer'");
  });

  it("uses action-scoped atomic category updates with revisions, audit, idempotency, and server-only grants", () => {
    expect(migration).toContain("create or replace function public.mutate_action_attendance_demographic_batch");
    expect(migration).toContain("for update");
    expect(migration).toContain("v_entry.revision <> v_expected_revision");
    expect(migration).toContain("v_request->'assignments' <> p_assignments");
    expect(migration).toContain("'category_set_many'");
    expect(migration).toContain("grant execute on function public.mutate_action_attendance_demographic_batch(uuid, text, uuid, jsonb) to service_role");
    expect(migration).toContain("from public, anon, authenticated");
    expect(migration).toContain("set search_path = pg_catalog, public");
  });
});
