import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync(
  new URL("../../../../supabase/migrations/20261204000001_action_attendance_protect_explicit_categories.sql", import.meta.url),
  "utf8",
);

describe("action attendance explicit demographic retention migration", () => {
  it("keeps organizer-categorized positions out of both automatic retirement paths", () => {
    expect(migration).toContain("create or replace function public.sync_action_attendance_planned_slot_group");
    expect(migration).toContain("create or replace function public.sync_action_attendance_planned_slots_from_action");
    expect(migration.match(/demographic_category_source is distinct from 'organizer'/g)).toHaveLength(2);
    expect(migration).toContain("revoke all on function public.sync_action_attendance_planned_slot_group(uuid,uuid,integer) from public,anon,authenticated,service_role");
    expect(migration).toContain("revoke all on function public.sync_action_attendance_planned_slots_from_action() from public,anon,authenticated,service_role");
  });
});
