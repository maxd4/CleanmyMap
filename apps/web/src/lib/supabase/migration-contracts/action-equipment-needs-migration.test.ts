import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const migration = readFileSync(new URL("../../../../supabase/migrations/20261202000011_action_equipment_needs_and_commitments.sql", import.meta.url), "utf8").toLowerCase();
const compact = migration.replace(/\s+/gu, " ");

describe("action equipment needs migration contract [STATIC_CONTRACT]", () => {
  it("keeps need values, promises and actual receipts in distinct action-scoped records", () => {
    expect(migration).toContain("create table public.action_equipment_needs");
    expect(migration).toContain("create table public.action_equipment_commitments");
    expect(migration).toContain("requested_quantity integer");
    expect(migration).toContain("received_quantity integer");
    expect(compact).toContain("on public.action_equipment_commitments(action_id, need_id, volunteer_clerk_id)");
    expect(migration).toContain("where cancelled_at is null");
    expect(compact).toContain("where active and catalog_key is not null");
    expect(compact).toContain("on public.action_equipment_needs(action_id, lower(btrim(custom_label)))");
  });

  it("exposes mutations only through service-role RPCs and protects volunteer-level records", () => {
    expect(migration).toContain("alter table public.action_equipment_needs enable row level security");
    expect(migration).toContain("alter table public.action_equipment_commitments enable row level security");
    expect(compact).toContain("grant select, insert, update, delete on public.action_equipment_needs, public.action_equipment_commitments to service_role");
    expect(compact).toContain("grant execute on function public.set_action_equipment_commitment(uuid,uuid,text,integer) to service_role");
    expect(compact).toContain("grant execute on function public.get_action_equipment_needs(uuid,text,boolean) to service_role");
    expect(migration).toContain("p_include_aggregates then coalesce(total.pledged,0) else null");
    expect(migration).toContain("own.volunteer_clerk_id=p_volunteer_clerk_id");
  });

  it("synchronizes draft needs transactionally, serializes receipts and cancels promises with the action", () => {
    expect(migration).toContain("create trigger actions_sync_equipment_needs");
    expect(migration).toContain("create trigger actions_cancel_equipment_commitments");
    expect(migration).toContain("create trigger action_registrations_cancel_equipment_commitments");
    expect(migration).toContain("for update");
    expect(migration).toContain("action_equipment_need_stale");
    expect(migration).toContain("action_equipment_need_id_conflict");
    expect(migration).toContain("new.status = 'cancelled'");
    expect(migration).toContain("new.registration_status = 'cancelled'");
  });
});
